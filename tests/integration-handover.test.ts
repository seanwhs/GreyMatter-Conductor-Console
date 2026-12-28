import { describe, expect, it, beforeAll } from "vitest";
import { setupEnv, type TestEnv } from "./helpers";
import {
  createRunbook,
  publishRunbook,
  recordRehearsal,
  startHandover,
  completeHandover,
  computeReadiness,
  extractChecklist,
} from "@/services/handover";
import { requiredConfirmationPhrase } from "@/core/reserved-actions";
import { updateSettings } from "@/services/settings";
import {
  requestReservedAction,
  authorizeReservedActionRequest,
  executeReservedAction,
  denyReservedActionRequest,
  listReservedActions,
} from "@/services/reserved";

async function markSettingsDocumented(actor: TestEnv["owner"]): Promise<void> {
  await updateSettings(actor, { handoverSettingsDocumented: true });
}

let env: TestEnv;
beforeAll(async () => {
  env = await setupEnv();
});

const RUNBOOK_MD = `# Ticket recovery

Use this runbook when the dead letter contains customer-impacting failures.

## Steps
- [ ] Verify breaker state for the ticket type
- [ ] Confirm the root cause in the audit trail
- [ ] Recover the dead letter with a note
- [ ] Watch the queue for successful processing`;

describe("continuity: runbooks, rehearsals, handover (integration)", () => {
  it("extracts checklist items from markdown", () => {
    const items = extractChecklist(RUNBOOK_MD);
    expect(items).toHaveLength(4);
    expect(items[0].item).toContain("Verify breaker state");
    expect(items[0].done).toBe(false);
  });

  it("draft → publish → rehearse flow updates readiness evidence", async () => {
    const rb = await createRunbook(env.operator, { title: "Ticket recovery", contentMd: RUNBOOK_MD });
    expect(rb.reference).toMatch(/^RB-\d{4}$/);
    expect(rb.status).toBe("draft");
    await expect(
      recordRehearsal(env.operator, rb.id, { checklistResults: extractChecklist(RUNBOOK_MD) }),
    ).rejects.toThrow(/Only published/);
    await publishRunbook(env.operator, rb.id);
    const rehearsal = await recordRehearsal(env.operator, rb.id, {
      checklistResults: extractChecklist(RUNBOOK_MD).map((i) => ({ ...i, done: true })),
      notes: "Rehearsed after migrating DB",
      evidence: { durationMs: 40_000 },
    });
    expect(rehearsal.rehearsal.outcome).toBe("pass");
    const allDone = await recordRehearsal(env.operator, rb.id, {
      checklistResults: [
        { item: "step a", done: true },
        { item: "step b", done: false },
      ],
    });
    expect(allDone.rehearsal.outcome).toBe("issues_found");
  });

  it("handover readiness is computed from real evidence (BR-HND-001)", async () => {
    const { readiness, evidence } = await computeReadiness(env.tenantId);
    expect(evidence.runbooks.length).toBeGreaterThan(0);
    expect(evidence.auditChainVerified).toBe(true);
    const published = readiness.criteria.find((c) => c.key === "runbooks_published");
    expect(published?.satisfied).toBe(true);
    expect(readiness.ready).toBe(false);
  });

  it("handover completion is blocked until ALL criteria are satisfied", async () => {
    const handover = await startHandover(env.owner, { recipientName: "Sam Successor" });
    expect(handover.status).toBe("preparing");
    await expect(completeHandover(env.owner, handover.id)).rejects.toThrow(/not ready/);

    const { createSentence, submitForApproval, decideApproval } = await import("@/services/sentences");
    const s = await createSentence(env.operator, {
      title: "Standing rule",
      statement: "Keep operating within budget.",
      scope: { domains: ["ops"], environment: "production" },
      permittedTools: [],
    });
    await submitForApproval(env.operator, s.id);
    await decideApproval(env.reviewer, s.id, "approved", "ok");
    await markSettingsDocumented(env.owner);

    const after = await computeReadiness(env.tenantId);
    expect(after.readiness.ready).toBe(true);

    const completed = await completeHandover(env.owner, handover.id);
    expect(completed.status).toBe("completed");
    expect(completed.completedAt).toBeTruthy();
    await expect(completeHandover(env.owner, handover.id)).rejects.toThrow(/already completed/);
  });

  it("only owners may start/complete handovers", async () => {
    const { AuthorizationError } = await import("@/lib/auth");
    await expect(
      startHandover(env.operator, { recipientName: "X" }),
    ).rejects.toThrow(AuthorizationError);
  });
});

describe("reserved actions (integration)", () => {
  it("full lifecycle: request → authorize (typed) → execute", async () => {
    const request = await requestReservedAction(env.operator, {
      action: "pay",
      resourceType: "invoice",
      resourceId: "INV-2026-001",
      payload: { amountMicros: 9_900_000 },
    }, "agent");
    expect(request.status).toBe("pending");
    expect(request.requestedByType).toBe("agent");
    expect(request.requiredConfirmation).toBe("PAY INVOICE INV-2026-001");

    await expect(
      authorizeReservedActionRequest(env.owner, request.id, "pay invoice inv-001"),
    ).rejects.toThrow(/does not match/);

    const authorized = await authorizeReservedActionRequest(env.owner, request.id, "PAY INVOICE INV-2026-001");
    expect(authorized.status).toBe("authorized");

    const executed = await executeReservedAction(env.owner, request.id, async () => "payment captured via provider");
    expect(executed.status).toBe("executed");
    await expect(
      executeReservedAction(env.owner, request.id, async () => "again"),
    ).rejects.toThrow(/Already executed/);
  });

  it("deny path works for pending requests", async () => {
    const request = await requestReservedAction(env.operator, {
      action: "delete",
      resourceType: "document",
      resourceId: "DOC-9999",
    });
    const denied = await denyReservedActionRequest(env.owner, request.id, "wrong resource");
    expect(denied.status).toBe("denied");
    expect(denied.denialReason).toBe("wrong resource");
    await expect(
      authorizeReservedActionRequest(env.owner, request.id, "DELETE DOCUMENT DOC-9999"),
    ).rejects.toThrow(/denied/);
  });

  it("reserved transitions are audited with human actors", async () => {
    const { searchAuditEvents } = await import("@/services/audit");
    const events = await searchAuditEvents({ tenantId: env.tenantId });
    const types = events.map((e) => e.eventType);
    expect(types).toContain("reserved.requested");
    expect(types).toContain("reserved.authorized");
    expect(types).toContain("reserved.executed");
    expect(types).toContain("reserved.denied");
    const exec = events.find((e) => e.eventType === "reserved.executed")!;
    expect(exec.actorType).toBe("human");
  });

  it("phrase binds to the specific resource (stale phrase cannot authorize)", () => {
    expect(requiredConfirmationPhrase("send", "ticket", "TIK-0001")).not.toBe(
      requiredConfirmationPhrase("send", "ticket", "TIK-0002"),
    );
  });

  it("list shows all requests for the tenant", async () => {
    const all = await listReservedActions(env.tenantId);
    expect(all.length).toBeGreaterThanOrEqual(2);
    for (const r of all) {
      expect(r.tenantId).toBe(env.tenantId);
    }
  });
});
