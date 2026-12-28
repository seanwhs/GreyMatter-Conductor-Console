| Field | Value |
|---|---|
| Title | Tutorial 10 — Retries and Dead Letters: Remember the Queue, Part 2 |
| Version | 1.0 |
| Publication date | 2026-12-28 |
| Status | Reviewed |
| Intended audience | Operators and engineers operating tickets that can fail, and responders who review and recover dead letters |
| Scope | Attempt recording (1-based), exponential backoff 60s × 2^(n−1) capped at 30 minutes, the dead-letter rule (BR-QUE-001), ticket statuses, and one-time recovery via POST /api/dead-letters/[id]/recover (BR-QUE-005), with the audit events ticket.failed, dead_letter, and queue.dead_letter_recovered |
| Revision history | See below |

| Version | Date       | Status   | Notes               |
|---------|------------|----------|---------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication |

# Tutorial 10 — Retries and Dead Letters: Remember the Queue, Part 2

**Series context:** Part 10 of the Greymatter Conductor Console tutorial series; the second of three tutorials on the durable queue (creation, idempotency, and claims: Tutorial 09; circuit breakers and shutters: Tutorial 11; approved knowledge: Tutorial 12).

## Learning objectives

By the end of this tutorial you will be able to:

- Compute the retry delay for any failed attempt: backoff(n) = 60 × 2^(n−1) seconds, capped at 1,800 seconds (30 minutes) (BR-QUE-001).
- State the dead-letter rule precisely: a ticket dead-letters when the failing attempt number N satisfies N ≥ 1 + max_retries.
- Trace the five ticket statuses (`pending`, `in_progress`, `succeeded`, `failed`, `dead_letter`) through a failing lifecycle.
- Recover a dead letter exactly once via `POST /api/dead-letters/[id]/recover`, and explain what a "fresh attempt budget" means (BR-QUE-005).
- Name the audit events `ticket.failed`, `dead_letter`, and `queue.dead_letter_recovered`, and the 8-unit `dead_letter_review` charge (BR-CAP-002).

## Prerequisites

- Tutorial 09: ticket creation with `maxRetries`, the two idempotency layers, and the tick endpoint's claim ordering (priority then `nextAttemptAt`).
- A running development instance and a member with at least the `operator` role (the `x-dev-member-id` header for dev auth — see `src/lib/auth.ts`).
- A ticket type you may fail deliberately. The walkthrough uses drill mode (`POST /api/queue/tick?simulate=fail`), which makes the executor fail on purpose without side effects — it is introduced here as a tool and covered fully in Tutorial 11.

## Core concepts

### Attempts are rows, not folklore

Every execution of a ticket is recorded as an Attempt — a row in `ticket_attempts` with a **1-based attempt number** and its outcome. The first execution is attempt 1; there is no "try #0". The `attempt_outcome` enum records how each attempt ended. Nothing about a ticket's history has to be inferred from logs: its failures, its retries, and its eventual fate are all queryable rows. This is the same discipline as everywhere else in the console — if it mattered, it is stored and audited.

### The backoff schedule

When attempt n fails and retries remain, the ticket is scheduled for another try at `nextAttemptAt` = now + backoff(n), where backoff(n) = 60 × 2^(n−1) seconds, capped at 1,800 seconds:

| Failed attempt n | Raw 60 × 2^(n−1) | Effective delay | In words |
|---|---|---|---|
| 1 | 60s | 60s | 1 minute |
| 2 | 120s | 120s | 2 minutes |
| 3 | 240s | 240s | 4 minutes |
| 4 | 480s | 480s | 8 minutes |
| 5 | 960s | 960s | 16 minutes |
| 6 | 1,920s | **1,800s (cap)** | 30 minutes |
| 7 | 3,840s | 1,800s (cap) | 30 minutes |
| 8 | 7,680s | 1,800s (cap) | 30 minutes |

Two properties matter operationally. First, the doubling gives a failing dependency breathing room that grows fast: five failures in, you are waiting 16 minutes between tries. Second, the 30-minute cap bounds the schedule — no attempt is ever more than half an hour after its predecessor, which is what makes "the queue will try again soon" a promise you can reason about during an incident. The backoff lives in the queue policy (`src/core/queue-policy.ts`), so it is a decision you can test without a database (`tests/queue-policy.test.ts`).

### The dead-letter rule

Retries are not infinite. BR-QUE-001 states the budget arithmetic: **attempt N fails and N ≥ 1 + max_retries ⇒ the ticket becomes `dead_letter`**. The initial attempt plus `max_retries` retries are all the executions a ticket gets; the next failure dead-letters it. With `maxRetries = 2`: attempts 1 and 2 fail and are rescheduled (60s, then 120s); attempt 3 fails, 3 ≥ 1 + 2, and the ticket is dead. Total executions = 1 + max_retries. This off-by-one is the single most common misreading of the queue — `maxRetries` counts *retries*, not *attempts*.

When a ticket dead-letters three things happen: its status becomes `dead_letter`; a row is written to `dead_letters`, which stands in a strict 1—1 relationship with tickets (unique `ticket_id`); and the audit chain records the `dead_letter` event. The failing attempts along the way were each audited as `ticket.failed`. The dead letter is the queue saying: "I did what the budget allowed; a human now owns this."

### The five statuses

| Status | Meaning |
|---|---|
| **pending** | Created, or rescheduled: claimable once `nextAttemptAt` has passed. |
| **in_progress** | Claimed by a tick and handed to the executor. |
| **succeeded** | The executor reported success; the lifecycle ends positively. |
| **failed** | Present in the `ticket_status` enum for a failed state; the detailed failure history lives in `ticket_attempts`, one row per attempt. |
| **dead_letter** | The retry budget is exhausted (BR-QUE-001); a human must decide. |

A retrying ticket cycles `pending` → `in_progress` → (attempt recorded) → `pending` again with a new `nextAttemptAt`, until it either `succeeds` or hits the dead-letter rule. The attempt rows are the ground truth for what actually happened in each cycle.

### Recovery, exactly once

`POST /api/dead-letters/[id]/recover` (route file `src/app/api/dead-letters/[id]/recover/route.ts`; list dead letters with `GET /api/dead-letters`) requeues the ticket with a **fresh attempt budget** — the next execution is attempt 1 again against the ticket's `maxRetries` — and **records the recovery in-row** on the dead letter. A dead letter can be recovered **once** (BR-QUE-005): the second recover call on the same dead letter is refused, because "we already tried again" is itself a fact that must not be erased. The recovery is audited as `queue.dead_letter_recovered`. The original attempt rows remain — recovery resets the budget, never the history.

Dead letters are also governance inputs elsewhere: reviewing one is a human activity that charges **8 review units** (`dead_letter_review`, BR-CAP-002), and handover readiness (BR-HND-001) includes the criterion "no open dead letters" — you cannot hand this system over to a successor with unresolved failures outstanding.

## Step-by-step walkthrough

### Step 1 — Create a ticket with a small budget

`POST /api/tickets` with `maxRetries: 2` (Tutorial 09 covers creation and idempotency). The ticket is `pending` and immediately due, so the next tick will claim it.

### Step 2 — Fail attempt 1

Run the tick in drill mode: `POST /api/queue/tick?simulate=fail`. The executor fails on purpose, attempt 1 is recorded with a failed outcome, the audit chain gains a `ticket.failed` event, and the ticket is rescheduled: `nextAttemptAt` = now + 60 seconds (backoff(1) = 60 × 2⁰). The status returns to the claimable state — it will be due again in one minute.

### Step 3 — Watch due-ness filter claims

Run the tick again immediately, before the backoff has elapsed. Nothing happens to your ticket: due-ness (`nextAttemptAt` ≤ now) is a filter in the claim query (Tutorial 09), and your ticket is not due. This is the "backoff is a schedule, not a sleep" principle — the worker never blocks waiting for your ticket, and an early tick never jumps the schedule.

### Step 4 — Fail attempt 2

Wait out the 60 seconds and tick with `?simulate=fail` again. Attempt 2 is recorded and audited (`ticket.failed`), and because 2 < 1 + 2, the ticket is rescheduled: `nextAttemptAt` = now + 120 seconds (backoff(2) = 60 × 2¹). One more failure will exhaust the budget.

### Step 5 — Fail attempt 3: dead letter

After the 120 seconds, tick a third time with `?simulate=fail`. Attempt 3 is recorded, and the rule fires: 3 ≥ 1 + max_retries (2). The status becomes `dead_letter`, a `dead_letters` row is created for the ticket, and the audit chain records `dead_letter`. No `nextAttemptAt` is set anymore — no tick will ever claim this ticket again until a human recovers it.

### Step 6 — Inspect the wreckage

`GET /api/dead-letters` shows the dead letter for your ticket, including the recovery field that is still unset. `GET /api/tickets` shows the ticket's status and its attempt history: three rows, numbers 1 through 3, each with its outcome. Check `GET /api/audit/events` and find the three `ticket.failed` events and the `dead_letter` event — the whole failure story is in the chain, in order.

### Step 7 — Recover once

`POST /api/dead-letters/[id]/recover` with the dead letter's id. The ticket goes back to `pending` with a fresh attempt budget — its next execution will be attempt 1 again against `maxRetries: 2` — and the recovery is recorded in-row on the dead letter. The audit chain records `queue.dead_letter_recovered`. Call recover a second time on the same dead letter: it is refused (BR-QUE-005, one-time). The dead letter now permanently records both the failure and the one recovery.

## A complete runnable example

Run from the repository root with the dev server up. The example takes about three minutes because the backoff is real — that is the point. Ticket types are deployment-specific `ticket_type` enum values; substitute one from your tenant.

```bash
M="x-dev-member-id: <your-member-uuid>"
B="content-type: application/json"

# 1. Create a ticket with a retry budget of 2 (→ TIK-0001 on a fresh tenant).
curl -s -X POST http://localhost:3000/api/tickets \
  -H "$B" -H "$M" \
  -H "Idempotency-Key: badge-push-drill" \
  -d '{ "type": "<ticket-type>", "title": "Push badge to provider", "priority": 1, "maxRetries": 2 }'

# 2. Fail attempt 1 on purpose (drill mode — full story in Tutorial 11).
curl -s -X POST "http://localhost:3000/api/queue/tick?simulate=fail" -H "$M"
# → attempt 1 recorded, audited as ticket.failed, nextAttemptAt = now + 60s

# 3. An early tick claims nothing — the ticket is not due yet.
curl -s -X POST http://localhost:3000/api/queue/tick -H "$M"

# 4. Wait out backoff(1), then fail attempt 2.
sleep 65
curl -s -X POST "http://localhost:3000/api/queue/tick?simulate=fail" -H "$M"
# → attempt 2 recorded, nextAttemptAt = now + 120s

# 5. Wait out backoff(2), then fail attempt 3: 3 ≥ 1 + 2 → dead letter.
sleep 125
curl -s -X POST "http://localhost:3000/api/queue/tick?simulate=fail" -H "$M"
# → status dead_letter, dead_letters row created, audit event dead_letter

# 6. Inspect the dead letter, the ticket, and the audit trail.
curl -s http://localhost:3000/api/dead-letters -H "$M"
curl -s http://localhost:3000/api/tickets -H "$M"
curl -s http://localhost:3000/api/audit/events -H "$M"
# → three ticket.failed events, one dead_letter event, in order

# 7. Recover once: fresh attempt budget, recovery recorded in-row.
DL_ID="<dead-letter-id from step 6>"
curl -s -X POST "http://localhost:3000/api/dead-letters/$DL_ID/recover" -H "$M"
# → ticket pending again; audit event queue.dead_letter_recovered

# 8. A second recovery is refused (BR-QUE-005: a dead letter can be recovered once).
curl -s -X POST "http://localhost:3000/api/dead-letters/$DL_ID/recover" -H "$M"
# → rejected
```

## Common pitfalls

- **Zero-based counting.** Attempts are 1-based; the first execution is attempt 1 and the first failure's backoff is 60 seconds, not 30 (60 × 2⁰).
- **Misreading maxRetries.** Total executions = 1 + max_retries. `maxRetries: 3` means four attempts, the fourth of which dead-letters on failure.
- **Expecting an immediate retry.** Backoff sets `nextAttemptAt`; it does not block the worker. A tick before the due time claims nothing, and priority ordering only matters among tickets that are due.
- **Ignoring the cap.** From the sixth failure onward every retry waits 30 minutes, not more. When you plan incident response around "the queue will try again," that again is at most half an hour away.
- **Trying to recover twice.** Recovery is one-time and recorded in-row (BR-QUE-005). The refusal is correct behavior, not a bug — the record that recovery already happened must stand.
- **Expecting recovery to erase history.** The attempt rows and audit events remain untouched; recovery grants a fresh budget, not amnesia.
- **Forgetting the governance ties.** Reviewing a dead letter charges 8 units (`dead_letter_review`, BR-CAP-002), and open dead letters block handover readiness (BR-HND-001). A ignored dead letter is not free.
- **Running drill mode carelessly.** `?simulate=fail` still records real attempts, real backoffs, and real audit events — and can dead-letter a ticket or trip a breaker (Tutorial 11). Use it deliberately, on tickets you created for the drill.

## Exercises

1. **Predict the schedule.** For a ticket with `maxRetries: 5`, write down the number of executions, the delay after each failed attempt, and when the dead letter fires. Verify your table against the policy in `src/core/queue-policy.ts` (see `tests/queue-policy.test.ts` for how the pure engine is tested), then run the lifecycle with `?simulate=fail` and compare the stored `nextAttemptAt` values with your prediction.
2. **Full lifecycle audit.** Run the walkthrough exactly as scripted above, then reconstruct the whole story from `GET /api/audit/events` alone: three `ticket.failed` events, one `dead_letter` event, one `queue.dead_letter_recovered` event — with correct sequence numbers and timestamps.
3. **One-time proof.** Recover a dead letter, attempt a second recovery, and record the refusal. Then confirm the in-row recovery record on `GET /api/dead-letters` and that the ticket's new attempt history starts again at attempt 1.

## Summary

Failures in the queue are first-class data. Every execution is an Attempt row with a 1-based number and an outcome, audited as `ticket.failed` when it fails. A failed attempt with retries left is rescheduled at 60 × 2^(n−1) seconds — 60s, 120s, 240s, 480s, 960s — capped at 30 minutes (BR-QUE-001). When the failing attempt number reaches 1 + max_retries, the ticket becomes `dead_letter`: a `dead_letters` row (1—1 with the ticket), a `dead_letter` audit event, and no further automatic claims. Recovery via `POST /api/dead-letters/[id]/recover` requeues the ticket with a fresh attempt budget and records the recovery in-row — once, ever (BR-QUE-005), audited as `queue.dead_letter_recovered`. The budget resets; the history does not.

## Completion checklist

- [ ] I can compute backoff(n) and the effective delay for any attempt, including the 30-minute cap.
- [ ] I can state the dead-letter rule (N ≥ 1 + max_retries) and the total-executions count (1 + max_retries).
- [ ] I have driven a ticket through `pending` → `in_progress` → retries → `dead_letter` and verified the attempt rows.
- [ ] I have recovered a dead letter once, seen the second recovery refused, and found `queue.dead_letter_recovered` in the audit chain.
- [ ] I can name the three audit events of a failing lifecycle and the 8-unit `dead_letter_review` charge.

## Next tutorial

Tutorial 11 — [Circuit breakers and shutters](tutorial-11-breakers-and-shutters.md): what repeated failures of a *type* cost the whole queue, and the manual controls for stopping and restarting it.
