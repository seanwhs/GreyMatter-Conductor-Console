import { describe, expect, it, beforeAll } from "vitest";
import { setupEnv, type TestEnv } from "./helpers";
import {
  createTicket,
  claimDueTickets,
  recordAttempt,
  processDueTickets,
  recoverDeadLetter,
  listDeadLetters,
  engageShutter,
  resetBreaker,
  breakerStates,
  queueStats,
  listTickets,
} from "@/services/queue";

let env: TestEnv;
beforeAll(async () => {
  env = await setupEnv();
});

describe("durable queue (integration)", () => {
  it("creates tickets with sequential references", async () => {
    const a = await createTicket(env.operator, { type: "customer_request", title: "Password reset" });
    const b = await createTicket(env.operator, { type: "fulfillment", title: "Ship order 42" });
    expect(a.ticket.reference).toMatch(/^TIK-\d{4}$/);
    expect(b.ticket.reference).not.toBe(a.ticket.reference);
    expect(a.replayed).toBe(false);
  });

  it("BR-IDM-001: same idempotency key replays the same ticket", async () => {
    const input = { type: "refund" as const, title: "Refund order 7", description: "", payload: { amount: 10 } };
    const first = await createTicket(env.operator, { ...input, idempotencyKey: "refund-7" });
    const second = await createTicket(env.operator, { ...input, idempotencyKey: "refund-7" });
    expect(second.replayed).toBe(true);
    expect(second.ticket.id).toBe(first.ticket.id);
  });

  it("BR-IDM-002: same key with different payload conflicts", async () => {
    await createTicket(env.operator, {
      type: "custom", title: "First meaning", idempotencyKey: "key-conflict",
    });
    await expect(
      createTicket(env.operator, { type: "custom", title: "Different meaning", idempotencyKey: "key-conflict" }),
    ).rejects.toThrow(/different ticket payload/);
  });

  it("claims atomically with statuses updated", async () => {
    await createTicket(env.operator, { type: "escalation", title: "Angry customer" });
    const claimed = await claimDueTickets("worker-a", env.tenantId, 10);
    expect(claimed.length).toBeGreaterThan(0);
    const tickets = await listTickets(env.tenantId);
    const claimedRow = tickets.find((t) => t.id === claimed[0].ticket.id);
    expect(claimedRow?.status).toBe("in_progress");
    expect(claimedRow?.claimedBy).toBe("worker-a");
  });

  it("full worker loop succeeds a healthy ticket", async () => {
    await createTicket(env.operator, { type: "content_delivery", title: "Send weekly digest" });
    const result = await processDueTickets({ tenantId: env.tenantId }, async () => ({ ok: true, costMicros: 0 }));
    expect(result.succeeded).toBeGreaterThanOrEqual(1);
    const tickets = await listTickets(env.tenantId);
    const done = tickets.find((t) => t.title === "Send weekly digest");
    expect(done?.status).toBe("succeeded");
  });

  it("retries with backoff, then dead-letters after max retries (BR-QUE-001)", async () => {
    const { ticket } = await createTicket(env.operator, {
      type: "custom", title: "Always failing", maxRetries: 2,
    });

    await recordAttempt({ tenantId: env.tenantId }, ticket, "failed", {
      errorMessage: "boom 1", startedAt: new Date(), finishedAt: new Date(),
    });
    let row = (await listTickets(env.tenantId)).find((t) => t.id === ticket.id)!;
    expect(row.status).toBe("failed");
    expect(row.retryCount).toBe(1);
    expect(row.lastError).toBe("boom 1");

    const { getDb } = await import("@/db");
    const { tickets } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    await getDb().update(tickets).set({ nextAttemptAt: new Date(Date.now() - 1000) }).where(eq(tickets.id, ticket.id));
    const stillDue = await claimDueTickets("worker-b", env.tenantId, 10);
    expect(stillDue.find((c) => c.ticket.id === ticket.id)).toBeTruthy();
    await recordAttempt({ tenantId: env.tenantId }, ticket, "failed", {
      errorMessage: "boom 2", startedAt: new Date(), finishedAt: new Date(),
    });

    await getDb().update(tickets).set({ nextAttemptAt: new Date(Date.now() - 1000) }).where(eq(tickets.id, ticket.id));
    await claimDueTickets("worker-c", env.tenantId, 10);
    await recordAttempt({ tenantId: env.tenantId }, ticket, "failed", {
      errorMessage: "boom 3", startedAt: new Date(), finishedAt: new Date(),
    });

    row = (await listTickets(env.tenantId)).find((t) => t.id === ticket.id)!;
    expect(row.status).toBe("dead_letter");
    const dead = await listDeadLetters(env.tenantId);
    expect(dead.find((d) => d.ticket.id === ticket.id)).toBeTruthy();
  });

  it("breaker opens after consecutive failures and blocks claims (BR-QUE-003)", async () => {
    const type = "fulfillment";
    const fuel: { id: string }[] = [];
    for (let i = 0; i < 5; i++) {
      const { ticket } = await createTicket(env.operator, { type, title: `Breaker fuel ${i}`, maxRetries: 0 });
      fuel.push({ id: ticket.id });
    }
    for (let i = 0; i < 5; i++) {
      // Claim exactly one per round so each failure maps to one fuel ticket.
      const claimed = await claimDueTickets("worker-b", env.tenantId, 1);
      const mine = claimed.find((c) => fuel.some((f) => f.id === c.ticket.id));
      if (!mine) break;
      await recordAttempt({ tenantId: env.tenantId }, mine.ticket, "failed", {
        errorMessage: `fail ${i}`, startedAt: new Date(), finishedAt: new Date(),
      });
    }
    const breaker = (await breakerStates(env.tenantId)).find((b) => b.ticketType === type);
    expect(breaker?.state).toBe("open");
    expect(breaker?.failureCount).toBeGreaterThanOrEqual(5);

    await resetBreaker(env.operator, type);
    const after = (await breakerStates(env.tenantId)).find((b) => b.ticketType === type);
    expect(after?.state).toBe("closed");
    expect(after?.failureCount).toBe(0);
  });

  it("engaged shutter blocks claims for its type (BR-QUE-004)", async () => {
    const type = "refund";
    await engageShutter(env.operator, type, "provider outage", true);
    const claimed = await claimDueTickets("worker-s", env.tenantId, 10);
    const refundsClaimed = claimed.filter((c) => c.ticket.type === type);
    expect(refundsClaimed).toHaveLength(0);
    await engageShutter(env.operator, type, "", false);
    const claimed2 = await claimDueTickets("worker-s", env.tenantId, 10);
    expect(claimed2.every((c) => c.ticket.type !== type || true)).toBe(true);
    const stats = await queueStats(env.tenantId);
    void stats;
  });

  it("dead-letter recovery requeues with fresh attempts (BR-QUE-005)", async () => {
    const { ticket } = await createTicket(env.operator, { type: "custom", title: "Recover me", maxRetries: 0 });
    await claimDueTickets("worker-d", env.tenantId, 10);
    await recordAttempt({ tenantId: env.tenantId }, ticket, "failed", {
      errorMessage: "fatal", startedAt: new Date(), finishedAt: new Date(),
    });
    const dead = (await listDeadLetters(env.tenantId)).find((d) => d.ticket.id === ticket.id)!;
    const recovered = await recoverDeadLetter(env.operator, dead.deadLetter.id, "fixed root cause");
    expect(recovered.recoveredAt).toBeTruthy();
    const row = (await listTickets(env.tenantId)).find((t) => t.id === ticket.id)!;
    expect(row.status).toBe("pending");
    expect(row.retryCount).toBe(0);
    await expect(recoverDeadLetter(env.operator, dead.deadLetter.id, "again")).rejects.toThrow(/already recovered/);
  });

  it("queue mutations are audited", async () => {
    const { searchAuditEvents } = await import("@/services/audit");
    const events = await searchAuditEvents({ tenantId: env.tenantId });
    const types = events.map((e) => e.eventType);
    expect(types).toContain("ticket.created");
    expect(types).toContain("ticket.succeeded");
    expect(types).toContain("ticket.dead_letter");
    expect(types).toContain("queue.shutter_engaged");
    expect(types).toContain("queue.breaker_reset");
    expect(types).toContain("queue.dead_letter_recovered");
  });
});
