/**
 * Cryptographic audit chain (BR-AUD-001).
 *
 * Every tenant has an append-only hash chain of audit events:
 *
 *   entry_hash = SHA-256(canonicalJson({
 *     seq, tenantId, eventType, actorType, actorId,
 *     resourceType, resourceId, action, payload, prevHash, createdAt
 *   }))
 *
 * The first event of a chain uses the fixed GENESIS previous hash. Because
 * each entry commits to the previous entry's hash, any retroactive edit or
 * deletion breaks verification — the chain is tamper-evident, not tamper-proof.
 */
import { canonicalJson, sha256Hex } from "./canonical";

export const GENESIS_PREV_HASH = "0".repeat(64);

export interface AuditChainEvent {
  seq: number;
  tenantId: string;
  eventType: string;
  actorType: string;
  actorId: string;
  resourceType: string;
  resourceId: string;
  action: string;
  payload: Record<string, unknown>;
  prevHash: string;
  createdAt: string; // ISO-8601
}

/** A stored chain event also carries its committed entry hash. */
export type StoredAuditChainEvent = AuditChainEvent & { entryHash: string };

export interface AuditEntryInput {
  tenantId: string;
  eventType: string;
  actorType: "human" | "agent" | "system";
  actorId: string;
  resourceType: string;
  resourceId: string;
  action: string;
  summary?: string;
  payload?: Record<string, unknown>;
  prevHash: string;
  createdAt: Date;
}

/** Compute the entry hash committed to by an audit record. Pure. */
export async function computeEntryHash(
  event: Omit<AuditChainEvent, "entryHash">,
): Promise<string> {
  const canon = canonicalJson({
    seq: event.seq,
    tenantId: event.tenantId,
    eventType: event.eventType,
    actorType: event.actorType,
    actorId: event.actorId,
    resourceType: event.resourceType,
    resourceId: event.resourceId,
    action: event.action,
    payload: event.payload,
    prevHash: event.prevHash,
    createdAt: event.createdAt,
  });
  return sha256Hex(canon);
}

export interface ChainVerificationResult {
  valid: boolean;
  events: number;
  brokenAtSeq: number | null;
  reason: string | null;
}

/**
 * Verify a tenant's chain: sequence order, previous-hash linkage and
 * recomputed entry hashes. Events must be passed in ascending seq order.
 */
export async function verifyAuditChain(
  events: StoredAuditChainEvent[],
): Promise<ChainVerificationResult> {
  if (events.length === 0) {
    return { valid: true, events: 0, brokenAtSeq: null, reason: null };
  }

  let prevHash = GENESIS_PREV_HASH;
  for (const event of events) {
    if (event.prevHash !== prevHash) {
      return {
        valid: false,
        events: events.length,
        brokenAtSeq: event.seq,
        reason: `previous-hash mismatch: expected ${prevHash.slice(0, 12)}…, found ${event.prevHash.slice(0, 12)}…`,
      };
    }
    const recomputed = await computeEntryHash(event);
    if (recomputed !== event.entryHash) {
      return {
        valid: false,
        events: events.length,
        brokenAtSeq: event.seq,
        reason: `entry-hash mismatch at seq ${event.seq}: record content does not match its committed hash`,
      };
    }
    prevHash = event.entryHash;
  }

  return { valid: true, events: events.length, brokenAtSeq: null, reason: null };
}

export interface AuditAppendInput {
  tenantId: string;
  eventType: string;
  actorType: "human" | "agent" | "system";
  actorId: string;
  resourceType: string;
  resourceId: string;
  action: string;
  summary?: string;
  payload?: Record<string, unknown>;
}

export { canonicalJson, sha256Hex };
