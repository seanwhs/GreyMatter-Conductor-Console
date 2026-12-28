/**
 * Overview service — dashboard aggregates for the landing page.
 */
import { getDb } from "@/db";
import { sql, eq, and } from "drizzle-orm";
import {
  agents,
  documents,
  gates,
  members,
  reservedActionRequests,
  runbooks,
  sentences,
  tickets,
} from "@/db/schema";
import { auditStats, searchAuditEvents } from "./audit";
import { capacitySnapshot, spendSummary } from "./capacity";
import { queueStats } from "./queue";

export async function overviewSnapshot(tenantId: string) {
  const db = getDb();
  const one = async (p: Promise<{ n: number }[]>) => (await p)[0]?.n ?? 0;

  const [
    sentencesApproved,
    sentencesPending,
    gatesActive,
    docsApproved,
    docsPending,
    runbooksPublished,
    openDead,
    pendingReserved,
    agentCount,
    memberCount,
  ] = await Promise.all([
    one(db.select({ n: sql<number>`count(*)::int` }).from(sentences).where(and(eq(sentences.tenantId, tenantId), eq(sentences.status, "approved")))),
    one(db.select({ n: sql<number>`count(*)::int` }).from(sentences).where(and(eq(sentences.tenantId, tenantId), eq(sentences.status, "pending_approval")))),
    one(db.select({ n: sql<number>`count(*)::int` }).from(gates).where(and(eq(gates.tenantId, tenantId), eq(gates.active, true)))),
    one(db.select({ n: sql<number>`count(*)::int` }).from(documents).where(and(eq(documents.tenantId, tenantId), eq(documents.status, "approved")))),
    one(db.select({ n: sql<number>`count(*)::int` }).from(documents).where(and(eq(documents.tenantId, tenantId), eq(documents.status, "under_review")))),
    one(db.select({ n: sql<number>`count(*)::int` }).from(runbooks).where(and(eq(runbooks.tenantId, tenantId), eq(runbooks.status, "published")))),
    one(db.select({ n: sql<number>`count(*)::int` }).from(tickets).where(and(eq(tickets.tenantId, tenantId), eq(tickets.status, "dead_letter")))),
    one(db.select({ n: sql<number>`count(*)::int` }).from(reservedActionRequests).where(and(eq(reservedActionRequests.tenantId, tenantId), eq(reservedActionRequests.status, "pending")))),
    one(db.select({ n: sql<number>`count(*)::int` }).from(agents).where(and(eq(agents.tenantId, tenantId), eq(agents.active, true)))),
    one(db.select({ n: sql<number>`count(*)::int` }).from(members).where(eq(members.tenantId, tenantId))),
  ]);

  const [capacity, spend, queue, audit] = await Promise.all([
    capacitySnapshot(tenantId),
    spendSummary(tenantId),
    queueStats(tenantId),
    auditStats(tenantId),
  ]);

  const recentEvents = await searchAuditEvents({ tenantId, limit: 8 });

  return {
    counts: {
      sentencesApproved,
      sentencesPending,
      gatesActive,
      docsApproved,
      docsPending,
      runbooksPublished,
      openDead,
      pendingReserved,
      agents: agentCount,
      members: memberCount,
    },
    capacity,
    spend,
    queue,
    audit,
    recentEvents,
  };
}
