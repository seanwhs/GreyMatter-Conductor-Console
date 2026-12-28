"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DEV_SESSION_COOKIE } from "@/lib/auth";
import { getDb } from "@/db";
import { members } from "@/db/schema";
import { eq } from "drizzle-orm";
import { appendAuditEvent } from "@/services/audit";

/**
 * Dev sign-in: choose a seeded member when Clerk is not configured.
 * In production with Clerk keys this page is unused (Clerk handles sign-in).
 */
export async function devSignInAction(formData: FormData) {
  const memberId = String(formData.get("memberId") ?? "");
  if (!memberId) return;
  const db = getDb();
  const rows = await db.select().from(members).where(eq(members.id, memberId)).limit(1);
  const member = rows[0];
  if (!member) return;
  const cookieStore = await cookies();
  cookieStore.set(DEV_SESSION_COOKIE, member.id, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  await appendAuditEvent({
    tenantId: member.tenantId,
    eventType: "auth.dev_sign_in",
    actorType: "human",
    actorId: member.id,
    resourceType: "session",
    resourceId: member.id,
    action: "sign_in",
    summary: `${member.displayName} signed in (dev identity).`,
    payload: {},
  });
  redirect("/");
}

export async function devSignOutAction() {
  const cookieStore = await cookies();
  cookieStore.delete(DEV_SESSION_COOKIE);
  redirect("/sign-in");
}
