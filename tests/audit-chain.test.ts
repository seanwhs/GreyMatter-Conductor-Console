import { describe, expect, it } from "vitest";
import {
  computeEntryHash,
  verifyAuditChain,
  GENESIS_PREV_HASH,
  type StoredAuditChainEvent,
} from "@/core/audit-chain";

const TENANT = "00000000-0000-4000-8000-000000000001";

function mkEvent(seq: number, prevHash: string, entryHash: string, overrides?: Partial<StoredAuditChainEvent>): StoredAuditChainEvent {
  return {
    seq,
    tenantId: TENANT,
    eventType: "test.event",
    actorType: "human",
    actorId: "actor-1",
    resourceType: "resource",
    resourceId: `res-${seq}`,
    action: "do",
    payload: { seq },
    prevHash,
    entryHash,
    createdAt: new Date(Date.UTC(2026, 0, 1, 12, 0, seq)).toISOString(),
    ...overrides,
  };
}

describe("audit chain (BR-AUD-001)", () => {
  it("computes entry hash deterministically", async () => {
    const event = mkEvent(1, GENESIS_PREV_HASH, "placeholder");
    const h1 = await computeEntryHash(event);
    const h2 = await computeEntryHash(event);
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
  });
  it("different payload produces different hash", async () => {
    const a = await computeEntryHash(mkEvent(1, GENESIS_PREV_HASH, "x"));
    const b = await computeEntryHash(mkEvent(2, GENESIS_PREV_HASH, "x"));
    expect(a).not.toBe(b);
  });
  it("verifies an empty chain as valid", async () => {
    const result = await verifyAuditChain([]);
    expect(result.valid).toBe(true);
    expect(result.events).toBe(0);
  });
  it("verifies a well-formed chain", async () => {
    const events: StoredAuditChainEvent[] = [];
    let prev = GENESIS_PREV_HASH;
    for (let seq = 1; seq <= 5; seq++) {
      const base = mkEvent(seq, prev, "placeholder");
      const entryHash = await computeEntryHash(base);
      events.push({ ...base, entryHash });
      prev = entryHash;
    }
    const result = await verifyAuditChain(events);
    expect(result.valid).toBe(true);
    expect(result.events).toBe(5);
  });
  it("detects a tampered payload (entry hash mismatch)", async () => {
    const base = mkEvent(1, GENESIS_PREV_HASH, "placeholder");
    const entryHash = await computeEntryHash(base);
    const tampered = { ...base, entryHash, payload: { seq: 999 } };
    const result = await verifyAuditChain([tampered]);
    expect(result.valid).toBe(false);
    expect(result.brokenAtSeq).toBe(1);
    expect(result.reason).toContain("entry-hash mismatch");
  });
  it("detects a broken linkage (prevHash mismatch)", async () => {
    const base = mkEvent(1, GENESIS_PREV_HASH, "placeholder");
    const entryHash = await computeEntryHash(base);
    const good = { ...base, entryHash };
    const bad = mkEvent(2, "f".repeat(64), "placeholder");
    const badHash = await computeEntryHash(bad);
    const result = await verifyAuditChain([good, { ...bad, entryHash: badHash }]);
    expect(result.valid).toBe(false);
    expect(result.brokenAtSeq).toBe(2);
    expect(result.reason).toContain("previous-hash mismatch");
  });
  it("genesis constant is 64 hex zeros", () => {
    expect(GENESIS_PREV_HASH).toBe("0".repeat(64));
  });
});
