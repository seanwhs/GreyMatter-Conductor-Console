---
Title: "Tutorial 15 — The Spend Ledger: Integer Micros, Ceilings and Cost Attribution"
Version: 1.0
Publication date: 2026-12-28
Status: Reviewed
Intended audience: Developers and operators recording and governing external spend in the Greymatter Conductor Console
Scope: BR-CAP-003 and BR-CAP-004 — fixed-precision money in integer micros, the append-only cost_entries ledger with provider/model/operation attribution, the daily spend ceiling with warn band, the spendSummary aggregates, and the budget_within_ceiling gate check
Revision history:

| Version | Date       | Status   | Notes               |
|---------|------------|----------|---------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication |

---

# Tutorial 15 — The Spend Ledger: Integer Micros, Ceilings and Cost Attribution

**Series context:** Tutorial 15 of 18 in the Greymatter Conductor Console tutorial series — the second of the Release the Boy tutorials. Tutorial 14 covered the review-unit budget that governs human attention; this one covers the money ledger that governs external spend, and the gate check that turns it into a hard stop.

## Learning objectives

By the end of this tutorial you will be able to:

- Explain why the console stores all money as integer micros (1 unit = 1,000,000 micros) and never floats, and what happens at the input boundary to keep it that way (BR-CAP-004).
- Record spend through `POST /api/costs` two ways — a float `costAmount` that is rounded at the boundary, or an exact integer `costMicros` — and attach provider, model, and operation attribution.
- Predict the day's spend status (`ok` → `warn` → `exceeded`) against the default daily ceiling of 50,000,000 micros ($50.00) with the 0.8 warn band (BR-CAP-003).
- Read the `spendSummary` aggregates (day, month, byProvider, byModel) from `GET /api/costs` and use them to answer "where did the money go".
- Wire the spend status into a gate via the `budget_within_ceiling` check and explain why an exceeded day produces a verdict that cannot be overridden.

## Prerequisites

- Tutorial 14 · Review capacity — `tutorial-14-review-capacity.md`. The spend ledger shares the Release the Boy module (`src/services/capacity.ts`, `src/core/capacity-engine.ts`) with the review-unit ledger, and Tutorial 14 explains the append-only pattern both follow.
- The gates tutorial (Tutorial 09 · Deterministic gates) for the final section, where a gate run consumes spend evidence.
- Working console with `GM_DB_DRIVER=pglite` locally or a deployed instance; dev identity via the `x-dev-member-id` header (see `src/lib/auth.ts`).
- A member with `operator` or higher for writes; reads work from `auditor` up.
- `curl` and `jq` on your command line.

## Core concepts

Release the Boy is the practice of putting hard, human-chosen limits on what the machine is allowed to consume. Tutorial 14 applied that to human attention with review units; this tutorial applies it to money. The two ledgers look alike — both are append-only, per-tenant, and summed per day — but they measure different things and you must never conflate them: a review unit is a measure of human attention charged by governance activities (BR-CAP-002), while a cost entry is real external spend stored in micros. The canon's shorthand "1 unit = 1,000,000 micros" is about money units (dollars), not review units.

**Fixed-precision money (BR-CAP-004).** All amounts in the console are integer micros: one money unit (a dollar) is 1,000,000 micros, so $50.00 is stored as `50_000_000`. Integers are exact — there is no binary-float drift to accumulate, round, or dispute. JavaScript numbers represent integers exactly up to 2^53 − 1, which is about 9 billion dollars in micros, far beyond any daily ceiling a one-person company will set. The engine helpers live in `src/core/capacity-engine.ts`:

| **Function** | Conversion | Example |
|---|---|---|
| `toMicros` | dollars (float) → integer micros | `toMicros(12.5)` → `12_500_000` |
| `fromMicros` | integer micros → dollars | `fromMicros(12_500_000)` → `12.5` |
| `formatMicros` | integer micros → display string | `formatMicros(12_500_000)` → `"$12.50"` |

The boundary rule has two halves. A float `costAmount` like `12.5` is **rounded at the boundary** — `toMicros` converts it to the nearest integer micro (`12_500_000`), absorbing the `0.30000000000000004`-style artifacts of binary floats. An exact `costMicros` value, by contrast, must already be an integer: a payload with `costMicros: 15000000.5` is **rejected**, because once storage is integers, anything fractional in storage would be corruption waiting to happen. Inside your own code, do all arithmetic in micros and convert to dollars only at the edges — input via `toMicros`, display via `fromMicros`/`formatMicros`.

**The append-only ledger with attribution.** `cost_entries` is append-only: entries are inserted, never updated or deleted, and every row carries `tenant_id` plus three attribution fields — provider, model, and operation. Attribution is what turns a total into a diagnosis: when the day blows the ceiling, `byProvider` and `byModel` tell you which combination did it. A correcting entry is a new entry, not an edit; the ledger's history is therefore complete and auditable like the review ledger and the audit chain.

**The daily ceiling and the warn band (BR-CAP-003).** Spend is summed per tenant per day and compared against a daily ceiling whose default is 50,000,000 micros — $50.00. The warn band sits at 80% of the ceiling (the 0.8 band), so the day's `capacity_status` moves through three values:

- `ok` — below 80% of the ceiling (under $40.00 against the default);
- `warn` — at or above 80% but below the ceiling ($40.00 up to but not including $50.00);
- `exceeded` — at or above the ceiling ($50.00 and up).

The word "default" in the canon signals that the ceiling is a setting, and the console's owner-managed settings surface (`src/services/settings.ts`, JSONB under the `operating` key) is where tenant configuration lives — check your tenant's settings before assuming the $50.00 default. The status is not decoration: it feeds the `budget_within_ceiling` gate check, which makes spend a first-class input to release decisions rather than a report someone reads later.

**What the console does not do.** The canon's non-goals apply here: there are no real provider integrations in v1. The console does not call an AI provider's billing API or ingest invoices automatically. Cost entries are recorded — by a human, a script you write, or an automation you operate — through `POST /api/costs`. Treat that endpoint as the integration point: it is how whatever actually spends money reports its spend into governance.

![Figure 1](#figure-1)

```mermaid
flowchart LR
    A[POST /api/costs] --> B{payload style}
    B -->|costAmount| C[toMicros: round to integer micros]
    B -->|costMicros| D{is it an integer?}
    D -->|no| E[400 rejected]
    D -->|yes| F[cost_entries append]
    C --> F
    F --> G[spendSummary: day · month · byProvider · byModel]
    G --> H[status: ok · warn · exceeded]
    H --> I[budget_within_ceiling gate check]
```

Figure 1: The path of one cost entry from request to gate check. Rounding happens only at the `costAmount` boundary; everything downstream is integer arithmetic.

What to notice: the float is quarantined at the door. Once a value is inside the ledger it is an integer micro count, and the status derivation and the gate check are pure comparisons over those counts — deterministic, explainable, and safe to re-derive from the ledger at any time.

## Step-by-step walkthrough

**Step 1 — Record a spend with a float amount.** `POST /api/costs` (writes need `operator`+; the route accepts an `Idempotency-Key` per BR-IDM-003) takes attribution plus one of the two amount fields. Send `costAmount: 12.50` with `"provider": "openai"`, `"model": "gpt-4o-mini"`, `"operation": "completion"`. At the boundary, `toMicros` rounds the dollar figure to the nearest micro and the ledger stores `12500000`. The response confirms the stored integer; `$12.50` is only ever a display form produced by `formatMicros`.

**Step 2 — Record an exact amount in micros.** When your integration already knows the exact micro count (for example, from a provider's own integer-priced billing), send `costMicros: 15000000` instead — no rounding is applied because none is needed. Then probe the guard: send `costMicros: 15000000.5` and observe HTTP 400. Non-integer micros are rejected outright (BR-CAP-004); nothing is silently floored or rounded, because an exactness claim that is not exact must fail loudly.

**Step 3 — Watch the status bands move.** The day's total is recomputed from the append-only ledger after each insert. With the default ceiling, `12500000` ($12.50) leaves the day `ok`. Add `15000000` ($15.00) twice more and the running total is `42500000` ($42.50) — past the 80% warn line at `40000000` ($40.00), so the day's status is `warn`. Add `10000000` ($10.00) and the total is `52500000` ($52.50) — `exceeded`. You crossed all three bands with four entries; no configuration was changed, the thresholds are fixed comparisons against the ceiling and its 0.8 band.

**Step 4 — Read the aggregates.** `GET /api/costs` returns the entries plus `spendSummary`, computed by the capacity service (`src/services/capacity.ts`), aggregating the ledger by day, by month, and by attribution:

```json
{
  "spendSummary": {
    "day": 52500000,
    "month": 52500000,
    "byProvider": { "openai": 52500000 },
    "byModel": { "gpt-4o-mini": 52500000 }
  },
  "status": "exceeded"
}
```

(abbreviated; field names per `src/app/api/costs/route.ts`). The `day` figure is what the ceiling compares against; `month` answers the accounting question; `byProvider` and `byModel` answer the "who did this" question. All four aggregates are sums of integer micros, so they are exact and independently re-derivable from the ledger.

**Step 5 — Wire spend into a gate.** Create (or reuse) a gate whose checks include a `budget_within_ceiling` check — see Tutorial 09 · Deterministic gates for gate creation and run mechanics. When the gate runs, the check's evidence is collected live from the system (`collectEvidence`, BR-GAT-003), so the verdict reflects the ledger as of the run, not a screenshot from earlier. The check maps the day's spend status onto its verdict: `ok` passes, `warn` warns, `exceeded` fails. Verdict aggregation (BR-GAT-001) then does the rest — any failing check fails the run — and BR-GAT-002 closes the escape hatch: a `fail` verdict can never be overridden, warn-only can. An exceeded spend day is therefore a hard stop in any release gate that includes the check.

**Step 6 — Correct, do not edit.** Suppose entry 4 was a mistake — the operation actually cost $1.00, not $10.00. There is no update or delete on `cost_entries`. Record the correction as further entries through the same endpoint so the ledger's history stays complete, and let the recomputed status follow. This is the same discipline as the review ledger and the audit chain: append-only storage makes the totals trustworthy precisely because the past cannot be rewritten.

## A complete runnable example

This script drives the walkthrough end to end: two recording styles, the non-integer rejection, all three status bands, the aggregates, and a gate run against an exceeded day. Replace the gate id and member id with your own values.

```bash
#!/usr/bin/env bash
set -euo pipefail

BASE=http://localhost:3000
MEMBER="<operator-member-id>"   # operator or higher
GATE_ID="<gate-with-budget-check>"  # a gate with a budget_within_ceiling check

post_cost() {
  curl -s -X POST "$BASE/api/costs" \
    -H "content-type: application/json" \
    -H "x-dev-member-id: $MEMBER" \
    -d "$1"
}

# 1. Float amount — rounded to integer micros at the boundary (12.50 → 12500000).
post_cost '{"provider":"openai","model":"gpt-4o-mini","operation":"completion","costAmount":12.50}'

# 2. Exact micros — stored as-is (15000000 = $15.00).
post_cost '{"provider":"openai","model":"gpt-4o-mini","operation":"completion","costMicros":15000000}'

# 3. Non-integer micros — rejected with 400 (BR-CAP-004).
curl -s -o /dev/null -w "non-integer micros → %{http_code}\n" -X POST "$BASE/api/costs" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $MEMBER" \
  -d '{"provider":"openai","model":"gpt-4o-mini","operation":"completion","costMicros":15000000.5}'

# 4. Two more entries cross warn (42500000 ≥ 40000000) and exceeded (52500000 ≥ 50000000).
post_cost '{"provider":"openai","model":"gpt-4o-mini","operation":"completion","costMicros":15000000}'
post_cost '{"provider":"openai","model":"gpt-4o-mini","operation":"completion","costAmount":10.00}'

# 5. Read the aggregates and the day's status.
curl -s "$BASE/api/costs" -H "x-dev-member-id: $MEMBER"
# → spendSummary.day 52500000; status "exceeded"   (abbreviated)

# 6. Run the gate — the budget_within_ceiling check fails on an exceeded day.
curl -s -X POST "$BASE/api/gates/$GATE_ID/run" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $MEMBER" \
  -d '{}'
# → verdict "fail"; the budget check FAILED and cannot be overridden (BR-GAT-002)
```

Expected behavior: step 3 prints `non-integer micros → 400`; after step 4 the day's status is `exceeded` at a total of `52500000` micros; step 6 returns a `fail` verdict driven by the live spend evidence.

## Common pitfalls

- **Doing float math in your own integration before the boundary.** Accumulating `0.1 + 0.2`-style totals in JavaScript and posting the result embeds drift in the request itself. Keep integer micros end to end in your code; convert once with `toMicros` only when the source data is genuinely a float.
- **Sending fractional micros and expecting rounding.** `costAmount` is rounded at the boundary, but `costMicros` must be an exact integer — `15000000.5` is a 400, not a floor. The asymmetry is deliberate: a float *is* an approximation by nature, a claimed-integer that is not is a bug.
- **Confusing review units with micros.** `document_review` charges 4 review units; that is human attention, not money, and it sums in `review_ledger` against a different budget (Tutorial 14). Money sums in `cost_entries` in micros. The two ledgers never mix.
- **Posting costs without attribution.** An entry missing provider, model, or operation still counts toward the ceiling but disappears from `byProvider`/`byModel` diagnosis. Always attribute; when a model is unknown, record the most specific value you actually know.
- **Treating `warn` as a failure.** `warn` is a signal to look, not a stop; the gate only hard-stops on `exceeded`. Use the warn band ($40.00 against the default ceiling) as the moment to check `byProvider`/`byModel` and decide whether to raise the ceiling or slow down.
- **Expecting the console to track provider billing by itself.** There are no provider integrations in v1 (a canon non-goal); `POST /api/costs` is the integration point your processes feed. Unrecorded spend is invisible to the ceiling and to the gate.
- **Looking for an edit or delete on cost entries.** The ledger is append-only. Corrections are new entries; the recomputed status follows the corrected total. If you need a "net" figure, derive it in reporting from the full entry history.

## Exercises

1. **Boundary math.** By hand, predict the stored micros for `costAmount` values `0.1`, `12.345`, `19.99`, and `0.0000005`, remembering that `toMicros` rounds to the nearest integer micro. Verify each with `POST /api/costs` (or by calling `toMicros` directly from `src/core/capacity-engine.ts` in a scratch script) and record any case where the float representation surprised you.
2. **Band sweep.** Starting from an empty day, post entries of `12500000` micros repeatedly and, after each, read `GET /api/costs`. Record the exact totals at which the status flips `ok` → `warn` and `warn` → `exceeded`. Confirm they are `40000000` and `50000000` — 80% of, and equal to, the default ceiling.
3. **Gate enforcement.** With the day exceeded, run a gate containing `budget_within_ceiling` and confirm the run verdict is `fail`. Then attempt the override endpoint (`POST /api/gate-runs/[id]/override`) and confirm it is refused — a `fail` is never overridable (BR-GAT-002). Finally, delete nothing: post a correcting entry the next day and confirm the new day starts `ok`.

## Summary

The spend ledger puts money under the same discipline as everything else in Greymatter Conductor Console: exact integers, append-only history, explicit attribution, and a hard governance hook. Entries are stored as integer micros (1 unit = 1,000,000 micros) — float `costAmount` inputs are rounded at the boundary by `toMicros`, while fractional `costMicros` values are rejected outright — and each entry names its provider, model, and operation so `spendSummary` can break the total down by day, month, provider, and model. The day's status is a pure comparison against the daily ceiling (default 50,000,000 micros, $50.00) with a 0.8 warn band: `ok` below $40.00, `warn` up to $50.00, `exceeded` at and above it. That status feeds the `budget_within_ceiling` gate check with live-collected evidence, so an exceeded day fails any gate that asks the question — and a `fail` verdict cannot be overridden. Money that matters is money that has been recorded; the ceiling only governs what flows through the ledger.

## Completion checklist

- [ ] I can state the storage rule — integer micros, 1 unit = 1,000,000 micros, never floats — and the two boundary behaviors (round `costAmount`, reject fractional `costMicros`).
- [ ] I have recorded costs both ways via `POST /api/costs` with provider/model/operation attribution and seen a fractional-micros request rejected with 400.
- [ ] I can recite the default ceiling ($50.00 = `50_000_000` micros), the 0.8 warn band, and the `ok`/`warn`/`exceeded` thresholds.
- [ ] I have read a `spendSummary` with day, month, `byProvider`, and `byModel` aggregates.
- [ ] I have seen `budget_within_ceiling` fail a gate run on an exceeded day and confirmed the fail cannot be overridden.
- [ ] I completed at least two of the three exercises.

**Next tutorial:** Tutorial 16 · Runbooks and rehearsals — `tutorial-16-runbooks-and-rehearsals.md`, where the console turns operating knowledge into checklist-bearing runbooks and auditable rehearsals.
