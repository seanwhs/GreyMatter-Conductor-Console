/**
 * Seed script — creates a demo tenant with members in each role, an active
 * agent, a starter gate, and example runbook. Idempotent: skips if the demo
 * tenant already exists.
 */
import { config } from "dotenv";
config({ path: ".env" });

if (!process.env.DATABASE_URL && !process.env.GM_DB_DRIVER) {
  process.env.GM_DB_DRIVER = "pglite";
  console.warn("No DATABASE_URL configured — seeding in-memory PGlite (data is not persisted).");
}

async function main() {
  const { getDb } = await import("../src/db");
  const db = getDb();
  const { tenants, members, agents, gates } = await import("../src/db/schema");
  const { eq } = await import("drizzle-orm");
  const { appendAuditEvent } = await import("../src/services/audit");

  const existing = await db.select().from(tenants).where(eq(tenants.slug, "demo"));
  if (existing[0]) {
    console.log("Demo tenant already exists — seed skipped.");
    process.exit(0);
  }

  const [tenant] = await db
    .insert(tenants)
    .values({ name: "Demo One-Person Company", slug: "demo" })
    .returning();

  const memberRows = await db
    .insert(members)
    .values([
      {
        tenantId: tenant.id,
        externalId: "dev-founder",
        email: "founder@demo.test",
        displayName: "Alex Founder",
        role: "owner",
      },
      {
        tenantId: tenant.id,
        externalId: "dev-operator",
        email: "operator@demo.test",
        displayName: "Sam Operator",
        role: "operator",
      },
      {
        tenantId: tenant.id,
        externalId: "dev-reviewer",
        email: "reviewer@demo.test",
        displayName: "Robin Reviewer",
        role: "reviewer",
      },
      {
        tenantId: tenant.id,
        externalId: "dev-auditor",
        email: "auditor@demo.test",
        displayName: "Ari Auditor",
        role: "auditor",
      },
    ])
    .returning();

  await db.insert(agents).values({
    tenantId: tenant.id,
    name: "Support Copilot",
    description: "Drafts customer replies under sentence governance.",
    provider: "internal",
    model: "greymatter-demo",
    sentenceIds: [],
  });

  await db.insert(gates).values({
    tenantId: tenant.id,
    reference: "GAT-0001",
    name: "Release readiness (starter)",
    description: "Standard six checks seeded for the demo tenant.",
    checks: [
      { type: "tests_pass", warnThreshold: 1 },
      { type: "build_succeeds" },
      { type: "audit_chain_intact" },
      { type: "budget_within_ceiling", warnThreshold: 0.8 },
      { type: "review_capacity_available" },
      { type: "knowledge_current" },
    ],
    createdByMemberId: memberRows[0].id,
  });

  await appendAuditEvent({
    tenantId: tenant.id,
    eventType: "tenant.seeded",
    actorType: "system",
    actorId: "greymatter",
    resourceType: "tenant",
    resourceId: tenant.id,
    action: "seed",
    summary: "Demo tenant seeded with 4 members, 1 agent, 1 starter gate.",
    payload: {},
  });

  console.log(
    `Seeded tenant ${tenant.id}\n  dev member ids: ${memberRows.map((m) => `${m.displayName}=${m.id}`).join("\n    ")}`,
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
