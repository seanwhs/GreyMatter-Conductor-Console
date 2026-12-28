/**
 * Settings service — typed key/value configuration per tenant.
 */
import { and, eq } from "drizzle-orm";
import { getDb, type DbOrTx } from "@/db";
import { settings } from "@/db/schema";
import { appendAuditEvent } from "./audit";
import type { Actor } from "@/lib/auth";

export interface OperatingSettings {
  capacityBudgetUnits: number;
  capacityWarnThreshold: number;
  spendDailyCeilingMicros: number;
  spendWarnRatio: number;
  reviewUnits: Record<string, number>;
  handoverSettingsDocumented: boolean;
}

export const DEFAULT_SETTINGS: OperatingSettings = {
  capacityBudgetUnits: 100,
  capacityWarnThreshold: 80,
  spendDailyCeilingMicros: 50_000_000, // $50.00/day
  spendWarnRatio: 0.8,
  reviewUnits: {
    sentence_approval: 5,
    sentence_rejection: 2,
    document_review: 4,
    dead_letter_review: 8,
    gate_override: 3,
    handover_rehearsal: 10,
    reserved_action_authorization: 5,
  },
  handoverSettingsDocumented: false,
};

const SETTINGS_KEY = "operating";

export async function getSettings(tenantId: string, tx?: DbOrTx): Promise<OperatingSettings> {
  const db = tx ?? getDb();
  const rows = await db
    .select()
    .from(settings)
    .where(and(eq(settings.tenantId, tenantId), eq(settings.key, SETTINGS_KEY)))
    .limit(1);
  if (!rows[0]) return { ...DEFAULT_SETTINGS, reviewUnits: { ...DEFAULT_SETTINGS.reviewUnits } };
  const value = rows[0].value as Partial<OperatingSettings>;
  return {
    capacityBudgetUnits: value.capacityBudgetUnits ?? DEFAULT_SETTINGS.capacityBudgetUnits,
    capacityWarnThreshold: value.capacityWarnThreshold ?? DEFAULT_SETTINGS.capacityWarnThreshold,
    spendDailyCeilingMicros: value.spendDailyCeilingMicros ?? DEFAULT_SETTINGS.spendDailyCeilingMicros,
    spendWarnRatio: value.spendWarnRatio ?? DEFAULT_SETTINGS.spendWarnRatio,
    reviewUnits: { ...DEFAULT_SETTINGS.reviewUnits, ...(value.reviewUnits ?? {}) },
    handoverSettingsDocumented: value.handoverSettingsDocumented ?? false,
  };
}

export async function updateSettings(
  actor: Actor,
  patch: Partial<OperatingSettings>,
): Promise<OperatingSettings> {
  const db = getDb();
  const current = await getSettings(actor.tenantId);
  const next: OperatingSettings = {
    ...current,
    ...patch,
    reviewUnits: { ...current.reviewUnits, ...(patch.reviewUnits ?? {}) },
  };
  await db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: settings.id })
      .from(settings)
      .where(and(eq(settings.tenantId, actor.tenantId), eq(settings.key, SETTINGS_KEY)))
      .limit(1);
    if (existing[0]) {
      await tx
        .update(settings)
        .set({ value: next, updatedByMemberId: actor.memberId, updatedAt: new Date() })
        .where(eq(settings.id, existing[0].id));
    } else {
      await tx.insert(settings).values({
        tenantId: actor.tenantId,
        key: SETTINGS_KEY,
        value: next,
        updatedByMemberId: actor.memberId,
      });
    }
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "settings.updated",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "settings",
        resourceId: SETTINGS_KEY,
        action: "update",
        summary: "Operating settings updated.",
        payload: { patch: patch as unknown as Record<string, unknown> },
      },
      tx,
    );
  });
  return next;
}
