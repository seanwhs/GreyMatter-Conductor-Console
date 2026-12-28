/**
 * Identity and authorization.
 *
 * Greymatter uses Clerk for identity when configured (real deployments). In
 * local development and tests — where Clerk keys are unavailable — the console
 * falls back to a deterministic dev identity provider backed by the `members`
 * table, selected via a signed-in cookie (UI) or headers (API).
 *
 * Authorization is role-based within the tenant: owner > operator > reviewer >
 * auditor. Every mutation names the minimum role that may perform it; the
 * `requireRole` helper enforces this and is exercised by API tests.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq, and } from "drizzle-orm";
import { getDb } from "@/db";
import { members, tenants } from "@/db/schema";

export type MemberRole = "owner" | "operator" | "reviewer" | "auditor";

export const ROLE_RANK: Record<MemberRole, number> = {
  auditor: 1,
  reviewer: 2,
  operator: 3,
  owner: 4,
};

export interface Actor {
  memberId: string;
  externalId: string;
  email: string;
  displayName: string;
  role: MemberRole;
  tenantId: string;
  tenantName: string;
}

export function isClerkConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY,
  );
}

export const DEV_SESSION_COOKIE = "gm_dev_member";

async function loadMemberByExternalId(externalId: string): Promise<Actor | null> {
  const db = getDb();
  const rows = await db
    .select({
      memberId: members.id,
      externalId: members.externalId,
      email: members.email,
      displayName: members.displayName,
      role: members.role,
      tenantId: members.tenantId,
      tenantName: tenants.name,
    })
    .from(members)
    .innerJoin(tenants, eq(members.tenantId, tenants.id))
    .where(eq(members.externalId, externalId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return { ...row, role: row.role as MemberRole };
}

async function loadMemberById(id: string): Promise<Actor | null> {
  const db = getDb();
  const rows = await db
    .select({
      memberId: members.id,
      externalId: members.externalId,
      email: members.email,
      displayName: members.displayName,
      role: members.role,
      tenantId: members.tenantId,
      tenantName: tenants.name,
    })
    .from(members)
    .innerJoin(tenants, eq(members.tenantId, tenants.id))
    .where(eq(members.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return { ...row, role: row.role as MemberRole };
}

/**
 * Resolve the current actor for server components and server actions.
 * Clerk path when configured; dev cookie otherwise. Returns null when
 * unauthenticated (callers decide whether to redirect).
 */
export async function getActor(): Promise<Actor | null> {
  if (isClerkConfigured()) {
    try {
      const { auth } = await import("@clerk/nextjs/server");
      const { userId } = await auth();
      if (userId) return loadMemberByExternalId(userId);
      return null;
    } catch {
      // Clerk misconfigured — fall through to dev identity rather than crash.
    }
  }
  const cookieStore = await cookies();
  const memberId = cookieStore.get(DEV_SESSION_COOKIE)?.value;
  if (memberId) return loadMemberById(memberId);
  return null;
}

/**
 * Resolve the actor for API route handlers: Clerk first, then dev headers
 * (`x-dev-member-id`) so tests and scripts can act as a member.
 */
export async function getApiActor(req: Request): Promise<Actor | null> {
  if (isClerkConfigured()) {
    try {
      const { auth } = await import("@clerk/nextjs/server");
      const { userId } = await auth();
      if (userId) return loadMemberByExternalId(userId);
    } catch {
      // fall through
    }
  }
  const memberId = req.headers.get("x-dev-member-id");
  if (memberId) return loadMemberById(memberId);
  return null;
}

/** Server-side guard: redirect anonymous users to sign-in. */
export async function requireActor(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/sign-in");
  return actor;
}

export class AuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthorizationError";
  }
}

export function hasRole(actor: Actor, min: MemberRole): boolean {
  return ROLE_RANK[actor.role] >= ROLE_RANK[min];
}

export function requireRole(actor: Actor, min: MemberRole): void {
  if (!hasRole(actor, min)) {
    throw new AuthorizationError(
      `Requires ${min} role; actor has ${actor.role}.`,
    );
  }
}

/**
 * Approvals are an accountability boundary: only reviewers (or owners) may
 * approve or reject sentences and documents. Operators run daily operations
 * but cannot approve their own or others' work (BR-SEN-003).
 */
export function requireApprovalRole(actor: Actor): void {
  if (actor.role !== "reviewer" && actor.role !== "owner") {
    throw new AuthorizationError(
      `Approvals require reviewer or owner role; actor has ${actor.role}.`,
    );
  }
}

export async function findDevMembers() {
  const db = getDb();
  try {
    return await db
      .select({
        id: members.id,
        email: members.email,
        displayName: members.displayName,
        role: members.role,
        tenantName: tenants.name,
      })
      .from(members)
      .innerJoin(tenants, eq(members.tenantId, tenants.id))
      .orderBy(tenants.name, members.displayName);
  } catch (err) {
    // Drizzle wraps driver errors ("Failed query: …") with the driver error
    // as `cause` — check both layers for the un-migrated-database signature.
    const messages = [err instanceof Error ? err.message : ""];
    const cause = (err as { cause?: unknown }).cause;
    if (cause instanceof Error) messages.push(cause.message);
    if (messages.some((m) => /relation .* does not exist|no such table/i.test(m))) {
      return [];
    }
    throw err;
  }
}

export async function memberBelongsToTenant(
  memberId: string,
  tenantId: string,
): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.id, memberId), eq(members.tenantId, tenantId)))
    .limit(1);
  return rows.length > 0;
}
