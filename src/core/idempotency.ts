/**
 * Idempotency support (BR-IDM-001..003).
 *
 * Write endpoints accept an `Idempotency-Key` header. The (tenant, key, endpo-
 * int) triple identifies a logical operation:
 *   - First request: executes, stores a response snapshot + request hash.
 *   - Same key + same request hash: replays the stored snapshot verbatim.
 *   - Same key + different request hash: rejected (409) — the client is reusing
 *     a key for a DIFFERENT operation, which is always a client bug.
 *
 * The hash is computed over canonical JSON so semantically equal payloads with
 * different key order replay instead of conflicting.
 */
import { canonicalHash, hashEquals } from "./canonical";

export const IDEMPOTENCY_REPLAY_HEADER = "x-idempotent-replay";

export interface IdempotencyCheck {
  mode: "execute" | "replay" | "conflict";
  reason: string;
}

/** Decide the idempotency mode for an incoming request (pure). */
export function idempotencyMode(
  existing: { requestHash: string; endpoint: string } | null,
  endpoint: string,
  requestBody: unknown,
): IdempotencyCheck {
  if (!existing) {
    return { mode: "execute", reason: "First time this key is used." };
  }
  if (existing.endpoint !== endpoint) {
    return {
      mode: "conflict",
      reason: `Idempotency key was already used for a different endpoint (${existing.endpoint}).`,
    };
  }
  return { mode: "execute", reason: "Key exists — service will compare request hashes." };
}

/** Canonical request hash for conflict detection. */
export async function requestHash(
  endpoint: string,
  requestBody: unknown,
): Promise<string> {
  return canonicalHash({ endpoint, body: requestBody ?? null });
}

/** Compare a stored hash with a computed one (BR-IDM-002). */
export function requestHashMatches(stored: string, computed: string): boolean {
  return hashEquals(stored, computed);
}

export interface IdempotentResult<T> {
  value: T;
  replayed: boolean;
}
