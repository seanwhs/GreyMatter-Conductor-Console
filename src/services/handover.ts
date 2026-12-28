/**
 * Continuity service (BR-HND-001) — "Teach One Person".
 *
 * Runbooks are markdown operating procedures with embedded checklists
 * (`- [ ] item` lines). Rehearsals execute a runbook's checklist and collect
 * evidence. Handover readiness is computed from verifiable system facts via
 * the pure readiness engine — never claimed, always demonstrated.
 */
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { handovers, rehearsals, runbooks, sentences, deadLetters } from "@/db/schema";
import {
  computeHandoverReadiness,
  type HandoverEvidence,
  type HandoverReadiness,
} from "@/core/handover-readiness";
import { requireRole, type Actor } from "@/lib/auth";
import { appendAuditEvent, verifyTenantAuditChain } from "./audit";
import { chargeReviewUnits } from "./capacity";
import { getSettings } from "./settings";
import { nextSeqReference } from "./sentences";

export interface ChecklistItem {
  item: string;
  done: boolean;
  note?: string;
}

/** Extract checklist items from runbook markdown (`- [ ]` / `- [x]` lines). */
export function extractChecklist(markdown: string): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  const lines = markdown.split("\n");
  for (const line of lines) {
    const match = line.match(/^\s*-\s\[( |x|X)\]\s(.+)$/);
    if (match) {
      items.push({ item: match[2].trim(), done: match[1].toLowerCase() === "x" });
    }
  }
  return items;
}

export async function createRunbook(
  actor: Actor,
  input: { title: string; description?: string; contentMd: string },
) {
  requireRole(actor, "operator");
  const db = getDb();
  return db.transaction(async (tx) => {
    const reference = await nextSeqReference(actor.tenantId, "RB", "runbooks", tx);
    const rows = await tx
      .insert(runbooks)
      .values({
        tenantId: actor.tenantId,
        reference,
        title: input.title,
        description: input.description ?? "",
        contentMd: input.contentMd,
        status: "draft",
        createdByMemberId: actor.memberId,
      })
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "runbook.created",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "runbook",
        resourceId: rows[0].id,
        action: "create",
        summary: `Runbook ${reference} (${input.title}) drafted.`,
        payload: { reference, checklistItems: extractChecklist(input.contentMd).length },
      },
      tx,
    );
    return rows[0];
  });
}

export async function publishRunbook(actor: Actor, runbookId: string) {
  requireRole(actor, "operator");
  const db = getDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .update(runbooks)
      .set({ status: "published", updatedAt: new Date() })
      .where(and(eq(runbooks.tenantId, actor.tenantId), eq(runbooks.id, runbookId)))
      .returning();
    if (!rows[0]) throw new Error("Runbook not found in this tenant.");
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "runbook.published",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "runbook",
        resourceId: runbookId,
        action: "publish",
        summary: `Runbook ${rows[0].reference} published.`,
        payload: {},
      },
      tx,
    );
    return rows[0];
  });
}

export async function updateRunbook(
  actor: Actor,
  runbookId: string,
  patch: { title?: string; description?: string; contentMd?: string },
) {
  requireRole(actor, "operator");
  const db = getDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .update(runbooks)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(runbooks.tenantId, actor.tenantId), eq(runbooks.id, runbookId)))
      .returning();
    if (!rows[0]) throw new Error("Runbook not found in this tenant.");
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "runbook.updated",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "runbook",
        resourceId: runbookId,
        action: "update",
        summary: `Runbook ${rows[0].reference} updated.`,
        payload: { fields: Object.keys(patch) },
      },
      tx,
    );
    return rows[0];
  });
}

export interface RehearsalResult {
  rehearsal: typeof rehearsals.$inferSelect;
  checklist: ChecklistItem[];
}

/** Record a rehearsal against a runbook's checklist (BR-HND-002 evidence). */
export async function recordRehearsal(
  actor: Actor,
  runbookId: string,
  input: {
    checklistResults: ChecklistItem[];
    notes?: string;
    evidence?: Record<string, unknown>;
  },
): Promise<RehearsalResult> {
  requireRole(actor, "operator");
  const db = getDb();
  const outcome = input.checklistResults.every((c) => c.done) ? "pass" : "issues_found";
  const rehearsal = await db.transaction(async (tx) => {
    const runbookRows = await tx
      .select()
      .from(runbooks)
      .where(and(eq(runbooks.tenantId, actor.tenantId), eq(runbooks.id, runbookId)))
      .limit(1);
    const runbook = runbookRows[0];
    if (!runbook) throw new Error("Runbook not found in this tenant.");
    if (runbook.status !== "published") {
      throw new Error("Only published runbooks can be rehearsed.");
    }
    const rows = await tx
      .insert(rehearsals)
      .values({
        tenantId: actor.tenantId,
        runbookId,
        outcome,
        performedByMemberId: actor.memberId,
        checklistResults: input.checklistResults,
        evidence: input.evidence ?? {},
        notes: input.notes ?? "",
      })
      .returning();
    await tx
      .update(runbooks)
      .set({ lastRehearsedAt: new Date(), updatedAt: new Date() })
      .where(eq(runbooks.id, runbookId));
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "runbook.rehearsed",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "runbook",
        resourceId: runbookId,
        action: "rehearse",
        summary: `Rehearsal of ${runbook.reference}: ${outcome} (${input.checklistResults.filter((c) => c.done).length}/${input.checklistResults.length} items done).`,
        payload: { outcome, checklistResults: input.checklistResults as unknown as Record<string, unknown> },
      },
      tx,
    );
    return rows[0];
  });
  await chargeReviewUnits(actor, "handover_rehearsal", "runbook", runbookId).catch(() => undefined);
  return { rehearsal, checklist: input.checklistResults };
}

export async function startHandover(
  actor: Actor,
  input: { recipientName: string; recipientContact?: string },
) {
  requireRole(actor, "owner");
  const db = getDb();
  return db.transaction(async (tx) => {
    const reference = await nextSeqReference(actor.tenantId, "HND", "handovers", tx);
    const rows = await tx
      .insert(handovers)
      .values({
        tenantId: actor.tenantId,
        reference,
        recipientName: input.recipientName,
        recipientContact: input.recipientContact ?? "",
        status: "preparing",
        createdByMemberId: actor.memberId,
      })
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "handover.started",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "handover",
        resourceId: rows[0].id,
        action: "start",
        summary: `Handover ${reference} to ${input.recipientName} started.`,
        payload: { recipient: input.recipientName },
      },
      tx,
    );
    return rows[0];
  });
}

/** Compute current readiness evidence for a tenant (used by UI + handover). */
export async function readinessEvidence(tenantId: string): Promise<HandoverEvidence> {
  const db = getDb();
  const now = new Date();
  const cutoff = new Date(now.getTime() - 30 * 24 * 3600 * 1000);

  const runbookRows = await db
    .select()
    .from(runbooks)
    .where(eq(runbooks.tenantId, tenantId));
  const rehearsalRows = await db
    .select({ id: rehearsals.id })
    .from(rehearsals)
    .where(and(eq(rehearsals.tenantId, tenantId), gte(rehearsals.performedAt, cutoff)));
  const approvedSentences = await db
    .select({ id: sentences.id })
    .from(sentences)
    .where(and(eq(sentences.tenantId, tenantId), eq(sentences.status, "approved")));
  const openDead = await db
    .select({ id: deadLetters.id })
    .from(deadLetters)
    .where(and(eq(deadLetters.tenantId, tenantId), sql`${deadLetters.recoveredAt} is null`));
  const settings = await getSettings(tenantId);
  const audit = await verifyTenantAuditChain(tenantId);

  return {
    runbooks: runbookRows.map((r) => ({
      reference: r.reference,
      title: r.title,
      status: r.status,
      lastRehearsedAt: r.lastRehearsedAt ? r.lastRehearsedAt.toISOString() : null,
    })),
    rehearsalCountRecent: rehearsalRows.length,
    sentenceCountApproved: approvedSentences.length,
    deadLetterCountOpen: openDead.length,
    settingsDocumented: settings.handoverSettingsDocumented,
    auditChainVerified: audit.valid,
  };
}

export async function computeReadiness(tenantId: string): Promise<{
  evidence: HandoverEvidence;
  readiness: HandoverReadiness;
}> {
  const evidence = await readinessEvidence(tenantId);
  const readiness = computeHandoverReadiness(evidence);
  return { evidence, readiness };
}

export async function completeHandover(actor: Actor, handoverId: string) {
  requireRole(actor, "owner");
  // Readiness queries run on the outer connection — never inside the
  // transaction (single-connection drivers would deadlock; see guide).
  const { readiness } = await computeReadiness(actor.tenantId);
  const db = getDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(handovers)
      .where(and(eq(handovers.tenantId, actor.tenantId), eq(handovers.id, handoverId)))
      .limit(1)
      .for("update");
    const handover = rows[0];
    if (!handover) throw new Error("Handover not found in this tenant.");
    if (handover.status === "completed") throw new Error("Handover already completed.");
    if (!readiness.ready) {
      throw new Error(
        `Handover is not ready: ${readiness.totalCount - readiness.satisfiedCount} criterion(a) unmet.`,
      );
    }
    const updated = await tx
      .update(handovers)
      .set({
        status: "completed",
        completedAt: new Date(),
        completedByMemberId: actor.memberId,
        readiness: readiness as unknown as Record<string, unknown>,
      })
      .where(eq(handovers.id, handoverId))
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "handover.completed",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "handover",
        resourceId: handoverId,
        action: "complete",
        summary: `Handover ${handover.reference} to ${handover.recipientName} completed — all ${readiness.totalCount} readiness criteria satisfied.`,
        payload: { readiness: readiness as unknown as Record<string, unknown> },
      },
      tx,
    );
    return updated[0];
  });
}

/* ── queries ── */

export async function listRunbooks(tenantId: string) {
  const db = getDb();
  return db
    .select()
    .from(runbooks)
    .where(eq(runbooks.tenantId, tenantId))
    .orderBy(desc(runbooks.createdAt));
}

export async function getRunbook(tenantId: string, runbookId: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(runbooks)
    .where(and(eq(runbooks.tenantId, tenantId), eq(runbooks.id, runbookId)))
    .limit(1);
  if (!rows[0]) return null;
  const rehearsalRows = await db
    .select()
    .from(rehearsals)
    .where(and(eq(rehearsals.tenantId, tenantId), eq(rehearsals.runbookId, runbookId)))
    .orderBy(desc(rehearsals.performedAt));
  return { runbook: rows[0], rehearsals: rehearsalRows, checklist: extractChecklist(rows[0].contentMd) };
}

export async function listHandovers(tenantId: string) {
  const db = getDb();
  return db
    .select()
    .from(handovers)
    .where(eq(handovers.tenantId, tenantId))
    .orderBy(desc(handovers.createdAt));
}
