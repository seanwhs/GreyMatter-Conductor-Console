| Field | Value |
|---|---|
| Title | Tutorial 07 — Deterministic Gates: Conducting the Vibe |
| Version | 1.0 |
| Publication date | 2026-12-28 |
| Status | Reviewed |
| Intended audience | Operators and engineers configuring and running release gates |
| Scope | The six standard checks, verdict aggregation, skipped evidence, fail-closed behavior, and the determinism guarantee (BR-GAT-001) |
| Revision history | See below |

| Version | Date       | Status   | Notes               |
|---------|------------|----------|---------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication |

# Tutorial 07 — Deterministic Gates: Conducting the Vibe

**Series context:** Part 7 of the Greymatter Conductor Console tutorial series; this is the first of three tutorials on release gates (runs and evidence: Tutorial 08; queue operations: Tutorials 09–11; knowledge: Tutorial 12).

## Learning objectives

By the end of this tutorial you will be able to:

- Name the six standard check types and explain what evidence each one consumes.
- Predict the verdict of any gate run from its checks and evidence, using the fail > warn > pass aggregation rule (BR-GAT-001).
- Explain why missing evidence produces a `skipped` check rather than a failure, and why unknown check types fail closed.
- Walk through `src/core/gate-engine.ts` and the gate run endpoint `POST /api/gates/[id]/run`.
- Describe what "deterministic" means for a release decision and why the engine is a pure function.

## Prerequisites

- Tutorial 06 or equivalent familiarity with the console's data model: Gates (`GAT-0001`), Gate runs (`RUN-0001`), and Checks.
- A running development instance (`npm run dev`) and a member with at least the `operator` role, since gate creation and gate runs are operator-level writes.
- Basic comfort reading TypeScript. The engine is under 300 lines and we will read all of it.

## Core concepts

A Gate is a named list of checks stored in the `gates` table as JSONB (`gates.checks`). Each check definition is a `GateCheckDefinition`: a `type` plus optional `warnThreshold` and `failThreshold`. A Gate run is one evaluation of a gate against evidence at a moment in time, persisted in `gate_runs` with status `passed`, `warned`, `failed`, or (after an override, Tutorial 08) `overridden`.

The six standard check types, in the canonical order defined by `STANDARD_CHECK_TYPES` in `src/core/gate-engine.ts`, are:

| # | Check type | Evidence consumed | Verdict logic (simplified) |
|---|------------|-------------------|----------------------------|
| 1 | `tests_pass` | `tests: { total, passed, failed }` | all passed → pass; any failed → fail; else compare pass ratio to `warnThreshold` |
| 2 | `build_succeeds` | `build: { succeeded, durationMs? }` | `succeeded === true` → pass, else fail |
| 3 | `audit_chain_intact` | `audit: { verified, events, brokenAtSeq? }` | `verified === true` → pass, else fail |
| 4 | `budget_within_ceiling` | `spend: { costMicros, ceilingMicros }` | over ceiling → fail; inside the warning band (default 80%) → warn; else pass |
| 5 | `review_capacity_available` | `reviewCapacity: { budgetUnits, spentUnits, warnThreshold }` | over budget → fail; at/above `warnThreshold` → warn; else pass |
| 6 | `knowledge_current` | `knowledge: { staleDocuments, expiredDocuments, maxStaleAllowed }` | stale+expired over `maxStaleAllowed` → fail; any stale → warn; else pass |

Evidence is typed: the `GateEvidence` interface in `src/core/gate-engine.ts` has exactly these six optional keys. A check whose evidence key is absent evaluates to `skipped` — the console does not guess. A check the engine does not recognize at all (a `type` outside the six) evaluates to `fail` with the message "Unknown check type — engine cannot evaluate it." That is the fail-closed rule: a gate the engine cannot evaluate must never silently pass.

Verdict aggregation is a fixed ordering. In `evaluateGate`:

```typescript
const hasFail = evaluated.some((c) => c.status === "fail");
const hasWarn = evaluated.some((c) => c.status === "warn");
const verdict: GateVerdict = hasFail ? "fail" : hasWarn ? "warn" : "pass";
```

Any `fail` ⇒ verdict `fail`. No `fail` but some `warn` ⇒ `warn`. Only `pass` and `skipped` ⇒ `pass`. The run's `overridable` flag is true exactly when the verdict is `warn` (BR-GAT-002, Tutorial 08).

The determinism guarantee: `evaluateGate` is a pure function. Same checks + same evidence ⇒ same verdict, same check statuses, same summary strings — no I/O, no clock, no randomness. That is what makes a release decision reproducible and auditable months later: the evidence JSONB stored on the run row, replayed through the engine, must produce the recorded verdict. The pure engine lives in `src/core/gate-engine.ts` and is covered by `tests/gate-engine.test.ts`; all I/O (collecting evidence, persisting the run, auditing) lives in `src/services/gates.ts`.

**Note:** `skipped` is deliberately counted as "not a failure." A gate configured with only `tests_pass` and `build_succeeds`, run without either piece of evidence, passes with two skipped checks. If you want a gate that refuses to pass without evidence, do not omit the evidence — supply it (Tutorial 08 shows who supplies what).

## Step-by-step walkthrough

### Step 1 — Define a gate

`POST /api/gates` (or the server action in `src/app/actions/gates.ts`) calls `createGate` in `src/services/gates.ts`. The service requires the `operator` role, rejects an empty check list ("A gate must define at least one check."), and rejects any check type outside the six known types before writing. It allocates a sequential reference `GAT-0001` via `nextSeqReference`, inserts the row with `checks` as JSONB, and appends a `gate.created` audit event in the same transaction (BR-AUD-002).

### Step 2 — Trigger a run

`POST /api/gates/[id]/run` (route file `src/app/api/gates/[id]/run/route.ts`) validates the body with Zod and calls `runGate(actor, gateId, opts?)` in `src/services/gates.ts`. The opts carry an optional `trigger` (defaults to `"manual"`) and optional caller-supplied evidence.

### Step 3 — Evidence meets the engine

`runGate` merges live evidence from `collectEvidence(tenantId)` with the caller's `externalEvidence` — live values first, caller values override per key. Then it calls the pure `evaluateGate(gate.checks, evidence)`. The engine maps every check definition through `evaluateCheck` (the six-case switch plus the fail-closed `default`), computes statuses, and aggregates.

### Step 4 — Persist and audit

If the verdict is `pass` the run status is `passed`; `warn` ⇒ `warned`; `fail` ⇒ `failed`. Inside one transaction the service allocates `RUN-0001`, inserts the `gate_runs` row (verdict, evidence JSONB, summary), inserts one `gate_checks` row per check (`check_type`, `status`, `observed`, `message`), and appends a `gate.run_evaluated` audit event whose summary reads, for example, `Gate GAT-0001 run RUN-0001: WARN — 1 warning(s), no failures.`

### Step 5 — Read the results

`GET /api/gates` lists gates, and `getGateRun` (used by the console UI on `src/app/(console)/gates/page.tsx`) returns the run plus its checks. Each check row shows the observed values — for `budget_within_ceiling`, `{ costMicros, ceilingMicros, usedRatio }` — so a reviewer can recompute the verdict by hand.

### Reading the engine's edge cases

- `tests_pass`: `allPassed = total > 0 && failed === 0 && passed === total`. Ten tests, one skipped, zero failed gives `passRatio = 0.9`; with the default `warnThreshold` of `1` that is a `warn`, not a pass. Two skipped tests give `0.8` — below the default threshold, so `fail`.
- `budget_within_ceiling`: the warn line is `Math.floor(ceilingMicros * warnRatio)` with `warnRatio` defaulting to `0.8`. Spend strictly above `ceilingMicros` fails; spend at or above the warn line warns.
- `knowledge_current`: `stale = staleDocuments + expiredDocuments`; `stale > maxStaleAllowed` fails. The live collector ships `maxStaleAllowed: 0`, so with live evidence a single stale approved document (approved more than 30 days ago, per `knowledgeStaleness` in `src/services/gates.ts`) fails the check. The engine's warn band (`stale === 0 ? "pass" : "warn"`) is reachable only when evidence is supplied with a more permissive `maxStaleAllowed`.

## A complete runnable example

This example creates a gate with three checks, runs it, and inspects the verdict. It assumes the dev server is running and your member has the `operator` role; replace the member id with a real one from your tenant (dev-identity auth uses the `x-dev-member-id` header — see `src/lib/auth.ts`).

```bash
# 1. Create a gate with three checks (JSONB stored verbatim on the gate).
curl -s -X POST http://localhost:3000/api/gates \
  -H "content-type: application/json" \
  -H "x-dev-member-id: <your-member-uuid>" \
  -d '{
    "name": "Refund tooling release",
    "description": "Gate before enabling the refund workflow",
    "checks": [
      { "type": "tests_pass" },
      { "type": "build_succeeds" },
      { "type": "audit_chain_intact" }
    ]
  }'
# → { "reference": "GAT-0001", "checks": [ ... ], "active": true, ... }

# 2. Run it. Live audit evidence is collected server-side; tests and build
#    evidence must be supplied by the caller (BR-GAT-003).
curl -s -X POST http://localhost:3000/api/gates/<GAT-0001-uuid>/run \
  -H "content-type: application/json" \
  -H "x-dev-member-id: <your-member-uuid>" \
  -d '{
    "trigger": "pre-release",
    "externalEvidence": {
      "tests": { "total": 122, "passed": 122, "failed": 0 },
      "build": { "succeeded": true, "durationMs": 91400 }
    }
  }'
# → verdict "pass", status "passed", checks:
#   tests_pass            pass   "All 122 tests passed."
#   build_succeeds        pass   "Production build succeeded."
#   audit_chain_intact    pass   "Audit chain intact across 84 events."

# 3. Prove determinism: omit the build evidence and re-run.
curl -s -X POST http://localhost:3000/api/gates/<GAT-0001-uuid>/run \
  -H "content-type: application/json" \
  -H "x-dev-member-id: <your-member-uuid>" \
  -d '{ "externalEvidence": { "tests": { "total": 122, "passed": 122, "failed": 0 } } }'
# → build_succeeds evaluates to skipped ("No build evidence provided."),
#   audit_chain_intact still passes on live evidence, verdict stays "pass".

# 4. Verify the run's stored checks.
curl -s http://localhost:3000/api/gates -H "x-dev-member-id: <your-member-uuid>"
```

You can also exercise the pure engine directly, which is exactly what `tests/gate-engine.test.ts` does:

```typescript
import { evaluateGate, STANDARD_CHECK_TYPES } from "@/core/gate-engine";

const evaluation = evaluateGate(
  [{ type: "tests_pass" }, { type: "knowledge_current" }],
  {
    tests: { total: 10, passed: 9, failed: 0 },
    knowledge: { approvedDocuments: 3, staleDocuments: 0, expiredDocuments: 0, maxStaleAllowed: 0 },
  },
);
// evaluation.verdict === "warn"  (tests_pass warn at ratio 0.9)
// evaluation.overridable === true
```

## Common pitfalls

- **Treating `skipped` as a failure.** Missing evidence is not a fail; it is a skip, and skips do not block a pass. If your release policy requires evidence, make sure the evidence is actually supplied with the run.
- **Inventing a seventh check type.** `createGate` rejects unknown types at gate creation, and the engine fails closed at evaluation. There is no plugin mechanism in v1; the six types are the whole vocabulary.
- **Confusing run status with verdict.** The `gate_run_status` enum is `in_progress | passed | warned | failed | overridden`; the verdict column holds `pending | pass | warn | fail`. A `warned` run carries verdict `warn` and is overridable; a `failed` run never is.
- **Expecting thresholds to change the fail lines.** `warnThreshold` only moves the warn band (tests pass ratio, spend ratio). Hard fail lines — any failed test, `succeeded: false`, `verified: false`, spend over ceiling, spent units over budget, staleness over `maxStaleAllowed` — are fixed by the engine.
- **Assuming the live collector invents test results.** It does not (BR-GAT-003). `collectEvidence` in `src/services/gates.ts` fills `audit`, `reviewCapacity`, `spend`, and `knowledge`; `tests` and `build` are only present if the caller supplies them.

## Exercises

1. **Predict, then check.** A gate has all six checks. Evidence: `tests { total: 100, passed: 97, failed: 0 }` (default thresholds), no build evidence, live audit verified with 210 events, spend 41,000,000 micros against the default 50,000,000 ceiling, review capacity spent 78 of 100 with warn threshold 80, knowledge 0 stale. Write down each check status and the verdict before running anything; then verify with `evaluateGate` in a scratch test file.
2. **Fail closed.** Insert a check with type `"deploy_freezes"` directly in the database (the API will refuse it) and run the gate through the service. Confirm the check evaluates to `fail` with message "Unknown check type — engine cannot evaluate it." and the verdict is `fail`.
3. **Determinism proof.** Run the same gate twice in a row with identical external evidence and no system changes in between. Compare the `observed` JSON of every check across the two runs; only the timestamps and references should differ.

## Summary

A gate is a list of typed checks; a gate run is a deterministic evaluation of typed evidence against them. The engine in `src/core/gate-engine.ts` aggregates statuses with the fixed rule fail > warn > pass, treats missing evidence as `skipped`, and fails closed on anything it cannot evaluate (BR-GAT-001). Live evidence (audit chain, spend, review capacity, knowledge staleness) is collected by the server; test and build evidence arrives from the caller. The verdict and every check's observed values are persisted on the run and audited, so any release decision can be replayed and recomputed later, byte for byte.

## Completion checklist

- [ ] I can list the six standard check types and the evidence key each consumes.
- [ ] I can state the aggregation rule (BR-GAT-001) and compute a verdict by hand.
- [ ] I can explain why `skipped` exists and what fail closed means for unknown checks.
- [ ] I have created a gate with `POST /api/gates` and run it with `POST /api/gates/[id]/run`.
- [ ] I can point to the pure engine (`src/core/gate-engine.ts`) versus the service layer (`src/services/gates.ts`) and say why the split matters for determinism.

## Next tutorial

Tutorial 08 — [Gate evidence and overrides](tutorial-08-gate-evidence-and-overrides.md): who supplies which evidence, how to create runs in practice, and the warn-only override with rationale and its 3-unit charge.
