import { describe, expect, it, beforeAll } from "vitest";
import { setupEnv, type TestEnv } from "./helpers";
import {
  appendAuditEvent,
  verifyTenantAuditChain,
  searchAuditEvents,
  auditStats,
} from "@/services/audit";
import { capacitySnapshot, chargeReviewUnits, recordCostEntry, spendSummary } from "@/services/capacity";
import { CapacityExceededError } from "@/services/capacity";
import { getSettings, updateSettings } from "@/services/settings";
import { formatMicros, toMicros } from "@/core/capacity-engine";

let env: TestEnv;
beforeAll(async () => {
  env = await setupEnv();
});

describe("audit chain service (integration)", () => {
  it("genesis event uses the zero prev hash and links subsequent events", async () => {
    await appendAuditEvent({
      tenantId: env.tenant2Id,
      eventType: "test.genesis",
      actorType: "system",
      actorId: "greymatter",
      resourceType: "test",
      resourceId: "r1",
      action: "create",
      summary: "First event",
      payload: { n: 1 },
    });
    const second = await appendAuditEvent({
      tenantId: env.tenant2Id,
      eventType: "test.second",
      actorType: "human",
      actorId: env.owner.memberId,
      resourceType: "test",
      resourceId: "r2",
      action: "update",
      payload: { n: 2 },
    });
    expect(second.seq).toBe(2);

    const chain = await searchAuditEvents({ tenantId: env.tenant2Id });
    expect(chain[0].prevHash).toBe("0".repeat(64));
    expect(chain[1].prevHash).toBe(chain[0].entryHash);

    const verification = await verifyTenantAuditChain(env.tenant2Id);
    expect(verification.valid).toBe(true);
    expect(verification.events).toBe(2);
  });

  it("concurrent appends never fork the chain", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        appendAuditEvent({
          tenantId: env.tenant2Id,
          eventType: "test.concurrent",
          actorType: "system",
          actorId: "greymatter",
          resourceType: "test",
          resourceId: `c${i}`,
          action: "append",
          payload: { i },
        }),
      ),
    );
    const seqs = results.map((r) => r.seq).sort((a, b) => a - b);
    expect(new Set(seqs).size).toBe(seqs.length);
    const verification = await verifyTenantAuditChain(env.tenant2Id);
    expect(verification.valid).toBe(true);
  });

  it("DB-level tampering is detected by verification", async () => {
    const { getDb } = await import("@/db");
    const { auditEvents } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    const target = (await searchAuditEvents({ tenantId: env.tenant2Id, eventType: "test.second" }))[0];
    await getDb()
      .update(auditEvents)
      .set({ payload: { n: 999 } }) // payload is covered by the entry hash
      .where(eq(auditEvents.id, target.id));
    const verification = await verifyTenantAuditChain(env.tenant2Id);
    expect(verification.valid).toBe(false);
    expect(verification.brokenAtSeq).toBe(target.seq);
  });

  it("auditStats counts actors by type", async () => {
    const stats = await auditStats(env.tenant2Id);
    expect(stats.total).toBeGreaterThan(5);
    expect(stats.human).toBeGreaterThan(0);
    expect(stats.system).toBeGreaterThan(0);
  });

  it("tenant chains are isolated", async () => {
    const a = await searchAuditEvents({ tenantId: env.tenantId, limit: 5 });
    const b = await searchAuditEvents({ tenantId: env.tenant2Id, limit: 5 });
    for (const event of a) expect(event.tenantId).toBe(env.tenantId);
    for (const event of b) expect(event.tenantId).toBe(env.tenant2Id);
  });
});

describe("capacity & spend service (integration)", () => {
  it("default settings provide budgets and unit costs", async () => {
    const settings = await getSettings(env.tenantId);
    expect(settings.capacityBudgetUnits).toBeGreaterThan(0);
    expect(settings.reviewUnits.sentence_approval).toBeGreaterThan(0);
    expect(settings.spendDailyCeilingMicros).toBe(50_000_000);
  });

  it("charging review units accumulates in the daily ledger (BR-CAP-001/002)", async () => {
    const before = await capacitySnapshot(env.tenantId);
    const charge = await chargeReviewUnits(env.operator, "sentence_approval", "sentence", "test-ref");
    expect(charge.charged).toBe(5);
    const after = await capacitySnapshot(env.tenantId);
    expect(after.spentUnits).toBe(before.spentUnits + 5);
  });

  it("budget enforcement blocks governance work past the ceiling (BR-CAP-002)", async () => {
    await updateSettings(env.operator, { capacityBudgetUnits: 6, capacityWarnThreshold: 5 });
    await expect(
      chargeReviewUnits(env.operator, "sentence_approval", "sentence", "over-budget"),
    ).rejects.toThrow(CapacityExceededError);
    await updateSettings(env.operator, { capacityBudgetUnits: 1000, capacityWarnThreshold: 800 });
  });

  it("cost entries are fixed-precision with provider attribution (BR-CAP-004)", async () => {
    await recordCostEntry(env.owner, {
      provider: "openai",
      model: "gpt-test",
      operation: "inference",
      costMicros: toMicros(1.25),
      currency: "USD",
    });
    await recordCostEntry(env.owner, {
      provider: "anthropic",
      model: "claude-test",
      costMicros: 2_000_000,
    });
    const summary = await spendSummary(env.tenantId);
    expect(summary.byProvider.find((p) => p.provider === "openai")?.micros).toBe(1_250_000);
    expect(summary.byProvider.find((p) => p.provider === "anthropic")?.micros).toBe(2_000_000);
    expect(summary.dayStatus.status).toBe("ok");
    expect(formatMicros(summary.dayMicros)).toMatch(/USD \d+\.\d{2}/);
  });

  it("rejects non-integer micros (never floats)", async () => {
    await expect(
      recordCostEntry(env.owner, { provider: "x", costMicros: 1.5 }),
    ).rejects.toThrow(/non-negative integer/);
  });

  it("settings updates are audited", async () => {
    const events = await searchAuditEvents({ tenantId: env.tenantId, eventType: "settings.updated" });
    expect(events.length).toBeGreaterThanOrEqual(2);
  });
});
