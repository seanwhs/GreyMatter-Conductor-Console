/**
 * Capacity & spend service (BR-CAP-001..004) — "Release the Boy".
 *
 * Review units are recorded in an append-only ledger per activity and summed
 * per day; spend is recorded as micro cost entries with provider attribution.
 * Governance actions that cost units call `chargeReviewUnits` which enforces
 * the daily budget BEFORE the work is accepted.
 */
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { getDb, type DbOrTx } from "@/db";
import { costEntries, reviewCapacity, reviewLedger } from "@/db/schema";
import {
  capacityStatus,
  canAffordUnits,
  formatMicros,
  spendStatus,
} from "@/core/capacity-engine";
import { appendAuditEvent } from "./audit";
import { getSettings } from "./settings";
import type { Actor } from "@/lib/auth";

export class CapacityExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CapacityExceededError";
  }
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface CapacitySnapshot {
  day: string;
  budgetUnits: number;
  spentUnits: number;
  warnThreshold: number;
  status: ReturnType<typeof capacityStatus>;
}

/** Sum the day's ledger; materialize the review_capacity row on demand. */
export async function capacitySnapshot(
  tenantId: string,
  day = today(),
  exec?: DbOrTx,
): Promise<CapacitySnapshot> {
  const db = exec ?? getDb();
  const settings = await getSettings(tenantId);

  const sums = await db
    .select({ spent: sql<number>`coalesce(sum(${reviewLedger.units}), 0)::int` })
    .from(reviewLedger)
    .where(and(eq(reviewLedger.tenantId, tenantId), eq(reviewLedger.day, day)));
  const spentUnits = sums[0]?.spent ?? 0;

  const existing = await db
    .select()
    .from(reviewCapacity)
    .where(and(eq(reviewCapacity.tenantId, tenantId), eq(reviewCapacity.day, day)))
    .limit(1);

  if (!existing[0]) {
    await db
      .insert(reviewCapacity)
      .values({
        tenantId,
        day,
        budgetUnits: settings.capacityBudgetUnits,
        warnThreshold: settings.capacityWarnThreshold,
      })
      .onConflictDoNothing();
  }

  return {
    day,
    budgetUnits: settings.capacityBudgetUnits,
    spentUnits,
    warnThreshold: settings.capacityWarnThreshold,
    status: capacityStatus(settings.capacityBudgetUnits, spentUnits, settings.capacityWarnThreshold),
  };
}

/** Charge units for a governance activity, enforcing the daily budget (BR-CAP-002). */
export async function chargeReviewUnits(
  actor: Actor,
  activityType: string,
  referenceType: string,
  referenceId: string,
  tx?: DbOrTx,
  opts?: { note?: string; bypass?: boolean },
): Promise<{ charged: number; snapshot: CapacitySnapshot }> {
  const db = tx ?? getDb();
  const settings = await getSettings(actor.tenantId, tx);
  const units = settings.reviewUnits[activityType] ?? 0;
  const day = today();

  const snapshot = await capacitySnapshot(actor.tenantId, day, tx);
  const affordability = canAffordUnits(snapshot.budgetUnits, snapshot.spentUnits, units);
  if (!affordability.allowed && !opts?.bypass) {
    throw new CapacityExceededError(affordability.reason);
  }

  await db.insert(reviewLedger).values({
    tenantId: actor.tenantId,
    day,
    activityType,
    units,
    referenceType,
    referenceId,
    note: opts?.note ?? "",
  });

  const after = await capacitySnapshot(actor.tenantId, day, tx);
  return { charged: units, snapshot: after };
}

export interface CostEntryInput {
  provider: string;
  model?: string;
  operation?: string;
  inputUnits?: number;
  outputUnits?: number;
  costMicros: number;
  currency?: string;
  ticketId?: string | null;
  note?: string;
  occurredAt?: Date;
}

/** Record an AI-spend cost entry with provider attribution (BR-CAP-004). */
export async function recordCostEntry(
  actor: { tenantId: string; memberId?: string; actorType?: "human" | "agent" | "system" },
  input: CostEntryInput,
) {
  const db = getDb();
  if (!Number.isInteger(input.costMicros) || input.costMicros < 0) {
    throw new Error("costMicros must be a non-negative integer (fixed-precision micros).");
  }
  const entry = await db.transaction(async (tx) => {
    const rows = await tx
      .insert(costEntries)
      .values({
        tenantId: actor.tenantId,
        occurredAt: input.occurredAt ?? new Date(),
        provider: input.provider,
        model: input.model ?? "",
        operation: input.operation ?? "inference",
        inputUnits: input.inputUnits ?? 0,
        outputUnits: input.outputUnits ?? 0,
        costMicros: input.costMicros,
        currency: input.currency ?? "USD",
        ticketId: input.ticketId ?? null,
        note: input.note ?? "",
      })
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "cost.recorded",
        actorType: actor.actorType ?? "human",
        actorId: actor.memberId ?? "greymatter",
        resourceType: "cost_entry",
        resourceId: rows[0].id,
        action: "record",
        summary: `Cost ${formatMicros(input.costMicros, input.currency ?? "USD")} attributed to ${input.provider}.`,
        payload: input as unknown as Record<string, unknown>,
      },
      tx,
    );
    return rows[0];
  });
  return entry;
}

export interface SpendSummary {
  dayMicros: number;
  dayCeilingMicros: number;
  dayStatus: ReturnType<typeof spendStatus>;
  monthMicros: number;
  byProvider: { provider: string; micros: number }[];
  byModel: { model: string; micros: number }[];
}

/** Aggregate spend for today and the calendar month, with attribution splits. */
export async function spendSummary(tenantId: string): Promise<SpendSummary> {
  const db = getDb();
  const settings = await getSettings(tenantId);
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  const dayRows = await db
    .select({ total: sql<number>`coalesce(sum(${costEntries.costMicros}), 0)::bigint` })
    .from(costEntries)
    .where(
      and(
        eq(costEntries.tenantId, tenantId),
        gte(costEntries.occurredAt, dayStart),
        lte(costEntries.occurredAt, now),
      ),
    );
  const monthRows = await db
    .select({ total: sql<number>`coalesce(sum(${costEntries.costMicros}), 0)::bigint` })
    .from(costEntries)
    .where(and(eq(costEntries.tenantId, tenantId), gte(costEntries.occurredAt, monthStart)));

  const byProviderRows = await db
    .select({
      provider: costEntries.provider,
      micros: sql<number>`sum(${costEntries.costMicros})::bigint`,
    })
    .from(costEntries)
    .where(eq(costEntries.tenantId, tenantId))
    .groupBy(costEntries.provider);

  const byModelRows = await db
    .select({
      model: costEntries.model,
      micros: sql<number>`sum(${costEntries.costMicros})::bigint`,
    })
    .from(costEntries)
    .where(eq(costEntries.tenantId, tenantId))
    .groupBy(costEntries.model);

  const dayMicros = Number(dayRows[0]?.total ?? 0);
  return {
    dayMicros,
    dayCeilingMicros: settings.spendDailyCeilingMicros,
    dayStatus: spendStatus(settings.spendDailyCeilingMicros, dayMicros, settings.spendWarnRatio),
    monthMicros: Number(monthRows[0]?.total ?? 0),
    byProvider: byProviderRows.map((r) => ({ provider: r.provider, micros: Number(r.micros) })),
    byModel: byModelRows.map((r) => ({ model: r.model, micros: Number(r.micros) })),
  };
}

/** Review ledger rows (most recent first). */
export async function reviewLedgerRecent(tenantId: string, limit = 50) {
  const db = getDb();
  return db
    .select()
    .from(reviewLedger)
    .where(eq(reviewLedger.tenantId, tenantId))
    .orderBy(sql`${reviewLedger.occurredAt} desc`)
    .limit(limit);
}
