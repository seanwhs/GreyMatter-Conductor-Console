"use server";

import { runAction, fd as str } from "./action-utils";
import {
  createTicket,
  engageShutter,
  processDueTickets,
  recoverDeadLetter,
  resetBreaker,
} from "@/services/queue";
import type { ticketTypeEnum as TicketTypeEnum } from "@/db/schema";

type TicketType = (typeof TicketTypeEnum.enumValues)[number];

export async function createTicketAction(fd: FormData): Promise<void> {
  await runAction("/queue", async (actor) => {
    const { ticket, replayed } = await createTicket(actor, {
      type: (str(fd, "type") || "customer_request") as TicketType,
      title: str(fd, "title"),
      description: str(fd, "description"),
      priority: Number(str(fd, "priority") || "5"),
      payload: {},
      maxRetries: Number(str(fd, "maxRetries") || "3"),
    });
    return replayed
      ? `Ticket ${ticket.reference} already existed (idempotent replay).`
      : `Ticket ${ticket.reference} created.`;
  });
}

export async function tickQueueAction(fd: FormData): Promise<void> {
  await runAction("/queue", async (actor) => {
    const simulate = fd.get("simulate") === "on" ? "fail" : undefined;
    const result = await processDueTickets(
      { tenantId: actor.tenantId },
      async () =>
        simulate === "fail"
          ? { ok: false, error: "Simulated failure (drill)." }
          : { ok: true, costMicros: 0, costProvider: "none" },
      { workerId: "console-worker", limit: 5 },
    );
    return `Worker claimed ${result.claimed}, succeeded ${result.succeeded}, failed ${result.failed}.`;
  });
}

export async function shutterAction(fd: FormData): Promise<void> {
  await runAction("/queue", async (actor) => {
    const type = str(fd, "ticketType") as TicketType;
    const engaged = str(fd, "engaged") === "true";
    await engageShutter(actor, type, str(fd, "reason"), engaged);
    return engaged ? `Shutter ENGAGED for ${type}.` : `Shutter released for ${type}.`;
  });
}

export async function resetBreakerAction(fd: FormData): Promise<void> {
  await runAction("/queue", async (actor) => {
    await resetBreaker(actor, str(fd, "ticketType") as TicketType);
    return `Breaker reset to closed.`;
  });
}

export async function recoverDeadLetterAction(fd: FormData): Promise<void> {
  await runAction("/queue", async (actor) => {
    await recoverDeadLetter(actor, str(fd, "deadLetterId"), str(fd, "note"));
    return `Dead letter recovered — ticket requeued with fresh attempts.`;
  });
}
