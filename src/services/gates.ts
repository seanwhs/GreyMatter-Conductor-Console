/**
 * Gate service (BR-GAT-001..003) — "Conduct the Vibe".
 *
 * Runs gather typed evidence from the live system (tests, build, audit chain,
 * spend, capacity, knowledge staleness), evaluate deterministically through
 * the pure gate engine, persist checks + verdict, and audit the run.
 * Warn verdicts may be overridden by an operator+ with rationale (audited);
 * fail verdicts may never be overridden.
 */
import { and, desc, eq } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { gates, gateChecks, gateRuns, type GateCheckDefinition } from "@/db/schema";
import {
  evaluateGate,
  type GateEvidence,
  type GateEvaluation,
} from "@/core/gate-engine";
import { requireRole, type Actor } from "@/lib/auth";
import { appendAuditEvent, verifyTenantAuditChain } from "./audit";
import { capacitySnapshot, chargeReviewUnits, spendSummary } from "./capacity";
import { getSettings } from "./settings";
import { nextSeqReference } from "./sentences";

export async function createGate(
  actor: Actor,
  input: {
    name: string;
    description?: string;
    checks: GateCheckDefinition[];
  },
) {
  requireRole(actor, "operator");
  if (!input.checks.length) throw new Error("A gate must define at least one check.");
  const known = new Set([
    "tests_pass",
    "build_succeeds",
    "audit_chain_intact",
    "budget_within_ceiling",
    "review_capacity_available",
    "knowledge_current",
  ]);
  for (const c of input.checks) {
    if (!known.has(c.type)) throw new Error(`Unknown check type: ${c.type}`);
  }
  const db = getDb();
  return db.transaction(async (tx) => {
    const reference = await nextSeqReference(actor.tenantId, "GAT", "gates", tx);
    const rows = await tx
      .insert(gates)
      .values({
        tenantId: actor.tenantId,
        reference,
        name: input.name,
        description: input.description ?? "",
        checks: input.checks,
        createdByMemberId: actor.memberId,
      })
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "gate.created",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "gate",
        resourceId: rows[0].id,
        action: "create",
        summary: `Gate ${reference} (${input.name}) defined with ${input.checks.length} checks.`,
        payload: { checks: input.checks as unknown as Record<string, unknown> },
      },
      tx,
    );
    return rows[0];
  });
}

/** Collect live evidence from the running system for a gate evaluation. */
export async function collectEvidence(tenantId: string): Promise<GateEvidence> {
  const settings = await getSettings(tenantId);
  const audit = await verifyTenantAuditChain(tenantId);
  const capacity = await capacitySnapshot(tenantId);
  const spend = await spendSummary(tenantId);
  const knowledge = await knowledgeStaleness(tenantId);
  return {
    audit: { verified: audit.valid, events: audit.events, brokenAtSeq: audit.brokenAtSeq },
    reviewCapacity: {
      budgetUnits: capacity.budgetUnits,
      spentUnits: capacity.spentUnits,
      warnThreshold: capacity.warnThreshold,
    },
    spend: {
      costMicros: spend.dayMicros,
      ceilingMicros: settings.spendDailyCeilingMicros,
    },
    knowledge,
    // Tests/build evidence must be supplied by the caller (CI or the operator
    // entering the run report) — the server cannot fabricate it.
  };
}

async function knowledgeStaleness(tenantId: string) {
  const db = getDb();
  const { documents } = await import("@/db/schema");
  const rows = await db
    .select()
    .from(documents)
    .where(and(eq(documents.tenantId, tenantId), eq(documents.status, "approved")));
  const now = Date.now();
  const THIRTY_DAYS = 30 * 24 * 3600 * 1000;
  const stale = rows.filter(
    (d) => !d.approvedAt || now - new Date(d.approvedAt).getTime() > THIRTY_DAYS,
  ).length;
  return {
    approvedDocuments: rows.length,
    staleDocuments: stale,
    expiredDocuments: 0,
    maxStaleAllowed: 0,
  };
}

export interface RunGateResult {
  run: typeof gateRuns.$inferSelect;
  evaluation: GateEvaluation;
}

/** Create + evaluate a gate run (BR-GAT-001). */
export async function runGate(
  actor: Actor,
  gateId: string,
  opts?: {
    trigger?: string;
    externalEvidence?: Partial<GateEvidence>;
  },
): Promise<RunGateResult> {
  requireRole(actor, "operator");
  const db = getDb();
  const gateRows = await db
    .select()
    .from(gates)
    .where(and(eq(gates.tenantId, actor.tenantId), eq(gates.id, gateId)))
    .limit(1);
  const gate = gateRows[0];
  if (!gate) throw new Error("Gate not found in this tenant.");

  const live = await collectEvidence(actor.tenantId);
  const evidence: GateEvidence = { ...live, ...opts?.externalEvidence };

  const evaluation = evaluateGate(gate.checks, evidence);
  const status =
    evaluation.verdict === "pass"
      ? "passed"
      : evaluation.verdict === "warn"
        ? "warned"
        : "failed";

  const run = await db.transaction(async (tx) => {
    const reference = await nextSeqReference(actor.tenantId, "RUN", "gate_runs", tx);
    const runRows = await tx
      .insert(gateRuns)
      .values({
        tenantId: actor.tenantId,
        gateId,
        reference,
        trigger: opts?.trigger ?? "manual",
        status,
        verdict: evaluation.verdict,
        evidence: evidence as unknown as Record<string, unknown>,
        summary: evaluation.summary,
        createdByMemberId: actor.memberId,
      })
      .returning();
    await tx.insert(gateChecks).values(
      evaluation.checks.map((c) => ({
        tenantId: actor.tenantId,
        gateRunId: runRows[0].id,
        checkType: c.checkType,
        status: c.status,
        observed: c.observed,
        message: c.message,
      })),
    );
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "gate.run_evaluated",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "gate_run",
        resourceId: runRows[0].id,
        action: "evaluate",
        summary: `Gate ${gate.reference} run ${reference}: ${evaluation.verdict.toUpperCase()} — ${evaluation.summary}`,
        payload: {
          verdict: evaluation.verdict,
          evidence: evidence as unknown as Record<string, unknown>,
        },
      },
      tx,
    );
    return runRows[0];
  });

  return { run, evaluation };
}

/** Override a warn verdict (BR-GAT-002). Operator+ role; audited; charges units. */
export async function overrideRun(
  actor: Actor,
  runId: string,
  rationale: string,
) {
  requireRole(actor, "operator");
  if (!rationale.trim()) throw new Error("An override requires a written rationale.");
  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(gateRuns)
      .where(and(eq(gateRuns.tenantId, actor.tenantId), eq(gateRuns.id, runId)))
      .limit(1)
      .for("update");
    const run = rows[0];
    if (!run) throw new Error("Gate run not found in this tenant.");
    if (run.verdict !== "warn") {
      throw new Error(
        run.verdict === "fail"
          ? "A failed gate run can never be overridden."
          : "Only warn verdicts can be overridden.",
      );
    }
    const updated = await tx
      .update(gateRuns)
      .set({
        status: "overridden",
        overrideMemberId: actor.memberId,
        overrideRationale: rationale,
        overriddenAt: new Date(),
      })
      .where(eq(gateRuns.id, runId))
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "gate.run_overridden",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "gate_run",
        resourceId: runId,
        action: "override",
        summary: `Gate run ${run.reference} overridden: ${rationale}`,
        payload: { priorVerdict: run.verdict, rationale },
      },
      tx,
    );
    return updated[0];
  });
  await chargeReviewUnits(actor, "gate_override", "gate_run", runId).catch(() => undefined);
  return result;
}

export async function listGates(tenantId: string) {
  const db = getDb();
  return db
    .select()
    .from(gates)
    .where(eq(gates.tenantId, tenantId))
    .orderBy(desc(gates.createdAt));
}

export async function listGateRuns(tenantId: string, gateId?: string) {
  const db = getDb();
  const where = gateId
    ? and(eq(gateRuns.tenantId, tenantId), eq(gateRuns.gateId, gateId))
    : eq(gateRuns.tenantId, tenantId);
  return db.select().from(gateRuns).where(where).orderBy(desc(gateRuns.createdAt));
}

export async function getGateRun(tenantId: string, runId: string) {
  const db = getDb();
  const runRows = await db
    .select()
    .from(gateRuns)
    .where(and(eq(gateRuns.tenantId, tenantId), eq(gateRuns.id, runId)))
    .limit(1);
  if (!runRows[0]) return null;
  const checks = await db
    .select()
    .from(gateChecks)
    .where(eq(gateChecks.gateRunId, runId));
  return { run: runRows[0], checks };
}

export type { Tx };
