/**
 * Sentence governance service (BR-SEN-001..006) — "Own the Sentence".
 *
 * A sentence is a versioned, attributable, hash-identified standing
 * instruction. Lifecycle:
 *   draft → pending_approval → approved → (revoked | expired | superseded)
 *                                ↘ rejected → (edit) → draft → …
 *
 * Every content change creates a new immutable version whose content_hash is
 * SHA-256 over the canonical JSON of {statement, scope, permittedTools}.
 * Approval binds the sentence to a specific version + hash; editing an
 * approved sentence forces a re-approval cycle.
 */
import { and, asc, desc, eq, lt, sql } from "drizzle-orm";
import { getDb, type DbOrTx, type Tx } from "@/db";
import { approvals, sentenceVersions, sentences } from "@/db/schema";
import { canonicalHash } from "@/core/canonical";
import { requireApprovalRole, requireRole, type Actor } from "@/lib/auth";
import { appendAuditEvent } from "./audit";
import { chargeReviewUnits } from "./capacity";
import { CapacityExceededError } from "./capacity";

export interface ScopeSpec {
  domains: string[];
  environment: string;
}

export interface SentenceContentInput {
  title: string;
  statement: string;
  scope: ScopeSpec;
  permittedTools: string[];
  expiresAt?: Date | null;
}

/** The content identity committed to by the version hash (BR-SEN-001). */
export async function sentenceContentHash(content: {
  statement: string;
  scope: ScopeSpec;
  permittedTools: string[];
}): Promise<string> {
  return canonicalHash({
    statement: content.statement,
    scope: content.scope,
    permittedTools: [...content.permittedTools].sort(),
  });
}

/** Sequential human-readable reference within a tenant: SEN-0007. */
export async function nextSeqReference(
  tenantId: string,
  prefix: string,
  table: "sentences" | "gates" | "gate_runs" | "tickets" | "documents" | "runbooks" | "handovers",
  exec?: DbOrTx,
): Promise<string> {
  const db = exec ?? getDb();
  const result = await db.execute(
    sql`select count(*)::int as count from ${sql.raw(table)} where tenant_id = ${tenantId}`,
  );
  const rows = (result as unknown as { rows: { count: number }[] }).rows ?? (result as unknown as { count: number }[]);
  const count = Number(Array.isArray(rows) ? (rows[0]?.count ?? 0) : 0);
  return `${prefix}-${String(count + 1).padStart(4, "0")}`;
}

export async function createSentence(
  actor: Actor,
  input: SentenceContentInput,
): Promise<typeof sentences.$inferSelect> {
  requireRole(actor, "operator");
  if (!input.statement.trim()) throw new Error("A sentence must have a statement.");
  if (input.scope.domains.length === 0) {
    throw new Error("Scope must list at least one domain.");
  }
  const db = getDb();
  return db.transaction(async (tx) => {
    const reference = await nextSeqReference(actor.tenantId, "SEN", "sentences", tx);
    const hash = await sentenceContentHash(input);
    const rows = await tx
      .insert(sentences)
      .values({
        tenantId: actor.tenantId,
        reference,
        title: input.title,
        statement: input.statement,
        scope: input.scope,
        permittedTools: input.permittedTools,
        ownerMemberId: actor.memberId,
        status: "draft",
        currentVersion: 1,
        expiresAt: input.expiresAt ?? null,
        createdByMemberId: actor.memberId,
      })
      .returning();
    const sentence = rows[0];
    await tx.insert(sentenceVersions).values({
      tenantId: actor.tenantId,
      sentenceId: sentence.id,
      version: 1,
      statement: input.statement,
      scope: input.scope,
      permittedTools: input.permittedTools,
      contentHash: hash,
      changeNote: "Initial version.",
      createdByMemberId: actor.memberId,
    });
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "sentence.created",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "sentence",
        resourceId: sentence.id,
        action: "create",
        summary: `Sentence ${reference} created in draft.`,
        payload: { reference, hash, title: input.title },
      },
      tx,
    );
    return sentence;
  });
}

/** Create the next version of a sentence; resets status to draft (BR-SEN-004). */
export async function reviseSentence(
  actor: Actor,
  sentenceId: string,
  input: SentenceContentInput,
  changeNote: string,
): Promise<typeof sentences.$inferSelect> {
  requireRole(actor, "operator");
  const db = getDb();
  return db.transaction(async (tx) => {
    const current = await loadSentenceForUpdate(tx, actor.tenantId, sentenceId);
    if (current.status === "revoked") {
      throw new Error("Revoked sentences are immutable. Create a new sentence instead.");
    }
    const nextVersion = current.currentVersion + 1;
    const hash = await sentenceContentHash(input);
    await tx.insert(sentenceVersions).values({
      tenantId: actor.tenantId,
      sentenceId,
      version: nextVersion,
      statement: input.statement,
      scope: input.scope,
      permittedTools: input.permittedTools,
      contentHash: hash,
      changeNote,
      createdByMemberId: actor.memberId,
    });
    const rows = await tx
      .update(sentences)
      .set({
        title: input.title,
        statement: input.statement,
        scope: input.scope,
        permittedTools: input.permittedTools,
        currentVersion: nextVersion,
        status: current.status === "approved" || current.status === "pending_approval" ? "draft" : current.status,
        approvedAt: null,
        approvedByMemberId: null,
        approvedVersion: null,
        approvedHash: null,
        expiresAt: input.expiresAt ?? null,
        rejectionReason: null,
        updatedAt: new Date(),
      })
      .where(eq(sentences.id, sentenceId))
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "sentence.revised",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "sentence",
        resourceId: sentenceId,
        action: "revise",
        summary: `Sentence ${current.reference} revised to v${nextVersion} — re-approval required.`,
        payload: { version: nextVersion, hash, changeNote },
      },
      tx,
    );
    return rows[0];
  });
}

export async function submitForApproval(actor: Actor, sentenceId: string) {
  requireRole(actor, "operator");
  const db = getDb();
  return db.transaction(async (tx) => {
    const sentence = await loadSentenceForUpdate(tx, actor.tenantId, sentenceId);
    if (sentence.status !== "draft") {
      throw new Error(`Only draft sentences can be submitted (current: ${sentence.status}).`);
    }
    const rows = await tx
      .update(sentences)
      .set({ status: "pending_approval", updatedAt: new Date() })
      .where(eq(sentences.id, sentenceId))
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "sentence.submitted",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "sentence",
        resourceId: sentenceId,
        action: "submit",
        summary: `Sentence ${sentence.reference} v${sentence.currentVersion} submitted for approval.`,
        payload: { version: sentence.currentVersion },
      },
      tx,
    );
    return rows[0];
  });
}

export interface ApprovalResult {
  sentence: typeof sentences.$inferSelect;
  chargedUnits: number;
}

/**
 * Decide an approval (BR-SEN-003, BR-SEN-005).
 * Approval binds reference to version + content hash and records capacity.
 * Reviewers (or owners) may reject with rationale. Self-approval by the owner
 * is recorded as such (the console is single-operator by design; this is a
 * documented trade-off — see the Security Architecture Guide, residual risks).
 */
export async function decideApproval(
  actor: Actor,
  sentenceId: string,
  decision: "approved" | "rejected",
  rationale: string,
): Promise<ApprovalResult> {
  requireApprovalRole(actor);
  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const sentence = await loadSentenceForUpdate(tx, actor.tenantId, sentenceId);
    if (sentence.status !== "pending_approval") {
      throw new Error(`Sentence is ${sentence.status}; only pending_approval can be decided.`);
    }
    const versionRows = await tx
      .select()
      .from(sentenceVersions)
      .where(
        and(
          eq(sentenceVersions.sentenceId, sentenceId),
          eq(sentenceVersions.version, sentence.currentVersion),
        ),
      )
      .limit(1);
    const version = versionRows[0];

    await tx.insert(approvals).values({
      tenantId: actor.tenantId,
      sentenceId,
      sentenceVersionId: version.id,
      decision,
      reviewerMemberId: actor.memberId,
      rationale,
    });

    if (decision === "approved") {
      const rows = await tx
        .update(sentences)
        .set({
          status: "approved",
          approvedAt: new Date(),
          approvedByMemberId: actor.memberId,
          approvedVersion: sentence.currentVersion,
          approvedHash: version.contentHash,
          rejectionReason: null,
          updatedAt: new Date(),
        })
        .where(eq(sentences.id, sentenceId))
        .returning();
      await appendAuditEvent(
        {
          tenantId: actor.tenantId,
          eventType: "sentence.approved",
          actorType: "human",
          actorId: actor.memberId,
          resourceType: "sentence",
          resourceId: sentenceId,
          action: "approve",
          summary: `Sentence ${sentence.reference} v${sentence.currentVersion} approved (hash ${version.contentHash.slice(0, 12)}…).`,
          payload: {
            version: sentence.currentVersion,
            contentHash: version.contentHash,
            rationale,
            selfApproval: actor.memberId === sentence.ownerMemberId,
          },
        },
        tx,
      );
      return { sentence: rows[0] };
    }

    const rows = await tx
      .update(sentences)
      .set({
        status: "rejected",
        rejectionReason: rationale,
        updatedAt: new Date(),
      })
      .where(eq(sentences.id, sentenceId))
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "sentence.rejected",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "sentence",
        resourceId: sentenceId,
        action: "reject",
        summary: `Sentence ${sentence.reference} v${sentence.currentVersion} rejected.`,
        payload: { version: sentence.currentVersion, rationale },
      },
      tx,
    );
    return { sentence: rows[0] };
  });

  // Capacity charge happens after the decision is durable; a failed charge
  // leaves the decision in place but is surfaced to the caller.
  let chargedUnits = 0;
  try {
    const charge = await chargeReviewUnits(
      actor,
      decision === "approved" ? "sentence_approval" : "sentence_rejection",
      "sentence",
      sentenceId,
    );
    chargedUnits = charge.charged;
  } catch (err) {
    if (err instanceof CapacityExceededError) {
      // Decision stands; capacity state is visible on the Capacity page.
      chargedUnits = -1;
    } else {
      throw err;
    }
  }
  return { sentence: result.sentence, chargedUnits };
}

export async function revokeSentence(actor: Actor, sentenceId: string, reason: string) {
  requireRole(actor, "operator");
  const db = getDb();
  return db.transaction(async (tx) => {
    const sentence = await loadSentenceForUpdate(tx, actor.tenantId, sentenceId);
    if (sentence.status === "revoked") throw new Error("Sentence is already revoked.");
    const rows = await tx
      .update(sentences)
      .set({ status: "revoked", revokedAt: new Date(), updatedAt: new Date() })
      .where(eq(sentences.id, sentenceId))
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "sentence.revoked",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "sentence",
        resourceId: sentenceId,
        action: "revoke",
        summary: `Sentence ${sentence.reference} revoked: ${reason}`,
        payload: { reason },
      },
      tx,
    );
    return rows[0];
  });
}

/** Renewal extends expiry of an approved sentence (BR-SEN-006). */
export async function renewSentence(actor: Actor, sentenceId: string, newExpiry: Date) {
  requireRole(actor, "operator");
  const db = getDb();
  return db.transaction(async (tx) => {
    const sentence = await loadSentenceForUpdate(tx, actor.tenantId, sentenceId);
    if (sentence.status !== "approved") {
      throw new Error("Only approved sentences can be renewed.");
    }
    const rows = await tx
      .update(sentences)
      .set({ expiresAt: newExpiry, updatedAt: new Date() })
      .where(eq(sentences.id, sentenceId))
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "sentence.renewed",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "sentence",
        resourceId: sentenceId,
        action: "renew",
        summary: `Sentence ${sentence.reference} renewed until ${newExpiry.toISOString().slice(0, 10)}.`,
        payload: { expiresAt: newExpiry.toISOString() },
      },
      tx,
    );
    return rows[0];
  });
}

/** Lazily expire approved sentences past their expiry (BR-SEN-005). */
export async function expireDueSentences(tenantId: string, now = new Date()): Promise<number> {
  const db = getDb();
  const rows = await db
    .update(sentences)
    .set({ status: "expired", updatedAt: now })
    .where(
      and(
        eq(sentences.tenantId, tenantId),
        eq(sentences.status, "approved"),
        lt(sentences.expiresAt, now),
      ),
    )
    .returning({ id: sentences.id, reference: sentences.reference });
  for (const row of rows) {
    await appendAuditEvent({
      tenantId,
      eventType: "sentence.expired",
      actorType: "system",
      actorId: "greymatter",
      resourceType: "sentence",
      resourceId: row.id,
      action: "expire",
      summary: `Sentence ${row.reference} expired automatically.`,
      payload: {},
    });
  }
  return rows.length;
}

/* ── queries ── */

export async function listSentences(tenantId: string) {
  const db = getDb();
  await expireDueSentences(tenantId);
  return db
    .select()
    .from(sentences)
    .where(eq(sentences.tenantId, tenantId))
    .orderBy(desc(sentences.createdAt));
}

export async function getSentence(tenantId: string, sentenceId: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(sentences)
    .where(and(eq(sentences.tenantId, tenantId), eq(sentences.id, sentenceId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getSentenceVersions(tenantId: string, sentenceId: string) {
  const db = getDb();
  return db
    .select()
    .from(sentenceVersions)
    .where(and(eq(sentenceVersions.tenantId, tenantId), eq(sentenceVersions.sentenceId, sentenceId)))
    .orderBy(asc(sentenceVersions.version));
}

export async function getSentenceApprovals(tenantId: string, sentenceId: string) {
  const db = getDb();
  return db
    .select()
    .from(approvals)
    .where(and(eq(approvals.tenantId, tenantId), eq(approvals.sentenceId, sentenceId)))
    .orderBy(desc(approvals.decidedAt));
}

async function loadSentenceForUpdate(tx: Tx, tenantId: string, sentenceId: string) {
  const rows = await tx
    .select()
    .from(sentences)
    .where(and(eq(sentences.tenantId, tenantId), eq(sentences.id, sentenceId)))
    .limit(1)
    .for("update");
  const sentence = rows[0];
  if (!sentence) throw new Error("Sentence not found in this tenant.");
  return sentence;
}
