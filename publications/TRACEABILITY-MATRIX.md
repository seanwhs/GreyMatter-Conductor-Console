# GREYMATTER CONDUCTOR CONSOLE — TRACEABILITY MATRIX

**Version:** 1.0 · **Generated:** from the real repository by `scripts/gen-traceability.py`
**Purpose:** map every major requirement area to its implementation, its tests, and its acceptance method. Every referenced file existed at generation time; every test file is the real suite (`npx vitest run` — 13 files, 122 tests, all passing).

## How to read this matrix

- **Requirement area** — the PRD/SRD capability (PRD chapter references; BR-* rule IDs are defined in `publications/SYSTEM-REFERENCE.md` §4).
- **Implementation** — the real source files that implement it.
- **Verification** — the real test files; unit suites test the pure engines, integration suites run against a real SQL engine (embedded PGlite) with real migrations.
- **Acceptance method** — how a reviewer confirms it outside CI.

| # | Requirement area | Business rules | Implementation | Verification (tests) | Acceptance method |
|---|---|---|---|---|---|
| 1 | Canonical hashing & identity | BR-SEN-001 | `src/core/canonical.ts` | `tests/canonical.test.ts` (11 tests) | Automated (vitest) |
| 2 | Own the Sentence — lifecycle | BR-SEN-001..006 | `src/services/sentences.ts`<br>`src/app/api/sentences/route.ts`<br>`src/app/api/sentences/[id]/transition/route.ts` | `tests/integration-sentences.test.ts` (12 tests) | Automated (vitest) |
| 3 | Conduct the Vibe — gates | BR-GAT-001..003 | `src/core/gate-engine.ts`<br>`src/services/gates.ts`<br>`src/app/api/gates/route.ts`<br>`src/app/api/gates/[id]/run/route.ts`<br>`src/app/api/gate-runs/[id]/override/route.ts` | `tests/gate-engine.test.ts` (13 tests) | Automated (vitest) |
| 4 | Remember the Queue — tickets & idempotency | BR-QUE-001..002, BR-IDM-001..003 | `src/core/queue-policy.ts`<br>`src/services/queue.ts`<br>`src/app/api/tickets/route.ts`<br>`src/app/api/queue/tick/route.ts`<br>`src/lib/api.ts` | `tests/queue-policy.test.ts` (9 tests)<br>`tests/integration-queue.test.ts` (10 tests) | Automated (vitest) |
| 5 | Remember the Queue — resilience | BR-QUE-003..005 | `src/services/queue.ts`<br>`src/app/api/queue/breakers/route.ts`<br>`src/app/api/queue/shutters/route.ts`<br>`src/app/api/dead-letters/[id]/recover/route.ts` | `tests/integration-queue.test.ts` (10 tests) | Automated (vitest) |
| 6 | Cage the Memory — knowledge pipeline | BR-MEM-001..004 | `src/core/memory-engine.ts`<br>`src/services/memory.ts`<br>`src/app/api/documents/route.ts`<br>`src/app/api/documents/[id]/transition/route.ts`<br>`src/app/api/answers/route.ts` | `tests/memory-engine.test.ts` (11 tests)<br>`tests/integration-memory.test.ts` (9 tests) | Automated (vitest) |
| 7 | Release the Boy — capacity & spend | BR-CAP-001..004 | `src/core/capacity-engine.ts`<br>`src/services/capacity.ts`<br>`src/services/settings.ts`<br>`src/app/api/capacity/route.ts`<br>`src/app/api/costs/route.ts` | `tests/capacity-engine.test.ts` (6 tests)<br>`tests/integration-audit-capacity.test.ts` (11 tests) | Automated (vitest) |
| 8 | Teach One Person — runbooks & handover | BR-HND-001 | `src/core/handover-readiness.ts`<br>`src/services/handover.ts`<br>`src/app/api/runbooks/route.ts`<br>`src/app/api/runbooks/[id]/transition/route.ts`<br>`src/app/api/handovers/route.ts`<br>`src/app/api/handovers/[id]/route.ts` | `tests/handover-readiness.test.ts` (6 tests)<br>`tests/integration-handover.test.ts` (10 tests) | Automated (vitest) |
| 9 | Audit & evidence — hash chain | BR-AUD-001..002 | `src/core/audit-chain.ts`<br>`src/services/audit.ts`<br>`src/app/api/audit/events/route.ts`<br>`src/app/api/audit/verify/route.ts` | `tests/audit-chain.test.ts` (7 tests)<br>`tests/integration-audit-capacity.test.ts` (11 tests) | Automated (vitest) |
| 10 | Human-reserved actions | BR-RES-001..004 | `src/core/reserved-actions.ts`<br>`src/services/reserved.ts`<br>`src/app/api/reserved-actions/route.ts`<br>`src/app/api/reserved-actions/[id]/transition/route.ts` | `tests/reserved-actions.test.ts` (7 tests)<br>`tests/integration-handover.test.ts` (10 tests) | Automated (vitest) |
| 11 | Settings & overview | BR-CAP-001 (budget config) | `src/services/settings.ts`<br>`src/services/overview.ts`<br>`src/app/api/settings/route.ts`<br>`src/app/api/overview/route.ts` | `tests/integration-audit-capacity.test.ts` (11 tests) | Automated (vitest) |
| 12 | Evidence exports | BR-AUD-001 (chain digest) | `src/services/exports.ts`<br>`src/app/api/exports/audit/route.ts`<br>`src/app/api/exports/bundle.zip/route.ts` | `tests/integration-audit-capacity.test.ts` (11 tests) | Automated (vitest) |
| 13 | Identity & authorization | roles auditor/reviewer/operator/owner | `src/lib/auth.ts`<br>`src/lib/api.ts`<br>`src/middleware.ts` | `tests/integration-sentences.test.ts` (12 tests)<br>`tests/integration-handover.test.ts` (10 tests) | Automated (vitest) |
| 14 | Persistence layer ⚠️ | all BR rules persisted | `src/db/schema.ts`<br>`src/db/index.ts`<br>`db/migrations/` | `tests/helpers.ts (real migrations per test file)` | Scripted smoke |
| 15 | HTTP surface & acceptance ⚠️ | API contract | `src/app/api/**/route.ts (29 route files)`<br>`scripts/smoke.mjs` | `scripts/smoke.mjs (7/7 acceptance checks)` | Scripted smoke |

## Verification statistics (as implemented)

- Test files: **13** · tests: **122** (matches the verified run: 13 files / 122 tests)
- `npm run typecheck` — clean (strict TypeScript)
- `npm run build` — production build succeeds
- `npm run smoke` — 7/7 acceptance checks (health, auth enforcement ×3, sign-in page, redirect, 404)

### Test file inventory

| Test file | Tests | Covers |
|---|---|---|
| `tests/audit-chain.test.ts` | 7 | Chain hashing, linkage, tamper detection (BR-AUD-001) |
| `tests/canonical.test.ts` | 11 | Canonical JSON + SHA-256 identity (BR-SEN-001) |
| `tests/capacity-engine.test.ts` | 6 | Units, ceilings, micros, forecast (BR-CAP-001..004) |
| `tests/gate-engine.test.ts` | 13 | Six checks, verdict aggregation, fail-closed (BR-GAT-001) |
| `tests/handover-readiness.test.ts` | 6 | Seven readiness criteria (BR-HND-001) |
| `tests/integration-audit-capacity.test.ts` | 11 | Chain append/verify/tamper, capacity, spend, settings |
| `tests/integration-handover.test.ts` | 10 | Runbooks, rehearsals, handover, reserved actions |
| `tests/integration-memory.test.ts` | 9 | Document pipeline, answers, archiving |
| `tests/integration-queue.test.ts` | 10 | Tickets, idempotency, retries, dead letters, breakers |
| `tests/integration-sentences.test.ts` | 12 | Sentence lifecycle end-to-end + isolation |
| `tests/memory-engine.test.ts` | 11 | Chunking, scoring, citations, refusal (BR-MEM-001..004) |
| `tests/queue-policy.test.ts` | 9 | Backoff, dead letter, breaker, shutter rules (BR-QUE-001..004) |
| `tests/reserved-actions.test.ts` | 7 | Typed confirmation, human-only authorization (BR-RES-001..004) |

## Non-automated requirements (manual acceptance)

| Requirement | Manual method |
|---|---|
| UI console pages render and navigate | Run `npm run dev`, sign in via `/sign-in`, walk all ten sidebar modules per `publications/user-guide/quick-start.md` |
| Clerk production authentication | Configure Clerk keys per `docs/deployment-guide.md` §2; confirm protected routes redirect unauthenticated users |
| Neon PostgreSQL production driver | Deploy per `docs/deployment-guide.md`; `GET /api/health` returns `driver: postgres` |
| Cron-driven queue draining | Schedule `POST /api/queue/tick` per `vercel.json` snippet; observe claims in the audit trail |
| Evidence bundle portability | Download the ZIP export; verify manifest counts and chain digest per Appendix E of the book |
