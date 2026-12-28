# Part IV (continued) & Part V — Operating the Governed Company

| Field | Value |
|---|---|
| Title | The Greymatter Book — Chapters 21–25 (Part IV concluded; Part V begins) |
| Version | 1.0 |
| Publication date | 2026-12-28 |
| Status | Draft |
| Intended audience | Engineers and the owner-operator running the console daily |
| Scope | Operations services, testing and security, deployment; then the daily rhythm and failure playbooks |
| Revision history | \| Version \| Date \| Status \| Notes \| / \| 1.0 \| 2026-12-28 \| Draft \| First draft, checked against SYSTEM-REFERENCE.md \| |

The build concludes with the machinery that runs all day: the queue and memory services that execute and answer (Chapter 21), the test suite that proves the guarantees (Chapter 22), and the production deployment that makes the console real (Chapter 23). Then the book changes register. Part V is about living with the system: the daily sweep that keeps a company healthy in twenty minutes (Chapter 24) and the five failure playbooks every operator eventually uses (Chapter 25).

## Chapter 21 — Implementing Operations

Chapter 20 showed the governance services; this chapter covers the three that operate continuously — `src/services/queue.ts`, `src/services/memory.ts`, and `src/services/capacity.ts`. Their shared trait is that they run without a human watching, which is exactly why every one of them was designed so that a human can audit what they did.

### The queue service: claims, attempts, controls

Ticket creation is idempotent by construction. The same tenant, idempotency key, and payload returns the original ticket marked `replayed: true` (BR-IDM-001); the same key with a different payload is a 409 conflict (BR-IDM-002). Callers that integrate the console — CI creating deploy tickets, an agent requesting work — can therefore retry their own writes safely.

The worker tick is the heartbeat. Each tick: check shutters, then breakers, per ticket type; claim due tickets with `FOR UPDATE SKIP LOCKED` so concurrent ticks never double-claim (BR-QUE-002); execute through the executor integration point; record each attempt with its outcome (attempts are 1-based); and schedule the next try on the backoff ladder — 60 seconds × 2^(n−1), capped at 30 minutes (BR-QUE-001). When attempts exceed the `max_retries` budget, the ticket becomes a dead letter, one per ticket, recoverable once with a fresh attempt budget (BR-QUE-005).

```mermaid
sequenceDiagram
    participant CR as Cron
    participant API as POST /api/queue/tick
    participant QS as queue service
    participant DB as PostgreSQL
    CR->>API: tick
    API->>QS: run tick
    QS->>DB: shutters engaged? (block ALL claims of that type)
    QS->>DB: breaker state? (open blocks, half_open admits one probe)
    QS->>DB: claim due tickets FOR UPDATE SKIP LOCKED
    DB-->>QS: claimed tickets (each locked, unique)
    QS->>QS: execute attempt (1-based), record outcome
    alt attempt succeeds
        QS->>DB: record success, ticket completes
    else attempt fails
        QS->>DB: record failure, schedule backoff 60s x 2^(n-1) capped 30 min
    end
```

Figure 21.1: One worker tick. The gates come before the claims; a shutter or open breaker means no ticket of that type moves, no matter how many workers tick.

The controls stay human-legible. A breaker opens itself after 5 consecutive failures of one type, cools down for 5 minutes, and probes with exactly one ticket; its manual reset is audited. A shutter never opens itself: engaging or releasing one is a human act, recorded with the acting member's id (BR-QUE-004). The queue's automatic behavior is bounded, and everything beyond the bounds is a named person's decision.

### The memory service pipeline

The memory service moves a document from arrival to citable evidence. A create writes the document and its first version, hashing content (BR-MEM-001) and chunking into roughly 800-character paragraph-bounded chunks, each stamped `DOC-0001#v1#c3`. A revision creates version v(N+1) and resets the document to draft — the previous approval no longer applies, so the new version is not evidence until it is approved again. Approval makes the latest approved version's chunks citable; archiving removes evidence immediately (BR-MEM-002).

Answering runs through the pure engine: score candidate chunks lexically — 70% question coverage plus 30% specificity — and support the answer only if the best chunk scores at least 0.34 and covers at least 0.5 of the question tokens, citing up to 5 chunks (BR-MEM-003). Anything else is `refused_unsupported` with the fixed refusal text (BR-MEM-004). Every answer — supported or refused — is recorded, so the answers table is both a product surface and a governance log: what was asked, what was cited, what was declined.

### Capacity charging: attention as a budget

The capacity service prices human attention. Review units are charged per governance activity, from a fixed default schedule: sentence approval 5, sentence rejection 2, document review 4, dead letter review 8, gate override 3, handover rehearsal 10, reserved action authorization 5. Charges append to `review_ledger` — append-only, like every record of something that happened — and `review_capacity` holds one row per tenant per day comparing burn against the budget and its warn threshold (BR-CAP-001).

Charging happens before the action is accepted (BR-CAP-002): a charge that would exceed the budget throws `CapacityExceededError`, surfacing as HTTP 429, and nothing is written. The rule's edge is documented as honestly as its core: if the governed decision itself already succeeded and only the charge fails afterward, the decision is not rolled back — the system records what actually happened rather than pretending otherwise.

Spend runs in parallel: `cost_entries` append actual costs in integer micros (BR-CAP-004 — no floats, ever; `$1.25` is 1_250_000), attributed to the provider and model that incurred them, and the daily spend ceiling (default 50,000,000 micros — $50.00) has an 80% warn band (BR-CAP-003). Both status feeds — review units and spend — are evidence the gates consume, which is how the budget system talks to the release system: a company over its ceiling does not ship.

**Note:** The unit schedule lives in the canon, not in the interface. If you change a cost, change the BR-CAP-002 line first, then the code, then the test — the catalog is the spine.

## Chapter 22 — Testing and Security

The test suite is where the BR-* catalog stops being prose. Thirteen files, 122 tests, all running against real SQL — this chapter tours the suite and then looks at the security properties it pins: role enforcement, tenant isolation, tamper detection, and the reserved-action rules that keep dangerous verbs human.

### Shape of the suite

The suite splits by layer, mirroring the architecture:

| Suite | Files | Tests | Runs against |
|---|---|---|---|
| Pure engines | `tests/canonical.test.ts`, `tests/gate-engine.test.ts`, `tests/queue-policy.test.ts`, `tests/capacity-engine.test.ts`, `tests/memory-engine.test.ts`, `tests/audit-chain.test.ts`, `tests/handover-readiness.test.ts`, `tests/reserved-actions.test.ts` | 70 | Nothing — plain function calls |
| Integration | `tests/integration-sentences.test.ts`, `tests/integration-queue.test.ts`, `tests/integration-memory.test.ts`, `tests/integration-audit-capacity.test.ts`, `tests/integration-handover.test.ts` | 52 | Per-file in-memory PGlite, real migrations |

Vitest's forks pool gives each file its own process; each integration file provisions a fresh embedded database and runs the versioned migrations against it, so every integration test executes the same schema that production deploys. Shared fixtures — tenant and member setup — live in `tests/helpers.ts`. The split is deliberate: engine rules are cheap to test exhaustively (every threshold boundary, every aggregation permutation), and integration tests spend their budget on the properties that only appear with real transactions and real rows.

### What the security tests pin

Four families of security property are under continuous test.

**Role enforcement.** The authorization helpers are tested at their boundaries: auditor reads succeed and auditor writes fail with 403; operator writes succeed but operator approvals fail with 403 because `requireApprovalRole` demands reviewer or owner (BR-SEN-003); owner passes everything. The tests assert the HTTP mapping, not just the boolean — a 403 that reaches the client as a 500 is still a broken gate.

**Tenant isolation.** Integration tests create two tenants, act as one, and attempt to read and mutate the other's resources. The expected result is always 404 — a cross-tenant resource must be indistinguishable from a missing one. The tests cover the read paths and the write paths, because tenancy bugs in mutation handlers are the expensive kind: they do not just leak data, they forge it.

**Tamper detection.** `tests/audit-chain.test.ts` and the audit integration tests verify the chain end to end: append events, verify — pass; then mutate a hashed field directly in the database and verify — fail. The test suite is allowed to do what no application code ever does: write to `audit_events` out of band, precisely to prove that `GET /api/audit/verify` catches it. Genesis linkage (64-zero `prev_hash`), per-tenant chain formation under the global `seq`, and the documented limitation that `summary` is not hashed are all pinned here (BR-AUD-001).

**Reserved actions.** `tests/reserved-actions.test.ts` pins the human-only boundary. An agent or system actor may request `send`, `delete`, or `pay` (BR-RES-001, BR-RES-002), but authorization attempts by agents are rejected; only a human authorizes. Typed confirmation is tested at its edges: the exact per-resource phrase — `PAY INVOICE INV-2026-001` for that invoice, not for another — must match verb, resource type, and resource id (BR-RES-003); stale phrases cannot match, a mismatched resource id is rejected, and execution only proceeds from `authorized` status inside the 24-hour TTL window (BR-RES-004). Every transition asserts an audit event with a human actor.

### Drills: rehearsing failure on demand

The suite also rehearses operational failure. The queue's drill mode — `POST /api/queue/tick?simulate=fail` — forces attempt failures so tests (and operators in Chapter 25) can walk the full path: failure recorded, backoff scheduled, retries consumed, dead letter written, breaker count incremented. A reliability mechanism you have never watched fail is a mechanism you do not actually have; the drill mode converts that sentence into a repeatable experiment.

### The maintenance discipline

The suite's value depends on one habit: new behavior arrives with its test in the same change. The practical checklist for a new rule: add the BR-* line to the canon, implement in engine or service, add the pure test (if it is a decision) and the integration test (if it touches SQL), and run the quartet from Chapter 18. The canon's test count — 122 — is itself machine-generated by `scripts/gen-canon.py`, so a suite that grows silently produces a canon that disagrees with reality, and the disagreement is the alarm.

**Note:** Integration tests deliberately use real migrations rather than schema snapshots. If a migration only works on a fresh database but not on an upgraded one, the tests may not see the difference today — keep migrations append-only and test upgrades explicitly when the schema evolves.

## Chapter 23 — Deployment and Production Operations

The console earns its guarantees in production, where the database is durable, identity is real, and the queue runs on a schedule. The target topology is deliberately boring: Vercel for the Next.js application, Neon for Postgres, Clerk for identity. Boring is the requirement — every hour spent operating exotic infrastructure is an hour not spent governing the company.

### The topology and its environment

Three providers, three concerns. Vercel runs the built app and its route handlers, including the worker tick endpoint. Neon provides pooled Postgres — the driver the advisory-lock serialization assumes (BR-AUD-002). Clerk issues sessions that `src/lib/auth.ts` resolves into members. Configuration is environment variables, templated in `.env.example`: the Neon database connection, the Clerk credentials, and nothing else surprising. `GM_DB_DRIVER=pglite` is explicitly a local-and-test setting — production always points at real Postgres, because the mutex-based serialization of PGlite is not the mechanism production relies on.

Deployment is the Next.js production build gated by the Chapter 18 quartet, with smoke last: a deploy that cannot pass health, 401 enforcement, the sign-in page, and redirect checks does not go out. The environment checks live in `src/db/index.ts` and `src/lib/auth.ts`, and they fail loudly — a missing database URL is a startup error, not a mystery.

### Scheduling the worker

The queue only works if something ticks it. In production, a cron schedule calls `POST /api/queue/tick` — the worker entry point the canon designates for exactly this. The interval is a policy choice: a one-person company's tickets are sparse, so a frequent, cheap tick beats a rare, heavy one; the design (SKIP LOCKED claims, per-type gates) already tolerates overlapping and frequent invocations. The drill mode rides along: an operator can call the tick manually with `?simulate=fail` in production to rehearse failure handling against real infrastructure without waiting for a real outage.

### Evidence exports

Evidence that lives only in the database dies with the database — and, more practically, it cannot be handed to anyone else. Two endpoints export it. `GET /api/exports/audit` returns the audit trail as JSON (with `?download=true` for a file attachment). `GET /api/exports/bundle.zip` returns the full evidence bundle: a manifest, the JSON bundle of records, an operational markdown rendering, and a README that carries the chain digest. The bundle's shape and verification procedure are Appendix E; the operational habit is Chapter 24's weekly loop — export on a schedule, store the ZIP somewhere durable, and let the README's digest stand as the fingerprint of the chain at export time.

### Backup and restore, with verification

Neon's backups cover durability; the console adds the step that makes restores trustworthy: verify after restore. The procedure:

1. Restore the backup into a scratch database, never over the live one.
2. Point a console instance at the scratch database.
3. Call `GET /api/audit/verify` against it — every entry hash is recomputed, linkage checked from the 64-zero genesis.
4. Compare the chain digest against the most recent evidence bundle's README.
5. Only then promote the restore.

The verification step matters because a backup that restores bytes faithfully is not the same as a backup that restores a valid chain — and because the check is cheap, there is no excuse for skipping it. A restore drill (scratch database, verify, discard) belongs in the weekly loop alongside the export.

### What production does not include — yet

The canon's non-goals are production truths, stated plainly: the ticket executor and the reserved-action effect are integration points returning summaries, not shipped provider integrations; answers use lexical scoring, not embeddings; there is no multi-tenant UI switching — one member maps to one tenant, isolated by construction; membership is a manual, auditable insert; and there is no horizontal worker scaling guarantee on PGlite (irrelevant in production, which runs pooled Postgres). Operating the console well means knowing these boundaries and working inside them — Chapter 28 covers the roadmap for moving them.

# Part V — Operating the Governed Company

Software that runs a company is not finished when it deploys; it is finished when operating it is a habit. Part V is that habit: the daily sweep (Chapter 24), the failure playbooks (Chapter 25), the metrics that show whether governance is working (Chapter 26), the moves that come when a second person joins (Chapter 27), and the honest roadmap (Chapter 28).

## Chapter 24 — A Daily Operating Rhythm

Governance decays silently. A dead letter sits unnoticed for a week; an approval expires; the audit chain breaks on a Tuesday nobody is watching. The console's response is a fixed daily sweep — ten to twenty minutes, in the same order every day — plus a weekly loop for the slower checks. The order matters: each step is cheap on a healthy day, and each step is designed so that a sick day surfaces in the first minutes, not the last.

### The daily sweep

**Step 1 — Overview tiles (2 minutes).** Open the console; the overview page (`src/app/(console)/page.tsx`, fed by `src/services/overview.ts` and `GET /api/overview`) renders the company at a glance: queue depth, sentence statuses, capacity burn against budget, spend against ceiling, evidence health. Most days this is the whole visit — tiles green, move on. Anything amber or red tells you where to spend the rest of the sweep.

**Step 2 — Queue dead letters (3 minutes).** Check `GET /api/dead-letters`. A dead letter is a ticket that exhausted its retries — attempt after attempt through the 60-second backoff ladder, capped at 30 minutes, until the budget was spent. Empty list: done. Otherwise, each dead letter wants triage now or an explicit decision to defer (Chapter 25 has the procedure; dead letter review charges 8 review units, so triage is a budgeted, deliberate act).

**Step 3 — Sentences (3 minutes).** Load the sentences list; the lazy `expireDueSentences` runs on view, expiring anything past `expires_at` with an audited actor = system. Scan for: approved sentences near expiry (renew if still true — renewal only works on approved sentences, BR-SEN-006), drafts waiting on review (approval charges 5 units), and anything revoked or expired that should be replaced with a new version. The question this step answers: does what the company believes still match what the company is doing?

**Step 4 — Memory canary (3 minutes).** Ask the memory one question it should support and one it should refuse. The first must come back supported with citations (`DOC-0001#v1#c3`-style citation ids, up to 5); the second must come back `refused_unsupported`. A canary that supports without citations means evidence leaked in through a path approval was supposed to gate; a canary that refuses a supported question means approved evidence went missing — archived, revised, or expired. Either direction, the drift is caught in a day.

**Step 5 — Audit verify (2 minutes).** Call `GET /api/audit/verify`. Green means the chain is intact from the 64-zero genesis through the latest event — every entry hash recomputes, every link connects. This is the step that turns "the console looks healthy" into "the console's history is trustworthy." It runs last because it verifies everything the earlier steps touched.

Ten to twenty minutes, five steps, and the day's governance is confirmed rather than assumed. The sweep's cost is visible in the console's own ledger — a day's sweep that involves approvals or overrides charges review units against the daily budget, which is the system reminding you that attention is the scarce resource it exists to protect.

### The weekly loop

Once a week, slower checks join the sweep:

- **Runbook rehearsal.** Rehearse one runbook (charges 10 units). A runbook that has not been rehearsed in 30 days stops counting toward handover readiness (BR-HND-001) — the system measures practice, not paperwork.
- **Handover readiness.** Check the seven criteria: published runbook, rehearsal within 30 days, rehearsal evidence, at least one approved sentence, no open dead letters, documented settings, verified audit chain. The score is a weekly statement of "could someone else run this tomorrow?"
- **Export the evidence bundle.** `GET /api/exports/bundle.zip`, store the ZIP durably. The README's chain digest is the fingerprint of the week's history.
- **Restore drill.** Once in a while, restore the latest backup into scratch and verify the chain (Chapter 23). A restore that has never been rehearsed is a hope, not a plan.
- **Controls review.** Scan breakers and shutters: anything engaged that should not still be? A shutter left engaged is a queue that silently does nothing — the weekly review is its discovery mechanism.

### Why the rhythm works

The sweep is short because the system does the watching: lazy expiry, breaker counts, capacity thresholds, and chain verification are all computed, not remembered. The human's job reduces to looking at five surfaces in a fixed order and acting on what is not green. That is the right division of labor — machines detect, humans decide — and the fixed order means a distracted morning still covers the checks that matter, in the order they matter.

## Chapter 25 — Handling Failures and Exceptions

Five failure modes recur in a governed console. Each has a playbook: detect, diagnose, respond, verify, audit. None of them requires reading code; all of them require knowing what the console's own records are telling you.

```mermaid
flowchart TD
    A["Signal detected"] --> B{"What fired?"}
    B -- "ticket exhausted retries" --> DL["Dead letter procedure"]
    B -- "breaker open" --> OB["Breaker procedure"]
    B -- "shutter engaged" --> SH["Shutter procedure"]
    B -- "429 on a write" --> CE["Capacity procedure"]
    B -- "audit verify fails" --> BC["Chain procedure"]
```

Figure 25.1: Failure triage. The signal usually names the playbook; the discipline is running the whole procedure, including the audit step, every time.

### Dead letter

**Detect:** the daily sweep's dead-letter list, or a ticket in `dead_letter` status. **Diagnose:** read the ticket's attempts — each attempt's outcome and timing show what failed and whether it failed the same way every time (a bug or a dead dependency) or differently (flakiness). **Respond:** fix the cause first; recovering before fixing just spends the fresh budget on the same failure. Then recover — the ticket requeues with a fresh attempt budget, and the recovery is recorded in the dead letter row. **Verify:** watch the ticket complete on its next successful attempt. **Remember:** a dead letter recovers once (BR-QUE-005); if it dies again, it is a new dead letter and a new decision — do not keep reviving a ticket whose cause you have not actually fixed.

### Open breaker

**Detect:** queue tiles or the breakers view showing `open` for a type. **Diagnose:** an open breaker means 5 consecutive failures of that type (BR-QUE-003) — the queue has already stopped touching the dependency, which is the breaker doing its job. Read the recent attempts of that type to see why. **Respond:** usually, wait — the 5-minute cooldown moves the breaker to `half_open` and one probe ticket tests the dependency. Probe success closes it; probe failure reopens it for another cooldown. Manual reset is available and audited; use it when you have fixed a cause and want to skip the cooldown, not to brute-force past an outage. **Verify:** breaker `closed`, queue draining. **Audit:** resets and probe outcomes are in the chain — confirm in the audit view.

### Engaged shutter

**Detect:** a type's tickets not moving despite no failures; the shutters view shows the shutter engaged. **Diagnose:** a shutter is manual — someone (possibly you, possibly a past incident response) decided this type must not run. The audit chain shows who engaged it and when (BR-QUE-004). **Respond:** if the reason is past, release the shutter; the release is audited with your member id. If the reason is current, leave it engaged and say so in your notes — a shutter during an active incident is correct behavior. **Verify:** claims of that type resume; the queue drains. **Never treat** a shutter as a fix; it is a pause with a name on it.

### Capacity exceeded

**Detect:** a write rejected with 429 and `CapacityExceededError`, or the capacity tile showing exceeded status. **Diagnose:** read the review ledger — what burned the day's budget? A surprise usually means retries of governance actions, an unusual incident, or a budget set below reality. **Respond:** decide deliberately. Wait until tomorrow (the budget is daily, one row per tenant per day); defer the non-urgent action; or raise the budget in settings — a conscious owner decision, visible in the chain. Remember the documented edge: a decision that already succeeded is not rolled back when its charge fails (BR-CAP-002) — the ledger records what actually happened. **Verify:** the action you deferred either happened the next day or was consciously dropped; neither should be silent.

### Broken chain

**Detect:** `GET /api/audit/verify` reports failure — an entry whose recomputed hash does not match, or a link that does not connect. **This is the most serious signal the console can produce.** **Diagnose:** first, do not write anything — every new event extends a chain whose integrity is now in question. Find the first failing `seq`: the entry itself was edited (a hashed field changed after append), or a row was deleted or inserted into the middle of the tenant's strand. **Respond:** the chain cannot be "repaired" by rewriting — that is the attack the design exists to defeat. Compare against your most recent evidence bundle: the ZIP's README carries the chain digest, and the JSON bundle contains the events as they were at export time. The bundle tells you what the history said before the break. Then treat it as an incident: identify who had write access, correlate with the audit trail's last verified event, and re-establish a known-good state (restore from backup into scratch, verify there, promote — Chapter 23's procedure). **Verify:** verification passes on the restored state; the break itself is documented outside the console, in the incident record. **Audit:** the response's irony is real — the chain that broke cannot honestly record its own repair — so the paper trail for this playbook lives in your exports and incident notes, which is exactly why the weekly export exists.

**Warning:** A broken chain is not a bug to patch quietly. The console's entire value is that its history is trustworthy; when that property fails, the honest response is pause, preserve evidence, and restore — never rewrite in place.
