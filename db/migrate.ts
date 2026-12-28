/**
 * Migration runner — applies SQL migrations in db/migrations to the configured
 * database (Neon/Postgres in production, PGlite locally via GM_DB_DRIVER).
 */
import { config } from "dotenv";
config({ path: process.env.ENV_FILE ?? ".env" });

async function main() {
  if (!process.env.DATABASE_URL && !process.env.GM_DB_DRIVER) {
    process.env.GM_DB_DRIVER = "pglite";
    console.warn("No DATABASE_URL configured — defaulting to in-memory PGlite (data is not persisted).");
  }

  const { getDb, isPglite } = await import("../src/db");
  const db = getDb();

  if (isPglite()) {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(db as never, { migrationsFolder: "./db/migrations" });
  } else {
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    await migrate(db as never, { migrationsFolder: "./db/migrations" });
  }
  console.log("Migrations applied.");
  const { resetDbCache } = await import("../src/db");
  await resetDbCache();
  process.exit(0);
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
