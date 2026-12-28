---
Title: "Tutorial 14 — Review Capacity: Budgeting Human Attention"
Version: 1.0
Publication date: 2026-12-28
Status: Reviewed
Intended audience: Operators configuring the daily review budget, and developers wiring new governance activities into the charge path
Scope: BR-CAP-001 and BR-CAP-002 — the review-units ledger, charge-before-accept, the unit cost table, CapacityExceededError → HTTP 429, daily materialization, and the warn threshold
Revision history:

| Version | Date       | Status   | Notes               |
|---------|------------|----------|---------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication |

---

# Tutorial 14 — Review Capacity: Budgeting Human Attention

**Series context:** Tutorial 14 of 18 in the Greymatter Conductor Console tutorial series — the first of two on Release the Boy (capacity and spend), followed by Tutorial 15 on the money ledger.

## Learning objectives

By the end of this tutorial you will be able to:

- Explain how review units are recorded in the append-only `review_ledger` table and summed per day (BR-CAP-001).
- Apply the charge-before-accept rule (BR-CAP-002): the budget is checked **before** a governance action is accepted, and an over-budget action throws `CapacityExceededError`, which the API maps to HTTP 429.
- Recite the default unit costs (sentence_approval 5, sentence_rejection 2, document_review 4, dead_letter_review 8, gate_override 3, handover_rehearsal 10, reserved_action_authorization 5) and the default budget (100 units/day, warn at 80).
- Describe how the `review_capacity` row is materialized per (tenant, day) on demand.
- Explain why a decision that already succeeded is not rolled back when its charge fails.

## Prerequisites

- Tutorial 13 — the answer path, which itself is free to call but sits next to activities that are not.
- Owner access to change operating settings (`PUT /api/settings` requires `owner`), or the default settings.
- The repository checked out, so you can read `src/services/capacity.ts` and `src/core/capacity-engine.ts` alongside this tutorial.

## Core concepts

Human attention is the scarcest resource in a one-person AI company. Every governance decision — approving a Sentence, reviewing a document, recovering a dead letter — consumes minutes of your day. The console treats that attention as a **budget measured in review units**, and refuses governance work that would exceed it instead of silently borrowing from tomorrow. That is the whole idea behind Release the Boy: capacity limits are enforced, not observed.

**The ledger (BR-CAP-001).** Every charged activity appends a row to `review_ledger` (`src/db/schema.ts`): the tenant, the day (`YYYY-MM-DD`), the activity type, the units charged, a reference (type + id) to what was acted on, and a note. The ledger is append-only — nothing edits or deletes a charge. There is no running counter to corrupt; the day's consumption is always recomputed as `sum(units)` over that day's rows, which `capacitySnapshot` in `src/services/capacity.ts` does with a SQL aggregate.

**Materialization.** The `review_capacity` table holds one row per (tenant, day) with the budget and warn threshold that were in force. It is **materialized on demand**: the first time anyone touches capacity on a given day, `capacitySnapshot` inserts the row (`onConflictDoNothing`) using the current settings. If no row exists yet for today, reading `GET /api/capacity` creates it. The status, however, is always computed live from the settings and the ledger sum, not from the materialized row.

**Status: ok / warn / exceeded.** The pure function `capacityStatus(budgetUnits, spentUnits, warnThreshold)` in `src/core/capacity-engine.ts` returns three states: `exceeded` when `spentUnits > budgetUnits`; `warn` when `spentUnits >= warnThreshold`; `ok` otherwise. It also returns a `usedRatio` rounded to three decimals and a human message, e.g. `Review units 85/100 — warning threshold 80 reached.` With the defaults — `capacityBudgetUnits: 100`, `capacityWarnThreshold: 80` — the warn band is the last 20 units of the day.

**Charge-before-accept (BR-CAP-002).** Governance activities call `chargeReviewUnits(actor, activityType, referenceType, referenceId, tx?, opts?)`. The function looks up the unit cost from `settings.reviewUnits[activityType]` (defaulting to 0 for unknown activities), takes a snapshot of today's consumption, and asks `canAffordUnits` whether `spentUnits + requestedUnits <= budgetUnits`. If not, it throws `CapacityExceededError` **before** inserting anything — the rejection reason is concrete: `Action costs 5 units but only 3 remain today.` The API layer (`src/lib/api.ts`) maps this error class to HTTP **429**. Only after the affordability check passes is the ledger row inserted, and the after-snapshot is returned to the caller.

**Charge failure after success.** A deliberate, documented behavior: several services charge *outside* their main transaction with `.catch(() => undefined)` (see `addDocumentVersion` in `src/services/memory.ts` or `recordRehearsal` in `src/services/handover.ts`). If the decision itself succeeded but the charge then failed, the decision is **not** rolled back — you are never left with an approved document and no record of the approval. The canon lists this under BR-CAP-002 as documented behavior. The same pattern is why the pure engine also guards negative requests: `canAffordUnits` rejects `requestedUnits < 0` outright.

## Step-by-step walkthrough

**Step 1 — Read the cost table.** The defaults live in `DEFAULT_SETTINGS` in `src/services/settings.ts`:

| Activity | Default units |
|---|---|
| `sentence_approval` | 5 |
| `sentence_rejection` | 2 |
| `document_review` | 4 |
| `dead_letter_review` | 8 |
| `gate_override` | 3 |
| `handover_rehearsal` | 10 |
| `reserved_action_authorization` | 5 |

With a 100-unit budget, a day allows 20 sentence approvals, or 12 document reviews plus 13 dead-letter reviews, and so on. An owner can override any cost or the budget via `PUT /api/settings` with the `reviewUnits` patch object.

**Step 2 — Watch a day fill up.** Approve sentences through the normal flow. Each approval calls `chargeReviewUnits(actor, "sentence_approval", "sentence", sentenceId)` and appends one ledger row. After 16 approvals you have spent 80 units: `GET /api/capacity` now reports `status: "warn"`. Approvals keep working — warn does not block, it tells you to slow down.

**Step 3 — Hit the wall.** The 20th approval spends the last units. The 21st: `capacitySnapshot` reports `spentUnits: 100`, `canAffordUnits` returns `{ allowed: false, reason: "Action costs 5 units but only 0 remain today." }`, `chargeReviewUnits` throws `CapacityExceededError`, and the API responds **429** with that reason. Governance work pauses. Nothing was half-written: the check happens before the ledger insert and before the approval itself.

**Step 4 — Inspect the records.** `GET /api/capacity` returns today's snapshot (`day`, `budgetUnits`, `spentUnits`, `warnThreshold`, `status`). `GET /api/overview` surfaces capacity alongside spend. The ledger itself is exported in every evidence bundle (`review_ledger` array in `src/services/exports.ts`) and each charge produced its own audit event in the tenant chain (see Tutorial 18).

**Step 5 — Reset by midnight, not by luck.** Budgets are per day, keyed by `day = new Date().toISOString().slice(0, 10)` in `src/services/capacity.ts`. A new calendar day starts a fresh sum; there is no rollover of unused units and no carry-over of debt. The engine's doc comment says it plainly: governance work must stop when a ceiling is exhausted instead of silently borrowing from tomorrow.

**Step 6 — The bypass hatch.** `chargeReviewUnits` accepts `opts?: { note?: string; bypass?: boolean }`. `bypass: true` skips the affordability check but still records the charge — reserved for recovery situations, used sparingly, and always visible in the ledger.

## A complete runnable example

This TypeScript snippet drives the pure engine exactly as the service does. Save it as `scripts/demo-review-capacity.ts` and run it with `npx tsx scripts/demo-review-capacity.ts`.

```typescript
import { capacityStatus, canAffordUnits } from "../src/core/capacity-engine";

const BUDGET = 100;   // settings.capacityBudgetUnits default
const WARN = 80;      // settings.capacityWarnThreshold default

// Simulate a day of approvals at 5 units each (sentence_approval).
const costs = [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5]; // 21 attempts
let spent = 0;

for (let i = 0; i < costs.length; i++) {
  const affordability = canAffordUnits(BUDGET, spent, costs[i]); // charge-before-accept
  if (!affordability.allowed) {
    console.log(`attempt ${i + 1}: CapacityExceededError → 429 (${affordability.reason})`);
    continue;
  }
  spent += costs[i];
  const snap = capacityStatus(BUDGET, spent, WARN);
  console.log(`attempt ${i + 1}: charged 5, spent ${spent}, status ${snap.status} — ${snap.message}`);
}
```

Expected output: attempts 1–16 charge normally; attempt 17 prints `status warn — Review units 85/100 — warning threshold 80 reached.`; attempt 21 is rejected with `Action costs 5 units but only 0 remain today.` — the API would map that throw to HTTP 429.

## Common pitfalls

- **Treating warn as a blocker.** Warn is advisory; only `spentUnits > budgetUnits` blocks. If you need a hard stop earlier, lower the budget rather than misreading the warn status.
- **Expecting the warn threshold to be a percentage.** `capacityWarnThreshold` is an **absolute unit count** (80, not 80%). Spend's warn band, by contrast, is a ratio (`spendWarnRatio: 0.8`) — Tutorial 15 covers the difference.
- **Counting on unknown activities costing nothing.** `settings.reviewUnits[activityType] ?? 0` means a typo'd activity type silently charges 0 units. New activities must be added to settings, or they bypass the budget by accident.
- **Rolling back decisions when the charge fails.** The `.catch(() => undefined)` pattern is intentional. Wrapping the charge inside the decision's transaction would undo an already-made human decision because the budget ran out — the opposite of the documented behavior.
- **Assuming capacity is shared across tenants.** Every query is tenant-scoped; your budget says nothing about another tenant's consumption.
- **Forgetting the advisory bypass.** `bypass: true` charges without checking; if you wire it into a normal path, the budget stops being a budget.

## Exercises

1. **Budget arithmetic.** Using the default table, compute the maximum number of `dead_letter_review` charges (8 units) a 100-unit day allows, and how many units remain for sentence approvals afterwards. Verify with `capacityStatus`.
2. **Break the budget.** Temporarily set `capacityBudgetUnits` to 10 via `PUT /api/settings` as the owner. Approve two sentences (2 × 5 = 10), then attempt a third and capture the 429 response body. Restore the settings afterwards — the change is audited as `settings.updated`.
3. **Ledger forensics.** After a busy day, pull the evidence bundle's `review_ledger` array and reconstruct the day's spend by summing `units` per `activityType`. Compare your total with `GET /api/capacity`'s `spentUnits` — they must agree, because both derive from the same append-only rows.

## Summary

Review units turn human attention into an enforceable daily budget. Charges are appended, never edited, to `review_ledger`; consumption is summed per day and materialized into `review_capacity` on demand; status moves ok → warn (80 units by default) → exceeded (over 100). Every governance activity charges before it accepts — `sentence_approval` 5, `sentence_rejection` 2, `document_review` 4, `dead_letter_review` 8, `gate_override` 3, `handover_rehearsal` 10, `reserved_action_authorization` 5 — and an action that would exceed the budget throws `CapacityExceededError`, surfaced as HTTP 429. A decision that already succeeded is never rolled back because its charge failed; the ledger records what actually happened.

## Completion checklist

- [ ] I can name the seven default unit costs and the 100/80 budget-and-warn defaults.
- [ ] I can trace `chargeReviewUnits` from affordability check → ledger insert → after-snapshot.
- [ ] I have observed (or simulated) a `CapacityExceededError` mapped to HTTP 429.
- [ ] I can explain why the decision is not rolled back when the charge fails after success.
- [ ] I know budgets reset per calendar day with no rollover.

**Next tutorial:** Tutorial 15 · The spend ledger — `tutorial-15-spend-ledger.md`, where the same discipline moves from review units to money: fixed-precision micros, provider attribution, and the $50.00 daily ceiling.
