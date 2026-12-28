# GREYMATTER CONDUCTOR CONSOLE — SYSTEM REFERENCE (Canon)

**Version:** 1.0 · **Status:** Verified (generated from the real repository)
**Audience:** every author of every Greymatter publication. If your document disagrees with this file, YOUR DOCUMENT IS WRONG — fix the document (or, if the code truly changed, regenerate the canon and update it first).

This reference is generated partly by `scripts/gen-canon.py` (schema, enums, routes, tests, file tree — see `canon-generated.md` for the machine-generated portion) and partly hand-completed (invariants, behaviors, roles). It is the single source of truth for all publications.

---

## 1. Product identity

- **Name:** Greymatter Conductor Console
- **One-line description:** a human-controlled AI company governance and operations console: standing instructions, release gates, durable commitments, approved knowledge, capacity budgets, handover readiness, and a tamper-evident audit chain.
- **The Six Practices (module ⇄ practice mapping):**

| Practice | Console module | Service | Core engine (pure) |
|---|---|---|---|
| Own the Sentence | Sentences | `src/services/sentences.ts` | `src/core/canonical.ts` (hashing) |
| Conduct the Vibe | Gates | `src/services/gates.ts` | `src/core/gate-engine.ts` |
| Remember the Queue | Queue | `src/services/queue.ts` | `src/core/queue-policy.ts` |
| Cage the Memory | Memory | `src/services/memory.ts` | `src/core/memory-engine.ts` |
| Release the Boy | Capacity & Spend | `src/services/capacity.ts` | `src/core/capacity-engine.ts` |
| Teach One Person | Handover | `src/services/handover.ts` | `src/core/handover-readiness.ts` |
| (cross-cutting) | Audit & Evidence | `src/services/audit.ts`, `src/services/exports.ts` | `src/core/audit-chain.ts` |
| (cross-cutting) | Reserved Actions | `src/services/reserved.ts` | `src/core/reserved-actions.ts` |
| (cross-cutting) | Settings | `src/services/settings.ts`, `src/services/overview.ts` | — |

## 2. Technology stack (implemented)

| Layer | Technology | Notes |
|---|---|---|
| Framework | Next.js 16 (App Router, React 19), TypeScript strict | `src/app` |
| UI | Tailwind CSS v4, shadcn-style hand-vendored components on Radix primitives (label, tabs), lucide-react icons available | `src/components` |
| DB | PostgreSQL via Drizzle ORM; Neon in production, **embedded PGlite** for tests/offline (`GM_DB_DRIVER=pglite`) | `src/db` |
| Auth | Clerk when configured; deterministic dev-identity fallback (cookie `gm_dev_member`; API header `x-dev-member-id`) | `src/lib/auth.ts`, `src/middleware.ts` |
| Validation | Zod on every write endpoint | `src/lib/api.ts` |
| Money | integer **micros** (1 unit = 1,000,000 micros), never floats | `src/core/capacity-engine.ts` |
| Testing | Vitest (forks pool), per-file in-memory PGlite, real migrations | `tests/` |
| Exports | JSON bundle + ZIP (jszip) with manifest + chain digest | `src/services/exports.ts` |

## 3. Data model (28 tables)

The authoritative schema is `src/db/schema.ts` (machine list in `canon-generated.md`). Conventions:
- every business table has `tenant_id` FK → `tenants` (row-level tenancy);
- human-readable references per tenant: `SEN-0001`, `GAT-0001`, `RUN-0001`, `TIK-0001`, `DOC-0001`, `RB-0001`, `HND-0001` (sequential, count-based via `nextSeqReference`);
- hashes are hex SHA-256 over canonical JSON;
- `audit_events.seq` is a global bigserial; chains are per-tenant by filtering `tenant_id`.

Key relationships:
- sentences 1—N sentence_versions 1—N approvals; approval binds (approved_version, approved_hash).
- gates 1—N gate_runs 1—N gate_checks; gate_runs.evidence JSONB (typed evidence).
- tickets 1—N ticket_attempts; dead_letters 1—1 tickets (unique ticket_id, recovery recorded in-row).
- documents 1—N document_versions 1—N document_chunks (citation_id `DOC-0001#v1#c3` unique per tenant).
- review_capacity 1 row per (tenant, day); review_ledger append-only per activity; cost_entries append-only with provider/model attribution.
- runbooks 1—N rehearsals; handovers carry computed readiness JSONB.
- audit_events: append-only hash chain; idempotency_keys: unique (tenant_id, key).
- reserved_action_requests: lifecycle pending→authorized→executed / denied / expired / cancelled.
- settings: JSONB per key `operating`.

## 4. Governance invariants (BR rules — cite these IDs in publications)

- **BR-SEN-001 Sentence hash determinism:** version `content_hash = SHA-256(canonicalJson({statement, scope, permittedTools}))`; permittedTools sorted; hash independent of input key order (tested).
- **BR-SEN-002 Immutable versions:** every content change creates a new version row; versions are never edited.
- **BR-SEN-003 Approval binds identity:** approving sets status=approved + approved_version + approved_hash; approvals require `reviewer` or `owner` role (requireApprovalRole); the decision, rationale and reviewer are recorded in `approvals` and the audit chain. Self-approval is recorded as such (`payload.selfApproval`) — documented residual risk for a one-person company.
- **BR-SEN-004 Revise → re-approve:** revising creates v(N+1), resets status to draft, clears approved hash; revoked sentences are immutable.
- **BR-SEN-005 Expiry:** approved sentences past `expires_at` are lazily expired (`expireDueSentences` on list); expiry is audited with actor=system.
- **BR-SEN-006 Renewal:** only approved sentences can be renewed; extends `expires_at`.
- **BR-GAT-001 Verdict aggregation:** any check FAIL ⇒ fail; else any WARN ⇒ warn; else pass. Missing evidence ⇒ `skipped` (pass). Unknown check types FAIL CLOSED.
- **BR-GAT-002 Override policy:** only `warn` verdicts are overridable, by operator+, with a written rationale, audited; `fail` can never be overridden.
- **BR-GAT-003 Evidence provenance:** audit/capacity/spend/knowledge evidence is collected live from the system (`collectEvidence`); tests/build evidence is caller-supplied (CI or operator) and stored with the run.
- **BR-QUE-001 Max retries → dead letter:** after attempts exceed `max_retries` (attempt N fails when N ≥ 1+max_retries), the ticket becomes `dead_letter`; backoff is exponential base 60s × 2^(n−1), capped 30 min.
- **BR-QUE-002 Atomic claims:** `FOR UPDATE SKIP LOCKED`; honors shutters then breakers per type; half-open probes claim exactly one ticket.
- **BR-QUE-003 Circuit breaker:** 5 consecutive failures of one type ⇒ open; cooldown 5 min ⇒ single probe; probe success closes, probe failure reopens; manual reset audited.
- **BR-QUE-004 Shutters:** manual per-type kill switch; engaged shutter blocks ALL claims of that type; engage/release audited with member id.
- **BR-QUE-005 Recovery:** dead-letter recovery requeues the ticket with a fresh attempt budget and records the recovery; a dead letter can be recovered once.
- **BR-IDM-001 Idempotent ticket creation:** same tenant+idempotency_key+payload ⇒ replay of the original ticket (`replayed: true`).
- **BR-IDM-002 Conflict:** same key, different payload ⇒ error (API: 409 idempotency_conflict).
- **BR-IDM-003 API idempotency:** write endpoints accept `Idempotency-Key`; first execution stores a response snapshot; same request hash replays the snapshot (header `x-idempotent-replay: true`); hash mismatch ⇒ 409.
- **BR-AUD-001 Audit chain integrity:** per-tenant append-only chain; `entry_hash = SHA-256(canonicalJson({seq, tenantId, eventType, actorType, actorId, resourceType, resourceId, action, payload, prevHash, createdAt}))`; genesis prevHash = 64 zeros; verification recomputes every entry and checks linkage (`GET /api/audit/verify`). Tampering with hashed fields (payload etc.) is detected; `summary` is NOT hashed (documented limitation).
- **BR-AUD-002 Transactional append:** audit events are written in the same transaction as the mutation; appends serialize per tenant (advisory lock on pooled Postgres; in-process mutex on PGlite).
- **BR-RES-001 Reserved actions:** `send`, `delete`, `pay` are human-reserved.
- **BR-RES-002 Request vs authorize:** any actor (incl. agents via API) may REQUEST; only a HUMAN may authorize (agents/system are rejected).
- **BR-RES-003 Typed confirmation:** authorization requires typing the exact per-resource phrase, e.g. `PAY INVOICE INV-2026-001` (phrase binds verb+resource type+resource id; stale/misdirected phrases cannot match).
- **BR-RES-004 Execute-after-authorize:** execution requires status `authorized` and an unexpired window (TTL 24h); the actual effect is an integration point callback; every transition audited with human actor.
- **BR-CAP-001 Daily review budget:** review units summed per day from the append-only `review_ledger`; status ok/warn/exceeded vs budget + warn threshold.
- **BR-CAP-002 Charge-before-accept:** governance activities charge units (sentence_approval 5, sentence_rejection 2, document_review 4, dead_letter_review 8, gate_override 3, handover_rehearsal 10, reserved_action_authorization 5 by default); an action that would exceed the budget is rejected (`CapacityExceededError`; API 429). A decision that already succeeded is not rolled back when the charge fails (documented behavior).
- **BR-CAP-003 Spend ceiling:** daily ceiling (default 50,000,000 micros = $50) with warn band (80%); status feeds gate checks.
- **BR-CAP-004 Fixed-precision money:** all amounts stored as integer micros; float inputs are rounded at the boundary; non-integer micros are rejected.
- **BR-MEM-001 Versioned documents:** content hashed; chunked by paragraphs (~800 chars, no mid-sentence cuts); chunks stamped `DOC-XXXX#vN#cM`.
- **BR-MEM-002 Approval gates evidence:** only chunks of APPROVED documents (latest approved version) are citable; archiving removes evidence immediately.
- **BR-MEM-003 Evidence-backed answers:** lexical transparent scoring (70% question coverage + 30% specificity); supported ⇔ best chunk ≥ 0.34 AND covers ≥ 0.5 of question tokens; supported answers cite up to 5 chunks.
- **BR-MEM-004 Refusal over improvisation:** unsupported questions produce `refused_unsupported` with a fixed refusal text; never invented content.
- **BR-HND-001 Handover readiness:** 7 criteria computed from verifiable facts (published runbook, rehearsal ≤30 days, rehearsal evidence, ≥1 approved sentence, no open dead letters, settings documented, audit chain verified); completion is BLOCKED unless all 7 are satisfied; readiness JSON stored on the handover.

## 5. Roles

| Role | Rank | Notes |
|---|---|---|
| auditor | 1 | read-only everywhere + exports |
| reviewer | 2 | + approve/reject sentences & documents |
| operator | 3 | + daily operations, gates runs, queue control, runbooks, reserved lifecycle |
| owner | 4 | + settings, handovers, (also passes approval role) |

Approvals additionally require `reviewer`/`owner` explicitly (`requireApprovalRole`) — an operator cannot approve. Authorization errors map to HTTP 403; capacity to 429; validation (Zod) to 400; unknown tenant-scoped resources to 404.

## 6. API surface

Machine list in `canon-generated.md`. Behaviors all publications must state identically:
- All endpoints (except `/api/health`) require auth: Clerk session or `x-dev-member-id` header (dev/test).
- Reads need `auditor`+; writes need `operator`+; handover completion/settings-owner actions need `owner`.
- Write endpoints are validated by Zod; tickets/documents/gates/sentences/costs/reserved-actions accept `Idempotency-Key` (BR-IDM-003).
- `POST /api/queue/tick` is the worker entry (schedule with a cron in production); `?simulate=fail` is a drill mode.
- Exports: `GET /api/exports/audit` (JSON; `?download=true` for a file), `GET /api/exports/bundle.zip` (ZIP with manifest, JSON bundle, operational markdown, README with chain digest).

## 7. Verification (as implemented)

- `npm run typecheck` — tsc strict, zero errors.
- `npm test` — Vitest: 13 files, **122 tests** (70 pure-engine + 52 integration), all against real SQL (PGlite) with real migrations.
- `npm run build` — production build succeeds.
- `npm run smoke` — boots the built server (PGlite) and verifies health, auth enforcement (401s), sign-in page, redirect behavior.

## 8. Non-goals (v1) — publications must not claim these

- No real provider integrations (the ticket executor and reserved-action effect are integration points returning summaries).
- No embeddings/vector search (lexical matching only, by design).
- No multi-tenant UI switching (one member ⇄ one tenant; tenants are isolated by construction).
- No automated member provisioning from Clerk (membership is an explicit, auditable insert).
- No horizontal worker scaling guarantee on PGlite (that driver exists for tests/offline only).
- Audit `summary` is not covered by the entry hash (payload and identity fields are).

## 9. Terminology (use EXACTLY these)

Sentence · Version · Approval · Gate · Gate run · Check · Verdict (pass/warn/fail) · Override · Ticket · Attempt · Retry · Dead letter · Circuit breaker (closed/open/half_open) · Shutter · Document · Document version · Chunk · Citation id · Answer (supported/refused_unsupported) · Review unit · Budget · Ceiling · Cost entry (micros) · Runbook · Checklist item · Rehearsal · Handover · Readiness criterion · Audit event · Chain (genesis, seq, prev_hash, entry_hash) · Idempotency key · Reserved action (send/delete/pay) · Typed confirmation · Member · Role · Tenant.

---
# Greymatter Conductor Console — SYSTEM REFERENCE (canon)

> Generated from the real repository by scripts/gen-canon.py. Every publication
> MUST agree with this file. If code changes, regenerate and update the canon first.

- Source files: 89 TypeScript files, ~10011 lines (src/ only)

## Database tables (Drizzle schema)

- `tenants` (`tenants`)
- `members` (`members`)
- `agents` (`agents`)
- `sentences` (`sentences`)
- `sentence_versions` (`sentenceVersions`)
- `approvals` (`approvals`)
- `gates` (`gates`)
- `gate_runs` (`gateRuns`)
- `gate_checks` (`gateChecks`)
- `tickets` (`tickets`)
- `ticket_attempts` (`ticketAttempts`)
- `dead_letters` (`deadLetters`)
- `queue_breakers` (`queueBreakers`)
- `queue_shutters` (`queueShutters`)
- `documents` (`documents`)
- `document_versions` (`documentVersions`)
- `document_chunks` (`documentChunks`)
- `answers` (`answers`)
- `review_capacity` (`reviewCapacity`)
- `review_ledger` (`reviewLedger`)
- `cost_entries` (`costEntries`)
- `runbooks` (`runbooks`)
- `rehearsals` (`rehearsals`)
- `handovers` (`handovers`)
- `audit_events` (`auditEvents`)
- `idempotency_keys` (`idempotencyKeys`)
- `reserved_action_requests` (`reservedActionRequests`)
- `settings` (`settings`)

## Enums

- `member_role`
- `sentence_status`
- `approval_decision`
- `gate_run_status`
- `gate_check_type`
- `gate_check_status`
- `ticket_type`
- `ticket_status`
- `attempt_outcome`
- `breaker_state`
- `document_status`
- `document_source`
- `answer_status`
- `capacity_status`
- `runbook_status`
- `rehearsal_outcome`
- `handover_status`
- `actor_type`
- `reserved_action`
- `reserved_action_status`

## API routes

- `GET/POST /api/answers`
- `GET /api/audit/events`
- `GET /api/audit/verify`
- `GET /api/capacity`
- `GET/POST /api/costs`
- `GET /api/dead-letters`
- `POST /api/dead-letters/[id]/recover`
- `GET/POST /api/documents`
- `GET/POST /api/documents/[id]/transition`
- `GET /api/exports/audit`
- `GET /api/exports/bundle.zip`
- `GET/POST /api/gate-runs/[id]/override`
- `GET/POST /api/gates`
- `POST /api/gates/[id]/run`
- `GET/POST /api/handovers`
- `GET/POST /api/handovers/[id]`
- `GET /api/health`
- `GET /api/overview`
- `GET/POST /api/queue/breakers`
- `GET/POST /api/queue/shutters`
- `POST /api/queue/tick`
- `GET/POST /api/reserved-actions`
- `POST /api/reserved-actions/[id]/transition`
- `GET/POST /api/runbooks`
- `GET/POST /api/runbooks/[id]/transition`
- `GET/POST /api/sentences`
- `GET/POST /api/sentences/[id]/transition`
- `GET/PUT /api/settings`
- `GET/POST /api/tickets`

## Test files

- `tests/audit-chain.test.ts`
- `tests/canonical.test.ts`
- `tests/capacity-engine.test.ts`
- `tests/gate-engine.test.ts`
- `tests/handover-readiness.test.ts`
- `tests/integration-audit-capacity.test.ts`
- `tests/integration-handover.test.ts`
- `tests/integration-memory.test.ts`
- `tests/integration-queue.test.ts`
- `tests/integration-sentences.test.ts`
- `tests/memory-engine.test.ts`
- `tests/queue-policy.test.ts`
- `tests/reserved-actions.test.ts`

## Full file tree

```text
.env.example
.github/workflows/ci.yml
.gitignore
LICENSE
db/migrate.ts
db/migrations/0000_jazzy_zzzax.sql
db/migrations/meta/0000_snapshot.json
db/migrations/meta/_journal.json
db/seed.ts
drizzle.config.ts
next.config.ts
package-lock.json
package.json
postcss.config.mjs
publications/canon-generated.md
scripts/gen-canon.py
scripts/smoke.mjs
src/app/(console)/audit/page.tsx
src/app/(console)/capacity/page.tsx
src/app/(console)/gates/page.tsx
src/app/(console)/handover/page.tsx
src/app/(console)/layout.tsx
src/app/(console)/memory/[id]/page.tsx
src/app/(console)/memory/page.tsx
src/app/(console)/page.tsx
src/app/(console)/queue/page.tsx
src/app/(console)/reserved/page.tsx
src/app/(console)/sentences/[id]/page.tsx
src/app/(console)/sentences/page.tsx
src/app/(console)/settings/page.tsx
src/app/actions/action-utils.ts
src/app/actions/gates.ts
src/app/actions/memory.ts
src/app/actions/operations.ts
src/app/actions/queue.ts
src/app/actions/sentences.ts
src/app/actions/session.ts
src/app/actions/settings.ts
src/app/api/answers/route.ts
src/app/api/audit/events/route.ts
src/app/api/audit/verify/route.ts
src/app/api/capacity/route.ts
src/app/api/costs/route.ts
src/app/api/dead-letters/[id]/recover/route.ts
src/app/api/dead-letters/route.ts
src/app/api/documents/[id]/transition/route.ts
src/app/api/documents/route.ts
src/app/api/exports/audit/route.ts
src/app/api/exports/bundle.zip/route.ts
src/app/api/gate-runs/[id]/override/route.ts
src/app/api/gates/[id]/run/route.ts
src/app/api/gates/route.ts
src/app/api/handovers/[id]/route.ts
src/app/api/handovers/route.ts
src/app/api/health/route.ts
src/app/api/overview/route.ts
src/app/api/queue/breakers/route.ts
src/app/api/queue/shutters/route.ts
src/app/api/queue/tick/route.ts
src/app/api/reserved-actions/[id]/transition/route.ts
src/app/api/reserved-actions/route.ts
src/app/api/runbooks/[id]/transition/route.ts
src/app/api/runbooks/route.ts
src/app/api/sentences/[id]/transition/route.ts
src/app/api/sentences/route.ts
src/app/api/settings/route.ts
src/app/api/tickets/route.ts
src/app/globals.css
src/app/layout.tsx
src/app/sign-in/page.tsx
src/components/console.tsx
src/components/ui/badge.tsx
src/components/ui/button.tsx
src/components/ui/card.tsx
src/components/ui/input.tsx
src/components/ui/label.tsx
src/components/ui/select.tsx
src/components/ui/separator.tsx
src/components/ui/table.tsx
src/components/ui/tabs.tsx
src/components/ui/textarea.tsx
src/core/audit-chain.ts
src/core/canonical.ts
src/core/capacity-engine.ts
src/core/gate-engine.ts
src/core/handover-readiness.ts
src/core/idempotency.ts
src/core/memory-engine.ts
src/core/queue-policy.ts
src/core/reserved-actions.ts
src/db/index.ts
src/db/schema.ts
src/lib/api.ts
src/lib/auth.ts
src/lib/utils.ts
src/middleware.ts
src/services/audit.ts
src/services/capacity.ts
src/services/exports.ts
src/services/gates.ts
src/services/handover.ts
src/services/memory.ts
src/services/overview.ts
src/services/queue.ts
src/services/reserved.ts
src/services/sentences.ts
src/services/settings.ts
tests/audit-chain.test.ts
tests/canonical.test.ts
tests/capacity-engine.test.ts
tests/gate-engine.test.ts
tests/handover-readiness.test.ts
tests/helpers.ts
tests/integration-audit-capacity.test.ts
tests/integration-handover.test.ts
tests/integration-memory.test.ts
tests/integration-queue.test.ts
tests/integration-sentences.test.ts
tests/memory-engine.test.ts
tests/queue-policy.test.ts
tests/reserved-actions.test.ts
tsconfig.json
vitest.config.ts
```
