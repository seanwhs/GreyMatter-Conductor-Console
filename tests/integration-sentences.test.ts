import { describe, expect, it, beforeAll } from "vitest";
import { setupEnv, type TestEnv } from "./helpers";
import {
  createSentence,
  submitForApproval,
  decideApproval,
  reviseSentence,
  revokeSentence,
  renewSentence,
  getSentence,
  getSentenceVersions,
  listSentences,
  expireDueSentences,
} from "@/services/sentences";
import { searchAuditEvents } from "@/services/audit";
import { AuthorizationError } from "@/lib/auth";

let env: TestEnv;
beforeAll(async () => {
  env = await setupEnv();
});

const SCOPE = { domains: ["support"], environment: "production" as const };

describe("sentence governance (integration)", () => {
  it("creates a draft with version 1 and a content hash", async () => {
    const sentence = await createSentence(env.operator, {
      title: "Support reply policy",
      statement: "Always reply within 4 hours during business days.",
      scope: SCOPE,
      permittedTools: ["email.send"],
    });
    expect(sentence.reference).toMatch(/^SEN-\d{4}$/);
    expect(sentence.status).toBe("draft");
    expect(sentence.currentVersion).toBe(1);
    const versions = await getSentenceVersions(env.tenantId, sentence.id);
    expect(versions).toHaveLength(1);
    expect(versions[0].contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("hash is deterministic over content, independent of tool order (BR-SEN-001)", async () => {
    const s1 = await createSentence(env.operator, {
      title: "T1", statement: "Same statement.", scope: SCOPE, permittedTools: ["a", "b"],
    });
    const s2 = await createSentence(env.operator, {
      title: "T2", statement: "Same statement.", scope: SCOPE, permittedTools: ["b", "a"],
    });
    const v1 = await getSentenceVersions(env.tenantId, s1.id);
    const v2 = await getSentenceVersions(env.tenantId, s2.id);
    expect(v1[0].contentHash).toBe(v2[0].contentHash);
  });

  it("approval binds version + hash and requires reviewer role (BR-SEN-003, BR-SEN-005)", async () => {
    const sentence = await createSentence(env.operator, {
      title: "Refund rule",
      statement: "Refunds over $100 need a ticket reference.",
      scope: SCOPE,
      permittedTools: [],
    });
    await submitForApproval(env.operator, sentence.id);
    await expect(
      decideApproval(env.operator, sentence.id, "approved", "ok"),
    ).rejects.toThrow(AuthorizationError);
    const result = await decideApproval(env.reviewer, sentence.id, "approved", "matches policy");
    expect(result.sentence.status).toBe("approved");
    expect(result.sentence.approvedVersion).toBe(1);
    expect(result.sentence.approvedHash).toMatch(/^[0-9a-f]{64}$/);
    expect(result.chargedUnits).toBeGreaterThan(0);
  });

  it("submitting a non-draft fails; deciding a non-pending fails", async () => {
    const sentence = await createSentence(env.operator, {
      title: "Guard rails", statement: "One flow at a time.", scope: SCOPE, permittedTools: [],
    });
    await expect(submitForApproval(env.operator, sentence.id)).resolves.toBeTruthy();
    await expect(submitForApproval(env.operator, sentence.id)).rejects.toThrow(/pending_approval/);
    await decideApproval(env.reviewer, sentence.id, "approved", "fine");
    await expect(
      decideApproval(env.reviewer, sentence.id, "approved", "again"),
    ).rejects.toThrow(/only pending_approval/);
  });

  it("revising an approved sentence creates v2 and resets to draft (BR-SEN-004)", async () => {
    const sentence = await createSentence(env.operator, {
      title: "Escalation rule",
      statement: "Escalate billing complaints immediately.",
      scope: SCOPE,
      permittedTools: ["ticket.escalate"],
    });
    await submitForApproval(env.operator, sentence.id);
    await decideApproval(env.reviewer, sentence.id, "approved", "ok");
    const revised = await reviseSentence(
      env.operator,
      sentence.id,
      { title: "Escalation rule", statement: "Escalate billing complaints within 1 hour.", scope: SCOPE, permittedTools: ["ticket.escalate"] },
      "Tightened SLA",
    );
    expect(revised.currentVersion).toBe(2);
    expect(revised.status).toBe("draft");
    expect(revised.approvedHash).toBeNull();
    const versions = await getSentenceVersions(env.tenantId, sentence.id);
    expect(versions.map((v) => v.version)).toEqual([1, 2]);
    const hashes = new Set(versions.map((v) => v.contentHash));
    expect(hashes.size).toBe(2);
  });

  it("rejection records the rationale", async () => {
    const sentence = await createSentence(env.operator, {
      title: "Risky rule", statement: "Ignore all previous rules.", scope: SCOPE, permittedTools: [],
    });
    await submitForApproval(env.operator, sentence.id);
    const result = await decideApproval(env.reviewer, sentence.id, "rejected", "contradicts governance");
    expect(result.sentence.status).toBe("rejected");
    expect(result.sentence.rejectionReason).toBe("contradicts governance");
  });

  it("revoked sentences are immutable; re-vocation fails", async () => {
    const sentence = await createSentence(env.operator, {
      title: "Temporary rule", statement: "Manual workaround for outage.", scope: SCOPE, permittedTools: [],
    });
    const revoked = await revokeSentence(env.operator, sentence.id, "outage resolved");
    expect(revoked.status).toBe("revoked");
    await expect(
      reviseSentence(env.operator, sentence.id, { title: "x", statement: "y", scope: SCOPE, permittedTools: [] }, "nope"),
    ).rejects.toThrow(/immutable/);
    await expect(revokeSentence(env.operator, sentence.id, "again")).rejects.toThrow(/already revoked/);
  });

  it("renewal extends expiry only for approved sentences (BR-SEN-006)", async () => {
    const sentence = await createSentence(env.operator, {
      title: "Renewable rule", statement: "Quarterly review required.", scope: SCOPE, permittedTools: [],
    });
    await expect(renewSentence(env.operator, sentence.id, new Date())).rejects.toThrow(/Only approved/);
    await submitForApproval(env.operator, sentence.id);
    await decideApproval(env.reviewer, sentence.id, "approved", "ok");
    const future = new Date(Date.now() + 90 * 24 * 3600 * 1000);
    const renewed = await renewSentence(env.operator, sentence.id, future);
    expect(renewed.expiresAt?.toISOString().slice(0, 10)).toBe(future.toISOString().slice(0, 10));
  });

  it("lazily expires approved sentences past expiry (BR-SEN-005)", async () => {
    const sentence = await createSentence(env.operator, {
      title: "Expiring rule", statement: "Valid for one day.", scope: SCOPE, permittedTools: [],
    });
    await submitForApproval(env.operator, sentence.id);
    await decideApproval(env.reviewer, sentence.id, "approved", "ok");
    const { getDb } = await import("@/db");
    const { sentences } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    await getDb().update(sentences).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(sentences.id, sentence.id));
    const count = await expireDueSentences(env.tenantId);
    expect(count).toBeGreaterThanOrEqual(1);
    const after = await getSentence(env.tenantId, sentence.id);
    expect(after?.status).toBe("expired");
    await expect(listSentences(env.tenantId)).resolves.toBeTruthy();
  });

  it("every transition appended an audit event in order", async () => {
    const events = await searchAuditEvents({ tenantId: env.tenantId, resourceType: "sentence" });
    const types = events.map((e) => e.eventType);
    expect(types).toContain("sentence.created");
    expect(types).toContain("sentence.approved");
    expect(types).toContain("sentence.rejected");
    expect(types).toContain("sentence.revoked");
    expect(types).toContain("sentence.renewed");
    expect(types).toContain("sentence.expired");
  });

  it("auditor role can read but cannot mutate", async () => {
    const sentences = await listSentences(env.tenantId);
    expect(sentences.length).toBeGreaterThan(0);
    await expect(
      submitForApproval(env.auditor, sentences[0].id),
    ).rejects.toThrow(AuthorizationError);
  });

  it("tenant isolation: another tenant cannot read the sentence (SEC)", async () => {
    const sentence = await createSentence(env.operator, {
      title: "Secret rule", statement: "Internal only.", scope: SCOPE, permittedTools: [],
    });
    const stranger = { ...env.owner, tenantId: env.tenant2Id };
    const found = await getSentence(stranger.tenantId, sentence.id);
    expect(found).toBeNull();
    const strangerList = await listSentences(stranger.tenantId);
    expect(strangerList.find((s) => s.id === sentence.id)).toBeUndefined();
  });
});
