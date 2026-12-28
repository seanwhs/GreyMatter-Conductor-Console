| Field | Value |
|---|---|
| Title | Tutorial 08 — Gate Evidence and Overrides |
| Version | 1.0 |
| Publication date | 2026-12-28 |
| Status | Reviewed |
| Intended audience | Operators and engineers who run release gates, supply CI evidence, and decide overrides |
| Scope | Evidence provenance (live vs caller-supplied, BR-GAT-003), what a run stores (evidence JSONB and per-check rows), and the warn-only override with rationale and its 3-unit charge (BR-GAT-002, BR-CAP-002) |
| Revision history | See below |

| Version | Date       | Status   | Notes               |
|---------|------------|----------|---------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication |

# Tutorial 08 — Gate Evidence and Overrides

**Series context:** Part 8 of the Greymatter Conductor Console tutorial series; the second of the two release-gate tutorials (check types and verdict aggregation: Tutorial 07 · Deterministic gates). The series continues with the durable queue in Tutorials 09–11 and approved knowledge in Tutorial 12.

## Learning objectives

By the end of this tutorial you will be able to:

- Sort the six standard check types into the two evidence provenance classes defined by BR-GAT-003, and name the evidence key each one consumes.
- Trigger a gate run with caller-supplied `tests` and `build` evidence, both from the API and from the console form (`testsPassed` / `testsTotal` / `buildOk`).
- Read a stored run: the merged evidence JSONB on the `gate_runs` row and the per-check rows in `gate_checks`.
- Perform a warn-only override with a written rationale via `POST /api/gate-runs/[id]/override`, and account for the 3-unit `gate_override` charge against the daily review budget (BR-CAP-002).
- Explain why a `fail` verdict can never be overridden, and predict what the console returns when someone tries.

## Prerequisites

- Tutorials 06–07 or equivalent familiarity with the console's data model: Gates (`GAT-0001`), Gate runs (`RUN-0001`), Checks — plus the six check types, the fail > warn > pass aggregation rule, and `skipped` evidence from Tutorial 07.
- A running development instance (`npm run dev`) and a member with at least the `operator` role. Gate runs and overrides are operator-level writes; dev-identity auth uses the `x-dev-member-id` header (see `src/lib/auth.ts`).
- If you plan to exercise the override path: at least 3 free units in today's review budget (BR-CAP-001). Check `GET /api/capacity` before you start.

## Core concepts

### Two classes of evidence

BR-GAT-003 draws a single line through the six standard check types: evidence the console can verify about itself, and evidence it must accept from the outside. Audit-chain integrity, review capacity, spend, and knowledge staleness are internal facts. The console holds the audit chain, the review ledger, the cost entries, and the document store, so it can measure all four at the moment of the run — no screenshot, no paste, no trust in a caller's claim. Test results and build results are different: the console does not run your CI and has no compiler, and it will not pretend otherwise. `tests` and `build` evidence therefore arrives with the run request, supplied by CI or by the operator, and is stored with the run exactly as supplied.

| Check type | Evidence key | Provenance | Source |
|---|---|---|---|
| `audit_chain_intact` | `audit` | Live | `collectEvidence` — audit-chain verification |
| `review_capacity_available` | `reviewCapacity` | Live | `collectEvidence` — today's capacity snapshot |
| `budget_within_ceiling` | `spend` | Live | `collectEvidence` — today's spend summary |
| `knowledge_current` | `knowledge` | Live | `collectEvidence` — knowledge staleness |
| `tests_pass` | `tests` | Caller-supplied | CI or the operator, in the run request body |
| `build_succeeds` | `build` | Caller-supplied | CI or the operator, in the run request body |

The live collector is `collectEvidence(tenantId)` in `src/services/gates.ts`. It fills four of the six typed keys of the `GateEvidence` interface:

- `audit: { verified, events, brokenAtSeq? }` — the result of verifying the tenant's audit chain (BR-AUD-001): whether every entry hash recomputes and the linkage holds, how many events the chain holds, and — only if it is broken — the sequence number where it breaks.
- `reviewCapacity: { budgetUnits, spentUnits, warnThreshold }` — today's capacity snapshot: the daily budget, the units already spent (summed from the append-only `review_ledger`), and the warn threshold.
- `spend: { costMicros, ceilingMicros }` — today's spend total in integer micros against the daily ceiling (default 50,000,000 micros = $50.00, BR-CAP-003).
- `knowledge: { approvedDocuments, staleDocuments, expiredDocuments, maxStaleAllowed }` — knowledge staleness: an approved document counts as stale when it was approved more than 30 days ago (`knowledgeStaleness` in `src/services/gates.ts`). The live collector ships `maxStaleAllowed: 0`, so with live evidence a single stale approved document fails the `knowledge_current` check.

The caller half is smaller: `tests: { total, passed, failed }` and `build: { succeeded, durationMs? }`. Both are optional; if the caller omits them, the corresponding checks evaluate to `skipped` (Tutorial 07). This split is not an implementation detail — it is the provenance rule BR-GAT-003, and every publication in this series states it the same way: audit/capacity/spend/knowledge evidence is collected live; tests/build evidence is caller-supplied and stored with the run.

### Merge order, and why it rarely matters

`runGate` in `src/services/gates.ts` merges the two halves: live evidence first, then the caller's `externalEvidence` overrides per key. In normal operation you supply only `tests` and `build`, so the live readings pass through untouched. The merge order does mean a caller *could* supply a value for a live key; treat that as a testing convenience, not a release practice — the whole point of BR-GAT-003 is that internal facts are measured, not asserted.

### What a run stores

A run persists three things in one transaction (BR-AUD-002): a `gate_runs` row carrying the run reference (`RUN-0001`), the status, the verdict, the human-readable summary, and the **merged evidence as JSONB**; one `gate_checks` row per check with its `check_type`, `status`, `observed` values, and `message`; and the `gate.run_evaluated` audit event. Because the evidence JSONB is complete, the determinism guarantee from Tutorial 07 stays checkable forever: replay the stored evidence through the pure `evaluateGate` in `src/core/gate-engine.ts` and you must get the recorded verdict back, byte for byte.

### Statuses, verdicts, and where the override fits

The `gate_run_status` enum is `in_progress | passed | warned | failed | overridden`. The verdict column holds `pending | pass | warn | fail`. The mapping is mechanical: verdict `pass` ⇒ status `passed`, `warn` ⇒ `warned`, `fail` ⇒ `failed`. The run's `overridable` flag is true exactly when the verdict is `warn` (BR-GAT-002). An override does not change the verdict and does not re-evaluate any check: it flips the status from `warned` to `overridden`, records who did it and why, and charges for the privilege. The verdict column keeps saying `warn` — the human decision to proceed is layered on top of the machine's finding, not substituted for it.

### The override policy

BR-GAT-002 in one sentence: only `warn` verdicts are overridable, only by an `operator` or higher role, always with a written rationale, and always audited. The endpoint is `POST /api/gate-runs/[id]/override` (route file `src/app/api/gate-runs/[id]/override/route.ts`); the same route also answers `GET`, which is how the console displays a run's override information. The rationale is required — an override without a recorded reason is not an override the system will accept — and the rationale becomes part of the audited record.

Overrides are not free. The `gate_override` activity charges **3 review units** (BR-CAP-002), charged before the override is accepted: if the charge would exceed today's budget the service raises `CapacityExceededError` and the API answers 429, and the run stays `warned`. This is charge-before-accept (BR-CAP-002) applied to release decisions: overriding a gate consumes human attention, so it consumes budget.

**Warning:** the asymmetry is absolute. A `fail` verdict can never be overridden — not by the owner, not with the most eloquent rationale, not through any flag or code path. A warning is a judgment call a human may make; a failure is a fact the system will not let a human wave away. If a failed gate should not have failed, fix the evidence problem (or the gate) and run it again.

## Step-by-step walkthrough

### Step 1 — Run a gate from the API

`POST /api/gates/[id]/run` (route file `src/app/api/gates/[id]/run/route.ts`) validates the body with Zod and calls `runGate(actor, gateId, opts?)` in `src/services/gates.ts`. The body carries an optional `trigger` (default `"manual"`) and the optional `externalEvidence` object with the caller-supplied keys — in practice `tests` and `build`:

```json
{
  "trigger": "pre-release",
  "externalEvidence": {
    "tests": { "total": 122, "passed": 122, "failed": 0 },
    "build": { "succeeded": true, "durationMs": 91400 }
  }
}
```

### Step 2 — See what collectEvidence added

You supplied two keys; the stored run will contain all six. `runGate` calls `collectEvidence(tenantId)` and merges its four live keys under yours. The evidence JSONB on the run row looks like this (numbers from this series' running example):

```json
{
  "audit": { "verified": true, "events": 84 },
  "reviewCapacity": { "budgetUnits": 100, "spentUnits": 12, "warnThreshold": 80 },
  "spend": { "costMicros": 41000000, "ceilingMicros": 50000000 },
  "knowledge": { "approvedDocuments": 3, "staleDocuments": 0, "expiredDocuments": 0, "maxStaleAllowed": 0 },
  "tests": { "total": 122, "passed": 122, "failed": 0 },
  "build": { "succeeded": true, "durationMs": 91400 }
}
```

With this evidence the checks come out: `tests_pass` pass, `build_succeeds` pass, `audit_chain_intact` pass, `review_capacity_available` pass (12 spent of 100, threshold 80), `knowledge_current` pass (nothing stale), and `budget_within_ceiling` **warn** — 41,000,000 micros of spend sits at or above the warn line (`floor(50_000_000 × 0.8) = 40_000_000`, i.e. $40.00) but not above the $50.00 ceiling. Aggregation (BR-GAT-001): one warn, no fails ⇒ verdict `warn`, status `warned`, `overridable: true`.

### Step 3 — Run from the console form

The gates page (`src/app/(console)/gates/page.tsx`) offers a run form with three fields: **testsPassed**, **testsTotal**, and **buildOk**. The server action in `src/app/actions/gates.ts` submits them as the caller-supplied `tests` and `build` evidence for the run. Notice what the form does *not* ask you: there are no fields for the audit chain, spend, review capacity, or knowledge — the console measures those itself (BR-GAT-003). The form exists precisely for the two things only you can know: did the tests pass, and did the build succeed.

### Step 4 — Read the persisted run

`getGateRun` (used by the gates page) returns the run plus its checks. Each `gate_checks` row shows the observed values — for `budget_within_ceiling`, `{ costMicros, ceilingMicros, usedRatio }` — so a reviewer can recompute every status by hand from the stored evidence, months later, without access to anything else.

### Step 5 — Override the warn

Call `POST /api/gate-runs/[id]/override` with a rationale. The service works through a fixed order of gates of its own: the run must exist in your tenant (unknown id ⇒ 404); the verdict must be `warn` (anything else ⇒ rejected); the actor must hold `operator` or higher (403); the rationale must be present (400, Zod); and today's budget must cover the 3-unit charge (429, `CapacityExceededError`). Only then, in one transaction, does it flip the status to `overridden`, record the override with actor and rationale, append the audit event, and post the 3-unit charge to the append-only `review_ledger` (BR-CAP-001, BR-AUD-002).

### Step 6 — Try to override a fail

Re-run the same gate with `"build": { "succeeded": false }`. The `build_succeeds` check fails, the verdict is `fail`, the status is `failed`, and `overridable` is false. Now send the override request anyway. It is rejected — same endpoint, same rationale rules, but the warn-only rule (BR-GAT-002) short-circuits everything. The status remains `failed`, no charge is posted, and the audit chain records only the evaluation, not an override.

## A complete runnable example

This example continues Tutorial 07's world: today's spend is $41.00 (41,000,000 micros — inside the warn band; confirm with `GET /api/capacity` first), the review budget has room for the 3-unit charge, and your member has the `operator` role.

```bash
# 1. Check today's budget and spend before you spend any of it on overrides.
curl -s http://localhost:3000/api/capacity -H "x-dev-member-id: <your-member-uuid>"

# 2. Create the gate (GAT-0002 if you kept Tutorial 07's gate; GAT-0001 on a fresh tenant).
curl -s -X POST http://localhost:3000/api/gates \
  -H "content-type: application/json" \
  -H "x-dev-member-id: <your-member-uuid>" \
  -d '{
    "name": "Refund tooling release",
    "checks": [
      { "type": "tests_pass" },
      { "type": "build_succeeds" },
      { "type": "budget_within_ceiling" }
    ]
  }'

# 3. Run it with caller-supplied tests/build evidence. Live spend evidence puts
#    budget_within_ceiling in the warn band ($41.00 spent, $40.00 warn line).
curl -s -X POST http://localhost:3000/api/gates/<GAT-0002-uuid>/run \
  -H "content-type: application/json" \
  -H "x-dev-member-id: <your-member-uuid>" \
  -d '{
    "trigger": "pre-release",
    "externalEvidence": {
      "tests": { "total": 122, "passed": 122, "failed": 0 },
      "build": { "succeeded": true, "durationMs": 91400 }
    }
  }'
# → status "warned", verdict "warn", overridable true

# 4. Override the warn with a written rationale.
curl -s -X POST http://localhost:3000/api/gate-runs/<RUN-uuid>/override \
  -H "content-type: application/json" \
  -H "x-dev-member-id: <your-member-uuid>" \
  -d '{ "rationale": "Spend spike is the quarterly license renewal, reviewed and expected." }'
# → status "overridden"; 3 review units charged (gate_override, BR-CAP-002)

# 5. Confirm the charge and the audit trail.
curl -s http://localhost:3000/api/capacity -H "x-dev-member-id: <your-member-uuid>"
curl -s http://localhost:3000/api/audit/events -H "x-dev-member-id: <your-member-uuid>"

# 6. Prove fail is final: re-run with a broken build, then try to override.
curl -s -X POST http://localhost:3000/api/gates/<GAT-0002-uuid>/run \
  -H "content-type: application/json" \
  -H "x-dev-member-id: <your-member-uuid>" \
  -d '{ "externalEvidence": { "build": { "succeeded": false } } }'
# → status "failed", overridable false
curl -s -X POST http://localhost:3000/api/gate-runs/<RUN-uuid-2>/override \
  -H "content-type: application/json" \
  -H "x-dev-member-id: <your-member-uuid>" \
  -d '{ "rationale": "It is probably fine." }'
# → rejected; status stays "failed"; no charge posted
```

## Common pitfalls

- **Trying to override a fail.** The endpoint rejects it before anything else is checked. Re-run the gate after fixing the underlying problem; that is the only path from `failed` to a release.
- **Expecting the console to run your tests or build.** BR-GAT-003 again: `collectEvidence` fills `audit`, `reviewCapacity`, `spend`, and `knowledge`, never `tests` or `build`. If you supply neither, those checks are `skipped` and the gate can pass without them.
- **Omitting the rationale.** It is required, it is stored, and it is audited. "Because" is not a rationale; write what a reviewer would need in a year.
- **Forgetting the override costs budget.** 3 units, charge-before-accept. Near the daily budget ceiling your override comes back 429 and the run stays `warned`. A decision that already succeeded is not rolled back when a later charge fails (documented behavior, BR-CAP-002).
- **Confusing `overridden` with `warn`.** The status becomes `overridden`; the verdict column still says `warn`, and the check rows are untouched. The override adds a human decision; it does not rewrite the machine's.
- **Supplying live-key evidence by accident.** Caller values override per key. If you paste an `audit` block copied from another environment, you mask the console's own chain verification. Supply `tests` and `build`; let the rest be measured.

## Exercises

1. **Provenance on display.** Run a six-check gate with only `"build": { "succeeded": true }` as external evidence. Before running, write down every check's expected status (hint: `tests_pass` is `skipped`; the four live checks reflect your tenant right now). Then verify against the stored `gate_checks` rows.
2. **The override receipt.** Note today's spent units from `GET /api/capacity`, perform an override with a real rationale, and re-check: exactly 3 units more should be spent under the `gate_override` activity, the run status should be `overridden`, and `GET /api/audit/events` should show the override with your rationale and actor. Also fetch `GET /api/gate-runs/<id>/override` and confirm it reports the override information.
3. **Fail is final, audit proves it.** Force a `fail` (a `build` with `succeeded: false` is easiest), attempt an override, and confirm three things: the request is rejected, the run status is still `failed`, and today's spent units did not change — no charge for a refused action.

## Summary

Evidence for a gate run comes from two places, and BR-GAT-003 fixes which: the console measures audit-chain integrity, review capacity, spend, and knowledge staleness live through `collectEvidence` in `src/services/gates.ts`, while test and build results are supplied by the caller — through the run API's `externalEvidence` or the console form's `testsPassed` / `testsTotal` / `buildOk` fields — and stored with the run. The merged evidence JSONB and the per-check rows make every verdict replayable through the pure engine. On top of the machine's verdict sits exactly one human lever: the warn-only override (BR-GAT-002), by `operator` or higher, with a written rationale, audited, and priced at 3 review units (BR-CAP-002). Fail verdicts have no lever at all — that is the design.

## Completion checklist

- [ ] I can classify all six check types into live versus caller-supplied evidence and cite BR-GAT-003.
- [ ] I have triggered a run with `externalEvidence` and read the merged evidence JSONB and `gate_checks` rows from the stored run.
- [ ] I can name the console form's three evidence fields and say why there are only three.
- [ ] I have performed a warn-only override with a rationale and verified the 3-unit `gate_override` charge and the audit event.
- [ ] I can explain why `fail` can never be overridden, and what the API returns when it is attempted.

## Next tutorial

Tutorial 09 — [Durable tickets](tutorial-09-durable-tickets.md): Part 1 of the queue trilogy — creating tickets, the two idempotency layers, and atomic claims with `FOR UPDATE SKIP LOCKED`.
