# Part IV — The Build

| Field | Value |
|---|---|
| Title | The Greymatter Book — Part IV: The Build (Chapters 18–23) |
| Version | 1.0 |
| Publication date | 2026-12-28 |
| Status | Draft |
| Intended audience | Engineers building, extending, and operating the console |
| Scope | Environment setup, interface construction, governance and operations services, testing, deployment |
| Revision history | \| Version \| Date \| Status \| Notes \| / \| 1.0 \| 2026-12-28 \| Draft \| First draft, checked against SYSTEM-REFERENCE.md \| |

Part III explained why the system is shaped the way it is. Part IV walks the build itself: the hour it takes to go from a fresh clone to a running console (Chapter 18), the interface layer where governance becomes visible (Chapter 19), and the two service modules that carry the heaviest guarantees — Sentences and Gates (Chapter 20). Chapters 21 through 23 continue the build story: the operations services, the test suite, and deployment.

## Chapter 18 — Establishing the Development Environment

Everything in this book assumes a console you can run, change, and verify locally. The setup is short enough to memorize and short enough to automate — which matters, because an environment that takes an afternoon to assemble gets assembled differently every time, and a governed system cannot afford unreproducible beginnings.

### From clone to running console

Six commands take a fresh clone to a live console:

```bash
npm install
cp .env.example .env
npm run db:migrate
npm run db:seed
npm run dev
```

`npm install` resolves the locked dependency tree. `cp .env.example .env` creates your local configuration from the checked-in template — the example file documents every variable the console reads, including the database connection and the driver selection. `npm run db:migrate` applies the versioned SQL migrations in `db/migrations/` through `db/migrate.ts`, building the 28-table schema exactly as production will have it. `npm run db:seed` creates a development tenant with members and sample governance records — Sentences, a runbook, tickets — so the console opens with something to govern. `npm run dev` starts the Next.js development server; the sign-in page and the dev-identity fallback (cookie `gm_dev_member`) get you into a seeded tenant without configuring Clerk.

### PGlite and the honesty of ephemeral mode

Locally, the console can run without a Postgres server at all. Setting `GM_DB_DRIVER=pglite` in `.env` selects the embedded PGlite driver in `src/db/index.ts`: a full Postgres implementation running inside the Node process, speaking the same SQL through the same Drizzle ORM. Tests use it per file; a laptop without Docker or a database service can run the entire console with it.

The honesty requirement is about what PGlite does not promise. An embedded, in-process database lives and dies with the process: stop the dev server and the data is gone. That is why the driver exists for tests and offline use only, and why the canon explicitly notes there is no horizontal worker scaling guarantee on PGlite. If you demo the console in ephemeral mode, everything you create vanishes when the process exits — by design, not by accident. The moment you want durability, point the database connection at a real Postgres (Neon in production) and run `npm run db:migrate` against it.

### The verification quartet

A working console and a correct console are different claims, and four commands separate them:

| Command | What it verifies | Expected result |
|---|---|---|
| `npm run typecheck` | TypeScript strict compilation, whole tree | Zero errors |
| `npm test` | Behavior, via Vitest against real SQL | 13 files, 122 tests pass |
| `npm run build` | Production Next.js build succeeds | Build completes |
| `npm run smoke` | The built server actually serves | Health, auth, sign-in, redirects |

`npm test` deserves a closer look. The suite runs on Vitest with the forks pool — each test file gets its own process — and each file provisions a fresh in-memory PGlite database and runs the real migrations against it. There are no mocks between the code under test and the SQL it emits. That is why 122 passing tests in CI mean something for production: the same queries run against the same schema, only the driver differs. The 122 split into 70 pure-engine tests (no database at all — verdict aggregation, hash determinism, backoff ladders, capacity arithmetic) and 52 integration tests (services, transactions, audit chains, tenant isolation). Chapter 22 walks the suite file by file.

`npm run smoke` is the final gate and the most operational of the four. It builds nothing new — it boots the already-built server on PGlite and checks the things that break silently in misconfigured deployments: the health endpoint answers, unauthenticated API calls are rejected with 401s, the sign-in page renders, and redirect behavior matches expectations. A deploy that passes build but fails smoke has a runtime problem — missing environment variable, wrong auth configuration — and smoke exists to catch it before anyone else does.

### Continuous integration

`.github/workflows/ci.yml` runs the same gates on every push: typecheck, the test suite, the production build. The principle is that CI is not a different standard from local development — it is the same standard, enforced on someone else's machine so that "it works on mine" stops being an argument. For a one-person company, CI is also memory: the workflow file records which checks the project considers mandatory, so the standard survives the weeks when you are heads-down and tempted to skip.

### A minimal daily loop

Once set up, the working loop is compact. Change code, run `npm run typecheck` and `npm test`, and let CI double-check the push. Run `npm run smoke` before anything you intend to deploy. When the schema changes, `npm run db:migrate` brings any database up to date — and because migrations are versioned files, a teammate's database (or next week's you) converges to the same shape. Nothing in the loop requires discipline beyond "run the quartet before you call it done," which is precisely the point: verification that is cheap gets run, and verification that gets run keeps the BR-* catalog honest.

**Note:** If `npm test` fails in a way that mentions locks, serialization, or advisory locks, suspect the audit append serialization (BR-AUD-002) before the test: on PGlite it is an in-process mutex, on pooled Postgres an advisory lock. The difference is documented canon, not a bug.

## Chapter 19 — Building the Interface

The console's interface has one job: make governance state legible at a glance. Every screen answers a question an operator actually asks — what needs my attention, what is stuck, what did we approve and when. This chapter covers the shell that frames those answers, the twelve pages that ask them, and the small design system that keeps twelve screens telling one coherent story.

### The console shell

All console screens live under the route group `src/app/(console)/`, sharing a layout in `src/app/(console)/layout.tsx` that renders the navigation shell from `src/components/console.tsx`. The shell carries the module navigation — overview, sentences, gates, queue, memory, capacity, reserved actions, runbooks and handover, audit, settings — and the member context (who you are signed in as, which tenant you are acting on). Pages are React Server Components: they fetch through services directly on the server, and only the small interactive pieces (forms calling server actions) ship client code. The result is a console that mostly renders on the server, loads fast, and cannot leak service internals to the browser.

The sign-in page (`src/app/sign-in/page.tsx`) sits outside the route group, as it should: it is the one screen that exists before you are a member.

### Twelve pages

| Page | Path | Purpose |
|---|---|---|
| Overview | `src/app/(console)/page.tsx` | Tiles for queue, sentences, capacity, evidence health |
| Sentences | `src/app/(console)/sentences/page.tsx` | List, statuses, expiry signals |
| Sentence detail | `src/app/(console)/sentences/[id]/page.tsx` | Versions, approvals, hash, transitions |
| Gates | `src/app/(console)/gates/page.tsx` | Gate definitions and runs, verdicts, overrides |
| Queue | `src/app/(console)/queue/page.tsx` | Tickets, attempts, dead letters, breakers, shutters |
| Memory | `src/app/(console)/memory/page.tsx` | Documents and versions |
| Memory detail | `src/app/(console)/memory/[id]/page.tsx` | Versions, chunks, citation ids |
| Capacity | `src/app/(console)/capacity/page.tsx` | Review-unit budget and ledger, spend vs ceiling |
| Reserved actions | `src/app/(console)/reserved/page.tsx` | Request lifecycle, typed confirmations |
| Handover | `src/app/(console)/handover/page.tsx` | Runbooks, rehearsals, readiness criteria |
| Audit | `src/app/(console)/audit/page.tsx` | Event stream, chain verification |
| Settings | `src/app/(console)/settings/page.tsx` | Operating configuration (owner only) |

Two structural notes. First, detail pages are dynamic routes (`[id]`) keyed by reference id — `SEN-0001`, `DOC-0001` — so a citation in any document or audit event resolves to the same URL everywhere. Second, the pages are thin. Each one composes service calls and renders; the business rules live in services and engines, never in JSX. A page that contains a threshold has already made a mistake.

### Design tokens and the component set

Styling is Tailwind CSS v4 with tokens defined in `src/app/globals.css` — the single place where colors, spacing, and type conventions live. The component set under `src/components/ui/` is shadcn-style and hand-vendored: badge, button, card, input, label, select, separator, table, tabs, textarea — built directly on Radix primitives (label and tabs) rather than pulled in through a component library, so every component in the console is one you own and can read. Icons come from lucide-react.

The discipline this buys is uniformity of meaning. A "table" on the queue page and a "table" on the audit page are the same component, so a reader learns one visual language for "these are records" instead of twelve.

### The status badge system

Governance state is enum state — `sentence_status`, `ticket_status`, `breaker_state`, verdicts of pass/warn/fail, `answer_status` of supported and refused_unsupported, `capacity_status` — and the badge component (`src/components/ui/badge.tsx`) is where enum values become visible meaning. The mapping is central: every status in every table and every detail header renders through the same badge logic, so `open` (a breaker) never looks like `approved` (a sentence) and a warn verdict is distinguishable at a glance from a pass. When a new enum value enters the schema, the badge component is the one place that must learn to display it — which makes inconsistent status styling a one-file fix.

The style guide's larger rule applies here too: state names in the interface are the enum values themselves — `half_open`, not "recovering"; `refused_unsupported`, not "blocked." The console speaks the same vocabulary the canon and the API speak, because a term that changes shape between screen and document is a term that will eventually be misread.

### Flash messages

Server actions do the console's writing: approve a sentence, engage a shutter, recover a dead letter. Each action ends the same way — it redirects back to the page the user came from, carrying a one-shot flash message that the shell renders once and forgets. "Sentence SEN-0001 approved (v2)." "Shutter engaged for type send." The pattern keeps every write on the server, keeps the URL clean, and gives the operator a confirmation that names the exact reference and outcome rather than a generic "success." Failures flash too — a capacity rejection states the budget that was exceeded, not just that something failed.

### What good looks like

The finished interface has three observable properties. On any page, the answers to "what needs attention" are badges and counts, not prose you must read. On any detail page, the record's identity — reference id, hash, version, actor — is visible, because governance that hides its own provenance invites guesswork. And on any screen, the write affordances match the role you hold: a reviewer sees approve and reject on sentences; an operator sees run and override on gates; an auditor sees none of the write buttons at all. The interface is the role model made visible, and Chapter 20 supplies the rules it enforces.

## Chapter 20 — Implementing Governance

Two services carry the console's defining guarantees: `src/services/sentences.ts` — what the company believes — and `src/services/gates.ts` — whether a release may proceed. Both run on the same discipline: decide nothing in the web layer, mutate nothing without an audit event, bind every approval to a hash, and let pure engines make the judgments. This chapter walks both services' internals and the transaction pattern they share.

### The sentences service: versions and hash binding

A Sentence's lifecycle is version-driven. Creating a sentence writes the sentence row and its first version, computing `content_hash` over the canonical JSON of statement, scope, and permitted tools (BR-SEN-001). Every subsequent content change creates version v(N+1) and resets status to draft, clearing the approved hash (BR-SEN-004) — versions are never edited, so a sentence's history is a chain of immutable snapshots, each with its own digest. Revoked sentences are immutable outright: revocation ends the lifecycle rather than pausing it.

Approval is where governance binds. The approval flow requires the approval role (`requireApprovalRole` — reviewer or owner only, BR-SEN-003), and on success it sets the sentence to approved while recording `approved_version` and `approved_hash` on the sentence and writing the `approvals` row with the decision, rationale, and reviewer. The binding is the point: the approval names the exact content that was approved, by digest, so "what did we approve?" is never a matter of memory. If the content changes later, it is a new version with a different hash, and the old approval provably no longer applies.

Self-approval is allowed and recorded as such (`payload.selfApproval` in the audit event) — the canon names it a documented residual risk for a one-person company. Chapter 27 shows the risk shrinking to zero the day a second member takes the reviewer seat.

```mermaid
sequenceDiagram
    participant R as Reviewer
    participant S as sentences service
    participant DB as PostgreSQL
    R->>S: approve SEN-0001 v2
    S->>S: requireApprovalRole, capacity charge (5 units)
    S->>DB: BEGIN
    Note over S,DB: one transaction: mutation + approvals row + review_ledger charge + audit event
    S->>DB: sentence status = approved, approved_version = 2, approved_hash bound
    S->>DB: insert approvals (decision, rationale, reviewer)
    S->>DB: append review_ledger charge
    S->>DB: append audit event
    S->>DB: COMMIT
    S-->>R: approved
```

Figure 20.1: The approval transaction. Everything inside BEGIN…COMMIT happens or nothing does; the audit event cannot be orphaned from the mutation it describes.

### Expiry and renewal

Approved sentences carry an `expires_at`. Expiry is lazy: when the sentences list loads, `expireDueSentences` moves past-due approved sentences to expired, and each expiry is audited with actor = system — the chain records that the system, not a person, ended the approval (BR-SEN-005). Renewal runs the other direction: only approved sentences can be renewed, and renewing extends `expires_at` (BR-SEN-006). Together the two rules keep approvals honest about time without a scheduled job — the list view itself is the clock.

### The gates service: evidence and verdicts

A gate is a set of checks run against typed evidence before something proceeds. Running a gate creates a `gate_run`, collects evidence, evaluates each check through `src/core/gate-engine.ts`, and lands on a verdict by fixed aggregation (BR-GAT-001): any check FAIL ⇒ the run fails; else any WARN ⇒ warn; else pass. Unknown check types fail closed — an unrecognizable check is a failure, not a pass, because a gate that shrugs at what it does not understand protects nothing.

Evidence provenance is split honestly (BR-GAT-003). Audit, capacity, spend, and knowledge evidence is collected live from the system by `collectEvidence` — the gate reads the console's own records at run time. Tests and build evidence is caller-supplied: CI or the operator asserts it, and the run stores what was asserted alongside who asserted it. The distinction matters when you read an old run months later: system evidence was measured, caller evidence was claimed.

### Overrides: warn-only, with a rationale

A warn verdict may be overridden; a fail never may (BR-GAT-002). Overriding requires operator rank or above and a written rationale, and the override is audited — the record shows the run, the check, the human, and the reason. The asymmetry is the safety property: warnings are judgment calls (a soft budget signal, a cosmetic finding), while failures are the system's hard "no." A gate whose failures can be argued away is not a gate, and BR-GAT-002 exists so the code agrees with that sentence.

Overrides charge review units too — `gate_override` costs 3 — which is the capacity system's quiet opinion that overriding should be a deliberate act, not a habit. Chapter 21 covers the charging machinery.

### The shared transaction pattern

Both services follow one pattern, and it is worth naming. Every mutation runs inside a single transaction that: (1) re-checks authorization (role and, where relevant, approval role) against the acting member; (2) performs the state change; (3) writes the decision or binding records (`approvals`, `gate_checks`, ledger rows); and (4) appends the audit event. The append serializes per tenant — advisory lock on pooled Postgres, in-process mutex on PGlite (BR-AUD-002) — so concurrent writers cannot interleave chains. Capacity charges happen before the mutation is accepted (charge-before-accept, BR-CAP-002); an action that would blow the budget is rejected with `CapacityExceededError` before anything is written.

The pattern's payoff is a rule the rest of the book leans on: if a change is visible in the system, its audit event exists, in the same commit, bound to the actor and the resource. There is no second path — no backdoor write, no "temporary" manual update — because the services are the only code that touches these tables, and every service path walks the pattern.

**Note:** When extending either service, extend the pattern, not around it. The fastest way to break Greymatter's guarantees is a new mutation that skips step 4; the test suite's tamper-detection and audit-coverage tests (Chapter 22) exist to make that mistake expensive to miss.

### A governance code review checklist

Because the services are the only writers of governed state, review discipline concentrates there. Before merging any change that touches a service, walk this list:

1. **Authorization is re-checked inside the service**, not only at the route. Route handlers validate and resolve identity; the service re-asserts role rank (and `requireApprovalRole` for approve/reject paths) so a future caller cannot bypass the gate by finding a new route to the same function.
2. **Mutation and audit event share one transaction.** If the change writes state, it appends the audit event in the same transaction (BR-AUD-002) — no second write, no "audit later" path, no out-of-band updates.
3. **Capacity is charged before the mutation is accepted.** Charge-before-accept (BR-CAP-002) means `CapacityExceededError` fires before anything is written; verify the new path charges the correct unit cost from the canon's schedule.
4. **Version immutability holds.** Content changes create new version rows with fresh hashes; no path edits an existing `sentence_versions` or `document_versions` row in place (BR-SEN-002, BR-MEM-001).
5. **Unknown is fail-closed.** New check types are recognized explicitly; anything unrecognized still fails the gate (BR-GAT-001), and a new enum value has a badge mapping so the interface never shows raw state.
6. **Tenancy filters survive.** Every new query filters `tenant_id`, and the cross-tenant cases route through the unknown-resource 404, never a permission error that reveals existence.
7. **Hashed fields are chosen deliberately.** Anything the chain must protect goes in the hashed payload, not the unhashed `summary`.
8. **The test layer matches the logic layer.** Pure decisions get pure tests with boundary cases; SQL-touching behavior gets an integration test against real migrations — both, when both apply.
9. **Publications cite, not paraphrase.** The change that alters behavior updates the canon rule first, then the code, then the tests; documents cite the rule ID.

The checklist is short because the architecture does most of the enforcing: the dependency rule keeps governance logic in one layer, the service pattern keeps audit inseparable from mutation, and the catalog keeps the promises named. Reviewing against nine questions is what remains once the design has made the other mistakes hard to write.
