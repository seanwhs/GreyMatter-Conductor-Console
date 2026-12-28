/**
 * Test helpers: every test file runs against its own fresh in-memory PGlite
 * database with the full migration applied and a seeded tenant + members.
 */
process.env.GM_DB_DRIVER = "pglite";
process.env.GM_ENV = "test";

import { getDb } from "@/db";
import { tenants, members } from "@/db/schema";
import type { Actor } from "@/lib/auth";

export interface TestEnv {
  tenantId: string;
  tenant2Id: string;
  owner: Actor;
  operator: Actor;
  reviewer: Actor;
  auditor: Actor;
}

let migrated = false;

async function migrateOnce(): Promise<void> {
  if (migrated) return;
  const db = getDb();
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  await migrate(db as never, { migrationsFolder: "./db/migrations" });
  migrated = true;
}

export async function setupEnv(): Promise<TestEnv> {
  await migrateOnce();
  const db = getDb();

  const [tenant] = await db
    .insert(tenants)
    .values({ name: "Test Company A", slug: `test-a-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` })
    .returning();
  const [tenant2] = await db
    .insert(tenants)
    .values({ name: "Test Company B", slug: `test-b-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` })
    .returning();

  const memberRows = await db
    .insert(members)
    .values([
      { tenantId: tenant.id, externalId: "a-owner", email: "o@a.test", displayName: "Owner A", role: "owner" },
      { tenantId: tenant.id, externalId: "a-operator", email: "op@a.test", displayName: "Operator A", role: "operator" },
      { tenantId: tenant.id, externalId: "a-reviewer", email: "r@a.test", displayName: "Reviewer A", role: "reviewer" },
      { tenantId: tenant.id, externalId: "a-auditor", email: "aud@a.test", displayName: "Auditor A", role: "auditor" },
      { tenantId: tenant2.id, externalId: "b-owner", email: "o@b.test", displayName: "Owner B", role: "owner" },
    ])
    .returning();

  const mk = (row: (typeof memberRows)[number]): Actor => ({
    memberId: row.id,
    externalId: row.externalId,
    email: row.email,
    displayName: row.displayName,
    role: row.role as Actor["role"],
    tenantId: row.tenantId,
    tenantName: row.tenantId === tenant.id ? "Test Company A" : "Test Company B",
  });

  return {
    tenantId: tenant.id,
    tenant2Id: tenant2.id,
    owner: mk(memberRows[0]),
    operator: mk(memberRows[1]),
    reviewer: mk(memberRows[2]),
    auditor: mk(memberRows[3]),
  };
}

/** SHA-256 test vectors verified against Node crypto. */
export const SHA256_ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
export const SHA256_EMPTY_OBJECT = "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a";
