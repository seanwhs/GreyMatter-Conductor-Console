/**
 * Canonical serialization and deterministic hashing.
 *
 * Every cryptographic identity in Greymatter (sentence content hashes,
 * audit-chain entry hashes, idempotency request hashes, document content
 * hashes) is computed over a canonical JSON representation so that the same
 * logical value always produces the same bytes, and therefore the same hash,
 * on every machine.
 *
 * Canonical form (BR-SEN-001, BR-AUD-001):
 *  - Object keys are sorted lexicographically at every depth.
 *  - Arrays keep their order (order is meaningful for arrays).
 *  - No insignificant whitespace.
 *  - `undefined` values are dropped from objects; `null` is preserved.
 *  - Non-JSON values (functions, symbols, BigInt) are rejected: we prefer a
 *    loud failure over silent information loss.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | Json[]
  | { [key: string]: Json };

export class CanonicalizationError extends Error {
  constructor(path: string, kind: string) {
    super(`Cannot canonicalize ${kind} at ${path}`);
    this.name = "CanonicalizationError";
  }
}

/** Produce the canonical JSON string for a JSON-compatible value. */
export function canonicalJson(value: unknown, path = "$"): string {
  return serialize(value, path);
}

function serialize(value: unknown, path: string): string {
  if (value === null) return "null";

  switch (typeof value) {
    case "string":
      return JSON.stringify(value);
    case "number":
      if (!Number.isFinite(value)) {
        throw new CanonicalizationError(path, `non-finite number ${value}`);
      }
      // -0 normalizes to 0 so the two compare equal byte-for-byte.
      if (Object.is(value, -0)) return "0";
      return JSON.stringify(value);
    case "boolean":
      return value ? "true" : "false";
    case "bigint":
      throw new CanonicalizationError(path, "bigint");
    case "symbol":
    case "function":
    case "undefined":
      throw new CanonicalizationError(path, typeof value);
    case "object": {
      const obj = value as Record<string, unknown>;
      if (Array.isArray(obj)) {
        return `[${obj.map((item, i) => serialize(item, `${path}[${i}]`)).join(",")}]`;
      }
      const keys = Object.keys(obj)
        .filter((key) => obj[key] !== undefined)
        .sort();
      const body = keys
        .map((key) => `${JSON.stringify(key)}:${serialize(obj[key], `${path}.${key}`)}`)
        .join(",");
      return `{${body}}`;
    }
    default:
      throw new CanonicalizationError(path, typeof value);
  }
}

/** SHA-256 of a UTF-8 string, hex-encoded. */
export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Canonical JSON then SHA-256, the standard Greymatter identity operation. */
export async function canonicalHash(value: unknown): Promise<string> {
  return sha256Hex(canonicalJson(value));
}

/** Verify a hex SHA-256 matches arbitrary content (constant-time-ish compare). */
export function hashEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
