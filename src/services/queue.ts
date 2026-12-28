/**
 * Durable ticket queue service (BR-QUE-001..005) — "Remember the Queue".
 *
 * Tickets are durable customer commitments. The worker path:
 *   1. claimDueTickets — atomic claim (FOR UPDATE SKIP LOCKED), honoring
 *      shutters and circuit breakers per type.
 *   2. The caller executes the ticket's operation (an integration point).
 *   3. completeAttempt records success/failure, applies retry policy,
 *      dead-letters on exhaustion, and updates the breaker.
 *
 * Idempotency: creating a ticket with an idempotency key replays the
 * original ticket instead of duplicating the commitment (BR-IDM-001).
 */
import { and, asc, desc, eq, inArray, lte, notInArray, sql } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import {
  deadLetters,
  queueBreakers,
  queueShutters,
  ticketAttempts,
  tickets,
} from "@/db/schema";
import type { ticketTypeEnum as TicketTypeEnum } from "@/db/schema";
import {
  attemptOutcomeRule,
  breakerClaimDecision,
  breakerOnFailure,
  breakerOnSuccess,
  shutterClaimDecision,
  DEFAULT_BREAKER_CONFIG,
  DEFAULT_RETRY_POLICY,
} from "@/core/queue-policy";
import { canonicalHash } from "@/core/canonical";
import { requireRole, type Actor } from "@/lib/auth";
import { appendAuditEvent } from "./audit";
import { recordCostEntry } from "./capacity";
import { nextSeqReference } from "./sentences";

type TicketType = (typeof TicketTypeEnum.enumValues)[number];

export interface CreateTicketInput {
  type: TicketType;
  title: string;
  description?: string;
  priority?: number;
  payload?: Record<string, unknown>;
  idempotencyKey?: string | null;
  maxRetries?: number;
}

export async function createTicket(
  actor: Actor,
  input: CreateTicketInput,
): Promise<{ ticket: typeof tickets.$inferSelect; replayed: boolean }> {
  requireRole(actor, "operator");
  const db = getDb();

  if (input.idempotencyKey) {
    const requestHash = await canonicalHash({
      type: input.type,
      title: input.title,
      description: input.description ?? "",
      payload: input.payload ?? {},
    });
    const existing = await db
      .select()
      .from(tickets)
      .where(
        and(
          eq(tickets.tenantId, actor.tenantId),
          eq(tickets.idempotencyKey, input.idempotencyKey),
        ),
      )
      .limit(1);
    if (existing[0]) {
      const replayPayloadSame = existing[0].payload
        ? (await canonicalHash({
            type: existing[0].type,
            title: existing[0].title,
            description: existing[0].description ?? "",
            payload: existing[0].payload,
          })) === requestHash
        : false;
      if (!replayPayloadSame) {
        throw new Error(
          "Idempotency key already used for a different ticket payload (BR-IDM-002 conflict).",
        );
      }
      return { ticket: existing[0], replayed: true };
    }
  }

  const ticket = await db.transaction(async (tx) => {
    const reference = await nextSeqReference(actor.tenantId, "TIK", "tickets", tx);
    const rows = await tx
      .insert(tickets)
      .values({
        tenantId: actor.tenantId,
        reference,
        type: input.type,
        title: input.title,
        description: input.description ?? "",
        priority: input.priority ?? 5,
        payload: input.payload ?? {},
        idempotencyKey: input.idempotencyKey ?? null,
        maxRetries: input.maxRetries ?? DEFAULT_RETRY_POLICY.maxRetries,
        createdByMemberId: actor.memberId,
      })
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "ticket.created",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "ticket",
        resourceId: rows[0].id,
        action: "create",
        summary: `Ticket ${reference} (${input.type}) created.`,
        payload: { title: input.title, type: input.type },
      },
      tx,
    );
    return rows[0];
  });
  return { ticket, replayed: false };
}

export interface ClaimedTicket {
  ticket: typeof tickets.$inferSelect;
}

/**
 * Atomically claim due tickets (BR-QUE-002). Shutters block a type outright;
 * open breakers block claims until cooldown, then allow a single probe.
 */
export async function claimDueTickets(
  workerId: string,
  tenantId: string,
  limit = 5,
  now = new Date(),
): Promise<ClaimedTicket[]> {
  const db = getDb();
  const claimed: ClaimedTicket[] = [];

  const blockedTypes = new Set<TicketType>();
  const probeTypes = new Set<TicketType>();

  const shutters = await db
    .select()
    .from(queueShutters)
    .where(eq(queueShutters.tenantId, tenantId));
  const breakers = await db
    .select()
    .from(queueBreakers)
    .where(eq(queueBreakers.tenantId, tenantId));

  for (const shutter of shutters) {
    const decision = shutterClaimDecision(shutter);
    if (!decision.allowed) blockedTypes.add(shutter.ticketType as TicketType);
  }
  for (const breaker of breakers) {
    if (blockedTypes.has(breaker.ticketType as TicketType)) continue;
    const decision = breakerClaimDecision(breaker, DEFAULT_BREAKER_CONFIG, now);
    if (!decision.allowed) {
      blockedTypes.add(breaker.ticketType as TicketType);
    } else if (decision.probe) {
      probeTypes.add(breaker.ticketType as TicketType);
    }
  }

  await db.transaction(async (tx) => {
    const blockedList = Array.from(blockedTypes);
    const probeList = Array.from(probeTypes);

    const conditions = [
      eq(tickets.tenantId, tenantId),
      inArray(tickets.status, ["pending", "failed"]),
      lte(tickets.nextAttemptAt, now),
    ];
    // Half-open probes take exactly ONE ticket of their type.
    if (probeList.length > 0) {
      const probeRows = await tx
        .select()
        .from(tickets)
        .where(and(...conditions, inArray(tickets.type, probeList)))
        .orderBy(asc(tickets.priority), asc(tickets.nextAttemptAt))
        .limit(probeList.length)
        .for("update", { skipLocked: true });
      for (const t of probeRows) claimed.push({ ticket: t });
    }

    const remaining = limit - claimed.length;
    if (remaining > 0) {
      const rows = await tx
        .select()
        .from(tickets)
        .where(
          and(
            ...conditions,
            blockedList.length > 0 ? notInArray(tickets.type, blockedList) : undefined,
          ),
        )
        .orderBy(asc(tickets.priority), asc(tickets.nextAttemptAt))
        .limit(remaining)
        .for("update", { skipLocked: true });
      for (const t of rows) claimed.push({ ticket: t });
    }

    const ids = claimed.map((c) => c.ticket.id);
    if (ids.length > 0) {
      await tx
        .update(tickets)
        .set({ status: "in_progress", claimedBy: workerId, claimedAt: now, updatedAt: now })
        .where(inArray(tickets.id, ids));
    }
  });

  if (claimed.length > 0) {
    await appendAuditEvent({
      tenantId,
      eventType: "queue.claimed",
      actorType: "system",
      actorId: workerId,
      resourceType: "ticket_batch",
      resourceId: claimed.map((c) => c.ticket.reference).join(","),
      action: "claim",
      summary: `Worker ${workerId} claimed ${claimed.length} ticket(s).`,
      payload: { references: claimed.map((c) => c.ticket.reference) },
    });
  }
  return claimed;
}

export interface ExecuteTicketFn {
  (
    ticket: typeof tickets.$inferSelect,
  ): Promise<{
    ok: boolean;
    error?: string;
    costMicros?: number;
    costProvider?: string;
  }>;
}

/**
 * Worker loop: claim due tickets, execute each with the provided handler,
 * record attempts, apply retry/dead-letter/breaker rules.
 */
export async function processDueTickets(
  actor: { tenantId: string },
  execute: ExecuteTicketFn,
  opts?: { workerId?: string; limit?: number },
): Promise<{ claimed: number; succeeded: number; failed: number }> {
  const workerId = opts?.workerId ?? "worker-1";
  const claimed = await claimDueTickets(workerId, actor.tenantId, opts?.limit ?? 5);
  let succeeded = 0;
  let failed = 0;

  for (const { ticket } of claimed) {
    const startedAt = new Date();
    let result: Awaited<ReturnType<ExecuteTicketFn>>;
    try {
      result = await execute(ticket);
    } catch (err) {
      result = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    const finishedAt = new Date();
    await recordAttempt(
      { tenantId: actor.tenantId },
      ticket,
      result.ok ? "succeeded" : "failed",
      {
        errorMessage: result.ok ? null : (result.error ?? "Unknown failure"),
        startedAt,
        finishedAt,
        costMicros: result.costMicros ?? 0,
        costProvider: result.costProvider,
      },
    );
    if (result.ok) succeeded += 1;
    else failed += 1;
  }
  return { claimed: claimed.length, succeeded, failed };
}

export interface RecordAttemptInput {
  errorMessage?: string | null;
  startedAt: Date;
  finishedAt: Date;
  costMicros?: number;
  costProvider?: string;
}

/** Record an attempt outcome and apply queue policy (BR-QUE-001,003). */
export async function recordAttempt(
  ctx: { tenantId: string },
  ticket: typeof tickets.$inferSelect,
  outcome: "succeeded" | "failed",
  input: RecordAttemptInput,
) {
  const db = getDb();
  const now = input.finishedAt;

  await db.transaction(async (tx) => {
    // Re-read the ticket inside the transaction: the caller's object may be
    // stale (claims and retries mutate retryCount concurrently).
    const freshRows = await tx
      .select()
      .from(tickets)
      .where(eq(tickets.id, ticket.id))
      .limit(1)
      .for("update");
    const current = freshRows[0] ?? ticket;
    const attemptNumber = current.retryCount + 1;

    await tx.insert(ticketAttempts).values({
      tenantId: ctx.tenantId,
      ticketId: current.id,
      attemptNumber,
      outcome,
      errorMessage: input.errorMessage ?? null,
      durationMs: now.getTime() - input.startedAt.getTime(),
      startedAt: input.startedAt,
      finishedAt: now,
    });

    if (outcome === "succeeded") {
      await tx
        .update(tickets)
        .set({ status: "succeeded", completedAt: now, claimedBy: null, updatedAt: now })
        .where(eq(tickets.id, current.id));
      await applyBreakerTransition(tx, ctx.tenantId, current.type, (b) =>
        breakerOnSuccess({
          state: b.state as "closed" | "open" | "half_open",
          failureCount: b.failureCount,
        }),
      );
      await appendAuditEvent(
        {
          tenantId: ctx.tenantId,
          eventType: "ticket.succeeded",
          actorType: "system",
          actorId: current.claimedBy ?? "worker",
          resourceType: "ticket",
          resourceId: current.id,
          action: "complete",
          summary: `Ticket ${current.reference} succeeded on attempt ${attemptNumber}.`,
          payload: { attemptNumber },
        },
        tx,
      );
      return;
    }

    // Failure path
    const rule = attemptOutcomeRule(attemptNumber, current.maxRetries, now);
    if (rule.deadLetter) {
      await tx
        .update(tickets)
        .set({ status: "dead_letter", lastError: input.errorMessage ?? null, claimedBy: null, updatedAt: now })
        .where(eq(tickets.id, current.id));
      await tx.insert(deadLetters).values({
        tenantId: ctx.tenantId,
        ticketId: current.id,
        reason: rule.reason,
        failedAt: now,
      });
    } else {
      await tx
        .update(tickets)
        .set({
          status: "failed",
          retryCount: attemptNumber,
          nextAttemptAt: rule.nextAttemptAt ? new Date(rule.nextAttemptAt) : now,
          lastError: input.errorMessage ?? null,
          claimedBy: null,
          updatedAt: now,
        })
        .where(eq(tickets.id, current.id));
    }
    await applyBreakerTransition(
      tx,
      ctx.tenantId,
      current.type,
      (b) =>
        breakerOnFailure(
          { state: b.state as "closed" | "open" | "half_open", failureCount: b.failureCount },
          DEFAULT_BREAKER_CONFIG,
          now,
        ),
      input.errorMessage ?? null,
    );
    await appendAuditEvent(
      {
        tenantId: ctx.tenantId,
        eventType: rule.deadLetter ? "ticket.dead_letter" : "ticket.failed",
        actorType: "system",
        actorId: current.claimedBy ?? "worker",
        resourceType: "ticket",
        resourceId: current.id,
        action: rule.deadLetter ? "dead_letter" : "fail",
        summary: rule.reason,
        payload: { attemptNumber, error: input.errorMessage ?? null },
      },
      tx,
    );
  });

  if (input.costMicros && input.costMicros > 0 && input.costProvider) {
    await recordCostEntry(
      { tenantId: ctx.tenantId, memberId: "system", actorType: "system" },
      {
        provider: input.costProvider,
        operation: "ticket_execution",
        costMicros: input.costMicros,
        ticketId: ticket.id,
        note: `Ticket ${ticket.reference}`,
      },
    ).catch(() => undefined);
  }
}

async function applyBreakerTransition(
  tx: Tx,
  tenantId: string,
  type: TicketType,
  compute: (
    breaker: { state: string; failureCount: number },
  ) => ReturnType<typeof breakerOnSuccess>,
  lastError?: string | null,
) {
  await tx
    .insert(queueBreakers)
    .values({ tenantId, ticketType: type, state: "closed", failureCount: 0 })
    .onConflictDoNothing();
  const rows = await tx
    .select()
    .from(queueBreakers)
    .where(and(eq(queueBreakers.tenantId, tenantId), eq(queueBreakers.ticketType, type)))
    .limit(1)
    .for("update");
  const breaker = rows[0];
  const transition = compute({
    state: breaker.state,
    failureCount: breaker.failureCount,
  });
  await tx
    .update(queueBreakers)
    .set({
      state: transition.state,
      failureCount: transition.failureCount,
      openedAt: transition.state === "open" ? new Date() : breaker.openedAt,
      lastError: lastError ?? breaker.lastError,
      updatedAt: new Date(),
    })
    .where(eq(queueBreakers.id, breaker.id));
}

/* ── breaker / shutter operations ── */

export async function resetBreaker(actor: Actor, type: TicketType) {
  requireRole(actor, "operator");
  const db = getDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .update(queueBreakers)
      .set({ state: "closed", failureCount: 0, openedAt: null, halfOpenUntil: null, updatedAt: new Date() })
      .where(and(eq(queueBreakers.tenantId, actor.tenantId), eq(queueBreakers.ticketType, type)))
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "queue.breaker_reset",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "queue_breaker",
        resourceId: type,
        action: "reset",
        summary: `Circuit breaker for ${type} manually reset to closed.`,
        payload: {},
      },
      tx,
    );
    return rows[0] ?? null;
  });
}

export async function engageShutter(
  actor: Actor,
  type: TicketType,
  reason: string,
  engaged: boolean,
) {
  requireRole(actor, "operator");
  const db = getDb();
  return db.transaction(async (tx) => {
    await tx
      .insert(queueShutters)
      .values({ tenantId: actor.tenantId, ticketType: type, active: false })
      .onConflictDoNothing();
    const rows = await tx
      .update(queueShutters)
      .set({
        active: engaged,
        reason,
        engagedByMemberId: engaged ? actor.memberId : null,
        engagedAt: engaged ? new Date() : null,
        disengagedAt: engaged ? null : new Date(),
      })
      .where(and(eq(queueShutters.tenantId, actor.tenantId), eq(queueShutters.ticketType, type)))
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: engaged ? "queue.shutter_engaged" : "queue.shutter_released",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "queue_shutter",
        resourceId: type,
        action: engaged ? "engage" : "release",
        summary: `${engaged ? "Shutter ENGAGED" : "Shutter released"} for ${type}${reason ? ` — ${reason}` : ""}.`,
        payload: { reason },
      },
      tx,
    );
    return rows[0];
  });
}

/* ── dead letters ── */

export async function listDeadLetters(tenantId: string, includeRecovered = false) {
  const db = getDb();
  const rows = await db
    .select({
      deadLetter: deadLetters,
      ticket: tickets,
    })
    .from(deadLetters)
    .innerJoin(tickets, eq(deadLetters.ticketId, tickets.id))
    .where(eq(deadLetters.tenantId, tenantId))
    .orderBy(desc(deadLetters.failedAt));
  return includeRecovered ? rows : rows.filter((r) => !r.deadLetter.recoveredAt);
}

/**
 * Recover a dead letter by requeueing the ticket with a fresh attempt budget
 * (BR-QUE-005). The original ticket is reset to pending; the dead-letter row
 * records the recovery for the audit trail.
 */
export async function recoverDeadLetter(actor: Actor, deadLetterId: string, note: string) {
  requireRole(actor, "operator");
  const db = getDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(deadLetters)
      .where(and(eq(deadLetters.tenantId, actor.tenantId), eq(deadLetters.id, deadLetterId)))
      .limit(1)
      .for("update");
    const deadLetter = rows[0];
    if (!deadLetter) throw new Error("Dead letter not found in this tenant.");
    if (deadLetter.recoveredAt) throw new Error("Dead letter already recovered.");

    const ticketRows = await tx
      .select()
      .from(tickets)
      .where(eq(tickets.id, deadLetter.ticketId))
      .limit(1)
      .for("update");
    const ticket = ticketRows[0];
    if (!ticket) throw new Error("Underlying ticket missing.");

    const now = new Date();
    await tx
      .update(tickets)
      .set({
        status: "pending",
        retryCount: 0,
        nextAttemptAt: now,
        lastError: null,
        claimedBy: null,
        updatedAt: now,
      })
      .where(eq(tickets.id, ticket.id));
    const dlRows = await tx
      .update(deadLetters)
      .set({ recoveredAt: now, resolvedByMemberId: actor.memberId })
      .where(eq(deadLetters.id, deadLetterId))
      .returning();

    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "queue.dead_letter_recovered",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "ticket",
        resourceId: ticket.id,
        action: "recover",
        summary: `Dead letter for ${ticket.reference} recovered — ticket requeued with fresh attempts.${note ? ` Note: ${note}` : ""}`,
        payload: { deadLetterId, note },
      },
      tx,
    );
    return dlRows[0];
  });
}

export async function listTickets(tenantId: string, opts?: { status?: string; type?: string }) {
  const db = getDb();
  const conditions = [eq(tickets.tenantId, tenantId)];
  if (opts?.status) {
    conditions.push(eq(tickets.status, opts.status as typeof tickets.$inferSelect.status));
  }
  if (opts?.type) conditions.push(eq(tickets.type, opts.type as TicketType));
  return db
    .select()
    .from(tickets)
    .where(and(...conditions))
    .orderBy(desc(tickets.createdAt));
}

export async function getTicketAttempts(tenantId: string, ticketId: string) {
  const db = getDb();
  return db
    .select()
    .from(ticketAttempts)
    .where(and(eq(ticketAttempts.tenantId, tenantId), eq(ticketAttempts.ticketId, ticketId)))
    .orderBy(asc(ticketAttempts.attemptNumber));
}

export async function breakerStates(tenantId: string) {
  const db = getDb();
  return db.select().from(queueBreakers).where(eq(queueBreakers.tenantId, tenantId));
}

export async function shutterStates(tenantId: string) {
  const db = getDb();
  return db.select().from(queueShutters).where(eq(queueShutters.tenantId, tenantId));
}

export async function queueStats(tenantId: string) {
  const db = getDb();
  const rows = await db
    .select({
      pending: sql<number>`count(*) filter (where ${tickets.status} = 'pending')::int`,
      inProgress: sql<number>`count(*) filter (where ${tickets.status} = 'in_progress')::int`,
      succeeded: sql<number>`count(*) filter (where ${tickets.status} = 'succeeded')::int`,
      failed: sql<number>`count(*) filter (where ${tickets.status} = 'failed')::int`,
      dead: sql<number>`count(*) filter (where ${tickets.status} = 'dead_letter')::int`,
    })
    .from(tickets)
    .where(eq(tickets.tenantId, tenantId));
  return rows[0];
}
