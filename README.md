# Greymatter Conductor Console

A human-controlled AI company governance and operations console. Greymatter
implements the **Six Practices** for running a company through autonomous AI
agents without losing control of permissions, quality, commitments, knowledge,
money, or continuity.

- **Own the Sentence** — versioned, hash-identified standing instructions with
  approval workflows, expiry and revocation.
- **Conduct the Vibe** — deterministic, evidence-driven release gates whose
  verdicts are reproducible and overridable only in warning cases.
- **Remember the Queue** — durable ticket commitments with retries, dead
  letters, circuit breakers and per-type shutters.
- **Cage the Memory** — an approved-knowledge repository that answers with
  citations or refuses outright; never improvises.
- **Release the Boy** — budgets for human review attention and AI spend with
  warning thresholds and hard ceilings.
- **Teach One Person** — runbooks, rehearsals and evidence-computed handover
  readiness.

## Status

| Area | State |
| --- | --- |
| Application | Complete (Next.js 16 App Router, TypeScript strict) |
| Database | PostgreSQL via Drizzle ORM (Neon in production, embedded PGlite for tests/offline) |
| Auth | Clerk when configured; deterministic dev-identity fallback otherwise |
| Tests | `npm test` — 122 unit + integration tests against a real SQL engine |
| Migrations | Versioned SQL in `db/migrations` (drizzle-kit) |
| Publications | PRD, SRD, 18-part tutorial series, book, workbook, 3 architecture guides, user guide under `publications/` |

## Quick start

```bash
npm install
cp .env.example .env          # or run without a DB in embedded mode
npm run db:migrate            # applies db/migrations SQL
npm run db:seed               # demo tenant + members in every role
npm run dev                   # http://localhost:3000
```

No Neon/Clerk keys? The app runs against an **embedded in-memory Postgres**
(PGlite) and the dev sign-in page lists seeded members — every feature is
usable. Point `DATABASE_URL` at a Neon Postgres string and set Clerk keys for a
real deployment.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / serve |
| `npm test` | Vitest suites (unit + integration) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run db:generate` | Generate SQL migrations from the Drizzle schema |
| `npm run db:migrate` | Apply migrations |
| `npm run db:seed` | Seed demo tenant/members |
| `npm run smoke` | Boot + exercise the HTTP surface (see `scripts/smoke.mjs`) |

## Repository layout

```
src/
  core/       pure engines: canonical hashing, audit chain, gates, queue policy,
              capacity/money, memory matching, reserved-action rules, handover
  db/         Drizzle schema + driver selection (postgres | pglite)
  services/   transactional business logic per module
  app/        App Router UI (console pages) + REST API route handlers
  components/ UI primitives + console widgets
  lib/        auth/roles, API helpers (auth, zod, idempotency wrappers)
db/           migrations SQL + migrate/seed scripts
tests/        Vitest: pure-engine suites + DB/API integration suites
publications/ PRD, SRD, tutorials, book, workbook, architecture guides,
              user guide, style guide, traceability matrix
docs/         deployment & operations guides
.github/      CI (typecheck + tests + build)
```

## API surface (authenticated; `Idempotency-Key` honored on writes)

`GET /api/health` · `GET /api/overview` · sentences (+`/transition` for
submit/approve/reject/revoke/renew/revise) · gates (+`/run`) · gate-runs
(`/override`) · tickets · `POST /api/queue/tick` (worker entry) ·
queue breakers/shutters · dead-letters (+`/recover`) · documents
(+`/transition` for add_version/approve/reject/archive) · answers · capacity ·
costs · runbooks (+`/transition` publish/update/rehearse) · handovers
(+complete) · audit `events` + `verify` · reserved-actions (+authorize/deny/
execute) · settings · exports (`/api/exports/audit[.zip]`).

Local/test auth: send `x-dev-member-id: <memberId>` (see `db:seed` output).
With Clerk configured, real sessions are used instead.

## Governance invariants (short list)

- **BR-SEN-001** sentence identity = SHA-256 over canonical JSON of content.
- **BR-GAT-001** verdict = fail if any check fails, else warn if any warn, else
  pass; only warn is overridable, with rationale, always audited.
- **BR-AUD-001** per-tenant append-only hash chain; `GET /api/audit/verify`
  recomputes every entry.
- **BR-IDM-001..003** idempotent writes: replay stored snapshot on same
  request hash; 409 on key reuse with different payload/endpoint.
- **BR-QUE-001..005** retries → backoff → dead letter; breakers trip on
  consecutive failures; shutters are manual per-type kill switches; recovery
  requeues with fresh attempts.
- **BR-RES-001..004** `send`/`delete`/`pay` are human-reserved: agents may
  request, only a human may authorize (typed per-resource phrase) and execute.
- **BR-CAP-001..004** review units and money are budgets with warn bands and
  hard ceilings; money is integer micros, never floats.
- **BR-MEM-001..004** only approved documents are evidence; supported answers
  cite chunks; unsupported questions are refused.
- **BR-HND-001** handover readiness is computed from verifiable facts.

Full requirement texts with acceptance criteria live in
`publications/specifications/Greymatter-PRD.md` and `Greymatter-SRD.md`.

## Documentation

- Product/tech specs: `publications/specifications/`
- Learning: `publications/tutorial-series/` (18 parts), `publications/book/`,
  `publications/workbook/`
- Architecture: `publications/architecture/` (system, data, security)
- Operations: `publications/user-guide/`, `docs/deployment-guide.md`,
  `docs/operations-guide.md`
- Quality: `publications/STYLE-GUIDE.md`, `publications/TRACEABILITY-MATRIX.md`

## License

MIT — see [LICENSE](LICENSE).
