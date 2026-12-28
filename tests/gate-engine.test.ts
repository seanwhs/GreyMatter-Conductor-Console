import { describe, expect, it } from "vitest";
import { evaluateGate, STANDARD_CHECK_TYPES, type GateEvidence } from "@/core/gate-engine";

const ALL_CHECKS = STANDARD_CHECK_TYPES.map((type) => ({ type }));

const GOOD_EVIDENCE: GateEvidence = {
  tests: { total: 87, passed: 87, failed: 0 },
  build: { succeeded: true },
  audit: { verified: true, events: 12 },
  spend: { costMicros: 1_000_000, ceilingMicros: 50_000_000 },
  reviewCapacity: { budgetUnits: 100, spentUnits: 10, warnThreshold: 80 },
  knowledge: { approvedDocuments: 3, staleDocuments: 0, expiredDocuments: 0, maxStaleAllowed: 0 },
};

describe("gate engine (BR-GAT-001)", () => {
  it("passes when all evidence is healthy", () => {
    const result = evaluateGate(ALL_CHECKS, GOOD_EVIDENCE);
    expect(result.verdict).toBe("pass");
    expect(result.overridable).toBe(false);
    expect(result.checks.every((c) => c.status === "pass")).toBe(true);
  });
  it("aggregates to warn when only warnings exist", () => {
    const evidence: GateEvidence = {
      ...GOOD_EVIDENCE,
      reviewCapacity: { budgetUnits: 100, spentUnits: 85, warnThreshold: 80 },
    };
    const result = evaluateGate(ALL_CHECKS, evidence);
    expect(result.verdict).toBe("warn");
    expect(result.overridable).toBe(true);
  });
  it("aggregates to fail when any check fails", () => {
    const evidence: GateEvidence = { ...GOOD_EVIDENCE, build: { succeeded: false } };
    const result = evaluateGate(ALL_CHECKS, evidence);
    expect(result.verdict).toBe("fail");
    expect(result.overridable).toBe(false);
  });
  it("fail beats warn regardless of order", () => {
    const evidence: GateEvidence = {
      ...GOOD_EVIDENCE,
      spend: { costMicros: 60_000_000, ceilingMicros: 50_000_000 },
      reviewCapacity: { budgetUnits: 100, spentUnits: 90, warnThreshold: 80 },
    };
    expect(evaluateGate(ALL_CHECKS, evidence).verdict).toBe("fail");
  });
  it("missing evidence yields skipped checks and a pass verdict", () => {
    const result = evaluateGate(ALL_CHECKS, {});
    expect(result.verdict).toBe("pass");
    expect(result.checks.every((c) => c.status === "skipped")).toBe(true);
  });
  it("tests_pass: warns when partial pass ratio hits warn threshold", () => {
    const result = evaluateGate(
      [{ type: "tests_pass", warnThreshold: 0.9 }],
      { tests: { total: 100, passed: 95, failed: 0 } },
    );
    expect(result.checks[0].status).toBe("warn");
  });
  it("tests_pass: fails when any test failed", () => {
    const result = evaluateGate([{ type: "tests_pass" }], { tests: { total: 10, passed: 9, failed: 1 } });
    expect(result.checks[0].status).toBe("fail");
  });
  it("audit_chain_intact fails when verification failed", () => {
    const result = evaluateGate([{ type: "audit_chain_intact" }], {
      audit: { verified: false, events: 3, brokenAtSeq: 2 },
    });
    expect(result.checks[0].status).toBe("fail");
    expect(result.checks[0].message).toContain("seq 2");
  });
  it("budget_within_ceiling warns inside the warning band", () => {
    const result = evaluateGate([{ type: "budget_within_ceiling", warnThreshold: 0.8 }], {
      spend: { costMicros: 45_000_000, ceilingMicros: 50_000_000 },
    });
    expect(result.checks[0].status).toBe("warn");
  });
  it("budget_within_ceiling fails past the ceiling", () => {
    const result = evaluateGate([{ type: "budget_within_ceiling" }], {
      spend: { costMicros: 51_000_000, ceilingMicros: 50_000_000 },
    });
    expect(result.checks[0].status).toBe("fail");
  });
  it("knowledge_current warns on stale docs, fails past maxStaleAllowed", () => {
    const warn = evaluateGate([{ type: "knowledge_current" }], {
      knowledge: { approvedDocuments: 5, staleDocuments: 1, expiredDocuments: 0, maxStaleAllowed: 1 },
    });
    expect(warn.checks[0].status).toBe("warn");
    const fail = evaluateGate([{ type: "knowledge_current" }], {
      knowledge: { approvedDocuments: 5, staleDocuments: 2, expiredDocuments: 0, maxStaleAllowed: 1 },
    });
    expect(fail.checks[0].status).toBe("fail");
  });
  it("unknown check types fail closed", () => {
    const result = evaluateGate([{ type: "some_future_check" as never }], GOOD_EVIDENCE);
    expect(result.checks[0].status).toBe("fail");
    expect(result.verdict).toBe("fail");
  });
  it("evaluation is deterministic (same input, same output)", () => {
    const a = evaluateGate(ALL_CHECKS, GOOD_EVIDENCE);
    const b = evaluateGate(ALL_CHECKS, GOOD_EVIDENCE);
    expect(a).toEqual(b);
  });
});
