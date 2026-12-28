import { describe, expect, it } from "vitest";
import { computeHandoverReadiness, type HandoverEvidence } from "@/core/handover-readiness";

const recent = new Date().toISOString();
const old = new Date(Date.now() - 40 * 24 * 3600 * 1000).toISOString();

const FULL_EVIDENCE: HandoverEvidence = {
  runbooks: [
    { reference: "RB-0001", title: "Recovery", status: "published", lastRehearsedAt: recent },
  ],
  rehearsalCountRecent: 1,
  sentenceCountApproved: 3,
  deadLetterCountOpen: 0,
  settingsDocumented: true,
  auditChainVerified: true,
};

describe("handover readiness (BR-HND-001)", () => {
  it("is ready when all seven criteria are satisfied", () => {
    const readiness = computeHandoverReadiness(FULL_EVIDENCE);
    expect(readiness.totalCount).toBe(7);
    expect(readiness.ready).toBe(true);
    expect(readiness.satisfiedCount).toBe(7);
  });
  it("fails without a published runbook", () => {
    const readiness = computeHandoverReadiness({
      ...FULL_EVIDENCE,
      runbooks: [{ reference: "RB-0001", title: "Draft", status: "draft", lastRehearsedAt: recent }],
    });
    expect(readiness.ready).toBe(false);
    const criterion = readiness.criteria.find((c) => c.key === "runbooks_published");
    expect(criterion?.satisfied).toBe(false);
  });
  it("fails when the last rehearsal is older than 30 days", () => {
    const readiness = computeHandoverReadiness({
      ...FULL_EVIDENCE,
      runbooks: [{ reference: "RB-0001", title: "Recovery", status: "published", lastRehearsedAt: old }],
    });
    expect(readiness.criteria.find((c) => c.key === "runbooks_rehearsed")?.satisfied).toBe(false);
    expect(readiness.ready).toBe(false);
  });
  it("fails with open dead letters", () => {
    const readiness = computeHandoverReadiness({ ...FULL_EVIDENCE, deadLetterCountOpen: 2 });
    expect(readiness.criteria.find((c) => c.key === "no_open_dead_letters")?.satisfied).toBe(false);
    expect(readiness.ready).toBe(false);
  });
  it("fails when the audit chain does not verify", () => {
    const readiness = computeHandoverReadiness({ ...FULL_EVIDENCE, auditChainVerified: false });
    expect(readiness.ready).toBe(false);
    expect(readiness.criteria.find((c) => c.key === "audit_chain_verified")?.satisfied).toBe(false);
  });
  it("reports unmet count so the founder knows what to fix", () => {
    const readiness = computeHandoverReadiness({
      ...FULL_EVIDENCE,
      settingsDocumented: false,
      sentenceCountApproved: 0,
    });
    expect(readiness.satisfiedCount).toBe(5);
    expect(readiness.totalCount - readiness.satisfiedCount).toBe(2);
    expect(readiness.criteria.find((c) => !c.satisfied)?.detail).toBeTruthy();
  });
});
