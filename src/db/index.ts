/**
 * Database client selection.
 *
 * Production uses Neon PostgreSQL through the `postgres` driver.
 * Tests and offline development can run against an embedded in-memory
 * Postgres (@electric-sql/pglite) by setting GM_DB_DRIVER=pglite — no external
 * service required. The rest of the application only ever sees the Drizzle
 * instance returned here, so switching drivers is transparent.
 */
import { drizzle as drizzlePgJs, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import postgres from "postgres";
import * as schema from "./schema";

export type GreymatterDb = PostgresJsDatabase<typeof schema>;
export type Tx = Parameters<Parameters<GreymatterDb["transaction"]>[0]>[0];
export type DbOrTx = GreymatterDb | Tx;

let cached: GreymatterDb | null = null;
let pgliteInstance: PGlite | null = null;

export function isPglite(): boolean {
  if (process.env.GM_DB_DRIVER === "pglite") return true;
  const url = process.env.DATABASE_URL ?? "";
  return url.startsWith("pglite:");
}

export function getDb(): GreymatterDb {
  if (cached) return cached;

  if (isPglite()) {
    pgliteInstance = new PGlite();
    cached = drizzlePglite(pgliteInstance, { schema }) as unknown as GreymatterDb;
  } else {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error(
        "DATABASE_URL is not set. Configure a Neon PostgreSQL URL or set GM_DB_DRIVER=pglite for local runs.",
      );
    }
    const client = postgres(connectionString, { prepare: false });
    cached = drizzlePgJs(client, { schema }) as unknown as GreymatterDb;
  }
  return cached;
}

/** Test-only: close the current connection so the next getDb() starts fresh. */
export async function resetDbCache(): Promise<void> {
  if (pgliteInstance) {
    await pgliteInstance.close();
    pgliteInstance = null;
  }
  cached = null;
}

export { schema };
