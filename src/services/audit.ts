/**
 * Audit service — transactional append to the per-tenant hash chain (BR-AUD-001).
 *
 * Concurrency: on pooled Postgres an append takes a transaction-scoped
 * advisory lock keyed on the tenant so two simultaneous mutations cannot read
 * the same "last" entry and fork the chain. PGlite (single connection) uses an
 * in-process mutex instead — a transaction containing an advisory lock wedges
 * PGlite's query pipeline, so the lock is skipped there.
 */
import { and, asc, desc, eq, gte, like, lte, or, sql, type SQL } from "drizzle-orm";
import { getDb, isPglite, type DbOrTx } from "@/db";
import { auditEvents } from "@/db/schema";
import {
  GENESIS_PREV_HASH,
  computeEntryHash,
  verifyAuditChain,
  type StoredAuditChainEvent,
  type AuditAppendInput,
  type ChainVerificationResult,
} from "@/core/audit-chain";

export interface AuditAppendResult {
  seq: number;
  entryHash: string;
}

const AUDIT_LOCK_SPACE = 710_000_000; // arbitrary distinct advisory-lock keyspace

/**
 * PGlite exposes a single connection: concurrent `db.transaction` calls would
 * interleave on one session and corrupt each other. Production Postgres uses
 * a connection pool, where the advisory lock alone is sufficient. This mutex
 * is a pass-through for pooled drivers.
 */
let pgliteMutex: Promise<unknown> = Promise.resolve();

function serializeIfPglite<T>(fn: () => Promise<T>): Promise<T> {
  if (!isPglite()) return fn();
  const next = pgliteMutex.then(fn, fn);
  pgliteMutex = next.catch(() => undefined);
  return next;
}

function advisoryLockKey(tenantId: string): number {
  let h = 2166136261;
  for (let i = 0; i < tenantId.length; i++) {
    h ^= tenantId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % AUDIT_LOCK_SPACE;
}

/** Append one audited event inside the caller's transaction (or its own). */
export async function appendAuditEvent(
  input: AuditAppendInput,
  tx?: DbOrTx,
): Promise<AuditAppendResult> {
  const db = tx ?? getDb();

  const insertWithin = async (executor: DbOrTx): Promise<AuditAppendResult> => {
    // Advisory lock protects chain appends across pooled connections on real
    // Postgres. PGlite's single serialized connection (plus the mutex above)
    // makes it redundant — and a transaction containing an advisory lock
    // wedges PGlite's query pipeline, so skip it there.
    if (!isPglite()) {
      const lockKey = advisoryLockKey(input.tenantId);
      await executor.execute(sql`select pg_advisory_xact_lock(${lockKey})`);
    }

    const latest = await executor
      .select({ seq: auditEvents.seq, entryHash: auditEvents.entryHash })
      .from(auditEvents)
      .where(eq(auditEvents.tenantId, input.tenantId))
      .orderBy(desc(auditEvents.seq))
      .limit(1);

    const prevHash = latest[0]?.entryHash ?? GENESIS_PREV_HASH;
    const seq = (latest[0]?.seq ?? 0) + 1;
    const createdAt = new Date();

    const entryHash = await computeEntryHash({
      seq,
      tenantId: input.tenantId,
      eventType: input.eventType,
      actorType: input.actorType,
      actorId: input.actorId,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      action: input.action,
      payload: input.payload ?? {},
      prevHash,
      createdAt: createdAt.toISOString(),
    });

    await executor.insert(auditEvents).values({
      seq,
      tenantId: input.tenantId,
      eventType: input.eventType,
      actorType: input.actorType,
      actorId: input.actorId,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      action: input.action,
      summary: input.summary ?? "",
      payload: input.payload ?? {},
      prevHash,
      entryHash,
      createdAt,
    });

    return { seq, entryHash };
  };

  if (tx) return insertWithin(tx);
  return serializeIfPglite(() => db.transaction(insertWithin));
}

export interface AuditSearchFilter {
  tenantId: string;
  eventType?: string;
  resourceType?: string;
  actorType?: "human" | "agent" | "system";
  from?: Date;
  to?: Date;
  search?: string;
  limit?: number;
}

/** Search audit events (tenant-scoped; always ordered by seq ascending). */
export async function searchAuditEvents(filter: AuditSearchFilter) {
  const db = getDb();
  const conditions: SQL[] = [eq(auditEvents.tenantId, filter.tenantId)];
  if (filter.eventType) conditions.push(eq(auditEvents.eventType, filter.eventType));
  if (filter.resourceType) conditions.push(eq(auditEvents.resourceType, filter.resourceType));
  if (filter.actorType) conditions.push(eq(auditEvents.actorType, filter.actorType));
  if (filter.from) conditions.push(gte(auditEvents.createdAt, filter.from));
  if (filter.to) conditions.push(lte(auditEvents.createdAt, filter.to));
  if (filter.search) {
    const term = `%${filter.search}%`;
    const clause = or(
      like(auditEvents.eventType, term),
      like(auditEvents.summary, term),
      like(auditEvents.resourceId, term),
    );
    if (clause) conditions.push(clause);
  }
  return db
    .select()
    .from(auditEvents)
    .where(and(...conditions))
    .orderBy(asc(auditEvents.seq))
    .limit(filter.limit ?? 200);
}

/** Load the full chain of one tenant (verification path). */
export async function loadAuditChain(tenantId: string): Promise<StoredAuditChainEvent[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(auditEvents)
    .where(eq(auditEvents.tenantId, tenantId))
    .orderBy(asc(auditEvents.seq));
  return rows.map((r) => ({
    seq: r.seq,
    tenantId: r.tenantId,
    eventType: r.eventType,
    actorType: r.actorType,
    actorId: r.actorId,
    resourceType: r.resourceType,
    resourceId: r.resourceId,
    action: r.action,
    payload: r.payload,
    prevHash: r.prevHash,
    entryHash: r.entryHash,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function verifyTenantAuditChain(
  tenantId: string,
): Promise<ChainVerificationResult> {
  const chain = await loadAuditChain(tenantId);
  return verifyAuditChain(chain);
}

/** Counters for the overview dashboard. */
export async function auditStats(tenantId: string) {
  const db = getDb();
  const rows = await db
    .select({
      total: sql<number>`count(*)::int`,
      human: sql<number>`count(*) filter (where ${auditEvents.actorType} = 'human')::int`,
      agent: sql<number>`count(*) filter (where ${auditEvents.actorType} = 'agent')::int`,
      system: sql<number>`count(*) filter (where ${auditEvents.actorType} = 'system')::int`,
    })
    .from(auditEvents)
    .where(eq(auditEvents.tenantId, tenantId));
  return rows[0];
}
