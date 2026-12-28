---
title: "Tutorial 04 — Canonical Hashing: The Identity of a Sentence"
version: 1.0
date: 2026-12-28
status: Reviewed
audience: Developers who want to understand or re-verify how the console proves what was approved; auditors reading hash evidence in exports.
scope: The canonical JSON engine in src/core/canonical.ts, the SHA-256 test vectors in tests/helpers.ts and tests/canonical.test.ts, and the BR-SEN-001 hash rule for Sentence versions. The lifecycle states the hash is attached to are covered in Tutorial 05.
---

# Tutorial 04 — Canonical Hashing: The Identity of a Sentence

**Series context:** Part 4 of the Greymatter Conductor Console tutorial series (tutorials 01–06). Tutorial 03 created and approved `SEN-0001` and glimpsed a `content_hash` like `6463622f7ef95618…`. This tutorial opens that value up: what bytes it hashes, which differences it deliberately ignores, which differences it refuses to tolerate, and how the test suite proves all of it.

## Learning objectives

- Explain why a hash needs a *canonical* serialization before it can identify JSON content.
- Recite the seven canonical-form rules implemented in `src/core/canonical.ts`.
- State the **BR-SEN-001** rule precisely: `content_hash = SHA-256(canonicalJson({statement, scope, permittedTools}))` with `permittedTools` sorted.
- Reproduce the `SHA256_ABC` and `SHA256_EMPTY_OBJECT` test vectors from `tests/helpers.ts` with your own tools.
- Demonstrate through the API that two creates with the same content but different tool order produce the same `content_hash`.
- Distinguish content identity (the hash) from record identity (the `SEN-XXXX` reference).

## Prerequisites

- Tutorial 03 completed, or a seeded console running against a real `DATABASE_URL` with member ids available.
- Comfort with SHA-256 at the level of "it maps bytes to a 64-hex-character digest, deterministically".
- `curl` and `jq`; optionally `node` and `sha256sum` for the local vector checks.
- The canon: **BR-SEN-001** and **BR-AUD-001** in `publications/SYSTEM-REFERENCE.md` §4 — the same canonicalization machinery serves both.

## Core concepts

### The problem: JSON has many spellings of one value

SHA-256 is deterministic over *bytes*, not over *meaning*. The two strings `{"a":1,"b":2}` and `{ "b": 2, "a": 1 }` mean the same object to any JSON parser, but they are different byte sequences and therefore hash to completely different digests. JavaScript makes this worse: object key order is insertion order, so `{b: 1, a: 2}` and `{a: 2, b: 1}` — semantically identical — serialize differently. If the console hashed `JSON.stringify` output directly, "what was approved" would depend on the accidental key order of one HTTP request. That is not an identity; that is a fingerprint of formatting noise.

The fix is a canonical form: before hashing, serialize the value through rules that leave exactly one byte spelling per value. The console implements this in `src/core/canonical.ts`, a pure engine with no database dependency, exported as `canonicalJson`, `sha256Hex`, `canonicalHash`, `hashEquals` and the error type `CanonicalizationError`. It is the same engine the audit chain uses for its `entry_hash` (**BR-AUD-001**), so you are learning one mechanism that secures two tables.

### The seven rules

The header of `src/core/canonical.ts` states them; the tests in `tests/canonical.test.ts` pin them:

1. **Object keys are sorted lexicographically at every depth.** Nested objects are canonicalized before their parents, so sorting applies recursively, not just at the top level.
2. **Arrays keep their order.** Order is meaningful for arrays — a list of steps is not the same grant as its reversal. Only the one array whose order is *not* meaningful gets normalized, and that happens one level up (next rule).
3. **No insignificant whitespace.** Compact output, no spaces after separators.
4. **`undefined` is dropped from objects; `null` is preserved.** A missing value and an explicit null are different facts; canonical form keeps that distinction visible instead of letting `undefined` silently vanish.
5. **Non-JSON values are rejected.** Functions, symbols, `BigInt` and `undefined` values where a value is required raise a `CanonicalizationError`. The engine's own comment explains the philosophy: *prefer a loud failure over silent information loss*.
6. **Non-finite numbers are rejected.** JSON has no representation for `NaN` or `Infinity`; `JSON.stringify` would quietly write them as `null`, making two different values hash alike. Canonical form throws instead.
7. **`-0` normalizes to `0`.** IEEE-754 has two zeros; canonical form emits `"0"` for both so they compare equal byte-for-byte.

Two of these deserve emphasis because they are the difference between a hash you can defend and one you cannot. Rejection (rules 5–6) means the engine can never quietly collapse distinct values into one digest. Sorted keys (rule 1) means the request's key order is irrelevant — which is exactly the property the tests assert.

### The BR-SEN-001 rule

Canon §4 states it compactly; here it is with the consequences spelled out:

- A Sentence version's `content_hash` equals `SHA-256(canonicalJson({statement, scope, permittedTools}))`.
- `permittedTools` is **sorted** before hashing. Arrays keep order as a general rule, but tool order carries no meaning for a grant — `["search_documents", "draft_reply"]` and `["draft_reply", "search_documents"]` are the same permission set, so the engine normalizes them and the two spellings share one hash.
- The hash is independent of input key order (explicitly tested): `{statement, scope, permittedTools}` and any other key arrangement hash identically.

Combined with **BR-SEN-002** (every content change creates a new immutable version row; versions are never edited), this gives the console a clean chain of custody: the set of version rows for a Sentence is exactly the set of content hashes it has ever had, and an approval can bind one of them by value.

Note the naming convention the style guide mandates: in database and JSON contexts the field is `content_hash` (and on an approval, `approved_hash`); in TypeScript contexts it is `contentHash` / `approvedHash`. This tutorial stays in the JSON convention because that is what the API shows.

### Identity of content versus identity of record

A `content_hash` says "this exact content"; a reference like `SEN-0001` says "this record in this tenant". They are deliberately different. Two create requests with identical content produce two Sentence records (different references, both `v1`) that carry the *same* `content_hash`. That is a feature, not a duplication bug: the hash answers "what was approved", the reference answers "which instruction record is it attached to". If you want replay protection at the API level, that is a separate mechanism — write endpoints accept an `Idempotency-Key` header (**BR-IDM-003**), which replays the first response instead of creating a second record.

## Step-by-step walkthrough

### 1. Reproduce the test vectors locally

`tests/helpers.ts` pins two SHA-256 answers verified against Node crypto:

```ts
export const SHA256_ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
export const SHA256_EMPTY_OBJECT = "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a";
```

`SHA256_ABC` is the digest of the bytes `abc` — the classic known-answer test proving the hashing helper itself is correct. `SHA256_EMPTY_OBJECT` is the digest of the canonical JSON of an empty object, which is exactly the two bytes `{}` (no whitespace to remove, no keys to sort). Confirm both with your own tools:

```bash
printf '%s' 'abc' | sha256sum
# ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  -

printf '%s' '{}' | sha256sum
# 44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a  -
```

`tests/canonical.test.ts` asserts `sha256Hex("abc")` equals `SHA256_ABC` and `canonicalHash({})` equals `SHA256_EMPTY_OBJECT`. When those two pass, everything above them rests on a verified floor.

### 2. See the canonical form with your own eyes

The suite's first expectations are literal strings. From `tests/canonical.test.ts`:

```ts
expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
expect(canonicalJson({ x: [1, 2], y: "s" })).toBe('{"x":[1,2],"y":"s"}');
```

Read the first one twice: `b` was declared before `a` at the top level, and inside the nested object `d` came before `c` — both came out sorted (`{"a":{"c":3,"d":2},"b":1}`). The second one shows the array keeping its order while the object's keys get sorted. These two lines are rules 1–3 in executable form.

### 3. Prove key-order independence through the API

Create the same Sentence twice as Sam, changing only the order of the object keys and the tool list:

```bash
BASE=http://localhost:3000
BODY_A='{"statement":"Rotate the staging API key every 30 days.",
         "scope":{"domains":["staging.example.com"],"environment":"staging"},
         "permittedTools":["search_documents","draft_reply"]}'
BODY_B='{"permittedTools":["draft_reply","search_documents"],
         "scope":{"environment":"staging","domains":["staging.example.com"]},
         "statement":"Rotate the staging API key every 30 days."}'

ID_A=$(curl -s -X POST $BASE/api/sentences -H "x-dev-member-id: $SAM" \
  -H "Content-Type: application/json" -d "$BODY_A" | jq -r '.id')
ID_B=$(curl -s -X POST $BASE/api/sentences -H "x-dev-member-id: $SAM" \
  -H "Content-Type: application/json" -d "$BODY_B" | jq -r '.id')

curl -s "$BASE/api/sentences/$ID_A" -H "x-dev-member-id: $SAM" | jq -r '.versions[0].content_hash'
curl -s "$BASE/api/sentences/$ID_B" -H "x-dev-member-id: $SAM" | jq -r '.versions[0].content_hash'
```

The two hashes print identically, despite the requests differing in key order and tool order. The references differ (`SEN-0002`, `SEN-0003`, whatever your counter says) — same content identity, different record identities. This is the API-scale version of the suite's `canonicalHash is deterministic across key order` expectation, which hashes `{a: 1, b: 2}` and `{b: 2, a: 1}` and requires equality.

### 4. Confirm what *does* change the hash

Three edits move the hash; one does not:

- Changing `statement` — even a comma — changes the hash. The statement is the instruction; its bytes are the identity.
- Changing `scope` — either a domain in the array or the `environment` (`production` → `staging`) — changes the hash. Note the domain array itself keeps order; adding a domain is a content change, reordering the same domains is also a content change, because array order is meaningful.
- Adding or removing a tool changes the hash; **reordering** the same tools does not (rule 2 plus the sort in **BR-SEN-001**).

Try the third case with the single-Sentence GET after Tutorial 05's revise action, or simply re-run step 3 with an added tool and watch the hash diverge.

### 5. Know where the engine is *not* allowed to fail

Because `CanonicalizationError` is a thrown, typed error, a value that cannot be canonically represented never becomes a hash. You cannot smuggle a `NaN` through a JSON API (JSON cannot express it), but you can meet the error through the TypeScript engine directly — and Exercise 3 asks you to. The design point: an error at hashing time is a bug you fix today; a silent `null` substitution is a hash collision you discover never.

## A complete runnable example

Compute a Sentence's hash *outside* the console and compare it to the API's answer. The canonicalization rules are small enough to reproduce in a short script:

```bash
# canonical JSON: sorted keys at every depth, no whitespace, drop undefined
node -e '
const canon = (v) => {
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  if (v && typeof v === "object") {
    return "{" + Object.keys(v).sort()
      .filter((k) => v[k] !== undefined)
      .map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
  }
  return JSON.stringify(v);   // demo: real input is plain strings/arrays
};
const content = {
  statement: "Rotate the staging API key every 30 days.",
  scope: { domains: ["staging.example.com"], environment: "staging" },
  permittedTools: ["draft_reply", "search_documents"],   // unsorted on purpose
};
console.log(canon(content));' | tee /tmp/canonical-demo.json | sha256sum
```

Then create that Sentence through the API (permittedTools in the unsorted order above) and compare:

```bash
curl -s -X POST http://localhost:3000/api/sentences \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"statement":"Rotate the staging API key every 30 days.",
       "scope":{"domains":["staging.example.com"],"environment":"staging"},
       "permittedTools":["draft_reply","search_documents"]}' \
  | jq -r '.id' | xargs -I{} curl -s "http://localhost:3000/api/sentences/{}" \
      -H "x-dev-member-id: $SAM" | jq -r '.versions[0].content_hash'
```

The digest from `sha256sum` matches the `content_hash` the API reports (the demo script is a simplified re-implementation for teaching; the authoritative engine is `src/core/canonical.ts`, and the full test suite is the check). Running the suite directly is one command:

```bash
npx vitest run tests/canonical.test.ts
```

## Common pitfalls

- **Equating `JSON.stringify` with canonical JSON.** `JSON.stringify` preserves insertion order and silently writes `NaN` and `Infinity` as `null` — two different values can hash alike. Canonical form sorts keys and refuses non-finite numbers outright.
- **Assuming arrays are reordered too.** Arrays keep their order in canonical JSON; order is meaningful. Only `permittedTools` is sorted, and only for hashing, because tool *order* carries no meaning in a grant.
- **"Fixing" a hash by editing the version row.** Forbidden by **BR-SEN-002** — versions are never edited; a content change creates `v(N+1)`. If a hash surprises you, the hash is telling you the truth about the content.
- **Using the hash as a record id.** Same content on two records yields the same `content_hash` with different `SEN-XXXX` references. Replay protection belongs to `Idempotency-Key` (**BR-IDM-003**), not to the hash.
- **Truncating hashes in stored evidence.** An ellipsis is fine in prose (`44136fa355b3…`) because the cut is visible; it is never acceptable in a comparison, a spreadsheet column or an export note you plan to diff later.
- **Comparing hashes by eye.** Two 64-character hex strings differing in one character look identical to a human. Use the engine's `hashEquals` or an exact string comparison in code.

## Exercises

1. **Predict, then verify.** For the Sentence from step 3, predict whether each of these changes the `content_hash`: (a) `environment` `staging` → `development`; (b) reordering `scope.domains`; (c) reordering `permittedTools`; (d) adding one domain. Verify by creating variants through the API and comparing the v1 hashes.
2. **Run the canonical suite and read it line by line.** `npx vitest run tests/canonical.test.ts`. Then open the file and locate: the sorted-keys expectation, the whitespace expectation, the two vector expectations (`SHA256_ABC`, `SHA256_EMPTY_OBJECT`) and the key-order determinism expectation. Write down which **BR-SEN-001** clause each one pins.
3. **Meet the loud failure.** In a scratch Node script (outside the repository's import graph is fine), import nothing and simply reason it first: what should `canonicalJson({ a: Number.NaN })` do, and what would `JSON.stringify({ a: NaN })` produce instead? Then check `src/core/canonical.ts` for the `CanonicalizationError` on non-finite numbers and write one paragraph on which console guarantee would break if the engine silently wrote `null`.

## Summary

A hash is only as good as the serialization under it. Greymatter's canonical JSON — sorted keys at every depth, arrays ordered, no whitespace, `undefined` dropped while `null` is preserved, `-0` normalized to `0`, and `NaN`, `BigInt`, symbols and functions rejected with a thrown `CanonicalizationError` — guarantees one byte spelling per value, so `SHA-256` over it becomes a defensible identity. **BR-SEN-001** applies that engine to `{statement, scope, permittedTools}` with tools sorted, which is why two creates with different key order and different tool order reported the same `content_hash` in this tutorial, and why the suite pins the behavior with the `SHA256_ABC` and `SHA256_EMPTY_OBJECT` vectors from `tests/helpers.ts`. You also separated content identity (the hash) from record identity (`SEN-XXXX`), which is the distinction approvals will lean on next: an approval does not approve "the idea", it approves one hash — and Tutorial 05 shows exactly where that binding is written.

## Completion checklist

- [ ] I can list the seven canonical-form rules without looking.
- [ ] I can state **BR-SEN-001** including the tool-sorting clause.
- [ ] I reproduced `SHA256_ABC` and `SHA256_EMPTY_OBJECT` with my own tools.
- [ ] I demonstrated hash equality across key order and tool order through the API.
- [ ] I can explain why `NaN` must throw rather than become `null`.
- [ ] I know the difference between a `content_hash` and a `SEN-XXXX` reference.

**Next tutorial:** [tutorial-05-versioning-and-approvals.md](tutorial-05-versioning-and-approvals.md) — the draft → `pending_approval` → approved/rejected lifecycle, and how an approval binds `approved_version` and `approved_hash`.

## Revision history

| Version | Date       | Status   | Notes                     |
|---------|------------|----------|---------------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication       |
