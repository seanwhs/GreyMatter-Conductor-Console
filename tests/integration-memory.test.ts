import { describe, expect, it, beforeAll } from "vitest";
import { setupEnv, type TestEnv } from "./helpers";
import {
  registerDocument,
  addDocumentVersion,
  decideDocument,
  archiveDocument,
  answerQuestion,
  getDocument,
  listDocuments,
} from "@/services/memory";

let env: TestEnv;
beforeAll(async () => {
  env = await setupEnv();
});

const REFUND_POLICY = `# Refund Policy

Customers may request a full refund within 30 days of purchase with the order reference. Refund requests are reviewed by the billing owner and processed within five business days after approval.

Partial refunds apply to services already delivered at 50 percent of the remaining term. Chargebacks are escalated to the founder before any response is sent.`;

describe("governed memory (integration)", () => {
  it("register → version → approve flow with chunk + citation stamping", async () => {
    const doc = await registerDocument(env.operator, { title: "Refund Policy v1" });
    expect(doc.reference).toMatch(/^DOC-\d{4}$/);
    const added = await addDocumentVersion(env.operator, doc.id, REFUND_POLICY);
    expect(added.version.version).toBe(1);
    expect(added.chunkCount).toBeGreaterThan(0);
    const detail = await getDocument(env.tenantId, doc.id);
    expect(detail?.document.status).toBe("under_review");
    expect(detail?.chunks.length).toBe(added.chunkCount);
    expect(detail?.chunks[0].citationId).toMatch(/^DOC-\d{4}#v1#c1$/);
    const approved = await decideDocument(env.reviewer, doc.id, "approved", "matches billing terms");
    expect(approved.status).toBe("approved");
    expect(approved.approvedByMemberId).toBe(env.reviewer.memberId);
  });

  it("a document cannot be approved before it has content", async () => {
    const doc = await registerDocument(env.operator, { title: "Empty doc" });
    await expect(decideDocument(env.reviewer, doc.id, "approved", "")).rejects.toThrow(/before it has content/);
  });

  it("supported answer cites approved chunks (BR-MEM-003)", async () => {
    const { decision } = await answerQuestion(env.operator, "What is the refund policy?");
    expect(decision.status).toBe("supported");
    expect(decision.citations.length).toBeGreaterThan(0);
    expect(decision.citations[0]).toMatch(/^DOC-\d{4}#v1#c\d+$/);
    expect(decision.answerText).toContain("Sources:");
  });

  it("unsupported question is refused, never improvised (BR-MEM-004)", async () => {
    const { decision } = await answerQuestion(env.operator, "What is our maternity leave policy?");
    expect(decision.status).toBe("refused_unsupported");
    expect(decision.citations).toEqual([]);
    expect(decision.answerText).toContain("cannot answer");
  });

  it("unapproved documents provide no evidence", async () => {
    const doc = await registerDocument(env.operator, { title: "Vacation Policy" });
    await addDocumentVersion(env.operator, doc.id, "Vacation leave is 25 days per year for everyone.");
    const { decision } = await answerQuestion(env.operator, "How many vacation days do we get?");
    expect(decision.status).toBe("refused_unsupported");
  });

  it("archiving removes evidence immediately", async () => {
    const doc = await registerDocument(env.operator, { title: "Shipping policy" });
    await addDocumentVersion(env.operator, doc.id, "We ship physical goods within 3 days using tracked courier services only.");
    await decideDocument(env.reviewer, doc.id, "approved", "ok");
    const supported = await answerQuestion(env.operator, "How do we ship goods?");
    expect(supported.decision.status).toBe("supported");
    await archiveDocument(env.operator, doc.id);
    const refused = await answerQuestion(env.operator, "How do we ship goods?");
    expect(refused.decision.status).toBe("refused_unsupported");
  });

  it("content changes create new versions with new hashes", async () => {
    const doc = await registerDocument(env.operator, { title: "Terms" });
    const v1 = await addDocumentVersion(env.operator, doc.id, "Version one content about terms of service.");
    const v2 = await addDocumentVersion(env.operator, doc.id, "Version two content, now with more detail about terms of service.");
    expect(v1.version.version).toBe(1);
    expect(v2.version.version).toBe(2);
    expect(v1.version.contentHash).not.toBe(v2.version.contentHash);
    const detail = await getDocument(env.tenantId, doc.id);
    expect(detail?.document.currentVersion).toBe(2);
    expect(detail?.versions.map((v) => v.version)).toEqual([1, 2]);
  });

  it("memory decisions are audited", async () => {
    const { searchAuditEvents } = await import("@/services/audit");
    const events = await searchAuditEvents({ tenantId: env.tenantId });
    const types = events.map((e) => e.eventType);
    expect(types).toContain("document.registered");
    expect(types).toContain("document.version_added");
    expect(types).toContain("document.approved");
    expect(types).toContain("document.archived");
    expect(types).toContain("memory.answer_recorded");
  });

  it("tenant isolation on documents", async () => {
    const stranger = { ...env.owner, tenantId: env.tenant2Id };
    const docs = await listDocuments(env.tenantId);
    expect(docs.length).toBeGreaterThan(0);
    const strangerView = await listDocuments(stranger.tenantId);
    expect(strangerView).toHaveLength(0);
  });
});
