/**
 * Governed memory service (BR-MEM-001..004) — "Cage the Memory".
 *
 * Documents are registered → versioned (content hashed + chunked) → reviewed
 * → approved. Only approved versions' chunks are eligible evidence for
 * answers. Answers are composed via the pure memory engine; unsupported
 * questions are refused, never improvised.
 */
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import {
  answers,
  documentChunks,
  documentVersions,
  documents,
} from "@/db/schema";
import {
  buildChunks,
  composeAnswer,
  decideSupport,
  type AnswerDecision,
} from "@/core/memory-engine";
import { canonicalHash } from "@/core/canonical";
import { requireApprovalRole, requireRole, type Actor } from "@/lib/auth";
import { appendAuditEvent } from "./audit";
import { chargeReviewUnits } from "./capacity";
import { nextSeqReference } from "./sentences";

export async function registerDocument(
  actor: Actor,
  input: { title: string; sourceType?: "manual" | "file" | "url" | "provider"; sourceUri?: string },
) {
  requireRole(actor, "operator");
  const db = getDb();
  return db.transaction(async (tx) => {
    const reference = await nextSeqReference(actor.tenantId, "DOC", "documents", tx);
    const rows = await tx
      .insert(documents)
      .values({
        tenantId: actor.tenantId,
        reference,
        title: input.title,
        sourceType: input.sourceType ?? "manual",
        sourceUri: input.sourceUri ?? "",
        status: "registered",
        createdByMemberId: actor.memberId,
      })
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "document.registered",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "document",
        resourceId: rows[0].id,
        action: "register",
        summary: `Document ${reference} (${input.title}) registered.`,
        payload: { reference, title: input.title },
      },
      tx,
    );
    return rows[0];
  });
}

export interface AddVersionResult {
  version: typeof documentVersions.$inferSelect;
  chunkCount: number;
}

/** Add content as a new version: hash it, chunk it, stamp citation ids (BR-MEM-001). */
export async function addDocumentVersion(
  actor: Actor,
  documentId: string,
  content: string,
  opts?: { changeNote?: string },
): Promise<AddVersionResult> {
  requireRole(actor, "operator");
  if (!content.trim()) throw new Error("Document content cannot be empty.");
  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const docRows = await tx
      .select()
      .from(documents)
      .where(and(eq(documents.tenantId, actor.tenantId), eq(documents.id, documentId)))
      .limit(1)
      .for("update");
    const doc = docRows[0];
    if (!doc) throw new Error("Document not found in this tenant.");
    if (doc.status === "archived") throw new Error("Archived documents are immutable.");

    const nextVersion = doc.currentVersion + 1;
    const chunks = await buildChunks(doc.reference, nextVersion, content);
    const contentHash = await canonicalHash({ reference: doc.reference, version: nextVersion, content });

    const versionRows = await tx
      .insert(documentVersions)
      .values({
        tenantId: actor.tenantId,
        documentId,
        version: nextVersion,
        contentHash,
        content,
        chunkCount: chunks.length,
        createdByMemberId: actor.memberId,
      })
      .returning();

    if (chunks.length > 0) {
      await tx.insert(documentChunks).values(
        chunks.map((c) => ({
          tenantId: actor.tenantId,
          documentVersionId: versionRows[0].id,
          documentId,
          chunkIndex: c.index,
          citationId: c.citationId,
          content: c.content,
          contentHash: c.contentHash,
        })),
      );
    }

    await tx
      .update(documents)
      .set({ currentVersion: nextVersion, status: "under_review", updatedAt: new Date() })
      .where(eq(documents.id, documentId));

    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "document.version_added",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "document",
        resourceId: documentId,
        action: "add_version",
        summary: `Document ${doc.reference} v${nextVersion} added (${chunks.length} chunks, hash ${contentHash.slice(0, 12)}…).`,
        payload: { version: nextVersion, contentHash, chunkCount: chunks.length },
      },
      tx,
    );
    return { version: versionRows[0], chunkCount: chunks.length };
  });

  // Version review consumes human capacity (BR-CAP-002).
  await chargeReviewUnits(actor, "document_review", "document", documentId).catch(() => undefined);
  return result;
}

export async function decideDocument(
  actor: Actor,
  documentId: string,
  decision: "approved" | "rejected",
  rationale: string,
) {
  requireApprovalRole(actor);
  const db = getDb();
  return db.transaction(async (tx) => {
    const docRows = await tx
      .select()
      .from(documents)
      .where(and(eq(documents.tenantId, actor.tenantId), eq(documents.id, documentId)))
      .limit(1)
      .for("update");
    const doc = docRows[0];
    if (!doc) throw new Error("Document not found in this tenant.");
    if (doc.currentVersion === 0) {
      throw new Error("A document cannot be decided before it has content.");
    }
    if (decision === "approved" && doc.status !== "approved") {
      // Approving binds the CURRENT version's chunks as citable evidence.
      const rows = await tx
        .update(documents)
        .set({
          status: "approved",
          approvedAt: new Date(),
          approvedByMemberId: actor.memberId,
          updatedAt: new Date(),
        })
        .where(eq(documents.id, documentId))
        .returning();
      await appendAuditEvent(
        {
          tenantId: actor.tenantId,
          eventType: "document.approved",
          actorType: "human",
          actorId: actor.memberId,
          resourceType: "document",
          resourceId: documentId,
          action: "approve",
          summary: `Document ${doc.reference} v${doc.currentVersion} approved — chunks are now citable evidence.`,
          payload: { version: doc.currentVersion, rationale },
        },
        tx,
      );
      return rows[0];
    }
    if (decision === "rejected") {
      const rows = await tx
        .update(documents)
        .set({ status: "rejected", updatedAt: new Date() })
        .where(eq(documents.id, documentId))
        .returning();
      await appendAuditEvent(
        {
          tenantId: actor.tenantId,
          eventType: "document.rejected",
          actorType: "human",
          actorId: actor.memberId,
          resourceType: "document",
          resourceId: documentId,
          action: "reject",
          summary: `Document ${doc.reference} rejected: ${rationale}`,
          payload: { rationale },
        },
        tx,
      );
      return rows[0];
    }
    return doc;
  });
}

export async function archiveDocument(actor: Actor, documentId: string) {
  requireRole(actor, "operator");
  const db = getDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .update(documents)
      .set({ status: "archived", archivedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(documents.tenantId, actor.tenantId), eq(documents.id, documentId)))
      .returning();
    if (!rows[0]) throw new Error("Document not found in this tenant.");
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "document.archived",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "document",
        resourceId: documentId,
        action: "archive",
        summary: `Document ${rows[0].reference} archived — removed from citable evidence.`,
        payload: {},
      },
      tx,
    );
    return rows[0];
  });
}

/** Answer a question strictly from APPROVED documents' chunks (BR-MEM-003/004). */
export async function answerQuestion(
  actor: Actor | { tenantId: string },
  question: string,
): Promise<{ decision: AnswerDecision; answerId: string }> {
  if (!question.trim()) throw new Error("A question is required.");
  const db = getDb();

  const approvedDocs = await db
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.tenantId, actor.tenantId), eq(documents.status, "approved")));

  let chunks: { citationId: string; content: string }[] = [];
  if (approvedDocs.length > 0) {
    const versionRows = await db
      .select({
        id: documentVersions.id,
        documentId: documentVersions.documentId,
        version: documentVersions.version,
      })
      .from(documentVersions)
      .where(
        and(
          eq(documentVersions.tenantId, actor.tenantId),
          inArray(
            documentVersions.documentId,
            approvedDocs.map((d) => d.id),
          ),
        ),
      );
    const latestByDoc = new Map<string, string>();
    for (const v of versionRows) {
      latestByDoc.set(v.documentId, v.id);
    }
    const versionIds = Array.from(latestByDoc.values());
    if (versionIds.length > 0) {
      const chunkRows = await db
        .select({ citationId: documentChunks.citationId, content: documentChunks.content })
        .from(documentChunks)
        .where(
          and(
            eq(documentChunks.tenantId, actor.tenantId),
            inArray(documentChunks.documentVersionId, versionIds),
          ),
        );
      chunks = chunkRows;
    }
  }

  const match = decideSupport(question, chunks);
  const decision = composeAnswer(question, match);

  const inserted = await db.transaction(async (tx) => {
    const rows = await tx
      .insert(answers)
      .values({
        tenantId: actor.tenantId,
        question,
        answerText: decision.answerText,
        status: decision.status,
        citations: decision.citations,
        producedBy: "engine",
      })
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "memory.answer_recorded",
        actorType: "system",
        actorId: "greymatter",
        resourceType: "answer",
        resourceId: rows[0].id,
        action: decision.status === "supported" ? "answer" : "refuse",
        summary:
          decision.status === "supported"
            ? `Supported answer produced with ${decision.citations.length} citation(s).`
            : "Unsupported question refused — no approved evidence.",
        payload: { citations: decision.citations, status: decision.status },
      },
      tx,
    );
    return rows[0];
  });
  return { decision, answerId: inserted.id };
}

/* ── queries ── */

export async function listDocuments(tenantId: string) {
  const db = getDb();
  return db
    .select()
    .from(documents)
    .where(eq(documents.tenantId, tenantId))
    .orderBy(desc(documents.createdAt));
}

export async function getDocument(tenantId: string, documentId: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(documents)
    .where(and(eq(documents.tenantId, tenantId), eq(documents.id, documentId)))
    .limit(1);
  if (!rows[0]) return null;
  const versions = await db
    .select()
    .from(documentVersions)
    .where(and(eq(documentVersions.tenantId, tenantId), eq(documentVersions.documentId, documentId)))
    .orderBy(asc(documentVersions.version));
  const chunks = await db
    .select()
    .from(documentChunks)
    .where(and(eq(documentChunks.tenantId, tenantId), eq(documentChunks.documentId, documentId)))
    .orderBy(asc(documentChunks.chunkIndex));
  return { document: rows[0], versions, chunks };
}

export async function listAnswers(tenantId: string, limit = 50) {
  const db = getDb();
  return db
    .select()
    .from(answers)
    .where(eq(answers.tenantId, tenantId))
    .orderBy(desc(answers.createdAt))
    .limit(limit);
}
