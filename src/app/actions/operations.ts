"use server";

import { runAction, fd as str } from "./action-utils";
import {
  completeHandover,
  createRunbook,
  publishRunbook,
  recordRehearsal,
  startHandover,
} from "@/services/handover";
import { updateSettings } from "@/services/settings";
import { recordCostEntry } from "@/services/capacity";
import { toMicros } from "@/core/capacity-engine";
import {
  authorizeReservedActionRequest,
  denyReservedActionRequest,
  executeReservedAction,
  requestReservedAction,
} from "@/services/reserved";

export async function createRunbookAction(fd: FormData): Promise<void> {
  await runAction("/handover", async (actor) => {
    const rb = await createRunbook(actor, {
      title: str(fd, "title"),
      description: str(fd, "description"),
      contentMd: String(fd.get("contentMd") ?? ""),
    });
    return `Runbook ${rb.reference} drafted.`;
  });
}

export async function publishRunbookAction(fd: FormData): Promise<void> {
  await runAction("/handover", async (actor) => {
    await publishRunbook(actor, str(fd, "runbookId"));
    return `Runbook published.`;
  });
}

export async function rehearseRunbookAction(fd: FormData): Promise<void> {
  await runAction("/handover", async (actor) => {
    const runbookId = str(fd, "runbookId");
    const checklistResults: { item: string; done: boolean }[] = [];
    for (let i = 0; ; i++) {
      const item = fd.get(`item_${i}`);
      if (item === null) break;
      checklistResults.push({ item: String(item), done: fd.get(`done_${i}`) === "on" });
    }
    if (checklistResults.length === 0) throw new Error("No checklist items to rehearse.");
    const result = await recordRehearsal(actor, runbookId, {
      checklistResults,
      notes: str(fd, "notes"),
    });
    return `Rehearsal recorded: ${result.rehearsal.outcome}.`;
  });
}

export async function startHandoverAction(fd: FormData): Promise<void> {
  await runAction("/handover", async (actor) => {
    const h = await startHandover(actor, {
      recipientName: str(fd, "recipientName"),
      recipientContact: str(fd, "recipientContact"),
    });
    return `Handover ${h.reference} started.`;
  });
}

export async function completeHandoverAction(fd: FormData): Promise<void> {
  await runAction("/handover", async (actor) => {
    await completeHandover(actor, str(fd, "handoverId"));
    return `Handover completed — all readiness criteria satisfied.`;
  });
}

export async function markSettingsDocumentedAction(fd: FormData): Promise<void> {
  await runAction("/handover", async (actor) => {
    await updateSettings(actor, { handoverSettingsDocumented: true });
    return `Settings marked as documented for handover.`;
  });
}

export async function recordCostAction(fd: FormData): Promise<void> {
  await runAction("/capacity", async (actor) => {
    const amount = Number(str(fd, "costAmount") || "0");
    const entry = await recordCostEntry(actor, {
      provider: str(fd, "provider"),
      model: str(fd, "model"),
      operation: "manual_entry",
      costMicros: toMicros(amount),
      currency: str(fd, "currency") || "USD",
      note: str(fd, "note"),
    });
    return `Cost entry recorded (${entry.costMicros} micros).`;
  });
}

export async function requestReservedActionAction(fd: FormData): Promise<void> {
  await runAction("/reserved", async (actor) => {
    const request = await requestReservedAction(actor, {
      action: str(fd, "action") as "send" | "delete" | "pay",
      resourceType: str(fd, "resourceType"),
      resourceId: str(fd, "resourceId"),
      payload: {},
    });
    return `Request created. Confirm by typing: "${request.requiredConfirmation}"`;
  });
}

export async function authorizeReservedActionAction(fd: FormData): Promise<void> {
  await runAction("/reserved", async (actor) => {
    await authorizeReservedActionRequest(actor, str(fd, "requestId"), str(fd, "typedConfirmation"));
    return `Authorized. Execute to carry out the action.`;
  });
}

export async function denyReservedActionAction(fd: FormData): Promise<void> {
  await runAction("/reserved", async (actor) => {
    await denyReservedActionRequest(actor, str(fd, "requestId"), str(fd, "reason") || "Denied by operator.");
    return `Request denied.`;
  });
}

export async function executeReservedActionAction(fd: FormData): Promise<void> {
  await runAction("/reserved", async (actor) => {
    await executeReservedAction(actor, str(fd, "requestId"), async () =>
      str(fd, "effectSummary") || "Executed via console (integration point).",
    );
    return `Executed and audited.`;
  });
}
