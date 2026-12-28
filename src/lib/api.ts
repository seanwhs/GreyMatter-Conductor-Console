/**
 * API route helpers: actor resolution, role enforcement, structured errors,
 * and the idempotent-execution wrapper (BR-IDM-001..003).
 */
import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { getApiActor, requireRole, type Actor, type MemberRole } from "@/lib/auth";
import { getDb } from "@/db";
import { idempotencyKeys } from "@/db/schema";
import { requestHash, requestHashMatches, IDEMPOTENCY_REPLAY_HEADER } from "@/core/idempotency";
import { and, eq } from "drizzle-orm";
import { CapacityExceededError } from "@/services/capacity";
import { AuthorizationError } from "@/lib/auth";

export type ApiHandler = (ctx: ApiContext) => Promise<NextResponse>;

export interface ApiContext {
  req: Request;
  actor: Actor;
  body: unknown;
  params: Record<string, string>;
}

export function jsonOk(data: unknown, init?: ResponseInit): NextResponse {
  return NextResponse.json(data as Record<string, unknown>, init);
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>,
): NextResponse {
  return NextResponse.json({ error: { code, message, ...extra } }, { status });
}

/** Map domain errors to status codes consistently across all endpoints. */
export function errorResponse(err: unknown): NextResponse {
  if (err instanceof AuthorizationError) {
    return jsonError(403, "forbidden", err.message);
  }
  if (err instanceof CapacityExceededError) {
    return jsonError(429, "capacity_exceeded", err.message);
  }
  if (err instanceof ZodError) {
    return jsonError(400, "validation_failed", "Request validation failed.", {
      issues: err.issues,
    });
  }
  const message = err instanceof Error ? err.message : "Internal error";
  const known: string[] = [
    "not found in this tenant",
    "Sentence not found",
    "Document not found",
    "Gate not found",
    "Dead letter not found",
    "Runbook not found",
    "Handover not found",
    "Reserved-action request not found",
    "Gate run not found",
  ];
  if (known.some((k) => message.includes(k))) {
    return jsonError(404, "not_found", message);
  }
  return jsonError(400, "bad_request", message);
}

/**
 * Standard authenticated+authorized API wrapper.
 * GET/POST handlers declare the minimum role; auditor may read everything.
 */
export function withApi(
  minRole: MemberRole | "public",
  handler: ApiHandler,
  opts?: { parse?: ZodType; idempotent?: string },
) {
  return async function route(
    req: Request,
    routeCtx?: { params?: Promise<Record<string, string>> },
  ) {
    try {
      let body: unknown = undefined;
      if (req.method === "POST" || req.method === "PUT" || req.method === "PATCH") {
        const raw = await req.text();
        body = raw ? JSON.parse(raw) : {};
      }
      if (opts?.parse && body !== undefined) {
        body = opts.parse.parse(body);
      }
      const params = routeCtx?.params ? await routeCtx.params : {};

      if (minRole === "public") {
        return await handler({ req, actor: null as unknown as Actor, body, params });
      }
      const actor = await getApiActor(req);
      if (!actor) {
        return jsonError(
          401,
          "unauthenticated",
          "Sign in required (Clerk session or x-dev-member-id header).",
        );
      }
      requireRole(actor, minRole);

      if (opts?.idempotent) {
        return await executeIdempotent(actor, req, opts.idempotent, body, (ctxBody) =>
          handler({ req, actor, body: ctxBody, params }),
        );
      }
      return await handler({ req, actor, body, params });
    } catch (err) {
      return errorResponse(err);
    }
  };
}

/**
 * Idempotent execution: lookup by (tenant, key, endpoint); replay snapshot on
 * hash match; 409 conflict otherwise. Executes + stores snapshot on first use.
 */
async function executeIdempotent(
  actor: Actor,
  req: Request,
  endpoint: string,
  body: unknown,
  run: (body: unknown) => Promise<NextResponse>,
): Promise<NextResponse> {
  const key = req.headers.get("idempotency-key");
  if (!key) return run(body);

  const db = getDb();
  const hash = await requestHash(endpoint, body);

  const existingRows = await db
    .select()
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.tenantId, actor.tenantId), eq(idempotencyKeys.key, key)))
    .limit(1);
  const existing = existingRows[0];
  if (existing) {
    if (existing.endpoint !== endpoint) {
      return jsonError(409, "idempotency_conflict", "Key already used for a different endpoint.");
    }
    if (!requestHashMatches(existing.requestHash, hash)) {
      return jsonError(409, "idempotency_conflict", "Key already used with a different request body.");
    }
    const res = jsonOk(existing.responseSnapshot);
    res.headers.set(IDEMPOTENCY_REPLAY_HEADER, "true");
    return res;
  }

  const response = await run(body);
  let snapshot: Record<string, unknown> = {};
  try {
    const cloned = response.clone();
    if (cloned.ok) {
      snapshot = (await cloned.json()) as Record<string, unknown>;
    }
  } catch {
    snapshot = {};
  }
  if (response.ok) {
    await db
      .insert(idempotencyKeys)
      .values({
        tenantId: actor.tenantId,
        key,
        endpoint,
        requestHash: hash,
        responseSnapshot: snapshot,
        statusCode: response.status,
      })
      .onConflictDoNothing();
  }
  return response;
}

/** Wrap a handler body in try/catch for handlers not using withApi. */
export async function guarded(handler: () => Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (err) {
    return errorResponse(err);
  }
}
