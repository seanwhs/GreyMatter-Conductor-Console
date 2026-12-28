/**
 * Reserved-action service (BR-RES-001..004).
 *
 * `send`, `delete`, `pay` are human-reserved. Agents may REQUEST; only a human
 * may AUTHORIZE (typed confirmation) and EXECUTE. All transitions audited.
 */
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { reservedActionRequests } from "@/db/schema";
import {
  authorizeReservedAction,
  canExecuteReservedAction,
  requiredConfirmationPhrase,
  RESERVED_ACTION_TTL_MS,
  type ReservedAction,
} from "@/core/reserved-actions";
import { requireRole, type Actor } from "@/lib/auth";
import { appendAuditEvent } from "./audit";
import { chargeReviewUnits } from "./capacity";

export interface RequestReservedActionInput {
  action: ReservedAction;
  resourceType: string;
  resourceId: string;
  payload?: Record<string, unknown>;
}

export async function requestReservedAction(
  actor: Actor,
  input: RequestReservedActionInput,
  actorType: "human" | "agent" | "system" = "human",
) {
  const db = getDb();
  const requiredConfirmation = requiredConfirmationPhrase(
    input.action,
    input.resourceType,
    input.resourceId,
  );
  const now = new Date();
  const expiresAt = new Date(now.getTime() + RESERVED_ACTION_TTL_MS);
  const request = await db.transaction(async (tx) => {
    const rows = await tx
      .insert(reservedActionRequests)
      .values({
        tenantId: actor.tenantId,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        payload: input.payload ?? {},
        requiredConfirmation,
        status: "pending",
        requestedBy: actor.memberId,
        requestedByType: actorType,
        expiresAt,
      })
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "reserved.requested",
        actorType,
        actorId: actor.memberId,
        resourceType: "reserved_action",
        resourceId: rows[0].id,
        action: "request",
        summary: `Reserved action ${input.action} requested on ${input.resourceType} ${input.resourceId}.`,
        payload: {
          action: input.action,
          resourceType: input.resourceType,
          resourceId: input.resourceId,
        },
      },
      tx,
    );
    return rows[0];
  });
  return request;
}

export async function authorizeReservedActionRequest(
  actor: Actor,
  requestId: string,
  typedConfirmation: string,
) {
  requireRole(actor, "operator");
  const db = getDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(reservedActionRequests)
      .where(
        and(eq(reservedActionRequests.tenantId, actor.tenantId), eq(reservedActionRequests.id, requestId)),
      )
      .limit(1)
      .for("update");
    const request = rows[0];
    if (!request) throw new Error("Reserved-action request not found in this tenant.");
    if (request.status !== "pending") {
      throw new Error(`Request is ${request.status}; only pending requests can be authorized.`);
    }
    if (request.expiresAt.getTime() < new Date().getTime()) {
      await tx
        .update(reservedActionRequests)
        .set({ status: "expired" })
        .where(eq(reservedActionRequests.id, requestId));
      throw new Error("Request expired — create a new reserved-action request.");
    }
    const decision = authorizeReservedAction("human", typedConfirmation, request.requiredConfirmation);
    if (!decision.allowed) throw new Error(decision.reason);
    const updated = await tx
      .update(reservedActionRequests)
      .set({
        status: "authorized",
        typedConfirmation,
        authorizedByMemberId: actor.memberId,
        authorizedAt: new Date(),
      })
      .where(eq(reservedActionRequests.id, requestId))
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "reserved.authorized",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "reserved_action",
        resourceId: requestId,
        action: "authorize",
        summary: `Reserved action ${request.action} authorized by typed confirmation.`,
        payload: {
          action: request.action,
          resourceType: request.resourceType,
          resourceId: request.resourceId,
        },
      },
      tx,
    );
    return updated[0];
  });
}

export async function denyReservedActionRequest(actor: Actor, requestId: string, reason: string) {
  requireRole(actor, "operator");
  const db = getDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(reservedActionRequests)
      .where(
        and(eq(reservedActionRequests.tenantId, actor.tenantId), eq(reservedActionRequests.id, requestId)),
      )
      .limit(1)
      .for("update");
    const request = rows[0];
    if (!request) throw new Error("Reserved-action request not found in this tenant.");
    if (request.status !== "pending" && request.status !== "authorized") {
      throw new Error(`Request is ${request.status} and cannot be denied.`);
    }
    const updated = await tx
      .update(reservedActionRequests)
      .set({ status: "denied", denialReason: reason })
      .where(eq(reservedActionRequests.id, requestId))
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "reserved.denied",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "reserved_action",
        resourceId: requestId,
        action: "deny",
        summary: `Reserved action ${request.action} denied: ${reason}`,
        payload: { reason },
      },
      tx,
    );
    return updated[0];
  });
}

/**
 * Execute an authorized reserved action (BR-RES-004). The `effect` callback is
 * the integration point where the actual send/delete/pay happens; it runs only
 * after every precondition passes, inside the same audited transaction.
 */
export async function executeReservedAction(
  actor: Actor,
  requestId: string,
  effect: () => Promise<string>,
) {
  requireRole(actor, "operator");
  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(reservedActionRequests)
      .where(
        and(eq(reservedActionRequests.tenantId, actor.tenantId), eq(reservedActionRequests.id, requestId)),
      )
      .limit(1)
      .for("update");
    const request = rows[0];
    if (!request) throw new Error("Reserved-action request not found in this tenant.");
    const decision = canExecuteReservedAction(request.status, request.expiresAt, new Date());
    if (!decision.allowed) throw new Error(decision.reason);
    const effectSummary = await effect();
    const updated = await tx
      .update(reservedActionRequests)
      .set({ status: "executed", executedAt: new Date() })
      .where(eq(reservedActionRequests.id, requestId))
      .returning();
    await appendAuditEvent(
      {
        tenantId: actor.tenantId,
        eventType: "reserved.executed",
        actorType: "human",
        actorId: actor.memberId,
        resourceType: "reserved_action",
        resourceId: requestId,
        action: "execute",
        summary: `Reserved action ${request.action} executed on ${request.resourceType} ${request.resourceId}: ${effectSummary}`,
        payload: { effect: effectSummary },
      },
      tx,
    );
    return updated[0];
  });
  await chargeReviewUnits(actor, "reserved_action_authorization", "reserved_action", requestId).catch(() => undefined);
  return result;
}

export async function listReservedActions(tenantId: string) {
  const db = getDb();
  return db
    .select()
    .from(reservedActionRequests)
    .where(eq(reservedActionRequests.tenantId, tenantId))
    .orderBy(desc(reservedActionRequests.createdAt));
}
