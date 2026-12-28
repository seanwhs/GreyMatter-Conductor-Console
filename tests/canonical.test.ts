import { describe, expect, it } from "vitest";
import { canonicalJson, sha256Hex, canonicalHash, hashEquals, CanonicalizationError } from "@/core/canonical";
import { SHA256_ABC, SHA256_EMPTY_OBJECT } from "./helpers";

describe("canonical JSON (BR-SEN-001, BR-AUD-001)", () => {
  it("sorts object keys lexicographically at every depth", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });
  it("produces no insignificant whitespace", () => {
    expect(canonicalJson({ x: [1, 2], y: "s" })).toBe('{"x":[1,2],"y":"s"}');
  });
  it("preserves array order (order is meaningful)", () => {
    expect(canonicalJson(["b", "a"])).toBe('["b","a"]');
  });
  it("drops undefined object values but keeps null", () => {
    expect(canonicalJson({ a: undefined, b: null })).toBe('{"b":null}');
  });
  it("normalizes -0 to 0", () => {
    expect(canonicalJson({ n: -0 })).toBe('{"n":0}');
  });
  it("rejects non-JSON values loudly", () => {
    expect(() => canonicalJson({ f: () => 1 })).toThrow(CanonicalizationError);
    expect(() => canonicalJson({ s: Symbol("x") })).toThrow(CanonicalizationError);
    expect(() => canonicalJson({ b: 1n })).toThrow(CanonicalizationError);
    expect(() => canonicalJson({ n: Number.NaN })).toThrow(CanonicalizationError);
    expect(() => canonicalJson({ n: Number.POSITIVE_INFINITY })).toThrow(CanonicalizationError);
  });
  it("produces identical output for semantically equal objects with different key order", () => {
    const a = canonicalJson({ statement: "s", scope: { domains: ["d1", "d2"] }, permittedTools: ["t1"] });
    const b = canonicalJson({ permittedTools: ["t1"], scope: { domains: ["d1", "d2"] }, statement: "s" });
    expect(a).toBe(b);
  });
  it("sha256Hex matches the Node crypto vector for 'abc'", async () => {
    expect(await sha256Hex("abc")).toBe(SHA256_ABC);
  });
  it("canonicalHash of empty object matches the reference vector", async () => {
    expect(await canonicalHash({})).toBe(SHA256_EMPTY_OBJECT);
  });
  it("canonicalHash is deterministic across key order", async () => {
    const h1 = await canonicalHash({ a: 1, b: 2 });
    const h2 = await canonicalHash({ b: 2, a: 1 });
    expect(h1).toBe(h2);
  });
  it("hashEquals compares without early exit on length match", () => {
    expect(hashEquals("a".repeat(64), "a".repeat(64))).toBe(true);
    expect(hashEquals("a".repeat(64), "b".repeat(64))).toBe(false);
    expect(hashEquals("short", "longer-string")).toBe(false);
  });
});
