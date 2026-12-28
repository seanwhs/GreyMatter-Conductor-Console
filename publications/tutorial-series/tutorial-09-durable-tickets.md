| Field | Value |
|---|---|
| Title | Tutorial 09 — Durable Tickets: Remember the Queue, Part 1 |
| Version | 1.0 |
| Publication date | 2026-12-28 |
| Status | Reviewed |
| Intended audience | Operators and engineers creating work in the queue and building on the queue API |
| Scope | Ticket creation (type, title, priority, maxRetries), service-level and REST-level idempotency (BR-IDM-001/002/003), atomic claims with FOR UPDATE SKIP LOCKED (BR-QUE-002), and the tick endpoint with its executor integration point |
| Revision history | See below |

| Version | Date       | Status   | Notes               |
|---------|------------|----------|---------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication |

# Tutorial 09 — Durable Tickets: Remember the Queue, Part 1

**Series context:** Part 9 of the Greymatter Conductor Console tutorial series; the first of three tutorials on the durable queue (retries and dead letters: Tutorial 10; circuit breakers and shutters: Tutorial 11; approved knowledge: Tutorial 12).

## Learning objectives

By the end of this tutorial you will be able to:

- Create a ticket with `POST /api/tickets` using `type`, `title`, `priority` (1 = highest), and `maxRetries`, and explain what each field controls.
- Demonstrate service-level idempotency: replay of the same payload under the same key (BR-IDM-001) and the 409 `idempotency_conflict` when the payload differs (BR-IDM-002).
- Demonstrate REST-level idempotency with the `Idempotency-Key` header: the stored response snapshot, the `x-idempotent-replay` header, and the 409 on hash mismatch (BR-IDM-003).
- Explain atomic claims with `FOR UPDATE SKIP LOCKED` and the claim ordering priority then `nextAttemptAt` (BR-QUE-002).
- Drive the worker with `POST /api/queue/tick` and locate the executor integration point.

## Prerequisites

- Tutorial 06 or equivalent familiarity with the console's data model: Tickets (`TIK-0001`), Ticket attempts, and the audit chain.
- A running development instance (`npm run dev`) and a member with at least the `operator` role: creating tickets and ticking the queue are operator-level writes. Dev-identity auth uses the `x-dev-member-id` header (see `src/lib/auth.ts`).
- `curl` for the examples, and the ticket type values available in your tenant (the `ticket_type` enum values are deployment data; the console queue page lists them).

## Core concepts

### Why the queue is durable

Governance work — notifications, follow-ups, anything an agent is told to do on a schedule — must survive a restart, survive a crash, and remain auditable after the fact. So the console's queue is not an in-memory job runner: a Ticket is a row in `tickets`, referenced as `TIK-0001`, with every execution recorded as an Attempt row in `ticket_attempts` (Tutorial 10). Related tables complete the picture: `dead_letters` for exhausted tickets (Tutorial 10), `queue_breakers` and `queue_shutters` for protection (Tutorial 11), and `idempotency_keys` for the guarantees this tutorial is about. The pure policy logic — ordering, backoff, breaker decisions — lives in `src/core/queue-policy.ts`; the I/O lives in `src/services/queue.ts`. Like every module, the split keeps decisions pure and testable (`tests/queue-policy.test.ts`, `tests/integration-queue.test.ts`).

A ticket carries four fields you choose at creation:

| Field | Meaning |
|---|---|
| **type** | The `ticket_type` enum value — the kind of work. All protection mechanisms (breakers, shutters) are per type. |
| **title** | The human-readable summary shown in listings and the audit trail. |
| **priority** | Integer; **1 is the highest priority**. Lower numbers claim first. |
| **maxRetries** | The retry budget. How failures consume it — and what happens when it runs out — is Tutorial 10's subject. |

The `ticket_status` enum is `pending | in_progress | succeeded | failed | dead_letter`. A fresh ticket is `pending`. Tutorial 10 walks the full lifecycle; this tutorial only needs `pending` and `in_progress`.

### Two idempotency layers

Idempotency means "doing it twice has the effect of doing it once." The console enforces it at two layers, and they answer different questions.

| | Service-level (BR-IDM-001/002) | REST-level (BR-IDM-003) |
|---|---|---|
| Question answered | Did I already create this ticket? | Did this exact HTTP request already run? |
| Where enforced | `createTicket` in `src/services/queue.ts` | The API layer (`src/lib/api.ts`, `src/core/idempotency.ts`) |
| Key | Idempotency key + payload, per tenant; `idempotency_keys` has a unique `(tenant_id, key)` constraint | The `Idempotency-Key` header on a write endpoint |
| Same key, same input | Replay of the original ticket (`replayed: true`) | Replay of the stored response snapshot, with header `x-idempotent-replay: true` |
| Same key, different input | Error `idempotency_conflict` (API 409) | 409 (request hash mismatch) |

BR-IDM-001 is the business guarantee: submitting the same tenant, key, and payload twice yields the original ticket, not a duplicate — the response marks it `replayed: true`. BR-IDM-002 is the safety catch: the same key with a *different* payload is a contradiction (someone is reusing a key for different work), and the API refuses it with 409 `idempotency_conflict`. BR-IDM-003 is the transport guarantee, available on every write endpoint that accepts the header — tickets, documents, gates, sentences, costs, reserved actions: the first successful execution stores a snapshot of its response, a repeated identical request replays that snapshot byte for byte with `x-idempotent-replay: true`, and a request whose hash does not match the stored one is rejected with 409. On `POST /api/tickets` one header buys you both protections: a duplicate submission returns the original ticket — never a new row — with the `replayed: true` marker and/or the `x-idempotent-replay` response header depending on which layer answers.

### Atomic claims

Claims happen inside the worker tick, not in your code. `POST /api/queue/tick` (route file `src/app/api/queue/tick/route.ts`) is the worker entry point — the canon is explicit that you schedule it with a cron in production; it is a request, not a daemon. When a tick runs, `src/services/queue.ts` selects claimable tickets with `FOR UPDATE SKIP LOCKED` (BR-QUE-002): rows are locked as they are claimed, and other workers skip locked rows instead of blocking, so two concurrent workers can never claim the same ticket. That one SQL clause is what makes it safe to run the tick on a schedule while an operator also triggers one by hand.

What counts as claimable, and in what order:

1. **Shutters first, then breakers, per type** (BR-QUE-002). An engaged shutter blocks ALL claims of that type; an open breaker blocks claims until the cooldown; a half_open breaker admits exactly one probe ticket (all in Tutorial 11).
2. **Due**: the ticket's `nextAttemptAt` must have arrived. A fresh ticket is immediately due; a retried one is not (Tutorial 10).
3. **Ordered by priority, then `nextAttemptAt`**: priority 1 before priority 2; within one priority, the ticket that has been waiting longest.

The claimed ticket moves to `in_progress`, and the service hands it to the **executor**. The executor is an integration point: it receives the claimed ticket and returns a summary. In v1 there are no real provider integrations behind it (a documented non-goal) — it is the seam where your delivery code attaches. The summary and the attempt outcome are recorded, and the audit trail is appended in the same transaction as every state change (BR-AUD-002).

## Step-by-step walkthrough

### Step 1 — Create a ticket

`POST /api/tickets` (route file `src/app/api/tickets/route.ts`) validates the body with Zod and calls `createTicket` in `src/services/queue.ts`. The service allocates the sequential reference (`TIK-0001`, then `TIK-0002`, …), inserts the row with status `pending`, and appends an audit event in the same transaction. Send an `Idempotency-Key` header — it costs nothing and protects you from double submission on a flaky network.

### Step 2 — Replay the same payload

Send the identical request again: same key, same body. `createTicket` finds the stored key for your tenant, verifies the payload matches, and returns the original ticket — same `TIK-xxxx` reference, no new row — marked `replayed: true` (BR-IDM-001). This is the guarantee that lets a caller retry a timed-out creation without fear.

### Step 3 — Conflict on a different payload

Now reuse the same key with a different body — a different title, say. That is BR-IDM-002's contradiction: the key says "this work," the payload says "different work." The service refuses with the `idempotency_conflict` error, surfaced by the API as HTTP 409. Nothing is created. If you genuinely meant new work, use a new key.

### Step 4 — The REST snapshot

Watch the transport layer do its own bookkeeping: repeat the original request and inspect the response headers (`curl -i`). The stored snapshot of the first response comes back unchanged, with `x-idempotent-replay: true` (BR-IDM-003). Change the body under the same header and the hash check rejects it with 409. The two layers agree on the rule — same key + same input ⇒ replay; same key + different input ⇒ 409 — but they protect different things: the snapshot protects the HTTP call, the payload check protects the business outcome.

### Step 5 — Tick the queue

`POST /api/queue/tick` claims what is due, one SQL statement with `FOR UPDATE SKIP LOCKED`. With two tickets due, the priority-1 ticket is claimed first; it moves to `in_progress`, the executor integration point produces its summary, and the attempt is recorded (Tutorial 10 covers attempt rows). The response summarizes what the tick claimed and processed.

### Step 6 — Concurrency you do not have to think about

Run two ticks at the same time (`curl ... & curl ... &`). Because claims are atomic, the two workers skip each other's locked rows: each ticket is claimed exactly once. Do not build your own claim loop on the `tickets` table — the service's claim path is the only supported one, and it is the piece that honors shutters, breakers, and ordering.

## A complete runnable example

Ticket types are deployment-specific `ticket_type` enum values; substitute one that exists in your tenant (the console queue page lists them). Run from the repository root with the dev server up and an `operator`-role member id.

```bash
M="x-dev-member-id: <your-member-uuid>"
B="content-type: application/json"

# 1. Create a ticket with an idempotency key.
curl -s -X POST http://localhost:3000/api/tickets \
  -H "$B" -H "$M" \
  -H "Idempotency-Key: refund-batch-2026-12-28" \
  -d '{
    "type": "<ticket-type>",
    "title": "Send December refund confirmations",
    "priority": 1,
    "maxRetries": 3
  }'
# → { "reference": "TIK-0001", "status": "pending", "priority": 1, "maxRetries": 3, ... }

# 2. Replay: identical request (same key, same body) returns the SAME ticket.
curl -s -i -X POST http://localhost:3000/api/tickets \
  -H "$B" -H "$M" \
  -H "Idempotency-Key: refund-batch-2026-12-28" \
  -d '{
    "type": "<ticket-type>",
    "title": "Send December refund confirmations",
    "priority": 1,
    "maxRetries": 3
  }'
# → same TIK-0001, replayed: true at the service layer;
#   response header x-idempotent-replay: true at the REST layer (BR-IDM-003)

# 3. Conflict: same key, different payload → 409 idempotency_conflict (BR-IDM-002).
curl -s -X POST http://localhost:3000/api/tickets \
  -H "$B" -H "$M" \
  -H "Idempotency-Key: refund-batch-2026-12-28" \
  -d '{
    "type": "<ticket-type>",
    "title": "A different job entirely",
    "priority": 1,
    "maxRetries": 3
  }'
# → 409, nothing created

# 4. A second, lower-priority ticket for the ordering demo.
curl -s -X POST http://localhost:3000/api/tickets \
  -H "$B" -H "$M" \
  -H "Idempotency-Key: refund-batch-2026-12-29" \
  -d '{ "type": "<ticket-type>", "title": "Archive old cost entries", "priority": 2, "maxRetries": 1 }'
# → TIK-0002

# 5. Tick: the priority-1 ticket is claimed first, runs through the executor
#    integration point, and records its attempt.
curl -s -X POST http://localhost:3000/api/queue/tick -H "$M"
# → the tick summary shows TIK-0001 processed (in_progress → outcome recorded)

# 6. Concurrency: two ticks at once never double-claim (FOR UPDATE SKIP LOCKED).
curl -s -X POST http://localhost:3000/api/queue/tick -H "$M" &
curl -s -X POST http://localhost:3000/api/queue/tick -H "$M" &
wait

# 7. Inspect the results.
curl -s http://localhost:3000/api/tickets -H "$M"
curl -s http://localhost:3000/api/audit/events -H "$M"
```

## Common pitfalls

- **Expecting a fresh ticket on retry.** Same key + same payload ⇒ the original ticket comes back (`replayed: true`, BR-IDM-001). A "duplicate" you can see means you used a new key, not that idempotency failed.
- **Reusing a key for different work.** That is the BR-IDM-002 contradiction, and the API answers 409 `idempotency_conflict`. One key per unit of work, chosen before the first attempt.
- **Omitting the header.** Without `Idempotency-Key` a write endpoint executes every time it is called; a network retry then really does create a second ticket. Send the header on every programmatic write (BR-IDM-003 covers tickets, documents, gates, sentences, costs, and reserved actions).
- **Confusing the two 409s.** A payload conflict (service layer) and a request-hash mismatch (REST layer) both answer 409, but they mean different things: the first says "this key is already doing different work," the second says "this key already ran a different request."
- **Building your own claim loop.** The supported worker entry is `POST /api/queue/tick`; hand-rolled `SELECT ... FOR UPDATE` against `tickets` bypasses shutters, breakers, ordering, and attempt recording.
- **Treating the tick as a daemon.** It processes what is due when it is called. Schedule it with a cron in production; do not assume background processing.
- **Expecting the v1 executor to contact real providers.** It is an integration point returning a summary — no shipped provider integrations (a documented non-goal).

## Exercises

1. **Replay versus conflict.** Create a ticket with a key, then issue the same request twice: identical body (expect the original ticket back, `replayed: true`), then a changed title under the same key (expect 409 `idempotency_conflict`). Confirm `GET /api/tickets` shows exactly one ticket from all three calls.
2. **Snapshot drill.** With `curl -i`, capture the full response of a ticket creation, then repeat it byte-for-byte. Verify the `x-idempotent-replay: true` header on the second response and that the bodies are identical. Then change one character of the body under the same key and record the 409.
3. **Priority ordering.** Create three tickets due now with priorities 1, 2, and 3. Run `POST /api/queue/tick` and inspect which ticket(s) were claimed and in what order; verify the priority-1 ticket is claimed first and that none of the three was claimed twice.

## Summary

A Ticket is a durable row, not a background job: `POST /api/tickets` creates it with `type`, `title`, `priority` (1 = highest), and `maxRetries`, under two cooperating idempotency guarantees. The service layer (BR-IDM-001/002) keys the ticket per tenant: same key and payload replay the original ticket with `replayed: true`, a changed payload under the same key is refused with 409 `idempotency_conflict`. The API layer (BR-IDM-003) snapshots responses for the `Idempotency-Key` header and replays them with `x-idempotent-replay: true`, rejecting hash mismatches. Claims are atomic — `FOR UPDATE SKIP LOCKED` in `src/services/queue.ts`, honoring shutters then breakers per type and ordering by priority then `nextAttemptAt` (BR-QUE-002) — and the worker entry is `POST /api/queue/tick`, scheduled by cron in production, handing claimed tickets to an executor integration point.

## Completion checklist

- [ ] I can create a ticket with `POST /api/tickets` and say what `priority` and `maxRetries` control.
- [ ] I have demonstrated BR-IDM-001 replay and BR-IDM-002 conflict, and can state the difference between the service-level and REST-level idempotency layers.
- [ ] I have seen `x-idempotent-replay: true` on a replayed request and can explain what is stored for BR-IDM-003.
- [ ] I can explain why `FOR UPDATE SKIP LOCKED` makes concurrent ticks safe and what ordering the claim query applies (BR-QUE-002).
- [ ] I know the worker entry point, how it should be scheduled in production, and where my code attaches (the executor integration point).

## Next tutorial

Tutorial 10 — [Retries and dead letters](tutorial-10-retries-dead-letters.md): what happens when the executor fails — attempt recording, exponential backoff, and the one-time recovery path.
