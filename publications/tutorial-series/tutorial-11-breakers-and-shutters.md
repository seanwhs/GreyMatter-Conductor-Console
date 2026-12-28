| Field | Value |
|---|---|
| Title | Tutorial 11 — Circuit Breakers and Shutters: Remember the Queue, Part 3 |
| Version | 1.0 |
| Publication date | 2026-12-28 |
| Status | Reviewed |
| Intended audience | Operators who control queue execution during incidents, and engineers reading the protection logic |
| Scope | Per-type circuit breakers (BR-QUE-003: threshold 5 consecutive failures, 5-minute cooldown, single half-open probe, audited manual reset), shutters as manual per-type kill switches (BR-QUE-004), drill mode POST /api/queue/tick?simulate=fail, and the GET /api/queue/breakers view |
| Revision history | See below |

| Version | Date       | Status   | Notes               |
|---------|------------|----------|---------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication |

# Tutorial 11 — Circuit Breakers and Shutters: Remember the Queue, Part 3

**Series context:** Part 11 of the Greymatter Conductor Console tutorial series; the third of three tutorials on the durable queue (creation, idempotency, and claims: Tutorial 09; retries and dead letters: Tutorial 10; approved knowledge: Tutorial 12).

## Learning objectives

By the end of this tutorial you will be able to:

- Recite the breaker lifecycle: `closed` → (5 consecutive failures) → `open` → (5-minute cooldown) → `half_open` → probe success closes, probe failure reopens (BR-QUE-003).
- Explain why a half-open breaker claims exactly one ticket, and why that matters for a recovering dependency (BR-QUE-002).
- Engage and release a Shutter with a reason, and state exactly what "blocks ALL claims of that type" means (BR-QUE-004).
- Use drill mode — `POST /api/queue/tick?simulate=fail` — to trip breakers safely, without side effects.
- Read `GET /api/queue/breakers` (breakers, shutters, and stats) and perform an audited manual reset.

## Prerequisites

- Tutorials 09–10: ticket creation, the tick endpoint's claim ordering, attempt recording, and the dead-letter rule.
- A running development instance and a member with at least the `operator` role: queue control is an operator-level capability. Dev-identity auth uses the `x-dev-member-id` header (see `src/lib/auth.ts`).
- A ticket type you may fail deliberately, and tickets of that type to work with (Tutorial 09's creation example).

## Core concepts

### Two protection mechanisms, one queue

The queue has two ways to stop claims, and they exist for different reasons:

| | **Circuit breaker** | **Shutter** |
|---|---|---|
| Who acts | The system, automatically | A human, deliberately |
| Trigger | 5 consecutive failures of one type | An operator decision, with a reason |
| Recovery | Time-based (5-minute cooldown) and probe-based | Only a human releasing it |
| Scope | Per ticket type | Per ticket type |
| Storage | `queue_breakers` rows | `queue_shutters` rows |
| Audited | State transitions and manual reset | Engage and release, with reason + member id |

A breaker is the queue protecting itself from a dependency that has stopped working; a shutter is a human protecting the business from a type of work that should not run right now. Both are consulted at claim time, in a fixed order: **shutters first, then breakers, per type** (BR-QUE-002). A claimed ticket must pass both checks.

### The breaker lifecycle

The `breaker_state` enum is `closed | open | half_open`, stored per type in `queue_breakers`:

1. **closed** — normal operation; claims of the type proceed. The breaker counts consecutive failures of this type (Tutorial 10's attempt outcomes feed it).
2. **open** — the 5th consecutive failure opens the breaker (threshold 5). While open, the claim query skips the type entirely: nothing of this type is claimed, no matter how many tickets are due.
3. **half_open** — after a 5-minute cooldown, the breaker does not simply reopen the gates. It moves to `half_open`, and the next tick admits **exactly one probe ticket** (BR-QUE-002: half-open probes claim exactly one ticket).
4. **Probe outcomes** — the probe's result decides everything. Probe success closes the breaker (and the consecutive-failure count starts fresh); probe failure reopens it immediately, starting a new 5-minute cooldown. There is no gradual ramp-up, no partial reopening: one probe, one verdict.

The single-probe rule is the point of the design. A dependency that was drowning in requests is tried again with exactly one request — the smallest possible experiment. If it works, traffic resumes; if it fails, the breaker reopens without having dumped a backlog onto a sick dependency. The pure decision logic lives in `src/core/queue-policy.ts` (`tests/queue-policy.test.ts`); the state transitions and their persistence live in `src/services/queue.ts`.

Beyond the automatic cycle there is a **manual reset**: an operator can reset a breaker for a type, returning it to `closed` without waiting for the cooldown-and-probe cycle. Because it bypasses the probe, it is audited (BR-QUE-003) — the chain records who ended the open state and when.

### Shutters: the manual kill switch

A shutter (you may gloss it once as a kill switch — the style guide allows exactly that) is a manual per-type switch. Engaging a shutter for a type blocks **ALL claims of that type** — every due ticket, regardless of breaker state, retry status, or priority. Engaging requires a **reason** and records the acting **member id**; releasing requires a reason too, and both transitions are audited (BR-QUE-004). Shutters never release themselves: if a human engaged it, only a human ends it.

Why have both? Because "the breaker opened" and "we want work stopped" are different situations. The breaker answers a technical question (is the dependency healthy?). The shutter answers a governance question (should this work run at all right now? — during a legal hold, a provider contract dispute, an ongoing investigation). The shutter's reason field is mandatory precisely because the answer to a governance question must be written down.

### Drill mode: failing on purpose

`POST /api/queue/tick?simulate=fail` is drill mode: the tick runs the real claim path, records real attempts, updates real breaker counters — and the executor fails on purpose, with no side effects (the executor is an integration point anyway). Drill mode is how you rehearse the whole protection apparatus: trip a breaker in five minutes of curl, watch the cooldown, take the half-open probe, and practice the manual reset — all without a real outage. Everything Tutorial 10 said about attempts, backoff, and dead letters still applies during a drill: simulated failures are real records.

## Step-by-step walkthrough

### Step 1 — Read the baseline

`GET /api/queue/breakers` shows the current breakers, shutters, and stats. On a healthy queue every breaker is `closed`, no shutter is engaged, and the stats show claims proceeding. Keep this response open — it is the "before" picture for every step that follows.

### Step 2 — Trip a breaker

Create a few tickets of one type (Tutorial 09) and run the tick with drill mode five times: `POST /api/queue/tick?simulate=fail`. Each simulated failure records an attempt (Tutorial 10) and increments the type's consecutive-failure count. On the fifth consecutive failure the breaker opens. Check the count in `GET /api/queue/breakers`: the breaker for your type is now `open`.

### Step 3 — Verify the block

Even with due tickets of that type, further ticks claim nothing of it — that is the breaker's whole job. Other types are unaffected: the breaker is per type, so the rest of the queue keeps flowing. This is the scope question from the pitfalls list answered in practice: an open breaker for one type is not an outage for the queue.

### Step 4 — Wait out the cooldown

Do not tick for 5 minutes (that is the cooldown), then run `GET /api/queue/breakers` again: the state is `half_open`. The queue is now asking exactly one question: does this dependency work again? Nothing has been claimed yet — the probe happens on the next tick.

### Step 5 — Take the probe

Run `POST /api/queue/tick` once (without `simulate=fail`). The tick claims exactly one ticket of the type — the probe — and no more, even if twenty tickets are due. If the executor succeeds, the breaker closes and normal claims resume from the next tick onward. To rehearse the failure path instead, run the probe with `?simulate=fail`: the probe fails, the breaker reopens immediately, and a new 5-minute cooldown begins — no need to fail five more times.

### Step 6 — Reset manually

While a breaker is open (or half_open), you can end it early: `POST /api/queue/breakers` resets the breaker for the type, returning it to `closed`. The reset is audited (BR-QUE-003) — find it in `GET /api/audit/events` with your member id. Use it when you have fixed the underlying dependency and verified it out-of-band; the automatic path is still there for when you have not.

### Step 7 — Engage a shutter

`POST /api/queue/shutters` engages the shutter for a type with a reason. From that moment, claims of the type are blocked — even with the breaker freshly reset to `closed`. Run a tick and confirm: nothing of that type is claimed. `GET /api/queue/breakers` shows the engaged shutter alongside the breakers and stats.

### Step 8 — Release, and read the audit

Release the shutter with another reason. Both transitions — engage and release — are in the audit chain with your member id and the reasons you wrote. The console queue page (`src/app/(console)/queue/page.tsx`) shows breaker states, shutter states, and the stats from the same service calls, so an on-call human can do all of this from the UI as well.

## A complete runnable example

Ticket types are deployment-specific `ticket_type` enum values; substitute one from your tenant. The drill takes about six minutes because the cooldown is real.

```bash
M="x-dev-member-id: <your-member-uuid>"
B="content-type: application/json"

# 0. Baseline: breakers closed, no shutters engaged.
curl -s http://localhost:3000/api/queue/breakers -H "$M"

# 1. Create a few tickets of one type (Tutorial 09; TIK-0001.. on a fresh tenant).
for i in 1 2 3; do
  curl -s -X POST http://localhost:3000/api/tickets \
    -H "$B" -H "$M" \
    -H "Idempotency-Key: drill-badge-$i" \
    -d '{ "type": "<ticket-type>", "title": "Drill ticket '"$i"'", "priority": 1, "maxRetries": 3 }'
done

# 2. Five consecutive failures of the type → the breaker opens (BR-QUE-003).
for i in 1 2 3 4 5; do
  curl -s -X POST "http://localhost:3000/api/queue/tick?simulate=fail" -H "$M"
done
curl -s http://localhost:3000/api/queue/breakers -H "$M"
# → the breaker for <ticket-type> is now open

# 3. While open: claims of that type are blocked, other types unaffected.
curl -s -X POST http://localhost:3000/api/queue/tick -H "$M"

# 4. Wait out the 5-minute cooldown → half_open.
sleep 305
curl -s http://localhost:3000/api/queue/breakers -H "$M"
# → state half_open

# 5. The probe: exactly one ticket claimed (BR-QUE-002). Success closes the breaker.
curl -s -X POST http://localhost:3000/api/queue/tick -H "$M"
# → one probe ticket processed through the executor integration point;
#   probe success → closed. (With ?simulate=fail the probe fails → open again,
#   a fresh 5-minute cooldown.)

# 6. Manual reset is possible too — and audited.
curl -s -X POST http://localhost:3000/api/queue/breakers \
  -H "$B" -H "$M" \
  -d '{ "type": "<ticket-type>" }'
# → breaker back to closed; the reset is in GET /api/audit/events

# 7. Shutters: engage with a reason → ALL claims of the type are blocked (BR-QUE-004).
curl -s -X POST http://localhost:3000/api/queue/shutters \
  -H "$B" -H "$M" \
  -d '{ "type": "<ticket-type>", "action": "engage", "reason": "Provider contract under review" }'
curl -s -X POST http://localhost:3000/api/queue/tick -H "$M"
# → nothing of that type is claimed, breaker closed or not

# 8. Release with a reason; both transitions are audited with member id.
curl -s -X POST http://localhost:3000/api/queue/shutters \
  -H "$B" -H "$M" \
  -d '{ "type": "<ticket-type>", "action": "release", "reason": "Contract review complete" }'
curl -s http://localhost:3000/api/queue/breakers -H "$M"
```

If a request-body field name differs in your build, consult the route's Zod schema (`src/app/api/queue/breakers/route.ts`, `src/app/api/queue/shutters/route.ts`) — validation is on every write endpoint, and a wrong field is a 400, not a silent no-op.

## Common pitfalls

- **Counting total failures instead of consecutive ones.** The breaker counts failures in a row — five in a row, not five in a day. A successful attempt starts a new count.
- **Waiting for auto-heal while a shutter is engaged.** Shutters never release themselves. If a type is inexplicably idle, check `GET /api/queue/breakers` for an engaged shutter before debugging the breaker.
- **Sending a batch through half_open.** A half-open breaker admits exactly one probe ticket, not a percentage and not a batch. The backlog resumes only after the probe closes the breaker.
- **Expecting the probe to get five chances.** One probe failure reopens the breaker immediately, with a fresh 5-minute cooldown. The probe is a single experiment, not a grace period.
- **Confusing manual reset with the automatic path.** The probe is the automatic way back to `closed`; the manual reset is an operator action that skips the probe — which is exactly why it is audited.
- **Thinking a breaker is global.** Both breakers and shutters are per type. An open breaker for one type does not slow the rest of the queue.
- **Treating drill mode as harmless.** `?simulate=fail` produces real attempt rows, real backoffs, real audit events, real dead letters (Tutorial 10), and real breaker transitions. It removes side effects, not bookkeeping.
- **Engaging a shutter without a real reason.** The reason is mandatory, stored, and audited with your member id. Write what a successor reading the chain in a year will need.

## Exercises

1. **Timed trip-and-heal.** Trip a breaker with `?simulate=fail`, record the timestamps, wait out the cooldown, take the probe with success, and confirm the breaker closes. Then repeat with a failing probe and confirm the immediate reopen and the restarted cooldown. Compare both audit trails from `GET /api/audit/events`.
2. **Shutter precedence.** Engage a shutter for a type whose breaker is `closed`, with due tickets waiting. Verify claims of the type are blocked (BR-QUE-004), verify other types still claim, then release with a reason and verify claims resume. The point: shutters outrank breakers because they are checked first.
3. **Probe ping-pong.** With drill mode on, take a half-open probe and watch it reopen. Count how long the new cooldown is. Then reset manually and reflect in one sentence on when the automatic path is preferable to the manual reset.

## Summary

The queue protects itself and can be stopped by hand, and both mechanisms are per ticket type. The circuit breaker (BR-QUE-003) counts consecutive failures of one type: five in a row opens it, blocking all claims of the type; after a 5-minute cooldown it goes `half_open` and the next tick claims exactly one probe ticket (BR-QUE-002); the probe closes the breaker on success and reopens it on failure, restarting the cooldown; a manual reset ends the open state early and is audited. The shutter (BR-QUE-004) is the human control: engage with a reason to block ALL claims of a type regardless of breaker state, release with a reason, both transitions audited with the member id, and no self-release. At claim time shutters are honored first, then breakers. Drill mode (`POST /api/queue/tick?simulate=fail`) lets you rehearse all of it without side effects, while still writing real attempts and real audit events. `GET /api/queue/breakers` shows breakers, shutters, and stats in one view.

## Completion checklist

- [ ] I can draw the breaker lifecycle (`closed` → `open` → `half_open` → `closed`/`open`) with the 5-failure threshold and 5-minute cooldown, citing BR-QUE-003.
- [ ] I can explain the single-probe rule of `half_open` and what each probe outcome does (BR-QUE-002).
- [ ] I have engaged and released a shutter with reasons and verified that it blocks all claims of the type (BR-QUE-004).
- [ ] I have tripped a breaker with `?simulate=fail`, waited out the cooldown, and taken a probe.
- [ ] I have read `GET /api/queue/breakers` and found a manual reset and shutter transitions in `GET /api/audit/events`.

## Next tutorial

Tutorial 12 — approved knowledge and evidence-backed answers (Cage the Memory): the series leaves the queue for the memory module — versioned documents, citation ids, and answers that refuse rather than improvise.
