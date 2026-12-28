# Greymatter Conductor Console — Software Requirements Document

| Field | Value |
|---|---|
| **Title** | Greymatter Conductor Console — Software Requirements Document |
| **Version** | 1.0 |
| **Publication date** | 2026-12-28 |
| **Status** | Reviewed (checked against `publications/SYSTEM-REFERENCE.md`) |
| **Intended audience** | Engineering: implementers, reviewers, and maintainers of the console; QA engineers writing and executing verification; deployers wiring integration points |
| **Scope** | The complete v1 system as implemented: the eleven governed workflows, the REST API surface, the 28-table data model, the BR-* governance invariants, the state machines, security controls, and the verification mapping. Planned capabilities appear only where explicitly marked |

**Revision history**

| Version | Date       | Status   | Notes                     |
|---------|------------|----------|---------------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication       |

This document specifies what the Greymatter Conductor Console does and how it must behave. Every statement is derived from the canon (`publications/SYSTEM-REFERENCE.md`) and the implementation it was generated from; where the two disagree, the canon wins and this document MUST be corrected. Identifiers of the form SRD-REQ-xxx, SRD-INT-xxx, SRD-DATA-xxx, SRD-SEC-xxx are traced to PRD requirements in §3.10.

---

## 3.1 System overview

### 3.1.1 Purpose

The Greymatter Conductor Console is a human-controlled governance and operations console for companies that run work through autonomous AI agents. Six practices, each backed by a module, convert operating anxieties into enforced guarantees: standing instructions are versioned and hash-identified (Sentences), release decisions are reproducible evidence evaluations (Gates), customer commitments survive retries and land in a counted dead letter (Queue), the knowledge base answers with citations or refuses outright (Memory), attention and AI spend are budgeted with hard ceilings (Capacity & Spend), and continuity is demonstrated rather than assumed (Handover). Cross-cutting modules (Audit & Evidence, Reserved Actions, Settings, Overview) complete the nine console modules. Every governance mutation is attributable to an actor, and every tenant's audit trail is an append-only, tamper-evident hash chain.

### 3.1.2 System boundaries

The console SHALL be treated as a control plane, not an agent runtime. Within its boundary it owns the 28-table data model, the lifecycles in §3.2, the audit chain, the REST API in §3.7, the web console pages, and the evidence exports. It explicitly does NOT:

- execute agents, host models, or schedule agent workloads (the `agents` table is an inventory; the ticket executor is an operator-supplied integration point);
- ship real provider integrations — outbound `send`, `delete`, and `pay` effects and ticket effects are integration points returning summaries (Planned beyond v1: integration work, not console work);
- provide embedding or vector similarity for memory matching — matching is deliberately lexical and transparent (token coverage and specificity); semantic matching is Planned (not implemented in v1);
- improvise answer content — unsupported questions receive the fixed refusal text, never generated prose;
- provision tenants or administer members across companies — tenancy is row-level (`tenant_id` on every business table) with one member ⇄ one tenant; self-serve provisioning is Planned (not implemented in v1);
- auto-provision members from Clerk — membership is an explicit, auditable insert;
- guarantee horizontal worker scaling on the PGlite driver — that driver exists for tests and offline use only;
- make the audit chain tamper-proof — it is tamper-evident: a party with database write access can corrupt storage, and verification will detect it.

### 3.1.3 Actors

| **Actor** | Kind | Capabilities |
|---|---|---|
| owner | human (member role, rank 4) | Everything operator can do, plus start and complete Handovers and owner-reserved actions. Passes the approval role (`requireApprovalRole` accepts `reviewer` or `owner`) |
| operator | human (member role, rank 3) | Daily operations: create and transition Sentences, define and run Gates, override warn verdicts, create tickets and drive the worker loop, shutters, breaker resets, dead-letter recovery, register and version Documents, cost entries, request/authorize/execute reserved actions, Runbooks and Rehearsals, update Settings |
| reviewer | human (member role, rank 2) | Read access plus approve/reject of Sentences and Documents (the approval role). Cannot perform operator mutations; an operator cannot approve |
| auditor | human (member role, rank 1) | Read-only everywhere plus exports and asking the knowledge base. MUST NOT be able to mutate any governance state (verified by test) |
| agent | external software | MAY request reserved actions via the API (self-identified `actorType: agent`) and create tickets as integrations. MUST NOT be able to authorize a reserved action; holds no member session |
| system | the console itself | Lazily expires Sentences, records queue claims and attempt outcomes, records answers and audit events; audit events use `actorType: system` with actor id `greymatter` or the worker id |

Role rank is `auditor` (1) < `reviewer` (2) < `operator` (3) < `owner` (4); `hasRole` grants a capability when the actor's rank is at least the required rank. Approvals additionally require the `reviewer` or `owner` role explicitly — rank alone is not sufficient.

### 3.1.4 External dependencies

| **Dependency** | Role in the system | Integration boundary |
|---|---|---|
| Neon Postgres | Production datastore | Reached through the `postgres` driver via `DATABASE_URL`; all access through Drizzle ORM |
| Clerk | Identity provider for real deployments | Session claims resolved to a `members` row by `external_id`; enabled when `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` are both set |
| Cron worker | Drives the queue in production | SHALL call `POST /api/queue/tick` on a schedule; the endpoint is the entire worker contract |
| LLM providers (optional) | Source of AI spend | Recorded as `cost_entries` rows with `provider`/`model` attribution; the console integrates with no provider directly |
| Embedded PGlite | Tests and offline operation | Selected by `GM_DB_DRIVER=pglite`; no external service required |

None of these dependencies is required for development: the console runs fully on PGlite with dev-identity authentication.

### 3.1.5 Operating environment

| **Component** | Requirement |
|---|---|
| Node.js | 20.9 or later (the package `engines` field specifies `>=20.9.0`); 24.x supported by the toolchain |
| Framework | Next.js 16 (App Router, React 19), TypeScript strict mode |
| Database | PostgreSQL 14 or later (Neon in production); embedded PGlite for tests and offline use |
| Runtime posture | Every endpoint except `GET /api/health` requires authentication; the application MUST boot with no external services (`npm run dev` with no keys) |

---
## 3.2 Functional specifications

Eleven workflows cover the system's behavior, each specified with Preconditions, Trigger, Input, Validation, Processing, Business rules, Output, Error conditions, Audit requirements, and Authorization requirements. All writes are transactional: the mutation and its audit event commit together (BR-AUD-002).

### 3.2.1 Sentence lifecycle (SRD-REQ-001)

**Preconditions.** Authenticated member in a resolved tenant; references (`SEN-0001`) sequential per tenant via `nextSeqReference` (count + 1, zero-padded to four digits).

**Trigger.** `POST /api/sentences` (create); `POST /api/sentences/[id]/transition` with `action` ∈ `submit | approve | reject | revoke | renew | revise`.

**Input.** Create: `title` (1–200 chars), `statement` (1–4000 chars), `scope` (`{ domains (min 1), environment }`, `environment` ∈ `production | staging | development | internal`), `permittedTools` (default `[]`), `expiresAt` (ISO datetime, optional). Transitions: `rationale` (≤2000), `expiresAt` (renew), `title`/`statement`/`scope`/`permittedTools` + `changeNote` (≤500) (revise).

**Validation.** Zod on every input; the service also rejects an empty statement, an empty domain list, renew without `expiresAt`, and revise without `title`, `statement`, `scope`.

**Processing.**
1. Create: sets `currentVersion = 1`, status `draft`, inserts v1 into `sentence_versions` with `content_hash = SHA-256(canonicalJson({ statement, scope, permittedTools }))`, tools sorted before hashing (BR-SEN-001); the hash is independent of key and tool order.
2. Submit: draft → `pending_approval`; any other source status is an error.
3. Decide: loads the row `FOR UPDATE`; only `pending_approval` may be decided. An `approvals` row is inserted (`decision`, `reviewerMemberId`, `rationale`, `decidedAt`). Approval binds `approvedVersion`, `approvedHash`, `approvedAt`, `approvedByMemberId`, and clears `rejectionReason`; the audit payload records `selfApproval: true` when the approver is the sentence owner (documented residual risk for a one-person company). Rejection stores `rejectionReason`. The reviewer's budget is then charged (`sentence_approval` = 5, `sentence_rejection` = 2 units); a charge that would exceed the budget does not roll back the decision — the API returns `chargedUnits: -1` and the shortfall is visible on the Capacity page (documented BR-CAP-002 behavior).
4. Revise: rejected if `revoked`. Creates version N+1 with a fresh content hash, clears approval binding fields and `rejectionReason`, and resets status to `draft` from `approved`/`pending_approval`; from `rejected` the status remains `rejected` (a new version is added; re-approval requires the submit path, which only drafts can take).
5. Revoke: permitted from any status except `revoked` (re-revocation fails); sets `revokedAt`. Revoked sentences are immutable — every later transition fails.
6. Renew: approved sentences only; extends `expiresAt`.
7. Expire: lazy — listing sentences runs `expireDueSentences`, flipping `approved` sentences with `expires_at < now` to `expired`, audited with `actorType: system` (actor `greymatter`). No cron job is involved.

**Business rules.** BR-SEN-001 (hash determinism), BR-SEN-002 (immutable versions), BR-SEN-003 (approval binds identity; approval role), BR-SEN-004 (revise → re-approve; revoked immutability), BR-SEN-005 (lazy expiry), BR-SEN-006 (renewal for approved only), BR-CAP-002 (charge semantics), BR-IDM-003 (create accepts `Idempotency-Key`).

**Output.** Create `201 { sentence }`; approve/reject `{ sentence, chargedUnits }`; other transitions `{ sentence }`; detail GET `{ sentence, versions, approvals }`.

**Error conditions.** `400 validation_failed` (Zod, with `issues`); `400 bad_request` for invalid transitions ("Only draft sentences can be submitted…", "Sentence is …; only pending_approval can be decided.", "Revoked sentences are immutable…", "Only approved sentences can be renewed."); `403 forbidden` for a non-reviewer/owner approval; `404 not_found` for a foreign or missing id.

**Audit requirements.** One event per transition: `sentence.created`, `sentence.submitted`, `sentence.approved`, `sentence.rejected`, `sentence.revised`, `sentence.revoked`, `sentence.renewed`, `sentence.expired`; `resourceType: "sentence"`, `human` actor (except expiry: `system`).

**Authorization requirements.** Create, submit, revise, revoke, renew: `operator`+. Approve/reject: `requireApprovalRole` — `reviewer` or `owner` only. Read: `auditor`+.

### 3.2.2 Gate run evaluation (SRD-REQ-002)

**Preconditions.** A Gate (`GAT-0001`) exists with at least one check from the six standard types: `tests_pass`, `build_succeeds`, `audit_chain_intact`, `budget_within_ceiling`, `review_capacity_available`, `knowledge_current`.

**Trigger.** `POST /api/gates` (define); `POST /api/gates/[id]/run` (evaluate); `POST /api/gate-runs/[id]/override` (override a warn).

**Input.** Define: `name` (1–200), `description` (≤2000), `checks` array (min 1) of `{ type, warnThreshold?, failThreshold? }` (string | number | boolean | null). Run: `trigger` ∈ `manual | scheduled | pre_release` (default `manual`) plus optional `externalEvidence` (partial `{ tests, build }`). Override: `rationale` (1–2000).

**Validation.** Zod on all three inputs. Unknown check types are rejected at definition time; at evaluation time any type the engine cannot evaluate fails closed.

**Processing.**
1. Evidence collection (BR-GAT-003): `collectEvidence` gathers live evidence — audit-chain verification, today's capacity snapshot, spend against the ceiling, knowledge staleness (approved documents not re-approved within 30 days). Tests and build evidence MUST be caller-supplied (CI or operator); the server cannot fabricate them. Caller evidence is merged over live evidence.
2. Evaluation (BR-GAT-001): `evaluateGate` is a pure function — no I/O, no clock, no randomness. Each check yields `pass | warn | fail | skipped`; missing evidence yields `skipped` (counts as pass); unknown check types yield `fail` ("Unknown check type — engine cannot evaluate it."). Verdict: any `fail` ⇒ `fail`; else any `warn` ⇒ `warn`; else `pass`.
3. Persistence: a `gate_runs` row (`RUN-0001`, sequential per tenant) with `trigger`, `status` (`passed | warned | failed`), `verdict`, the full `evidence` JSONB, and a summary ("All N checks passed." / "N warning(s), no failures." / "N failure(s). Release blocked."); one `gate_checks` row per check with `checkType`, `status`, `observed` JSON, `message`.
4. Override (BR-GAT-002): only `verdict = warn` runs are overridable, by `operator`+, with a non-empty rationale; sets `status = overridden`, `overrideMemberId`, `overrideRationale`, `overriddenAt`. A `fail` verdict can never be overridden. The override charges `gate_override` (3 units); the charge result is surfaced without rolling back the override.

**Business rules.** BR-GAT-001 (aggregation, fail closed), BR-GAT-002 (warn-only override), BR-GAT-003 (evidence provenance), BR-CAP-002 (override charge).

**Output.** Run `201 { run, verdict, checks, summary }`; override `{ run }`; run GET `{ run, checks }`.

**Error conditions.** `400 validation_failed`; `400 bad_request` for "A failed gate run can never be overridden." and "Only warn verdicts can be overridden."; `403 forbidden` below operator rank; `404 not_found` for a foreign gate or run.

**Audit requirements.** `gate.created`, `gate.run_evaluated` (verdict and full evidence in the payload), `gate.run_overridden` (prior verdict and rationale).

**Authorization requirements.** Define, run, override: `operator`+. Read: `auditor`+.

### 3.2.3 Ticket processing (SRD-REQ-003)

**Preconditions.** Authenticated member (`operator`+ for all mutations). Breaker and shutter rows are upserted per (`tenant_id`, `ticket_type`) on first use.

**Trigger.** `POST /api/tickets` (create); `POST /api/queue/tick` (worker loop); `POST /api/queue/shutters`; `POST /api/queue/breakers` (reset); `POST /api/dead-letters/[id]/recover`.

**Input.** Create: `type` ∈ `customer_request | fulfillment | refund | escalation | content_delivery | custom`, `title` (1–300), `description` (≤8000), `priority` (1–9, default 5; 1 is highest), `payload` (object), `maxRetries` (0–10, default 3). Tick query: `simulate` (`fail` for drills), `limit` (default 5, capped 25), `worker` (default `api-worker`). Shutter: `ticketType`, `engaged` (boolean), `reason` (≤500). Breaker reset: `action: "reset"`, `ticketType`. Recover: `note` (≤1000).

**Validation.** Zod on all bodies. References (`TIK-0001`) sequential per tenant. A partial unique index on (`tenant_id`, `idempotency_key`) where the key is not null enforces one ticket per key (BR-IDM-001); the service-level `idempotencyKey` path replays the original ticket (`replayed: true`) when the canonical payload hash matches and conflicts otherwise (BR-IDM-002); API-level idempotency is §3.2.11 (BR-IDM-003).

**Processing.**
1. Create: inserts the ticket with status `pending`, `retryCount = 0`, `nextAttemptAt = now`; audits `ticket.created`.
2. Claim (BR-QUE-002): the tick evaluates shutters first (an engaged shutter blocks ALL claims of its type), then breakers (an `open` breaker blocks claims until its 5-minute cooldown elapses, then allows one probe). Due tickets — status `pending` or `failed` with `next_attempt_at ≤ now` — are claimed atomically with `FOR UPDATE SKIP LOCKED`, ordered by `priority` then `nextAttemptAt`; probe types claim exactly one ticket. Claims set `status = in_progress`, `claimedBy`, `claimedAt`, and audit `queue.claimed` (`actorType: system`, actor = worker id).
3. Execute: the claimed ticket is handed to the executor callback — the operator's integration point. The shipped default executor is a no-op returning success; `?simulate=fail` forces failure for drills. An executor may return attributed cost (`costMicros`, `costProvider`), recorded as a `cost_entries` row with `operation = "ticket_execution"` and the ticket id.
4. Attempt recording (BR-QUE-001): the ticket is re-read `FOR UPDATE` (guards against stale reads); `attemptNumber = retryCount + 1`; a `ticket_attempts` row is appended (1-based, outcome `succeeded | failed`, `errorMessage`, `durationMs`, `startedAt`, `finishedAt`). Success: ticket → `succeeded` with `completedAt`, breaker closes, audit `ticket.succeeded`. Failure: if `attemptNumber ≥ 1 + maxRetries`, the ticket → `dead_letter` with `lastError` and a `dead_letters` row (reason, `failedAt`); otherwise the ticket → `failed` with `retryCount = attemptNumber` and `nextAttemptAt = failedAt + backoff` (60 s base × 2^(n−1), capped 30 minutes, no jitter). Every failure updates the breaker (a probe failure reopens; 5 consecutive failures open) and audits `ticket.failed` or `ticket.dead_letter`.
5. Shutter (BR-QUE-004): engaging sets `active`, `reason`, `engagedByMemberId`, `engagedAt`; releasing sets `disengagedAt`. Both audited (`queue.shutter_engaged` / `queue.shutter_released`).
6. Breaker reset: sets state `closed`, `failureCount = 0`, clears `openedAt`/`halfOpenUntil`; audited (`queue.breaker_reset`).
7. Recovery (BR-QUE-005): the dead letter is locked `FOR UPDATE`; an already-recovered dead letter fails. The original ticket is reset — `status = pending`, `retryCount = 0`, `nextAttemptAt = now`, `lastError = null` — and the dead-letter row records `recoveredAt` and `resolvedByMemberId`. A dead letter can be recovered once; the schema column `recoveredTicketId` is reserved for linking a superseding ticket (v1 recovery requeues the original in place).

**Business rules.** BR-QUE-001 (max retries → dead letter; backoff), BR-QUE-002 (atomic claims; shutters then breakers; single probe), BR-QUE-003 (breaker threshold 5, cooldown 5 min), BR-QUE-004 (manual shutter), BR-QUE-005 (single recovery with fresh budget), BR-IDM-001..003 (idempotent creation), BR-CAP-004 (executor cost entries are integer micros).

**Output.** Create `201 { ticket, replayed }` (`200` when replayed); tick `{ claimed, succeeded, failed }`; shutter/reset/recover return the affected row.

**Error conditions.** `400 validation_failed`; `400 bad_request` for "Dead letter already recovered."; `404 not_found` for a foreign dead letter; `409 idempotency_conflict` on header reuse with a different body; `403 forbidden` below operator rank.

**Audit requirements.** `ticket.created`, `queue.claimed`, `ticket.succeeded`, `ticket.failed`, `ticket.dead_letter`, `queue.shutter_engaged`, `queue.shutter_released`, `queue.breaker_reset`, `queue.dead_letter_recovered`.

**Authorization requirements.** All writes: `operator`+. Reads (tickets, dead letters, breaker/shutter states): `auditor`+.

### 3.2.4 Knowledge pipeline (SRD-REQ-004)

**Preconditions.** Authenticated member. Document references (`DOC-0001`) sequential per tenant; a document starts at `currentVersion = 0`, status `registered`.

**Trigger.** `POST /api/documents` (register); `POST /api/documents/[id]/transition` with `action` ∈ `add_version | approve | reject | archive`; `POST /api/answers` (ask); `GET /api/answers` (list).

**Input.** Register: `title` (1–300), `sourceType` ∈ `manual | file | url | provider` (default `manual`), `sourceUri` (≤2000). Add version: `content` (required, ≤200,000 chars). Decide: optional `rationale` (≤2000). Ask: `question` (1–1000).

**Validation.** Zod on all bodies; the service rejects empty content, archived documents are immutable (`add_version` fails), and approval requires `currentVersion > 0` ("A document cannot be decided before it has content.").

**Processing.**
1. Register: creates the document, status `registered`; audits `document.registered`.
2. Add version (BR-MEM-001): version = `currentVersion + 1`; `content_hash = SHA-256(canonicalJson({ reference, version, content }))`; content is split on paragraph breaks and packed to a ~800-character target with no mid-sentence cuts (an oversized paragraph becomes its own chunk); each chunk is stamped with its citation id `DOC-0001#vN#cM` (1-based chunk index, unique per tenant) and a per-chunk `content_hash` over `{ reference, version, index, content }`. The document moves to `under_review`. The version review charges `document_review` (4 units); a failed charge does not roll back the version.
3. Approve/reject: `requireApprovalRole`. Approve sets `approvedByMemberId` and `approvedAt`; from that moment the current version's chunks are citable evidence (BR-MEM-002). Reject records the rationale. Both audited.
4. Answer (BR-MEM-003): evidence is the chunk set of the latest version of every `approved` document. Scoring is lexical and transparent: score = 0.7 × question-token coverage + 0.3 × chunk-token specificity over lowercase tokens without stopwords, rounded to three decimals. Supported ⇔ the best chunk scores ≥ 0.34 AND covers ≥ 0.5 of the question's content tokens. Supported answers cite up to 5 chunks scoring ≥ 0.34; the answer text joins the cited chunk contents with a trailing `Sources:` line of citation ids.
5. Refuse (BR-MEM-004): when no chunk clears the thresholds (or no approved knowledge exists at all), the answer is `refused_unsupported` with the fixed refusal text — "I cannot answer this from approved knowledge. No approved document provides sufficient evidence for this question, and I will not improvise. Add or approve a document covering it, then ask again." — and an empty citations array. Refusals are stored as answers.
6. Archive: sets `archivedAt`; the document's evidence is removed immediately (BR-MEM-002).

**Business rules.** BR-MEM-001 (versioned documents; chunking), BR-MEM-002 (approval gates evidence; archiving removes it), BR-MEM-003 (supported ⇔ 0.34 / 0.5; ≤5 citations), BR-MEM-004 (refusal over improvisation), BR-CAP-002 (document review charge).

**Output.** Register `201 { document }`; add_version `{ version, chunkCount }`; approve/reject/archive `{ document }`; detail GET `{ document, versions, chunks }`. Ask returns `200` (supported) or `422` (`refused_unsupported`) — both outcomes are persisted.

**Error conditions.** `400 validation_failed`; `400 bad_request` for "content is required for add_version.", "Archived documents are immutable.", "A document cannot be decided before it has content.", "A question is required."; `403 forbidden` for non-approval-role decisions; `404 not_found` for a foreign document.

**Audit requirements.** `document.registered`, `document.version_added`, `document.approved`, `document.rejected`, `document.archived`, `memory.answer_recorded` (actor `system`/`greymatter`, action `answer` or `refuse`).

**Authorization requirements.** Register, add_version, archive: `operator`+. Approve/reject: `reviewer` or `owner`. Ask and list: `auditor`+ (any member role may ask).

---
### 3.2.5 Capacity & spend (SRD-REQ-005)

**Preconditions.** Settings exist per tenant (defaults on first read): daily budget 100 units, warn threshold 80, spend ceiling `50_000_000` micros ($50.00), warn ratio 0.8, unit costs `sentence_approval` 5, `sentence_rejection` 2, `document_review` 4, `dead_letter_review` 8, `gate_override` 3, `handover_rehearsal` 10, `reserved_action_authorization` 5. (`dead_letter_review` is defined as a cost with no charge call site in v1.)

**Trigger.** Charging mutations (sentence decide, document version, gate override, rehearsal, reserved-action execution); `GET /api/capacity`; `GET/POST /api/costs`.

**Input.** Cost entry: `provider` (1–100, required), `model` (≤200), `operation` (≤100, default `inference`), `inputUnits`/`outputUnits` (integers ≥ 0), `costAmount` (currency units, e.g. `1.25`) or `costMicros` (exact integer ≥ 0) — one MUST be provided, `currency` (3 chars, default `USD`), `ticketId` (UUID, optional attribution), `note` (≤1000).

**Validation.** Zod on the cost body. `recordCostEntry` rejects non-integer or negative micros ("costMicros must be a non-negative integer (fixed-precision micros).") — BR-CAP-004. `toMicros` rounds float currency amounts at the boundary (`Math.round(amount × 1_000_000)`); money is never float arithmetic.

**Processing.**
1. Charge (BR-CAP-001, BR-CAP-002): the day's `review_ledger` units are summed; the `review_capacity` row for (`tenant_id`, `day`) is materialized on demand from settings. `canAffordUnits` refuses when `spentUnits + requestedUnits > budgetUnits` with the remainder stated ("Action costs N units but only M remain today.") — that refusal raises `CapacityExceededError`, mapped by the API error layer to `429 capacity_exceeded`. In v1 governance services apply the charge after the decision is durable and surface a failed charge instead of rolling back (documented BR-CAP-002 behavior); the ledger row is appended only when the charge succeeds.
2. Status: `capacityStatus` returns `ok` below the warn threshold, `warn` at or beyond it, `exceeded` past the budget, with `usedRatio` rounded to three decimals (BR-CAP-001).
3. Spend (BR-CAP-003): `spendSummary` aggregates today's and the calendar month's micros plus per-provider and per-model splits; `spendStatus` returns `ok` below the band, `warn` at or beyond `floor(ceiling × warnRatio)`, `exceeded` past the ceiling. The ceiling feeds the `budget_within_ceiling` gate check.
4. Forecast: `forecastSpend` projects period-end spend from linear burn; zero elapsed days yields zero projection.
5. Cost entry: inserted with provider/model attribution and audited (`cost.recorded`).

**Business rules.** BR-CAP-001 (daily budget from append-only ledger), BR-CAP-002 (charge-before-accept; documented non-rollback), BR-CAP-003 (spend ceiling with warn band), BR-CAP-004 (integer micros only).

**Output.** `GET /api/capacity` → `{ capacity, spend, ledger }` (last 25 ledger rows); `GET /api/costs` → the spend summary; `POST /api/costs` → `201 { entry }`.

**Error conditions.** `400 validation_failed`; `400 bad_request` for "Provide costAmount or costMicros." and non-integer micros; `429 capacity_exceeded` when a charge raises `CapacityExceededError`; `403 forbidden` below operator rank for writes.

**Audit requirements.** Every ledger append attributes `activityType`, `referenceType`, `referenceId`; every cost entry appends `cost.recorded` with the formatted amount and provider.

**Authorization requirements.** Reads: `auditor`+. Cost entry write: `operator`+.

### 3.2.6 Reserved-action lifecycle (SRD-REQ-006)

**Preconditions.** Authenticated member (`operator`+ via the API). `send`, `delete`, and `pay` are human-reserved; the confirmation phrase is deterministic: `SEND`/`DELETE`/`PAY` + uppercase resource type + resource id, e.g. `PAY INVOICE INV-2026-001`. Requests expire after a 24-hour TTL.

**Trigger.** `POST /api/reserved-actions` (request); `POST /api/reserved-actions/[id]/transition` with `action` ∈ `authorize | deny | execute`.

**Input.** Request: `action` ∈ `send | delete | pay`, `resourceType` (1–100), `resourceId` (1–200), `payload` (object), `actorType` ∈ `human | agent | system` (default `human`; agents self-identify). Authorize: `typedConfirmation` (required, ≤300). Deny: `reason` (≤1000). Execute: `effectSummary` (≤1000, optional).

**Validation.** Zod on all bodies. The service enforces: only `pending` requests can be authorized; a pending request past its TTL is flipped to `expired` and refused ("Request expired — create a new reserved-action request."); denial is allowed from `pending` or `authorized`; execution requires status `authorized` and an unexpired window.

**Processing.**
1. Request (BR-RES-001, BR-RES-002): stores the computed `requiredConfirmation`, status `pending`, `requestedBy`, `requestedByType`, `expiresAt = now + 24 h`. The response includes the exact phrase the human MUST type.
2. Authorize (BR-RES-002, BR-RES-003): the row is locked `FOR UPDATE`. `authorizeReservedAction` refuses non-human actors ("Reserved actions can only be authorized by a human. Agents may not authorize."), an empty or whitespace-only phrase ("Typed confirmation is required."), and any mismatch ("Typed confirmation does not match. Expected: \"…\".") — a stale or misdirected phrase cannot match because the phrase binds verb + resource type + resource id. Success sets status `authorized` and stores `typedConfirmation`, `authorizedByMemberId`, `authorizedAt`.
3. Deny: from `pending` or `authorized`; sets status `denied` with `denialReason`.
4. Execute (BR-RES-004): `canExecuteReservedAction` refuses `executed` ("Already executed."), any non-authorized status ("Action is X; only authorized actions can be executed."), and expired authorizations ("Authorization expired — request a new reserved-action request."). The effect callback is the integration point where the real `send`/`delete`/`pay` happens; it runs only after every precondition passes, inside the audited transaction. Sets `executedAt`; the execution charges `reserved_action_authorization` (5 units) after the fact.
5. Expiry and cancellation: `expired` is reached when an authorize attempt hits a stale pending request, and expired authorizations are refused at execution. `cancelled` is defined in `reserved_action_status`; no v1 API action sets it (deny is the operator-facing rejection path).

**Business rules.** BR-RES-001 (human-reserved verbs), BR-RES-002 (request vs authorize), BR-RES-003 (typed confirmation), BR-RES-004 (execute-after-authorize with TTL; audited transitions), BR-CAP-002 (authorization charge).

**Output.** Request `201 { request, requiredConfirmation, note }`; transitions return `{ request }`.

**Error conditions.** `400 validation_failed`; `400 bad_request` for every refusal above (each names the expected phrase or the blocking state); `404 not_found` for a foreign request; `403 forbidden` below operator rank.

**Audit requirements.** `reserved.requested` (actor type as declared), `reserved.authorized`, `reserved.denied`, `reserved.executed` — authorize/deny/execute attributed to the human member.

**Authorization requirements.** All writes: `operator`+ via the API; the human-only rule for authorization is additionally enforced inside the service against the declared actor type. Reads: `auditor`+.

### 3.2.7 Handover (SRD-REQ-007)

**Preconditions.** Operator+ for runbook operations; owner for starting and completing a Handover. References `RB-0001` and `HND-0001` sequential per tenant.

**Trigger.** `POST /api/runbooks` (create); `POST /api/runbooks/[id]/transition` with `action` ∈ `publish | update | rehearse`; `POST /api/handovers` (start); `POST /api/handovers/[id]` (complete); `GET /api/handovers` (readiness included).

**Input.** Runbook create: `title` (1–300), `description` (≤2000), `contentMd` (1–100,000). Rehearse: `checklistResults` (array of `{ item, done, note? }`, required non-empty), `notes` (≤4000), `evidence` (object). Handover start: `recipientName` (1–200), `recipientContact` (≤300).

**Validation.** Zod on all bodies. The service rejects rehearsing an unpublished runbook ("Only published runbooks can be rehearsed."), completing an already-completed handover, and completion when readiness is unmet.

**Processing.**
1. Runbook create: extracts `- [ ]` / `- [x]` checklist items from the markdown; status `draft`.
2. Publish / update: sets `published` (only published runbooks count toward readiness) or patches `title`/`description`/`contentMd`; both audited.
3. Rehearse: records a `rehearsals` row with `outcome = pass` when every checklist item is done, else `issues_found`; stores `performedByMemberId`, `checklistResults`, `evidence`, `notes`, `performedAt`; updates `lastRehearsedAt`; charges `handover_rehearsal` (10 units).
4. Readiness (BR-HND-001): computed from verifiable facts — (1) a `published` runbook; (2) a published runbook rehearsed within 30 days; (3) a rehearsal in the last 30 days; (4) an `approved` sentence; (5) zero dead letters with `recovered_at` null; (6) `handoverSettingsDocumented` true; (7) the audit chain verifying intact. Criterion keys: `runbooks_published`, `runbooks_rehearsed`, `rehearsal_evidence`, `sentences_approved`, `no_open_dead_letters`, `settings_documented`, `audit_chain_verified`. Each reports `satisfied` and a `detail` naming what is missing; `ready = satisfiedCount === 7`.
5. Start: owner-only; status `preparing`; audited.
6. Complete: owner-only; readiness is computed on the outer connection before the transaction (single-connection drivers would deadlock); completion is BLOCKED unless all seven criteria are satisfied ("Handover is not ready: N criterion(a) unmet."); sets `completedAt`, `completedByMemberId`, and stores the readiness JSONB on the row.

**Business rules.** BR-HND-001 (seven criteria; completion blocked), BR-CAP-002 (rehearsal charge).

**Output.** Create runbook `201 { runbook }`; rehearse `{ rehearsal }`; start `201 { handover }`; complete `{ handover }`; `GET /api/handovers` returns `{ handovers, readiness, evidence }`.

**Error conditions.** `400 validation_failed`; `400 bad_request` for "Only published runbooks can be rehearsed.", "checklistResults are required for a rehearsal.", "Handover already completed.", "Handover is not ready: …"; `403 forbidden` when a non-owner starts or completes a handover; `404 not_found` for foreign runbooks and handovers.

**Audit requirements.** `runbook.created`, `runbook.published`, `runbook.updated`, `runbook.rehearsed`, `handover.started`, `handover.completed`. Readiness computation writes nothing — it is derived from facts.

**Authorization requirements.** Runbook create/publish/update/rehearse: `operator`+. Handover start and complete: `owner` only. Reads: `auditor`+.

### 3.2.8 Audit (SRD-REQ-008)

**Preconditions.** A tenant-scoped chain keyed by `tenant_id`; `audit_events.seq` is a global bigserial while chain positions are per tenant. The genesis previous hash is 64 zeros (`GENESIS_PREV_HASH`).

**Trigger.** Every governance mutation listed in the other workflows; `GET /api/audit/events` (search); `GET /api/audit/verify` (verify).

**Input.** Append: `tenantId`, `eventType`, `actorType` ∈ `human | agent | system`, `actorId`, `resourceType`, `resourceId`, `action`, optional `summary` and `payload`. Search filters: `eventType`, `resourceType`, `actorType`, `from`, `to`, `q` (substring over `eventType`, `summary`, `resourceId`), `limit` (default 200, max 1000).

**Validation.** `actorType` is an enum; payload MUST be JSON-serializable (canonicalization rejects functions, symbols, bigints loudly).

**Processing.**
1. Append (BR-AUD-001, BR-AUD-002): inside the caller's transaction (or its own), the append takes a transaction-scoped advisory lock keyed on the tenant (`pg_advisory_xact_lock`; on PGlite an in-process mutex is used instead), reads the tenant's latest `seq` and `entryHash`, and links: `prevHash = latest.entryHash` or genesis; `seq = latest.seq + 1`; `entry_hash = SHA-256(canonicalJson({ seq, tenantId, eventType, actorType, actorId, resourceType, resourceId, action, payload, prevHash, createdAt }))`. The `summary` field is NOT hashed (documented limitation).
2. Verify (BR-AUD-001): loads the tenant chain in ascending `seq`; an empty chain verifies. For each event: the `prevHash` MUST equal the running hash ("previous-hash mismatch: expected …, found …") and the recomputed `entry_hash` MUST match the stored value ("entry-hash mismatch at seq N"). Returns `{ valid, events, brokenAtSeq, reason }`.
3. Search: tenant-scoped, always ordered by `seq` ascending — chain order IS the display order.

**Business rules.** BR-AUD-001 (chain integrity and verification), BR-AUD-002 (transactional, serialized appends).

**Output.** `{ events }` from search; `{ valid, events, brokenAtSeq, reason }` from verify. A broken chain reports the sequence and reason; it is never repaired in place.

**Error conditions.** `401 unauthenticated`; no write path is exposed over the API; investigation is read-only by design.

**Audit requirements.** The chain is the audit requirement; verification performs no writes.

**Authorization requirements.** Both endpoints: `auditor`+ (no `403` case exists — audit is readable by every role).

### 3.2.9 Settings (SRD-REQ-009)

**Preconditions.** A fresh tenant receives the documented defaults on first read; settings are stored per (`tenant_id`, key `operating`) as JSONB.

**Trigger.** `GET /api/settings`; `PUT /api/settings`.

**Input.** Patch fields, all optional: `capacityBudgetUnits` (int 1–10,000), `capacityWarnThreshold` (int 1–10,000), `spendDailyCeilingMicros` (int 0–1e15), `spendWarnRatio` (0–1), `reviewUnits` (map of activity name to int 0–1000), `handoverSettingsDocumented` (boolean).

**Validation.** Zod on the patch; the service merges the patch over current values and over defaults (partial `reviewUnits` maps merge key-wise).

**Processing.** Upsert the settings row with `updatedByMemberId` and `updatedAt`; audit `settings.updated` with the patch payload. Defaults (BR-CAP-001, BR-CAP-003 safe defaults): budget 100, warn 80, ceiling `50_000_000` micros, warn ratio 0.8, unit costs as listed in §3.2.5, `handoverSettingsDocumented` false. Marking settings documented flips handover readiness criterion 6 from guidance to confirmation.

**Business rules.** BR-CAP-001..003 (values consumed), BR-AUD-002 (audited update).

**Output.** The effective `OperatingSettings` object for both GET and PUT.

**Error conditions.** `400 validation_failed`; `401 unauthenticated`; `403 forbidden` below operator rank for the write.

**Audit requirements.** `settings.updated` names the changed keys and values — the person who loosened a ceiling MUST be findable.

**Authorization requirements.** Read: `auditor`+. Write: `operator`+ (the implemented floor; handover completion remains the owner-only action among governance-completion flows).

### 3.2.10 Exports (SRD-REQ-010)

**Preconditions.** Authenticated member. Exports are tenant-scoped by construction — they contain only the requesting tenant's records.

**Trigger.** `GET /api/exports/audit` (JSON bundle; `?download=true` for an attachment); `GET /api/exports/bundle.zip` (ZIP bundle).

**Input.** None beyond the query flag.

**Validation.** Authentication is required (401 otherwise). No role floor beyond authentication is enforced in the route handlers; the canon's read policy (`auditor`+) is the operating expectation.

**Processing.** `buildJsonBundle` assembles the manifest — `format: "greymatter-evidence-bundle/1.0"`, `generatedAt`, `tenantId`, `tenantName`, `chainDigest` (SHA-256 over the canonical JSON of the entry-hash sequence), `chainValid`, `chainEvents`, per-record `counts`, `generator: "Greymatter Conductor Console v1.0"` — plus fourteen record sets: `sentences`, `sentence_versions`, `gates`, `gate_runs`, `tickets`, `dead_letters`, `documents`, `document_versions`, `answers`, `review_ledger`, `cost_entries`, `runbooks`, `handovers`, `audit_events` (the full chain with hashes). The ZIP adds `manifest.json`, `evidence-bundle.json`, `operational-pack.md` (runbooks and handover records as markdown), and a `README.txt` stating the chain digest and how to re-verify per BR-AUD-001. Both export actions are audited (`export.bundle_created`).

**Business rules.** BR-AUD-001 (digest and verification instructions), NFR-012 (portable formats).

**Output.** JSON (`application/json`, attachment when `download=true`) or ZIP (`application/zip`, DEFLATE), both named `greymatter-evidence-YYYY-MM-DD.*`.

**Error conditions.** `401 unauthenticated` when no actor resolves.

**Audit requirements.** `export.bundle_created` on every export.

**Authorization requirements.** Any authenticated member; the auditor persona is the primary consumer.

### 3.2.11 Idempotency (SRD-REQ-011)

**Preconditions.** The `idempotency_keys` table with unique (`tenant_id`, `key`); canonical JSON hashing for request hashes so semantically equal payloads with different key order replay instead of conflicting.

**Trigger.** Any idempotent write endpoint — `POST /api/tickets`, `POST /api/sentences`, `POST /api/gates`, `POST /api/documents`, `POST /api/costs`, `POST /api/reserved-actions`, `POST /api/runbooks`, `POST /api/handovers` — via the `Idempotency-Key` header. Ticket creation additionally honors a service-level `idempotencyKey` (BR-IDM-001).

**Input.** The header value; the parsed request body.

**Validation.** First use of a key executes and stores a snapshot of the successful response plus the request hash (`SHA-256(canonicalJson({ endpoint, body }))`).

**Processing.**
1. Same key, same endpoint, same request hash ⇒ replay: the stored snapshot is returned verbatim with the response header `x-idempotent-replay: true` (BR-IDM-003).
2. Same key, different request body ⇒ `409 idempotency_conflict` ("Key already used with a different request body.").
3. Same key, different endpoint ⇒ `409 idempotency_conflict` ("Key already used for a different endpoint.").
4. Ticket-level (BR-IDM-001): same tenant + key + canonical payload hash replays the original ticket (`replayed: true`, HTTP 200); a different payload is a BR-IDM-002 conflict. The partial unique index `tickets_idempotency_uq` backs this at the schema level.
5. Snapshots are stored only for successful (`2xx`) responses; failed executions are not cached.

**Business rules.** BR-IDM-001, BR-IDM-002, BR-IDM-003.

**Output.** The original response body on replay; `409` on conflict.

**Error conditions.** `409 idempotency_conflict` as above; no other error paths are introduced.

**Audit requirements.** None beyond the audited mutations themselves; idempotency state lives in `idempotency_keys`, not the chain.

**Authorization requirements.** Identical to the wrapped endpoint's requirements.

---
## 3.3 Interface requirements

### 3.3.1 Web interface (SRD-INT-001)

One navigation shell (`src/app/(console)/layout.tsx`, `src/components/console.tsx`) links all modules. Pages MUST be tenant-scoped through the shared data layer and render from the hand-vendored UI primitives in `src/components/ui/`.

| **Route** | Page | Purpose |
|---|---|---|
| `/` | Overview | Morning dashboard: counts by module, capacity, spend, queue health, recent events |
| `/sentences` | Sentences list | Draft creation and inventory |
| `/sentences/[id]` | Sentence detail | Statement, scope, tools, version hashes, approvals, role-appropriate lifecycle actions |
| `/gates` | Gates | Define and run gates, read verdicts and checks, override warn runs |
| `/queue` | Queue | Tickets by status with attempt counts, breakers and shutters per type, dead-letter recovery |
| `/memory` | Documents list | Register documents, see status |
| `/memory/[id]` | Document detail | Version content, chunks with citation ids, approve/reject/archive |
| `/capacity` | Capacity | Today's budget, spent/remaining units, status, review ledger, recent cost entries |
| `/handover` | Handover | Runbooks with rehearsal recency, the seven readiness criteria, owner-only completion |
| `/reserved` | Reserved actions | Requests with action, resource, requester, status, required phrase, per-role controls |
| `/audit` | Audit | Event list with type, actor, resource, action, time |
| `/settings` | Settings | Budgets, thresholds, ceilings, unit costs, settings-documented flag |
| `/sign-in` | Sign-in | Lists seeded dev members per role when Clerk is not configured |

### 3.3.2 Authentication interface (SRD-INT-002)

Clerk is used when configured (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` both set); otherwise a deterministic dev identity applies. The mode is a deployment configuration, not a runtime choice.

- Server components and actions resolve the actor via `getActor()`: Clerk session first, then the `gm_dev_member` cookie; API routes use `getApiActor(req)`: Clerk session first, then the `x-dev-member-id` header. All endpoints except `GET /api/health` MUST reject unauthenticated requests with `401 unauthenticated` before handlers run; anonymous page visits redirect to `/sign-in`.
- With Clerk configured, middleware (`src/middleware.ts`) protects the console route matcher via `clerkMiddleware` and `auth.protect()`; without Clerk it passes through and page-level checks apply.
- The dev fallback is a deliberate offline capability (tests, demos, interrupted environments). Network-exposed deployments MUST configure Clerk; the fallback lets anyone claim a seeded identity and is a documented deployment risk, not a production mode.

### 3.3.3 REST API interface (SRD-INT-003)

The full endpoint table with request schemas, response shapes, and error codes is §3.7. Contract requirements: JSON bodies; Zod validation on every write endpoint (`400 validation_failed` with `issues`); error envelope `{ error: { code, message, ...extra } }`; `Idempotency-Key` support per §3.2.11 with `x-idempotent-replay: true` on replay; role floors enforced server-side (`withApi`), never by hiding UI controls.

### 3.3.4 Database interface (SRD-INT-004)

- ORM: Drizzle ORM with the typed schema in `src/db/schema.ts`; the application sees only the Drizzle instance returned by `getDb()`.
- Drivers: the `postgres` driver against `DATABASE_URL` (Neon in production), or embedded PGlite via `GM_DB_DRIVER=pglite` (also selected by a `pglite:` URL prefix). Driver switching MUST be transparent to services.
- Migrations: versioned SQL under `db/migrations/` applied by `npm run db:migrate`; tests apply real migrations against per-file PGlite instances; seed data via `npm run db:seed`.
- Concurrency: mutations use transactions with `FOR UPDATE` row locks (sentences, documents, dead letters, breakers, reserved requests) and `FOR UPDATE SKIP LOCKED` for ticket claims; audit appends serialize through a per-tenant advisory lock on pooled Postgres and an in-process mutex on PGlite.
- The schema, relationships, and constraints are §3.4; the companion Greymatter-Data-Architecture-Guide.md is the narrative ERD and migration reference.

### 3.3.5 Queue processing interface (SRD-INT-005)

The worker contract is one endpoint: `POST /api/queue/tick`. A production deployment SHALL schedule a cron worker to call it with an operator-grade credential. The endpoint claims due tickets atomically (`FOR UPDATE SKIP LOCKED`, honoring shutters then breakers per type), executes the executor callback, and records outcomes — the caller receives `{ claimed, succeeded, failed }`.

The executor is the integration point: an `ExecuteTicketFn` receives the claimed ticket row and returns `{ ok, error?, costMicros?, costProvider? }`. The shipped default executor is a no-op returning success with zero cost; `?simulate=fail` forces failure for drills. Real executors MUST return attributed cost so spend governance sees the execution.

### 3.3.6 Export interface (SRD-INT-006)

`GET /api/exports/audit` returns the JSON bundle (manifest + 14 record sets + full audit chain); `?download=true` sets `content-disposition: attachment` with a dated filename. `GET /api/exports/bundle.zip` returns a DEFLATE ZIP with `manifest.json`, `evidence-bundle.json`, `operational-pack.md`, and `README.txt` (chain digest + verification instructions). Both are tenant-scoped and audited; a recipient verifies integrity by recomputing each event hash per BR-AUD-001 against `chainDigest`.

### 3.3.7 External integration boundaries (SRD-INT-007)

Two boundaries are explicitly operator-owned, and publications MUST label them integration points, never shipped integrations:

1. **Executor callbacks** — the ticket executor invoked by `processDueTickets` (§3.3.5). The console records attempts, applies retry policy, and updates breakers; the operator's code performs the real effect.
2. **Reserved-action effects** — the effect callback in `executeReservedAction`. Preconditions, the typed-confirmation rule, and the audit event are the console's; the `send`/`delete`/`pay` effect itself is operator code, summarized into the audit event via `effectSummary`.

Provider cost attribution flows inward, not outward: agent activity reports cost via `POST /api/costs` or executor return values, stored as integer micros with provider/model attribution.

## 3.4 Data requirements

The authoritative schema is `src/db/schema.ts` (28 tables) reached via Drizzle; every business table carries `tenant_id` FK → `tenants` with `ON DELETE CASCADE` (row-level tenancy); hashes are hex SHA-256 over canonical JSON; money is integer micros.

### 3.4.1 Entities and relationships (SRD-DATA-001)

| **Domain** | Tables | Key relationships |
|---|---|---|
| Tenancy & identity | `tenants`, `members`, `agents` | members and agents belong to one tenant; `members.external_id` binds the Clerk (or dev) identity; `agents.sentence_ids` references sentence references |
| Sentences | `sentences`, `sentence_versions`, `approvals` | sentences 1—N versions 1—N approvals; approval binds (`sentence_version_id`, `decision`, `reviewer_member_id`); the sentence row carries (`approved_version`, `approved_hash`) |
| Gates | `gates`, `gate_runs`, `gate_checks` | gates 1—N gate_runs 1—N gate_checks; `gates.checks` JSONB definitions; `gate_runs.evidence` JSONB |
| Queue | `tickets`, `ticket_attempts`, `dead_letters`, `queue_breakers`, `queue_shutters` | tickets 1—N ticket_attempts; dead_letters 1—1 tickets (`dead_letters_ticket_uq`); breaker and shutter rows unique per (tenant, type) |
| Memory | `documents`, `document_versions`, `document_chunks`, `answers` | documents 1—N document_versions 1—N document_chunks; chunks also FK the document; answer `citations` are citation-id arrays |
| Capacity & spend | `review_capacity`, `review_ledger`, `cost_entries` | review_capacity 1 row per (tenant, day); ledger and cost entries are append-only per tenant |
| Continuity | `runbooks`, `rehearsals`, `handovers` | runbooks 1—N rehearsals; handovers carry the computed readiness JSONB |
| Cross-cutting | `audit_events`, `idempotency_keys`, `reserved_action_requests`, `settings` | chain per tenant by `seq`; keys unique per (tenant, key); requests lifecycle-managed; settings unique per (tenant, key `operating`) |

Human-readable references are sequential per tenant and unique: `SEN-0001`, `GAT-0001`, `RUN-0001`, `TIK-0001`, `DOC-0001`, `RB-0001`, `HND-0001` (via `nextSeqReference`, zero-padded to four digits). Citation ids are `DOC-0001#vN#cM` with a 1-based chunk index.

### 3.4.2 Constraints (SRD-DATA-002)

- Unique indexes: `tenants_slug_uq`; `members_tenant_external_uq` (`tenant_id`, `external_id`); per-tenant reference uniqueness on `sentences`, `gates`, `gate_runs`, `tickets`, `documents`, `runbooks`, `handovers` (`*_tenant_reference_uq`); `sentence_versions_sentence_version_uq` (`sentence_id`, `version`); `ticket_attempts_ticket_number_uq` (`ticket_id`, `attempt_number`); `dead_letters_ticket_uq`; `queue_breakers_tenant_type_uq`; `queue_shutters_tenant_type_uq`; `document_versions_doc_version_uq`; `document_chunks_citation_uq` (`tenant_id`, `citation_id`); `review_capacity_tenant_day_uq`; `idempotency_keys_tenant_key_uq`; `settings_tenant_key_uq`.
- Partial unique index: `tickets_idempotency_uq` on (`tenant_id`, `idempotency_key`) WHERE `idempotency_key is not null` — the schema-level enforcement of BR-IDM-001.
- Foreign keys: every child references its parent with `ON DELETE CASCADE` within the tenant's data; all member references (`owner_member_id`, `reviewer_member_id`, `approved_by_member_id`, `created_by_member_id`, `engaged_by_member_id`, `performed_by_member_id`, `completed_by_member_id`, `updated_by_member_id`, `authorized_by_member_id`, `resolved_by_member_id`, `override_member_id`) use `ON DELETE SET NULL` so the audit trail survives member removal; `cost_entries.ticket_id` is `ON DELETE SET NULL`.
- Performance indexes: `tickets_due_idx` (`tenant_id`, `status`, `next_attempt_at`), `audit_events_tenant_seq_idx`, `cost_entries_tenant_time_idx`, `review_ledger_tenant_day_idx`, plus tenant/status/type indexes on sentences, documents, answers, reserved actions, versions, attempts, approvals, gate runs, checks, agents, members, chunks, and rehearsals.
- Enums: every state domain is a PostgreSQL enum (values in §3.6).
- Monetary columns: `cost_entries.cost_micros` is `bigint` (mode number); non-integer values are rejected at the service boundary (BR-CAP-004).

### 3.4.3 Lifecycle rules (SRD-DATA-003)

Append-only tables — nothing updates them in place; correction means a new row:

| **Table** | Rule |
|---|---|
| `sentence_versions` | Every content change inserts v(N+1); versions are never edited (BR-SEN-002) |
| `ticket_attempts` | One row per execution attempt, 1-based and unique per ticket; never edited |
| `audit_events` | Append-only hash chain; no update or delete path exists (BR-AUD-001) |
| `review_ledger` | Charges append rows; the daily total is a sum, never a mutation (BR-CAP-001) |
| `cost_entries` | Spend records append; attribution is immutable (BR-CAP-004) |
| `document_versions`, `document_chunks` | New content versions and their chunks; archived documents are immutable |

Mutable-with-guard tables: `sentences` (approval binding cleared on revise; revoked immutable), `documents` (immutable once archived), `gate_runs` (immutable except the warn→overridden transition), `tickets` (§3.6 state machine), `dead_letters` (recovery recorded in-row once), `queue_breakers`/`queue_shutters` (state per type), `handovers` (completed once), `reserved_action_requests` (forward-only lifecycle), `settings` (last-write-wins with updater attribution).

### 3.4.4 Retention guidance (SRD-DATA-004)

v1 ships no automated retention or archival policy (Planned: Stage 3 roadmap). Until then: audit events, sentence versions, ticket attempts, document versions/chunks, review ledger, and cost entries SHALL be retained indefinitely — they are the inputs to chain verification, handover readiness, and exports; deleting them breaks verifiability. Operational convenience data (`idempotency_keys` snapshots) MAY be pruned after a deployment-chosen window without affecting chain integrity, since keys are not hashed into the chain. Exports provide the portable before-any-change evidence snapshot (NFR-012). See the companion Greymatter-Data-Architecture-Guide.md for the storage rationale.

## 3.5 Business rules

The canon's governance invariants, restated for engineering use. Semantics MUST NOT be changed here; the canon text is authoritative.

| **Rule** | Restatement |
|---|---|
| BR-SEN-001 | `content_hash` = SHA-256 over canonical JSON of `{ statement, scope, permittedTools }`, tools sorted; hash independent of input key order |
| BR-SEN-002 | Every content change creates a new version row; versions are never edited |
| BR-SEN-003 | Approval sets `approved` + `approved_version` + `approved_hash`; requires `reviewer`/`owner`; decision, rationale, reviewer recorded in `approvals` and the audit chain; self-approval recorded as such (`payload.selfApproval`) |
| BR-SEN-004 | Revising creates v(N+1), resets status to `draft`, clears the approved hash; revoked sentences are immutable |
| BR-SEN-005 | Approved sentences past `expires_at` are lazily expired on list; expiry audited with actor `system` |
| BR-SEN-006 | Only approved sentences can be renewed; renewal extends `expires_at` |
| BR-GAT-001 | Any FAIL ⇒ fail; else any WARN ⇒ warn; else pass; missing evidence ⇒ `skipped` (pass); unknown check types FAIL CLOSED |
| BR-GAT-002 | Only `warn` verdicts are overridable, by operator+, with written rationale, audited; `fail` can never be overridden |
| BR-GAT-003 | Audit/capacity/spend/knowledge evidence collected live; tests/build evidence caller-supplied and stored with the run |
| BR-QUE-001 | Attempts exceed `max_retries` (attempt N fails when N ≥ 1 + max_retries) ⇒ `dead_letter`; backoff exponential base 60 s × 2^(n−1), capped 30 min |
| BR-QUE-002 | Atomic claims (`FOR UPDATE SKIP LOCKED`); shutters honored, then breakers per type; half-open probes claim exactly one ticket |
| BR-QUE-003 | 5 consecutive failures of one type ⇒ open; cooldown 5 min ⇒ single probe; probe success closes, probe failure reopens; manual reset audited |
| BR-QUE-004 | Manual per-type kill switch; engaged shutter blocks ALL claims of that type; engage/release audited with member id |
| BR-QUE-005 | Dead-letter recovery requeues the ticket with a fresh attempt budget and records the recovery; a dead letter can be recovered once |
| BR-IDM-001 | Same tenant + idempotency key + payload ⇒ replay of the original ticket (`replayed: true`) |
| BR-IDM-002 | Same key, different payload ⇒ error (API `409 idempotency_conflict`) |
| BR-IDM-003 | Write endpoints accept `Idempotency-Key`; first execution stores a response snapshot; same request hash replays it (`x-idempotent-replay: true`); hash mismatch ⇒ 409 |
| BR-AUD-001 | Per-tenant append-only chain; `entry_hash` = SHA-256 over canonical JSON of `{seq, tenantId, eventType, actorType, actorId, resourceType, resourceId, action, payload, prevHash, createdAt}`; genesis prevHash = 64 zeros; verification recomputes every entry and checks linkage; `summary` NOT hashed (documented limitation) |
| BR-AUD-002 | Audit events written in the same transaction as the mutation; appends serialize per tenant (advisory lock on pooled Postgres; in-process mutex on PGlite) |
| BR-RES-001 | `send`, `delete`, `pay` are human-reserved |
| BR-RES-002 | Any actor (incl. agents via API) may REQUEST; only a HUMAN may authorize (agents/system rejected) |
| BR-RES-003 | Typed confirmation: authorization requires the exact per-resource phrase (verb + resource type + resource id); stale/misdirected phrases cannot match |
| BR-RES-004 | Execution requires status `authorized` and an unexpired window (TTL 24 h); the effect is an integration-point callback; every transition audited with human actor |
| BR-CAP-001 | Daily review budget: units summed per day from the append-only `review_ledger`; status ok/warn/exceeded vs budget + warn threshold |
| BR-CAP-002 | Charge-before-accept: governance activities charge units (`sentence_approval` 5, `sentence_rejection` 2, `document_review` 4, `dead_letter_review` 8, `gate_override` 3, `handover_rehearsal` 10, `reserved_action_authorization` 5 by default); a budget-exceeding action is rejected (`429`); a decision that already succeeded is not rolled back when the charge fails (documented behavior) |
| BR-CAP-003 | Daily spend ceiling (default `50_000_000` micros = $50.00) with warn band (80%); status feeds gate checks |
| BR-CAP-004 | All amounts stored as integer micros; float inputs rounded at the boundary; non-integer micros rejected |
| BR-MEM-001 | Content hashed; chunked by paragraphs (~800 chars, no mid-sentence cuts); chunks stamped `DOC-XXXX#vN#cM` |
| BR-MEM-002 | Only chunks of APPROVED documents (latest approved version) are citable; archiving removes evidence immediately |
| BR-MEM-003 | Lexical transparent scoring (70% question coverage + 30% specificity); supported ⇔ best chunk ≥ 0.34 AND covers ≥ 0.5 of question tokens; supported answers cite up to 5 chunks |
| BR-MEM-004 | Unsupported questions produce `refused_unsupported` with a fixed refusal text; never invented content |
| BR-HND-001 | Readiness: 7 criteria from verifiable facts (published runbook, rehearsal ≤ 30 days, rehearsal evidence, ≥ 1 approved sentence, no open dead letters, settings documented, audit chain verified); completion BLOCKED unless all 7 satisfied; readiness JSON stored on the handover |

---
## 3.6 State machines

State names are the exact PostgreSQL enum values from the canon. Where an enum value has no assigning transition in v1, the diagram marks it reserved.

### 3.6.1 Sentence lifecycle (`sentence_status`)

```mermaid
stateDiagram-v2
    [*] --> draft: create (SEN-0001, v1)
    draft --> pending_approval: submit
    pending_approval --> approved: approve (binds version + hash)
    pending_approval --> rejected: reject (rationale stored)
    approved --> draft: revise (v N+1, approval cleared)
    pending_approval --> draft: revise (v N+1)
    rejected --> rejected: revise (v N+1, status retained)
    approved --> expired: lazy expiry (expires_at past, actor system)
    draft --> revoked: revoke
    pending_approval --> revoked: revoke
    approved --> revoked: revoke
    rejected --> revoked: revoke
    expired --> revoked: revoke
```

Figure 1: Sentence lifecycle. What to notice: approval binds the exact version and hash; revise returns `approved`/`pending_approval` to `draft`, while a revised `rejected` sentence keeps its status and gains only a new version; `revoked` is terminal and immutable; `expired` needs no job. `superseded` is defined in `sentence_status` but no v1 transition assigns it (reserved). Renewal extends `expires_at` of an approved sentence only, without changing status.

### 3.6.2 Approval record (`approval_decision`)

```mermaid
stateDiagram-v2
    [*] --> approved: reviewer/owner decision
    [*] --> rejected: reviewer/owner decision
    approved --> [*]: record immutable
    rejected --> [*]: record immutable
```

Figure 2: Approval records are created once with decision `approved` or `rejected` and are never transitioned; a reversal is expressed by revising the sentence and deciding the new version.

### 3.6.3 Gate run lifecycle (`gate_run_status`)

```mermaid
stateDiagram-v2
    [*] --> in_progress: run created (RUN-0001)
    in_progress --> passed: verdict pass
    in_progress --> warned: verdict warn
    in_progress --> failed: verdict fail
    warned --> overridden: override (operator+, rationale)
    passed --> [*]
    overridden --> [*]
    failed --> [*]: terminal — never overridable
```

Figure 3: Gate run lifecycle. What to notice: `failed` is terminal; only `warned` runs may move to `overridden`, recording `override_member_id`, `override_rationale`, `overridden_at`. Each new evaluation creates a NEW run — runs are immutable history except the warn→overridden transition.

### 3.6.4 Ticket lifecycle (`ticket_status`)

```mermaid
stateDiagram-v2
    [*] --> pending: create (TIK-0001)
    pending --> in_progress: claim (FOR UPDATE SKIP LOCKED)
    failed --> in_progress: re-claim when due
    in_progress --> succeeded: attempt outcome succeeded
    in_progress --> failed: attempt failed, retries remain (backoff scheduled)
    in_progress --> dead_letter: attempt failed, retries exhausted (N ≥ 1 + max_retries)
    dead_letter --> pending: recovery (once; fresh attempt budget)
    succeeded --> [*]
```

Figure 4: Ticket lifecycle. What to notice: `failed` is a resting state — re-claimed when `next_attempt_at` arrives; `dead_letter` re-enters `pending` exactly once via recovery; attempts append to `ticket_attempts` on every execution. The enum value `cancelled` is defined in `ticket_status` but no v1 API transition assigns it (reserved).

### 3.6.5 Document lifecycle (`document_status`)

```mermaid
stateDiagram-v2
    [*] --> registered: register (DOC-0001, current_version 0)
    registered --> under_review: add_version (v1, chunked)
    under_review --> approved: approve (reviewer/owner; binds evidence)
    under_review --> rejected: reject
    rejected --> approved: approve (content exists)
    approved --> archived: archive (evidence removed immediately)
    under_review --> archived: archive
    rejected --> archived: archive
```

Figure 5: Document lifecycle. What to notice: `add_version` always moves the document to `under_review` and is refused once `archived`; approval requires `current_version > 0`; archived is terminal — its chunks stop being citable evidence immediately. Adding a further version to an approved document returns it to `under_review` until re-approved.

### 3.6.6 Handover lifecycle (`handover_status`)

```mermaid
stateDiagram-v2
    [*] --> preparing: start (owner only, HND-0001)
    preparing --> completed: complete (owner only; ALL 7 criteria satisfied)
    completed --> [*]
```

Figure 6: Handover lifecycle. What to notice: completion is gated — the service recomputes the seven criteria and refuses with the unmet count; the readiness JSON computed at completion is stored on the row. The enum value `ready` is defined in `handover_status` but no v1 transition assigns it — readiness is computed, not stored as a status.

### 3.6.7 Circuit breaker (`breaker_state`)

```mermaid
stateDiagram-v2
    [*] --> closed
    closed --> open: 5 consecutive failures (threshold)
    open --> half_open: cooldown elapsed (5 min) — exactly one probe claim
    half_open --> closed: probe success (failure count reset)
    half_open --> open: probe failure (reopen immediately)
    open --> closed: manual reset (operator+, audited)
    half_open --> half_open: probe in flight — further claims refused
```

Figure 7: Breaker states per ticket type (unique row per tenant+type). What to notice: the probe is single-shot — while a half-open probe is in flight no other claim of the type is allowed; a probe failure reopens without re-accumulating the threshold. In v1 the half-open window is evaluated at claim time from `opened_at`/`half_open_until`; the stored row moves `open → closed` on a success.

### 3.6.8 Reserved-action authorization lifecycle (`reserved_action_status`)

```mermaid
stateDiagram-v2
    [*] --> pending: request (any actor; phrase computed; TTL 24 h)
    pending --> authorized: authorize (human + exact typed phrase)
    pending --> denied: deny (reason recorded)
    pending --> expired: authorize attempted past TTL
    authorized --> executed: execute (within TTL; effect via integration point)
    authorized --> denied: deny
    executed --> [*]
    denied --> [*]
    expired --> [*]
```

Figure 8: Reserved-action lifecycle. What to notice: the only path to `executed` runs through a human typed confirmation; an expired authorization is refused at execution; re-execution is refused ("Already executed."). `cancelled` is defined in `reserved_action_status`; no v1 API action assigns it (deny is the operator-facing rejection path).

### 3.6.9 Other state domains (single-value outcomes)

`attempt_outcome` (`succeeded | failed`), `answer_status` (`supported | refused_unsupported`), and `rehearsal_outcome` (`pass | issues_found`) are decided at creation and never transitioned. `capacity_status` (`ok | warn | exceeded`) is a computed status, not stored state. `actor_type` (`human | agent | system`), `document_source` (`manual | file | url | provider`), and `member_role` (`owner | operator | reviewer | auditor`) are classification enums set at creation. `gate_check_status` (`pass | warn | fail | skipped`) is computed per check within a run and stored immutable.

## 3.7 API requirements

Contract rules for every endpoint: all routes except `GET /api/health` require authentication (Clerk session or `x-dev-member-id`); role floors are enforced server-side (`withApi`); reads are `auditor`+; the write floor is `operator`+, with `owner`-only handover start/complete; error bodies use `{ error: { code, message, ...extra } }`; Zod failures return `400 validation_failed` with `issues`; `CapacityExceededError` maps to `429 capacity_exceeded`; unknown tenant-scoped resources `404 not_found`; idempotency conflicts `409 idempotency_conflict`; header-keyed idempotency replays with `x-idempotent-replay: true`.

| **Method · Path** | Role floor | Request (Zod summary) | Success response | Errors | Idempotent |
|---|---|---|---|---|---|
| GET /api/health | public | — | `{ status, service, version, driver, time }` | — | no |
| GET /api/overview | auditor+ | — | `{ counts, capacity, spend, queue, audit, recentEvents }` | 401 | no |
| GET /api/sentences | auditor+ | — | `{ sentences }` (lazy expiry applied) | 401 | no |
| POST /api/sentences | operator+ | `title` 1–200, `statement` 1–4000, `scope { domains ≥1, environment }`, `permittedTools[]`, `expiresAt?` | `201 { sentence }` | 400, 401, 403, 409 | yes |
| GET /api/sentences/[id]/transition | auditor+ | — | `{ sentence, versions, approvals }` | 401, 404 | no |
| POST /api/sentences/[id]/transition | operator+ (approve/reject: reviewer/owner) | `action` ∈ submit/approve/reject/revoke/renew/revise; per-action fields | `{ sentence }` or `{ sentence, chargedUnits }` | 400, 401, 403, 404 | no |
| GET /api/gates | auditor+ | — | `{ gates }` | 401 | no |
| POST /api/gates | operator+ | `name` 1–200, `description` ≤2000, `checks[]` (≥1, `type` enum + thresholds) | `201 { gate }` | 400, 401, 403, 409 | yes |
| POST /api/gates/[id]/run | operator+ | `trigger` ∈ manual/scheduled/pre_release; `externalEvidence? { tests?, build? }` | `201 { run, verdict, checks, summary }` | 400, 401, 403, 404 | no |
| GET /api/gate-runs/[id]/override | auditor+ | — | `{ run, checks }` | 401, 404 | no |
| POST /api/gate-runs/[id]/override | operator+ | `rationale` 1–2000 | `{ run }` (status `overridden`) | 400, 401, 403, 404 | no |
| GET /api/tickets | auditor+ | query `status?`, `type?` | `{ tickets }` | 401 | no |
| POST /api/tickets | operator+ | `type` enum, `title` 1–300, `description` ≤8000, `priority` 1–9 (default 5), `payload`, `maxRetries` 0–10 (default 3) | `201 { ticket, replayed }` (200 on replay) | 400, 401, 403, 409 | yes |
| POST /api/queue/tick | operator+ | query `simulate?` (fail), `limit?` ≤25, `worker?` | `{ claimed, succeeded, failed }` | 401, 403 | no |
| GET /api/queue/breakers | auditor+ | — | `{ breakers, shutters, stats }` | 401 | no |
| POST /api/queue/breakers | operator+ | `action: "reset"`, `ticketType` enum | `{ breaker }` | 400, 401, 403 | no |
| GET /api/queue/shutters | auditor+ | — | `{ shutters }` | 401 | no |
| POST /api/queue/shutters | operator+ | `ticketType` enum, `engaged` boolean, `reason` ≤500 | `{ shutter }` | 400, 401, 403 | no |
| GET /api/dead-letters | auditor+ | query `includeRecovered?` | `{ deadLetters }` (deadLetter + ticket rows) | 401 | no |
| POST /api/dead-letters/[id]/recover | operator+ | `note` ≤1000 | `{ deadLetter }` | 400, 401, 403, 404 | no |
| GET /api/documents | auditor+ | — | `{ documents }` | 401 | no |
| POST /api/documents | operator+ | `title` 1–300, `sourceType` enum (default manual), `sourceUri` ≤2000 | `201 { document }` | 400, 401, 403, 409 | yes |
| GET /api/documents/[id]/transition | auditor+ | — | `{ document, versions, chunks }` | 401, 404 | no |
| POST /api/documents/[id]/transition | operator+ (approve/reject: reviewer/owner) | `action` ∈ add_version/approve/reject/archive; `content?` ≤200,000; `rationale?` | `{ version, chunkCount }` or `{ document }` | 400, 401, 403, 404 | no |
| GET /api/answers | auditor+ | — | `{ answers }` | 401 | no |
| POST /api/answers | auditor+ | `question` 1–1000 | `200` decision (supported) / `422` decision (refused_unsupported) | 400, 401 | no |
| GET /api/audit/events | auditor+ | query `eventType?`, `resourceType?`, `actorType?`, `from?`, `to?`, `q?`, `limit?` ≤1000 | `{ events }` (seq ascending) | 401 | no |
| GET /api/audit/verify | auditor+ | — | `{ valid, events, brokenAtSeq, reason }` | 401 | no |
| GET /api/capacity | auditor+ | — | `{ capacity, spend, ledger }` | 401 | no |
| GET /api/costs | auditor+ | — | `{ dayMicros, dayCeilingMicros, dayStatus, monthMicros, byProvider, byModel }` | 401 | no |
| POST /api/costs | operator+ | `provider` 1–100, `model?`, `operation?`, `inputUnits?`, `outputUnits?`, `costAmount?` or `costMicros?` (integer ≥0), `currency` 3 chars, `ticketId?`, `note?` ≤1000 | `201 { entry }` | 400, 401, 403, 409, 429 | yes |
| GET /api/reserved-actions | auditor+ | — | `{ requests }` | 401 | no |
| POST /api/reserved-actions | operator+ | `action` ∈ send/delete/pay, `resourceType` 1–100, `resourceId` 1–200, `payload`, `actorType` ∈ human/agent/system (default human) | `201 { request, requiredConfirmation, note }` | 400, 401, 403, 409 | yes |
| POST /api/reserved-actions/[id]/transition | operator+ | `action` ∈ authorize/deny/execute; `typedConfirmation?` ≤300; `reason?`; `effectSummary?` ≤1000 | `{ request }` | 400, 401, 403, 404 | no |
| GET /api/runbooks | auditor+ | — | `{ runbooks }` | 401 | no |
| POST /api/runbooks | operator+ | `title` 1–300, `description?` ≤2000, `contentMd` 1–100,000 | `201 { runbook }` | 400, 401, 403, 409 | yes |
| GET /api/runbooks/[id]/transition | auditor+ | — | `{ runbook, rehearsals, checklist }` | 401, 404 | no |
| POST /api/runbooks/[id]/transition | operator+ | `action` ∈ publish/update/rehearse; `checklistResults[]` ({ item, done, note? }) required for rehearse; `notes?`; `evidence?` | `{ runbook }` or `{ rehearsal }` | 400, 401, 403, 404 | no |
| GET /api/handovers | auditor+ | — | `{ handovers, readiness, evidence }` | 401 | no |
| POST /api/handovers | owner | `recipientName` 1–200, `recipientContact?` ≤300 | `201 { handover }` | 400, 401, 403, 409 | yes |
| GET /api/handovers/[id] | auditor+ | — | `{ handovers }` (tenant list via id route) | 401 | no |
| POST /api/handovers/[id] | owner | — | `{ handover }` (status `completed`) | 400, 401, 403, 404 | no |
| GET /api/settings | auditor+ | — | effective `OperatingSettings` object | 401 | no |
| PUT /api/settings | operator+ | `capacityBudgetUnits?` 1–10,000; `capacityWarnThreshold?` 1–10,000; `spendDailyCeilingMicros?` 0–1e15; `spendWarnRatio?` 0–1; `reviewUnits?` map (0–1000); `handoverSettingsDocumented?` boolean | effective `OperatingSettings` | 400, 401, 403 | no |
| GET /api/exports/audit | authenticated | query `download?` | JSON bundle (manifest + record sets + chain); attachment when `download=true` | 401 | no |
| GET /api/exports/bundle.zip | authenticated | — | ZIP (manifest.json, evidence-bundle.json, operational-pack.md, README.txt) | 401 | no |

Implementation notes: (1) the detail-style GET routes (`/api/sentences/[id]/transition`, `/api/documents/[id]/transition`, `/api/gate-runs/[id]/override`, `/api/runbooks/[id]/transition`, `/api/handovers/[id]`) return their 404 as an inline `{ error }` JSON body; (2) `GET /api/handovers/[id]` returns the tenant's handover list via the id route (same shape as `GET /api/handovers` minus readiness).

---
## 3.8 Security requirements

The companion Greymatter-Security-Architecture-Guide.md is the authoritative treatment (threat model, residual risks); this section summarizes the implemented controls. These controls are load-bearing and MUST NOT be bypassable from client code.

**SRD-SEC-001 — Tenant isolation.** Every business table carries `tenant_id`; every query is tenant-scoped; every unique reference is unique per tenant. Cross-tenant reads MUST return `404 not_found`, never another tenant's data. Verified by the tenant-isolation tests in the integration suites.

**SRD-SEC-002 — Least privilege by role.** The four-role rank model (auditor < reviewer < operator < owner) is enforced server-side in `requireRole` inside the API wrapper and services — never by hiding UI controls. An `auditor` session MUST NOT be able to mutate anything, including via direct API calls (verified by test). Approvals additionally require `reviewer` or `owner` via `requireApprovalRole`; handover start/complete is `owner`-only.

**SRD-SEC-003 — Human-only reserved-action authorization.** `send`, `delete`, and `pay` are human-reserved (BR-RES-001). Any actor may request; only a human may authorize, and only by typing the exact per-resource phrase (BR-RES-002, BR-RES-003); execution requires an unexpired authorization (BR-RES-004). The rule is enforced inside the service against the declared actor type — an agent cannot authorize even with a valid phrase. Residual risks are documented: typed-phrase social engineering (mitigated by the resource-bound phrase, the 24-hour TTL, and the audit trail) and self-approval by a one-person company (`payload.selfApproval`).

**SRD-SEC-004 — Tamper-evident audit chain.** Per-tenant append-only hash chain with genesis linkage and recomputable entry hashes (BR-AUD-001); appends serialize through a per-tenant advisory lock so concurrent writers never fork the chain (BR-AUD-002). Verification is available to every role on demand. The chain is tamper-evident, not tamper-proof: a party with raw database write access can corrupt storage, and verification will detect it. The `summary` field is not hashed (documented limitation).

**SRD-SEC-005 — Dev-identity fallback boundaries.** The `x-dev-member-id` header and `gm_dev_member` cookie are development/test affordances. Deployments exposed to a network MUST configure Clerk; running with the fallback on a public endpoint lets anyone claim a seeded identity. The fallback is a deliberate offline capability (NFR-008), disabled in effect whenever Clerk keys are present.

**SRD-SEC-006 — Input validation and fail-closed defaults.** Every write endpoint validates with Zod before any service code runs. Wherever a default exists between permissive and restrictive, the system picks restrictive: unknown gate checks fail, unsupported questions are refused, exhausted budgets block, engaged shutters block, expired authorizations block, revoked sentences are immutable (NFR-014).

## 3.9 Verification requirements

The implemented suite is the verification baseline: 13 test files, 122 tests, executed by `npm test` (Vitest, forks pool, per-file in-memory PGlite with real migrations). Supporting gates: `npm run typecheck` (tsc strict, zero errors), `npm run build` (production build succeeds), `npm run smoke` (7/7 checks against the built server). CI (`.github/workflows/ci.yml`) runs typecheck, tests, and build.

### 3.9.1 Unit tests (pure engines)

| **Requirement group** | **Test file** | **Coverage highlights** |
|---|---|---|
| Canonical identity (BR-SEN-001, BR-AUD-001 hashing) | `tests/canonical.test.ts` (11 tests) | Key-order independence, `-0` normalization, rejection of non-JSON values |
| Gate evaluation (BR-GAT-001) | `tests/gate-engine.test.ts` (13 tests) | Determinism, fail beats warn, skipped checks, fail-closed unknowns, budget/capacity/knowledge bands |
| Queue policy (BR-QUE-001..004) | `tests/queue-policy.test.ts` (9 tests) | Backoff determinism, dead-letter rule, breaker transitions, shutter rule |
| Capacity & money (BR-CAP-001..004) | `tests/capacity-engine.test.ts` (6 tests) | Status bands, affordability block, fixed-precision micros |
| Memory engine (BR-MEM-001..004) | `tests/memory-engine.test.ts` (11 tests) | Chunking and citation ids, scoring thresholds, refusal composition |
| Handover readiness (BR-HND-001) | `tests/handover-readiness.test.ts` (6 tests) | All-seven readiness, per-criterion detail |
| Audit chain (BR-AUD-001) | `tests/audit-chain.test.ts` (7 tests) | Deterministic hashes, tampered payload detection, broken-linkage detection |
| Reserved actions (BR-RES-001..004) | `tests/reserved-actions.test.ts` (7 tests) | Agents never authorize, exact phrase binding, execute-after-authorize |

### 3.9.2 Integration tests (services against real SQL)

| **Requirement group** | **Test file** | **Coverage highlights** |
|---|---|---|
| Sentence lifecycle (SRD-REQ-001) | `tests/integration-sentences.test.ts` (12 tests) | Hash determinism over tool order, approval binding, revise-to-draft, revoked immutability, lazy expiry, auditor read-only, tenant isolation |
| Queue + idempotency (SRD-REQ-003, SRD-REQ-011) | `tests/integration-queue.test.ts` (10 tests) | Idempotent creation and conflict, atomic claims, retry-to-dead-letter, recovery, breaker and shutter blocking |
| Memory pipeline (SRD-REQ-004) | `tests/integration-memory.test.ts` (9 tests) | Versioning, approval gating of evidence, citations, refusals, audited decisions, tenant isolation |
| Audit + capacity + settings (SRD-REQ-005, SRD-REQ-008, SRD-REQ-009) | `tests/integration-audit-capacity.test.ts` (11 tests) | DB-level tampering detection, fork-free concurrent appends, default settings, budget enforcement, non-integer micros rejected |
| Handover (SRD-REQ-007) | `tests/integration-handover.test.ts` (10 tests) | Checklist extraction, publish→rehearse flow, seven-criterion gating, owner-only start/complete |

### 3.9.3 Security tests

Role and tenant isolation are asserted inside the integration suites: the auditor read-only test (`tests/integration-sentences.test.ts`), tenant isolation on sentences and documents, and tenant-isolated audit chains (`tests/integration-audit-capacity.test.ts`, `tests/integration-memory.test.ts`). Verification method: run the suites; any regression in these tests is a security regression.

### 3.9.4 Acceptance tests

`npm run smoke` boots the built server on PGlite and verifies 7 checks: health endpoint responds; authentication enforced on `/api/overview`, `/api/audit/verify`, and `/api/sentences` (401 without credentials); sign-in page renders; unauthenticated home redirects to sign-in (307/302); unknown API paths 404 cleanly. Release posture: 7/7.

### 3.9.5 Manual verification procedures

1. **Sentence to gate:** seed (`npm run db:seed`), sign in as owner, create and submit a Sentence, approve it, observe the 5-unit charge on `/capacity`, run a gate with `audit_chain_intact` and `budget_within_ceiling`, and confirm the verdict matches live evidence.
2. **Queue drill:** as operator, call `POST /api/queue/tick?simulate=fail` repeatedly until the breaker opens after 5 consecutive failures, observe blocked claims, reset the breaker, then dead-letter a ticket via exhausted retries and recover it, confirming the fresh attempt budget.
3. **Reserved-action drill:** request a `pay` action, attempt authorization with a wrong phrase (refused with the expected phrase), authorize with the exact phrase, execute, and read the events on `/audit`.
4. **Refusal check:** ask a question with no approved knowledge and confirm the fixed refusal text and empty citations; approve a document and confirm supported answers carry `DOC-XXXX#vN#cM` citations.
5. **Export verification:** download `GET /api/exports/bundle.zip`, unpack, inspect `manifest.json`, recompute entry hashes per the README instructions, and confirm the bundle contains only the exporting tenant's records.

### 3.9.6 Verification stats (as implemented)

`npm run typecheck` clean; `npm test` 122/122 passing (70 pure-engine + 52 integration); `npm run build` OK; `npm run smoke` 7/7.

## 3.10 Requirements traceability matrix

Every row traces a PRD requirement area to the SRD requirement that specifies it, the implementation that realizes it, the tests that verify it, and the acceptance method that demonstrates it. All nine modules are covered; every critical requirement has at least one automated verification.

| **PRD FR area** | **SRD requirement** | **Implementation (file)** | **Test (file)** | **Acceptance method** |
|---|---|---|---|---|
| FR-001..FR-005 (Overview, shell, RBAC, agents) | SRD-REQ-012 (§3.1), SRD-INT-001, SRD-INT-002 | `src/services/overview.ts`, `src/app/(console)/layout.tsx`, `src/lib/auth.ts`, `src/middleware.ts` | `tests/integration-sentences.test.ts` (auditor read-only) | Smoke auth checks; manual page walkthrough |
| FR-010..FR-018 (Sentences) | SRD-REQ-001 | `src/services/sentences.ts`, `src/app/api/sentences/*`, `src/core/canonical.ts` | `tests/integration-sentences.test.ts`, `tests/canonical.test.ts` | Unit + integration; walkthrough 1 |
| FR-020..FR-027 (Gates) | SRD-REQ-002 | `src/core/gate-engine.ts`, `src/services/gates.ts`, `src/app/api/gates/*` | `tests/gate-engine.test.ts` | Unit; manual override check (fail refused) |
| FR-030..FR-039 (Queue) | SRD-REQ-003 | `src/core/queue-policy.ts`, `src/services/queue.ts`, `src/app/api/tickets`, `src/app/api/queue/*`, `src/app/api/dead-letters/*` | `tests/queue-policy.test.ts`, `tests/integration-queue.test.ts` | Unit + integration; queue drill 2 || FR-040..FR-047 (Memory) | SRD-REQ-004 | `src/core/memory-engine.ts`, `src/services/memory.ts`, `src/app/api/documents/*`, `src/app/api/answers` | `tests/memory-engine.test.ts`, `tests/integration-memory.test.ts` | Unit + integration; refusal check 4 |
| FR-050..FR-056 (Capacity & spend) | SRD-REQ-005 | `src/core/capacity-engine.ts`, `src/services/capacity.ts`, `src/app/api/capacity`, `src/app/api/costs` | `tests/capacity-engine.test.ts`, `tests/integration-audit-capacity.test.ts` | Unit + integration; capacity page review |
| FR-060..FR-065 (Handover) | SRD-REQ-007 | `src/core/handover-readiness.ts`, `src/services/handover.ts`, `src/app/api/handovers/*`, `src/app/api/runbooks/*` | `tests/handover-readiness.test.ts`, `tests/integration-handover.test.ts` | Unit + integration; handover page review |
| FR-070..FR-075 (Audit & exports) | SRD-REQ-008, SRD-REQ-010 | `src/core/audit-chain.ts`, `src/services/audit.ts`, `src/services/exports.ts`, `src/app/api/audit/*`, `src/app/api/exports/*` | `tests/audit-chain.test.ts`, `tests/integration-audit-capacity.test.ts` | Unit + integration; export verification 5 |
| FR-080..FR-084 (Reserved actions) | SRD-REQ-006 | `src/core/reserved-actions.ts`, `src/services/reserved.ts`, `src/app/api/reserved-actions/*` | `tests/reserved-actions.test.ts` | Unit; reserved-action drill 3 |
| FR-090..FR-094 (Settings, auth mode) | SRD-REQ-009, SRD-INT-002 | `src/services/settings.ts`, `src/app/api/settings`, `src/lib/auth.ts` | `tests/integration-audit-capacity.test.ts` (defaults, audited updates) | Integration; settings page review |
| NFR-007 / FR-031 (Idempotency) | SRD-REQ-011 | `src/core/idempotency.ts`, `src/lib/api.ts`, `src/services/queue.ts` | `tests/integration-queue.test.ts` (BR-IDM-001/002) | Integration; replay header observed manually |
| NFR-001..NFR-015 (Security, integrity, portability) | SRD-SEC-001..006, SRD-DATA-001..004 | `src/db/schema.ts`, `src/lib/api.ts`, `src/services/*` | Security assertions in all five integration suites | Typecheck + full suite + smoke; deployment guide review |

**Cross-reference note.** The companion publications Greymatter-Data-Architecture-Guide.md (ERD and storage rationale) and Greymatter-Security-Architecture-Guide.md (threat model and residual risks) carry the deep-dive material referenced from §3.4 and §3.8; they follow the same canon and cite the same BR-* identifiers.
