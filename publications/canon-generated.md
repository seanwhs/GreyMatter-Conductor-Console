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
