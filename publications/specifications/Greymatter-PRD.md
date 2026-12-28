# Greymatter Conductor Console — Product Requirements Document

| Field | Value |
|---|---|
| **Title** | Greymatter Conductor Console — Product Requirements Document |
| **Version** | 1.0 |
| **Publication date** | 2026-12-28 |
| **Status** | Reviewed (checked against `publications/SYSTEM-REFERENCE.md`) |
| **Intended audience** | Founders and product owners evaluating Greymatter; engineers implementing or extending the console; governance reviewers and auditors who must understand what the product guarantees; technical writers producing downstream publications |
| **Scope** | The complete v1 product as implemented: six governance practices, nine console modules, 28 database tables, the REST API surface, and the governance invariants BR-*. Future capabilities appear only as explicitly marked planned items (see Chapter 11) |

**Revision history**

| Version | Date       | Status   | Notes                     |
|---------|------------|----------|---------------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication       |

---

## 1 — Executive Summary

### 1.1 The product

The Greymatter Conductor Console is a human-controlled governance and operations console for companies that run work through autonomous AI agents. It is a Next.js application backed by PostgreSQL (Neon in production, embedded PGlite for tests and offline use), organized into nine modules — Overview, Sentences, Gates, Queue, Memory, Capacity, Handover (with Runbooks and Rehearsals), Reserved actions, and Audit — over 28 database tables. Every governance mutation is attributable to an actor, every consequential record is versioned and hash-identified, and the whole audit trail is a per-tenant, append-only, tamper-evident hash chain.

### 1.2 Vision

A company should be able to hand real work to AI agents — answering customers, fulfilling orders, drafting content — without surrendering the three things that make it a company: its decisions, its promises, and its money. Greymatter's vision is that a single human founder can direct a fleet of agents the way a conductor directs an orchestra: the agents play, but the conductor owns the score, sets the gates, and can stop the music at any moment.

### 1.3 Mission

Greymatter's mission is to make delegating work to agents reversible, evidenced, and bounded. Reversible: every standing instruction (a Sentence) can be revised, revoked, or left to expire. Evidenced: every release decision (a Gate run) records the checks and evidence that produced its verdict. Bounded: both human attention (review units) and AI spend (fixed-precision money in micros) are budgets with warning bands and hard ceilings, and governance work stops when a ceiling is exhausted instead of silently borrowing from tomorrow.

### 1.4 Positioning

Greymatter is not an agent framework, a model provider, or a chat product. It is the control plane that sits above whatever agents an operator already uses. The console does not execute dangerous work itself: outbound `send`, `delete`, and `pay` effects are integration points that a deploying operator wires to real providers, while the console owns the governance around them — who may authorize, what confirmation must be typed, and what gets audited. This positioning is deliberate and is repeated throughout this document: Greymatter governs; it does not act on the outside world except through explicitly labeled integration points.

### 1.5 Core value proposition

The console converts six vague anxieties about autonomous agents into six enforced, testable guarantees: instructions are versioned and hash-identified; release decisions are reproducible; customer commitments survive retries and never vanish into a dead letter unrecorded; the knowledge base answers with citations or refuses outright; attention and money are budgeted; and a successor can prove — not assume — that they can take over. Each guarantee maps to named governance invariants (BR-SEN, BR-GAT, BR-QUE, BR-MEM, BR-CAP, BR-HND) enforced in code and verified by the test suites listed in the canon.

### 1.6 Product principles — the Six Practices

Every module in Greymatter exists because one of the Six Practices demands it. The practices are the product's constitution; when a feature request conflicts with one of them, the practice wins.

**Own the Sentence.** The company's standing instructions to its agents are first-class records, not chat history. A Sentence is drafted, versioned, hash-identified (BR-SEN-001), submitted for approval, and approved or rejected by a human reviewer; approval binds a specific version and its content hash. Sentences expire, can be revoked, and revising an approved Sentence starts a new version at draft, so the authority an agent holds is always exactly enumerable.

**Conduct the Vibe.** Release quality is decided by deterministic, evidence-driven Gates, not by a reviewer's mood. A Gate run evaluates typed evidence against standard checks (tests, build, audit chain, budget, review capacity, knowledge currency) and aggregates a verdict of pass, warn, or fail. The same evidence always produces the same verdict; a fail can never be overridden, and a warn can be overridden only by an authorized human who records a rationale.

**Remember the Queue.** A promise made to a customer is a durable Ticket, not a hope. Tickets claim, attempt, retry with deterministic backoff, and — only after retries are exhausted — move to the dead letter, where recovery requeues them with fresh attempts. Per-type circuit breakers (closed, open, half_open) and manual per-type shutters bound blast radius when a downstream system degrades.

**Cage the Memory.** The company's knowledge is an approved repository, not an improvisation engine. Documents are versioned, approved by a human, and chunked into citation-stamped pieces (`DOC-0001#v1#c3`). Answers are supported only when approved evidence covers the question, and every supported answer carries its citation identifiers; anything else is refused as `refused_unsupported`.

**Release the Boy.** Human attention is the scarcest resource in an AI-operated company, so it is budgeted in review units per day, and AI spend is budgeted in fixed-precision micros. Both budgets have warning thresholds and hard ceilings (BR-CAP-001..004), every consumption is attributed in a ledger, and money is never touched by floating-point arithmetic.

**Teach One Person.** Continuity is demonstrated, not assumed. Runbooks carry markdown checklists and are rehearsed; a Handover is ready only when seven computed criteria — published runbooks, a rehearsal within 30 days, rehearsal evidence, approved Sentences, an empty dead letter, documented settings, and a verified audit chain — are all satisfied from verifiable facts.

---

## 2 — Problem Statement

Handing operating work to autonomous agents creates a new failure surface: the agents act quickly, at scale, and around the clock, while the humans responsible remain finite. Traditional tooling assumes either a human does the work or a human watches each action; neither assumption holds when agents work unsupervised. Greymatter exists because eight specific problems recur in this regime, and each one has a concrete, realistic failure mode.

### 2.1 Uncontrolled agent permissions

Without a governed inventory of what each agent may do, authority is implicit, scattered in prompts, and unbounded. A founder asks an agent to "handle refunds this week"; the agent, optimizing for the noun "refunds", begins issuing them for orders outside the policy because nothing in any system states which orders qualify, which amounts are allowed, or when the authority ends. Nobody can answer the question "what is this agent currently permitted to do?" because the permission set lives in a conversation transcript. Greymatter makes authority explicit: a Sentence records the statement, scope (domains and environment), and permitted tools, and only approved versions are current (FR-010..FR-017).

### 2.2 Unrecorded instructions

Instructions delivered conversationally have no version, no owner, no expiry, and no hash. An operator tells an agent in chat to change the shipping carrier; a week later a second agent does it differently, and the team discovers two conflicting "current" behaviors with no way to tell which instruction was later, who gave it, or whether it was ever sanctioned. Because nothing was recorded, nothing can be audited after the fact. Greymatter requires instructions to exist as Sentence records with versions, change notes, and an approval decision that binds the exact content hash (FR-010..FR-013), so the question "what was the instruction?" always has a canonical answer.

### 2.3 Subjective release decisions

When release quality depends on whoever is present, decisions are unreproducible and unchallengeable. A tired reviewer glances at a diff at 23:40 and waves it through; the change breaks invoice numbering, and the postmortem cannot reconstruct what was actually checked, because nothing was checked — a person merely felt okay. Greymatter replaces the feeling with a Gate run: typed evidence against standard checks, an aggregated verdict, and recorded evidence per check (FR-020..FR-025). The same evidence yields the same verdict every time, and a warn-only override requires a named human and a rationale (FR-024).

### 2.4 Lost customer commitments

Promises made by agents die in the same chat where they were made. An agent tells a customer "your replacement ships tomorrow", but there is no ticket; tomorrow the replacement does not ship, the customer asks again, and the new agent — with no memory of the promise — answers as if nothing was owed. The commitment existed only as tokens in a transcript. Greymatter's queue makes every commitment a durable Ticket with a reference (`TIK-0001`), priority, retries with backoff, and a dead letter that cannot be silently skipped (FR-030..FR-038), so a promise once made is a row that must reach `succeeded` or `dead_letter` — never nothing.

### 2.5 Unverified knowledge

Agents answer from an undifferentiated soup of training data, chat fragments, and stale wikis. A customer asks whether the company ships to a new country; the agent answers "yes" from a year-old draft policy that was never ratified, and the company now owes a fulfillment it cannot honor. Nothing in the answer distinguishes ratified fact from plausible invention. Greymatter's governed memory answers only from approved documents, cites the exact chunk (`DOC-0001#v1#c3`), and refuses anything it cannot support (FR-040..FR-046) — the refusal is the guarantee that no answer is improvised.

### 2.6 Uncontrolled AI expenditure

Token and API spend scales with agent activity and can spike silently. A retry loop with a malformed prompt burns a model's worth of budget every minute for six hours before anyone notices; the monthly invoice arrives as the first and only signal. Greymatter records every Cost entry as integer micros with provider and model attribution (FR-053), enforces a daily spend ceiling (default `$50.00`, stored as `50_000_000` micros) with a warning band and a hard stop (FR-054), and lets Gates check `budget_within_ceiling` before a release proceeds (FR-020).

### 2.7 Human attention depletion

Every approval, override, review, and exception lands on the same small set of humans, with no accounting of the load. The founder spends the evening approving thirty items, approves the last five rubber-stamp style, and one of them authorizes a deletion that should have been questioned. Greymatter budgets attention in review units per day (default 100, warning at 80), charges a fixed cost per governance activity (for example, `sentence_approval` costs 5 units), and blocks governance work once the ceiling is exhausted (FR-050..FR-052) — fatigue becomes visible in the ledger before it becomes an incident.

### 2.8 Operational knowledge loss

When the one person who knows how the operation works leaves, the knowledge leaves with them. A founder is hospitalized for three weeks; nobody knows how refunds were authorized, which shutters exist, or whether the audit trail is trustworthy, and the company either halts or improvises dangerously. Greymatter's continuity module turns "the founder knows" into published Runbooks with checklists, recorded Rehearsals, and a Handover that is ready only when seven evidence-based criteria are satisfied — including an empty dead letter and a verified audit chain (FR-060..FR-064).

---

## 3 — Target Users and Personas

Greymatter serves a small set of well-defined people. The console's four roles — `owner`, `operator`, `reviewer`, `auditor` — map onto the personas below; where several personas share a role, they share permissions and differ only in emphasis. All personas interact with the same console; none of them receives special API access outside the role model.

### 3.1 The solo founder (role: owner)

The solo founder runs a company through agents because there is no one else. Goals: delegate real work (fulfillment, customer answers, refunds) while keeping legal and financial authority personal; know at any moment what the agents are permitted to do; and be able to hand the whole operation to someone else in an emergency. Responsibilities: drafting and approving Sentences, defining Gates, setting capacity budgets and spend ceilings in Settings, authorizing reserved actions (`send`, `delete`, `pay`) by typing the confirmation phrase, and maintaining Runbooks. Challenges: attention scarcity (the founder is also the reviewer most days), context switching, and the temptation to skip formality when volume is low. Expected interactions: the Overview page as the morning dashboard; the Sentences pages (`/sentences`, `/sentences/[id]`) to draft and approve; the Handover page (`/handover`) to keep readiness criteria green; the Reserved page (`/reserved`) when an agent requests a dangerous action. The owner is the only role that may start and complete a Handover (FR-062, FR-064).

### 3.2 The AI operations manager (role: operator)

This persona runs the day-to-day agent operation for a company that has real customers. Goals: keep the ticket queue flowing, keep breakers and shutters correctly positioned, and keep answers supported with citations. Responsibilities: creating Tickets, driving the worker loop (`POST /api/queue/tick`), recovering dead letters with a fix rather than a retry, engaging a per-type shutter when a downstream provider misbehaves, and registering Documents for review. Challenges: incident pressure (a breaker is open and the queue is backing up), and the boundary between operating and governing — the operator may not approve their own Sentences. Expected interactions: the Queue page (`/queue`) for tickets, breakers, and shutters; the dead letter section and `POST /api/dead-letters/[id]/recover` for recovery; the Memory pages (`/memory`, `/memory/[id]`) to register documents; the Capacity page (`/capacity`) to see today's remaining review units.

### 3.3 The technical operator

A variant of the operator persona with engineering duties: wiring the integration points. Goals: connect the console's Ticket executor and reserved-action effects to real providers (email, payment, storage) without weakening governance. Responsibilities: running Gates before releases, submitting evidence to `POST /api/gates/[id]/run`, implementing the integration-point executors the canon explicitly labels (never shipped provider integrations), and maintaining the deployment. Challenges: resisting the shortcut of executing a reserved action programmatically — the console will refuse; only a human may authorize, and execution requires prior authorization that has not expired (FR-080..FR-082). Expected interactions: the Gates page (`/gates`) to define and run Gates; `GET /api/audit/verify` after operational changes; `GET /api/exports/bundle.zip` to produce the evidence bundle for a release.

### 3.4 The governance reviewer (role: reviewer)

The reviewer is the human quality bar. Goals: approve only what they would defend in a postmortem, and spend their limited attention where it matters. Responsibilities: deciding pending Sentences (`approved`/`rejected` with a recorded rationale), approving Documents under review, and keeping their daily review-unit consumption inside the budget. Challenges: approval fatigue late in the day; pressure from operators to "just approve it". Expected interactions: the Sentences detail page showing statement, scope, permitted tools, version history, and the content hash; the Memory document page showing version content before approving; the Capacity page showing remaining units. The console enforces the reviewer's authority technically: approval requires a member with the `reviewer` role and binds the decision to a specific version and hash (FR-012, FR-013), and an `auditor` cannot perform it at all.

### 3.5 The governance auditor (role: auditor)

The auditor verifies rather than operates. Goals: confirm that governance actually happened — that every mutation is attributable, the hash chain verifies, and exports are complete. Responsibilities: reading the Audit page (`/audit`), running chain verification, and pulling exports (`GET /api/exports/audit`, `GET /api/exports/bundle.zip`). Challenges: independence — the auditor must not be able to mutate anything, and the console enforces read-only behavior for the role (verified by the sentence suite's "auditor role can read but cannot mutate" test). Expected interactions: `GET /api/audit/events` with filters, `GET /api/audit/verify`, and the export endpoints. The auditor sees the same tamper-evidence guarantees as everyone else, with no ability to repair a broken chain — repair is an operator decision, and the auditor documents it.

### 3.6 The future multi-tenant company administrator

Planned (not implemented in v1): a platform administrator who provisions tenants, manages member rosters across companies, and owns platform-level billing. In v1, tenancy exists in the data model — every table carries `tenant_id`, and chains, tickets, documents, and settings are tenant-isolated (verified by the tenant isolation tests) — but there is no self-serve tenant provisioning or cross-tenant administration UI. The administrator persona is the primary stakeholder for the roadmap stage described in Chapter 11; their goals (isolated tenants, per-tenant budgets, delegated role management) are already shaped by v1's row-level isolation, which is why multi-tenant evolution is an extension and not a rewrite.

---

## 4 — Product Goals and Non-Goals

### 4.1 Measurable goals

Greymatter's goals are stated as properties the system enforces, each tied to the canon's governance invariants and verifiable by the test suites in `tests/`. They are not aspirations: each one is implemented in v1.

**G-1 — Every standing instruction is attributable and versioned.** Each Sentence carries a reference (`SEN-0001`), a per-version content hash computed over canonical JSON (BR-SEN-001..004), an owner, and an approval decision that binds the exact version and hash. Verified by `tests/integration-sentences.test.ts` (hash determinism independent of tool order; approval binds version + hash).

**G-2 — Every release gate has reproducible evidence.** A Gate run stores its checks, observed evidence, and aggregated verdict (BR-GAT-001..003); evaluation is a pure function, so the same evidence reproduces the same verdict; only warn verdicts are overridable, with a recorded rationale, and every override is audited. Verified by `tests/gate-engine.test.ts` (determinism, fail-beats-warn, fail-closed for unknown checks).

**G-3 — Every customer commitment has a durable ticket.** Commitments live as Tickets with sequential references, attempt ledgers, deterministic exponential backoff, dead-lettering after `max_retries` (default 3), per-type breakers (threshold 5, cooldown 5 minutes) and manual shutters, and recovery that requeues with fresh attempts (BR-QUE-001..005). Verified by `tests/integration-queue.test.ts`.

**G-4 — Every approved knowledge answer has traceable citations.** Only approved documents are evidence (BR-MEM-001); chunks carry citation identifiers in the `DOC-0001#v1#c3` format (BR-MEM-002); a supported answer requires the best chunk to clear the support threshold (0.34) and cover at least half the question's content tokens (BR-MEM-003); otherwise the answer is refused as `refused_unsupported` (BR-MEM-004). Verified by `tests/memory-engine.test.ts` and `tests/integration-memory.test.ts`.

**G-5 — Every cost entry is attributable and exact.** Cost entries are integer micros with provider, model, operation, and optional ticket attribution (BR-CAP-004); non-integer micros are rejected; spend is bounded by a daily ceiling with a warning band (BR-CAP-003). Verified by `tests/integration-audit-capacity.test.ts` ("rejects non-integer micros (never floats)").

**G-6 — Every governance mutation is audited and tamper-evident.** Sentences, Gates, tickets, documents, capacity, settings, reserved actions, and handovers append audit events to a per-tenant append-only hash chain with `genesis`, `seq`, `prev_hash`, and `entry_hash` (BR-AUD-001..002); verification recomputes every entry hash and detects tampering and broken linkage. Verified by `tests/audit-chain.test.ts` and `tests/integration-audit-capacity.test.ts`.

**G-7 — Attention and money are budgeted.** Review units are charged per governance activity against a daily budget (default 100, warn at 80) and block work when exhausted (BR-CAP-001..002); settings changes, unit costs, and ceilings are themselves audited. Verified by `tests/capacity-engine.test.ts` and the capacity integration suite.

**G-8 — Continuity is computed, not asserted.** Handover readiness is derived from seven verifiable criteria (BR-HND-001), and completion is blocked until all seven are satisfied, by an owner. Verified by `tests/handover-readiness.test.ts` and `tests/integration-handover.test.ts`.

### 4.2 Explicit non-goals

The canon's non-goals are commitments to restraint; each exists because the opposite would weaken a guarantee.

**NG-1 — No autonomous execution of reserved actions.** `send`, `delete`, and `pay` are human-reserved (BR-RES-001..004): agents may request, only a human may authorize with the exact typed confirmation phrase, and only then may execution proceed. The console will never auto-approve, batch-approve, or schedule-approve a reserved action.

**NG-2 — No shipped provider integrations.** The Ticket executor and the reserved-action effect are integration points: the console defines where an operator's code connects and records the attempt, but v1 ships no email sender, no payment processor, and no storage provider. This keeps the governance honest — the console never pretends to have done something it cannot observe.

**NG-3 — No embedding or vector similarity in memory matching.** Matching is deliberately lexical and transparent (token overlap with coverage and specificity weighting): every accept or refuse decision must be explainable by looking at the words involved. Semantic search is a planned capability, not a v1 behavior.

**NG-4 — No improvisational answer generation.** The memory engine composes supported answers from cited chunk text and refuses otherwise; it does not paraphrase beyond joining chunk content, and it never generates an answer from model knowledge.

**NG-5 — No tamper-proof audit storage.** The chain is tamper-evident, not tamper-proof: someone with database write access can corrupt it, and verification will detect that. Preventing privileged corruption is a deployment concern, not a console claim.

**NG-6 — No multi-tenant administration in v1.** Row-level tenant isolation is implemented everywhere; tenant provisioning, cross-tenant administration, and platform billing are not.

**NG-7 — No agent runtime.** Greymatter does not host, schedule, or execute agents. It registers them (the `agents` inventory table), governs their authority through Sentences, and processes their requests; the agents themselves run wherever the operator runs them.

**NG-8 — No silent retries past policy.** The queue never retries a ticket beyond `max_retries`, never hides a failure in the dead letter without a recorded reason, and never lets an engaged shutter be bypassed by automation.

---

## 5 — The Six Practices as Product Capabilities

The Six Practices are not philosophy; each one lands in named modules, service files, and enforced behaviors. This chapter maps practice to implementation so a reader can trace any principle to code.

**Own the Sentence** is implemented by the sentences module: the UI pages `src/app/(console)/sentences/page.tsx` and `src/app/(console)/sentences/[id]/page.tsx`, the service `src/services/sentences.ts`, the server actions `src/app/actions/sentences.ts`, and the API routes `GET/POST /api/sentences` plus `POST /api/sentences/[id]/transition`. Behaviors: draft creation with version 1 and a content hash; the transition verbs `submit`, `approve`, `reject`, `revoke`, `renew`, `revise`; approval that binds `approvedVersion` and `approvedHash` on the sentence row and writes an `approvals` record with the reviewer's identity and rationale; lazy expiry of approved sentences past `expiresAt`; and immutability after revocation.

**Conduct the Vibe** is implemented by the gates module: `src/core/gate-engine.ts` (the pure, deterministic evaluator), `src/services/gates.ts`, the routes `GET/POST /api/gates`, `POST /api/gates/[id]/run`, and `GET/POST /api/gate-runs/[id]/override`, and the page `src/app/(console)/gates/page.tsx`. Behaviors: six standard check types (`tests_pass`, `build_succeeds`, `audit_chain_intact`, `budget_within_ceiling`, `review_capacity_available`, `knowledge_current`); verdict aggregation where any fail yields fail, else any warn yields warn, else pass; skipped checks when evidence is absent; unknown check types fail closed; and warn-only override with a recorded rationale and `overrideMemberId`.

**Remember the Queue** is implemented by the queue module: `src/core/queue-policy.ts` (backoff, dead-letter rule, breaker transitions, shutter rule), `src/services/queue.ts`, the routes `GET/POST /api/tickets`, `POST /api/queue/tick`, `GET/POST /api/queue/breakers`, `GET/POST /api/queue/shutters`, `GET /api/dead-letters`, `POST /api/dead-letters/[id]/recover`, and the page `src/app/(console)/queue/page.tsx`. Behaviors: 1-based attempt ledgers in `ticket_attempts`; deterministic exponential backoff (60-second base, 30-minute cap); dead-lettering when retries are exhausted; per-type breakers that trip after 5 consecutive failures and probe once in `half_open` after a 5-minute cooldown; manual per-type shutters that block all claims for their type; and recovery that creates a fresh ticket and records `recoveredTicketId`.

**Cage the Memory** is implemented by the memory module: `src/core/memory-engine.ts` (chunking, tokenization, scoring, refusal), `src/services/memory.ts`, the routes `GET/POST /api/documents`, `POST /api/documents/[id]/transition` (verbs `add_version`, `approve`, `reject`, `archive`), `GET/POST /api/answers`, and the pages `src/app/(console)/memory/page.tsx` and `src/app/(console)/memory/[id]/page.tsx`. Behaviors: paragraph-based chunking around an 800-character target with no mid-sentence cuts; citation identifiers `DOC-0001#v1#c3` with per-chunk content hashes; a support decision requiring a best-chunk score of at least 0.34 and question coverage of at least 0.5; supported answers citing up to 5 chunks; and a fixed refusal text for unsupported questions.

**Release the Boy** is implemented by the capacity module: `src/core/capacity-engine.ts` (budget status, affordability, fixed-precision money, spend status, forecast), `src/services/capacity.ts`, the routes `GET /api/capacity` and `GET/POST /api/costs`, and the page `src/app/(console)/capacity/page.tsx`. Behaviors: daily review-unit budgets (default 100) with a warn threshold (default 80) recorded in `review_capacity`; consumption appended to `review_ledger` per activity type (for example, `sentence_approval` costs 5 units); governance work blocked when a charge would exceed the budget; and cost entries stored as integer micros with provider and model attribution, rejected if non-integer.

**Teach One Person** is implemented by the continuity module: `src/core/handover-readiness.ts` (the seven-criterion computation), `src/services/handover.ts`, the routes `GET/POST /api/runbooks`, `POST /api/runbooks/[id]/transition` (verbs `publish`, `update`, `rehearse`), `GET/POST /api/handovers`, `POST /api/handovers/[id]` (complete), and the page `src/app/(console)/handover/page.tsx`. Behaviors: runbook checklists parsed from `- [ ]` markdown items; rehearsals recording per-item results and a `pass`/`issues_found` outcome; readiness computed from published runbooks, a rehearsal within 30 days, rehearsal evidence, approved sentences, an empty dead letter, documented settings, and a verified audit chain; and completion blocked until all seven are satisfied.

Cross-cutting practices live in dedicated modules rather than being smeared across features: **audit** (`src/services/audit.ts`, `src/core/audit-chain.ts`, routes `/api/audit/events` and `/api/audit/verify`, page `/audit`), **reserved actions** (`src/core/reserved-actions.ts`, `src/services/reserved.ts`, routes `/api/reserved-actions` and `/api/reserved-actions/[id]/transition`, page `/reserved`), **exports** (`src/services/exports.ts`, routes `/api/exports/audit` and `/api/exports/bundle.zip`), **idempotency** (`src/core/idempotency.ts`, wired through `src/lib/api.ts`), and **canonical identity** (`src/core/canonical.ts`), which every hash-producing module imports.

---

## 6 — Functional Requirements

Requirements are grouped by module. Every requirement carries an identifier (FR-NNN), a description, a business rationale, a priority (Must / Should / Could), testable acceptance criteria matching implemented behavior, and dependencies on other requirements. "Must" requirements are implemented in v1 and covered by the test suites listed in the canon; "Should" requirements are implemented and important for daily use; "Could" requirements are implemented conveniences.

### 6.1 Overview module

**FR-001 — Tenant-scoped overview dashboard.** The console exposes `GET /api/overview` (rendered by `src/app/(console)/page.tsx`) that aggregates the tenant's current posture: sentence counts by status, recent gate runs, queue health including open dead letters, memory document counts, today's capacity consumption, and open reserved-action requests. *Rationale:* a founder's first screen each morning must answer "what needs me today" without visiting nine pages. *Priority:* Must. *Acceptance:* the response contains per-module summary sections; every value is derived from the requesting member's tenant only; unauthenticated or cross-tenant requests return the standard auth errors. *Dependencies:* FR-004.

**FR-002 — Health endpoint.** `GET /api/health` reports liveness and database connectivity without requiring governance context. *Rationale:* deployment and monitoring tooling needs a cheap probe that never fails due to authorization. *Priority:* Must. *Acceptance:* the endpoint returns a success response when the database driver (Neon Postgres or embedded PGlite) responds, and an error state otherwise; it performs no writes. *Dependencies:* none.

**FR-003 — Consolidated console shell.** The console presents a single navigation shell (`src/app/(console)/layout.tsx`, `src/components/console.tsx`) linking Overview, Sentences, Gates, Queue, Memory, Capacity, Handover, Reserved, Audit, and Settings. *Rationale:* governance requires one place, not ten tools; nav is the table of contents of the company's control plane. *Priority:* Must. *Acceptance:* every module has a reachable page; pages render with the shared UI primitives in `src/components/ui/`; each page is tenant-scoped through the shared data layer. *Dependencies:* FR-004.

**FR-004 — Role-based access control.** Every console page and API route resolves the acting member through `src/lib/auth.ts` and `src/middleware.ts` (Clerk when configured, deterministic dev identity via `x-dev-member-id` otherwise) and enforces the four roles `owner`, `operator`, `reviewer`, `auditor`. *Rationale:* the entire product premise — humans govern, agents request — collapses if roles are advisory. *Priority:* Must. *Acceptance:* an `auditor` can read but cannot mutate (verified by the sentence integration suite); approval requires a `reviewer` or `owner`; handover start/complete is owner-only; unauthenticated requests are rejected before handlers run. *Dependencies:* none.

**FR-005 — Agent inventory.** The console maintains an `agents` registry per tenant (name, description, provider, model, linked sentence identifiers, active flag). *Rationale:* you cannot govern agents you cannot enumerate; the inventory is the join point between "our agents" and "their sentences". *Priority:* Should. *Acceptance:* agents are tenant-scoped with an index on `tenant_id`; `sentenceIds` reference sentence records by identifier; inactive agents remain listed for audit purposes. *Dependencies:* FR-004.

### 6.2 Sentences module (Own the Sentence)

**FR-010 — Create a Sentence draft.** A member creates a Sentence with a title, statement, scope (`domains` and `environment`), and permitted tools; the system assigns the next sequential tenant reference (`SEN-0001`) and creates version 1 with a content hash. *Rationale:* authority must be born as a record, not as chat text. *Priority:* Must. *Acceptance:* a new draft has `currentVersion = 1` and a non-empty `contentHash` over the canonical JSON of its content; references are unique per tenant; the creation is audited. *Dependencies:* FR-004, FR-070.

**FR-011 — Canonical content identity (BR-SEN-001).** A Sentence version's hash is SHA-256 over canonical JSON of its content, with keys sorted at every depth, no insignificant whitespace, and rejection of non-JSON values. *Rationale:* identical meaning must produce identical bytes on every machine, or approvals bind to nothing. *Priority:* Must. *Acceptance:* the hash is deterministic and independent of tool order (verified by "hash is deterministic over content, independent of tool order (BR-SEN-001)" in `tests/integration-sentences.test.ts`); `tests/canonical.test.ts` covers key-order independence, `-0` normalization, and loud rejection of functions, symbols, and bigints. *Dependencies:* none.

**FR-012 — Approval workflow with role enforcement (BR-SEN-003).** A draft is submitted (`pending_approval`); a member with the `reviewer` role approves or rejects it with a recorded rationale; rejection stores the reason. *Rationale:* separation between author and approver is the minimum viable check on agent authority. *Priority:* Must. *Acceptance:* submitting a non-draft fails; deciding a non-pending sentence fails; approval requires the reviewer role; every decision appends an audit event in order (verified by `tests/integration-sentences.test.ts`). *Dependencies:* FR-010, FR-004, FR-070.

**FR-013 — Approval binds version and hash (BR-SEN-005).** Approval records the reviewer identity, the exact `sentenceVersionId`, and sets `approvedVersion` and `approvedHash` on the sentence; an `approvals` row stores the decision with `decidedAt`. *Rationale:* "approved" is meaningless unless it names the exact bytes approved. *Priority:* Must. *Acceptance:* after approval, `approvedVersion` equals the submitted version and `approvedHash` equals that version's `contentHash`; the approval record is immutable and tenant-scoped. *Dependencies:* FR-012, FR-011.

**FR-014 — Revision creates a new version (BR-SEN-004).** Revising an approved sentence creates the next version with a new content hash and resets the sentence to `draft`, clearing prior approval binding. *Rationale:* an agent's current authority must never silently mix old and new text. *Priority:* Must. *Acceptance:* revising an approved sentence produces v2 (next integer, unique per sentence) and status `draft`; the sentence is no longer approved until re-approved; previous versions remain readable for audit. *Dependencies:* FR-013.

**FR-015 — Revocation is final.** A revoked sentence is immutable: further transitions fail, and re-revoking fails. *Rationale:* "stop this authority now" must be a terminal state, not one more opinion in a workflow. *Priority:* Must. *Acceptance:* `revoke` sets `revokedAt`; any subsequent transition attempt fails (verified by "revoked sentences are immutable; re-vocation fails"). *Dependencies:* FR-012.

**FR-016 — Expiry and renewal (BR-SEN-006).** Approved sentences may carry `expiresAt`; expired sentences are lazily marked `expired` when read; renewal extends expiry for approved sentences only. *Rationale:* authority must die by default; renewal forces a human to re-affirm. *Priority:* Must. *Acceptance:* an approved sentence past `expiresAt` reports `expired` without a manual job; renewal on a non-approved sentence fails (verified by "renewal extends expiry only for approved sentences (BR-SEN-006)" and "lazily expires approved sentences past expiry (BR-SEN-005)"). *Dependencies:* FR-013.

**FR-017 — Scope and permitted tools.** Each version records a scope (domains and environment) and a list of permitted tool identifiers, both part of the hashed content. *Rationale:* the failure mode of §2.1 — unbounded authority — is closed by making scope part of what is approved. *Priority:* Must. *Acceptance:* changing scope or tools changes the content hash and therefore requires a new version and re-approval. *Dependencies:* FR-011.

**FR-018 — Sentence detail view.** The sentence detail page shows the statement, scope, permitted tools, status, version history with hashes and change notes, approval records, and lifecycle actions appropriate to the member's role. *Rationale:* reviewers decide with their eyes, so the record must be legible in one place. *Priority:* Should. *Acceptance:* every stored version and approval for the sentence is visible; actions map exactly to the transition verbs; cross-tenant access renders nothing (tenant isolation verified by test). *Dependencies:* FR-003, FR-010..FR-016.

### 6.3 Gates module (Conduct the Vibe)

**FR-020 — Gate definition with six standard checks.** A member defines a Gate (`GAT-0001`) with a name, description, and a list of check definitions chosen from the six standard types, each optionally carrying warn/fail thresholds. *Rationale:* a release bar must be written down before it is applied. *Priority:* Must. *Acceptance:* `gate_check_type` accepts exactly `tests_pass`, `build_succeeds`, `audit_chain_intact`, `budget_within_ceiling`, `review_capacity_available`, `knowledge_current`; definitions are stored as JSONB and are tenant-scoped. *Dependencies:* FR-004.

**FR-021 — Deterministic evaluation (BR-GAT-001).** `evaluateGate` in `src/core/gate-engine.ts` is a pure function of check definitions and typed evidence: no I/O, no clock, no randomness. *Rationale:* reproducibility is what makes a release decision auditable and challengeable. *Priority:* Must. *Acceptance:* the same evidence and thresholds always yield the same verdict, checks, and summary (verified by "evaluation is deterministic (same input, same output)" in `tests/gate-engine.test.ts`). *Dependencies:* FR-020.

**FR-022 — Verdict aggregation fail > warn > pass.** Any check with status `fail` yields verdict `fail`; otherwise any `warn` yields `warn`; otherwise `pass` (checks marked `skipped` do not force a warn). *Rationale:* the worst observed reality must win, never the average. *Priority:* Must. *Acceptance:* "fail beats warn regardless of order" and "aggregates to warn when only warnings exist" pass in `tests/gate-engine.test.ts`; the run's `verdict` column stores the aggregated value. *Dependencies:* FR-021.

**FR-023 — Missing evidence skips; unknown checks fail closed.** A check whose evidence category is absent is recorded as `skipped` with a message; a check type the engine cannot evaluate is recorded as `fail`. *Rationale:* silence must neither pass nor silently vanish; the engine must never bless what it cannot judge. *Priority:* Must. *Acceptance:* missing evidence yields skipped checks (and a pass verdict if nothing else is wrong); the unknown-type case returns `fail` with "Unknown check type — engine cannot evaluate it." *Dependencies:* FR-021.

**FR-024 — Warn-only override with rationale (BR-GAT-002).** A warn verdict may be overridden by an authorized human with a recorded rationale; a fail verdict can never be overridden. *Rationale:* judgment belongs to humans, but only where the evidence permits it; a fail is a fact, not a mood. *Priority:* Must. *Acceptance:* `POST /api/gate-runs/[id]/override` sets `overrideMemberId`, `overrideRationale`, `overriddenAt` and status `overridden` for warn runs; override of a failed run is refused; the override is audited. *Dependencies:* FR-022, FR-004, FR-070.

**FR-025 — Gate run records full evidence.** Running a gate (`POST /api/gates/[id]/run`) creates a run (`RUN-0001`) with trigger, status (`in_progress` → `passed`/`warned`/`failed`/`overridden`), per-check rows in `gate_checks` carrying `observed` JSON and messages, and a human-readable summary. *Rationale:* the run, not the gate, is the artifact a postmortem reads. *Priority:* Must. *Acceptance:* every check definition produces one `gate_checks` row with `checkType`, `status`, `observed`, `message`; the summary states counts ("All N checks passed.", "N warning(s), no failures.", "N failure(s). Release blocked."). *Dependencies:* FR-021, FR-022, FR-023.

**FR-026 — Budget and capacity checks read live evidence.** The `budget_within_ceiling` check compares spend in micros against the ceiling (fail past it, warn inside the 0.8 warning band); `review_capacity_available` compares spent units against the daily budget (fail when over, warn at the warn threshold); `knowledge_current` fails when stale plus expired approved documents exceed `maxStaleAllowed` and warns when any exist. *Rationale:* a gate must see the same truth the budget and memory modules see. *Priority:* Must. *Acceptance:* band behavior verified by "budget_within_ceiling warns inside the warning band", "budget_within_ceiling fails past the ceiling", and "knowledge_current warns on stale docs, fails past maxStaleAllowed" in `tests/gate-engine.test.ts`. *Dependencies:* FR-052, FR-054, FR-041.

**FR-027 — Gates page.** The Gates page lists gates with their check definitions and recent runs, and supports defining and running gates per role. *Rationale:* operators must be able to run the bar without reading API docs. *Priority:* Should. *Acceptance:* a run's verdict, checks, and summary render from stored data; override is offered only for warn runs. *Dependencies:* FR-003, FR-025, FR-024.

### 6.4 Queue module (Remember the Queue)

**FR-030 — Ticket creation with types and references.** A member or integration creates a Ticket (`TIK-0001`) with a type (`customer_request`, `fulfillment`, `refund`, `escalation`, `content_delivery`, `custom`), title, description, priority (1 is highest, default 5), and a JSON payload. *Rationale:* a commitment that is not a row will be lost; the reference is what a human can quote back to a customer. *Priority:* Must. *Acceptance:* references are sequential and unique per tenant; new tickets start `pending` with `retryCount = 0` and `nextAttemptAt` set; creation is audited. *Dependencies:* FR-004, FR-070.

**FR-031 — Ticket-level idempotency.** Ticket creation accepts an idempotency key; the same key with the same payload returns the existing ticket. *Rationale:* agent networks retry; without idempotency the queue manufactures duplicate commitments. *Priority:* Must. *Acceptance:* a partial unique index on (`tenant_id`, `idempotency_key`) where the key is not null enforces one ticket per key; duplicate creation returns the original (verified by "BR-IDM-001: same idempotency key replays the same ticket"). *Dependencies:* FR-030.

**FR-032 — Atomic claim and worker tick.** `POST /api/queue/tick` is the worker entry point: it claims due tickets atomically, executes the ticket executor (the operator's integration point), and records outcomes. *Rationale:* two workers must never both claim one ticket, and work must happen in one defined place. *Priority:* Must. *Acceptance:* claims update status, `claimedBy`, and `claimedAt` atomically with no double claim (verified by "claims atomically with statuses updated"); the worker loop drives a healthy ticket to `succeeded` with a recorded attempt. *Dependencies:* FR-030.

**FR-033 — 1-based attempt ledger.** Every execution attempt is appended to `ticket_attempts` with a 1-based `attemptNumber`, outcome (`succeeded`/`failed`), error message, and durations. *Rationale:* diagnosis requires the full history of what was tried and what it returned. *Priority:* Must. *Acceptance:* attempt numbers are unique per ticket and strictly sequential; the ledger is append-only. *Dependencies:* FR-032.

**FR-034 — Deterministic exponential backoff.** After a failed attempt N (below the retry limit), the next attempt is scheduled at a deterministic delay: base 60 seconds doubled per failure, capped at 30 minutes, with no jitter. *Rationale:* tests must be stable and operators must be able to predict retry timing. *Priority:* Must. *Acceptance:* `backoffDelayMs` returns 60s after failure 1, 120s after failure 2, 240s after failure 3, capped at 30 minutes; `nextAttemptAt` is set accordingly (verified in `tests/queue-policy.test.ts`). *Dependencies:* FR-033.

**FR-035 — Dead letter after max retries (BR-QUE-001).** When attempt number reaches 1 + `maxRetries` (default 3) and fails, the ticket is not retried again: it moves to `dead_letter`, and a `dead_letters` row records the reason and `failedAt`. *Rationale:* silent infinite retries hide broken promises; the dead letter makes them loud and countable. *Priority:* Must. *Acceptance:* "retries with backoff, then dead-letters after max retries (BR-QUE-001)" passes; the dead-letter row is unique per ticket; `lastError` carries the final failure message. *Dependencies:* FR-033, FR-034.

**FR-036 — Per-type circuit breaker (BR-QUE-003).** Each ticket type has one breaker with state `closed`/`open`/`half_open`, threshold 5 consecutive failures, and a 5-minute cooldown; an open breaker blocks all claims of that type until the cooldown elapses, then allows exactly one `half_open` probe; a failed probe reopens immediately, and a success closes the breaker and resets the count. *Rationale:* when a downstream system is down, the queue must stop feeding it and say so. *Priority:* Must. *Acceptance:* "breaker opens after consecutive failures and blocks claims (BR-QUE-003)" passes; probe semantics match `breakerClaimDecision`; breaker rows are unique per (tenant, type). *Dependencies:* FR-033.

**FR-037 — Manual per-type shutter (BR-QUE-004).** An operator can engage a shutter for a ticket type with a recorded reason and disengage it later; an engaged shutter blocks all claims for that type regardless of breaker state. *Rationale:* some failures need a human's hand on the switch, not a heuristic. *Priority:* Must. *Acceptance:* "engaged shutter blocks claims for its type (BR-QUE-004)" passes; engagement records `engagedByMemberId`, `engagedAt`, and reason; disengagement records `disengagedAt`; both are audited. *Dependencies:* FR-032, FR-070.

**FR-038 — Dead-letter recovery (BR-QUE-005).** A human recovers a dead letter via `POST /api/dead-letters/[id]/recover`; the system requeues the work as a fresh ticket with fresh attempts and links it via `recoveredTicketId`, marking the dead letter resolved with `resolvedByMemberId` and `recoveredAt`. *Rationale:* recovery must be a decision with a paper trail, never a silent retry of the same poisoned row. *Priority:* Must. *Acceptance:* "dead-letter recovery requeues with fresh attempts (BR-QUE-005)" passes; the recovered ticket starts at attempt 1; the original dead-letter row keeps its history. *Dependencies:* FR-035.

**FR-039 — Queue page.** The Queue page lists tickets by status with attempt counts, shows breaker states and shutters per type, and presents the dead-letter section with recovery actions. *Rationale:* operators manage the queue visually; the API exists for workers and integrations. *Priority:* Should. *Acceptance:* states render with the exact enum values (`pending`, `in_progress`, `succeeded`, `failed`, `dead_letter`, `cancelled`; `closed`/`open`/`half_open`); queue mutations performed through the UI are audited. *Dependencies:* FR-003, FR-030..FR-038.

### 6.5 Memory module (Cage the Memory)

**FR-040 — Document registration and versioning.** A member registers a Document (`DOC-0001`, sources `manual`/`file`/`url`/`provider`); adding content creates a version with a content hash, a chunk count, and chunk rows. *Rationale:* knowledge must be versioned like code, or citations rot. *Priority:* Must. *Acceptance:* versions are unique per document; content changes create new versions with new hashes (verified by "content changes create new versions with new hashes"); registration starts at status `registered` with `currentVersion = 0`. *Dependencies:* FR-004, FR-070.

**FR-041 — Approval lifecycle over content.** A document moves `registered` → `under_review` → `approved`/`rejected` (verb `add_version`, then `approve`/`reject`), with `archive` available later; approval records the approver and time; a document cannot be approved before it has content. *Rationale:* only a human may promote text to evidence. *Priority:* Must. *Acceptance:* "a document cannot be approved before it has content" passes; `approvedByMemberId` and `approvedAt` are set on approval; every transition is audited. *Dependencies:* FR-040.

**FR-042 — Chunking and citation identifiers (BR-MEM-002).** Content is split on paragraph breaks and packed to a target of about 800 characters, never cutting mid-sentence; each chunk carries a citation identifier `DOC-0001#vN#cM` (1-based chunk index) and a content hash over canonical JSON of reference, version, index, and content. *Rationale:* the citation is the unit of accountability for every answer. *Priority:* Must. *Acceptance:* citation ids match the format exactly and are unique per tenant (verified by "BR-MEM-002: buildChunks stamps citation ids DOC-XXXX#vN#cM"); oversized paragraphs stay intact. *Dependencies:* FR-040, FR-011.

**FR-043 — Only approved documents are evidence (BR-MEM-001).** Answering considers chunks of approved documents only; unapproved or archived documents provide no evidence. *Rationale:* the cage only holds if unapproved text cannot leak into answers. *Priority:* Must. *Acceptance:* "unapproved documents provide no evidence" and "archiving removes evidence immediately" pass in `tests/integration-memory.test.ts`. *Dependencies:* FR-041.

**FR-044 — Transparent lexical scoring.** Chunk scoring blends question-token coverage (weight 0.7) and chunk-token specificity (weight 0.3) over lowercase tokens without stopwords; thresholds are fixed constants: support 0.34, coverage 0.5. *Rationale:* every accept or refuse must be explainable by looking at the words — embeddings would hide the reasoning. *Priority:* Must. *Acceptance:* "BR-MEM-003: supports when evidence covers the question" and "scores chunk overlap" pass; the scored chunk carries its `matchedTokens`. *Dependencies:* FR-042.

**FR-045 — Supported answers cite chunks (BR-MEM-003).** When the best chunk clears both thresholds, the answer is `supported`; its text is the cited chunk content joined with a `Sources:` line listing citation identifiers, and the stored `citations` array carries up to 5 qualifying citation ids. *Rationale:* a supported answer must show its work, verbatim. *Priority:* Must. *Acceptance:* "supported answer cites approved chunks (BR-MEM-003)" passes; every stored citation id resolves to an approved chunk of the cited version. *Dependencies:* FR-044, FR-043.

**FR-046 — Refuse unsupported questions (BR-MEM-004).** When no approved chunk reaches the thresholds, the engine returns `refused_unsupported` with the fixed refusal text ("I cannot answer this from approved knowledge. No approved document provides sufficient evidence for this question, and I will not improvise. Add or approve a document covering it, then ask again.") and an empty citations array; the same applies when no approved knowledge exists at all. *Rationale:* the refusal is the product's core epistemic guarantee. *Priority:* Must. *Acceptance:* "unsupported question is refused, never improvised (BR-MEM-004)" and "refuses when there is no approved knowledge at all" pass; refusals are stored as answers for audit. *Dependencies:* FR-044.

**FR-047 — Memory decisions are audited and isolated.** Registration, versioning, approval, rejection, archiving, and answer production append audit events; all documents, chunks, and answers are tenant-scoped. *Rationale:* knowledge governance is governance; silence here would hollow out the audit chain. *Priority:* Must. *Acceptance:* "memory decisions are audited" and "tenant isolation on documents" pass in `tests/integration-memory.test.ts`. *Dependencies:* FR-040..FR-046, FR-070.

### 6.6 Capacity module (Release the Boy)

**FR-050 — Daily review-unit budget and ledger.** Each tenant has a daily review-unit budget (default 100) with a warn threshold (default 80) in `review_capacity`, and every charged activity appends a row to `review_ledger` with day, activity type, units, and reference. *Rationale:* attention is the binding constraint of an AI-operated company and must be counted like money. *Priority:* Must. *Acceptance:* charging accumulates in the daily ledger per (tenant, day); rows carry `activityType` (for example `sentence_approval`), `referenceType`, and `referenceId` for attribution. *Dependencies:* FR-004.

**FR-051 — Hard ceiling blocks governance work (BR-CAP-002).** A governance action whose unit cost would exceed the remaining daily budget is blocked, and the blocking is reported with the remaining units. *Rationale:* budgets that cannot say no are decoration. *Priority:* Must. *Acceptance:* `canAffordUnits` refuses when `spentUnits + requestedUnits > budgetUnits` with a reason stating the remainder; "budget enforcement blocks governance work past the ceiling (BR-CAP-002)" passes; unit costs are non-negative and configured in settings (`sentence_approval` costs 5 units). *Dependencies:* FR-050, FR-090.

**FR-052 — Warning band for attention.** Consumption at or beyond the warn threshold reports status `warn` ("entering the warning band"); below it `ok`; above the budget `exceeded` with the message that governance work must pause. *Rationale:* the point of the budget is to change behavior before the ceiling, not after. *Priority:* Must. *Acceptance:* `capacityStatus` returns `ok`/`warn`/`exceeded` with used ratio rounded to three decimals (verified by "capacityStatus: ok, warn, exceeded"). *Dependencies:* FR-050.

**FR-053 — Cost entries in fixed-precision micros (BR-CAP-004).** Each Cost entry stores `costMicros` as an integer (bigint column, never a float) with `provider`, `model`, `operation`, input/output units, currency, optional `ticketId` attribution, and note. *Rationale:* money in floats is money that lies; attribution per provider and ticket is what makes spend governable. *Priority:* Must. *Acceptance:* non-integer micros are rejected ("rejects non-integer micros (never floats)"); display uses `$1.25` formatting via `formatMicros`; entries are indexed by tenant and time. *Dependencies:* FR-004.

**FR-054 — Daily spend ceiling with warning band (BR-CAP-003).** The tenant's spend ceiling defaults to `$50.00` per day (stored as `50_000_000` micros); spend status is `ok` below the band, `warn` at or beyond 80% of the ceiling, and `exceeded` past it. *Rationale:* the invoice must never be the first signal of runaway agent spend. *Priority:* Must. *Acceptance:* `spendStatus` band behavior is verified in `tests/capacity-engine.test.ts`; the ceiling is configurable in settings and enforced by the `budget_within_ceiling` gate check. *Dependencies:* FR-053, FR-090, FR-020.

**FR-055 — Linear spend forecast.** The capacity engine projects period-end spend from spend to date and elapsed days (linear burn). *Rationale:* a founder planning the month needs the trajectory, not just today's number. *Priority:* Could. *Acceptance:* `forecastSpend` returns daily burn and projected micros; zero elapsed days yields zero projection rather than division by zero. *Dependencies:* FR-053.

**FR-056 — Capacity page.** The Capacity page shows today's budget, spent units, remaining units, status, the review ledger, and recent cost entries with totals. *Rationale:* attention and money belong on one screen because they are the two budgets of the same company. *Priority:* Should. *Acceptance:* the page renders from `GET /api/capacity` and `GET /api/costs` data only for the member's tenant; the warn and exceeded states are visually distinct. *Dependencies:* FR-003, FR-050..FR-054.

### 6.7 Handover module (Teach One Person)

**FR-060 — Runbooks with markdown checklists.** A member creates a Runbook (`RB-0001`) with markdown content; the system extracts `- [ ]` checklist items for rehearsal tracking. *Rationale:* continuity lives in procedures that can actually be followed, not in prose nobody reads. *Priority:* Must. *Acceptance:* checklist extraction from markdown is verified by "extracts checklist items from markdown" in `tests/integration-handover.test.ts`; references are unique per tenant; status starts `draft`. *Dependencies:* FR-004.

**FR-061 — Publish and rehearse lifecycle.** A runbook transitions `draft` → `published` → `retired` (verb `publish`/`update`/`rehearse`); a rehearsal records per-item checklist results, a `pass`/`issues_found` outcome, performer, evidence, and notes, and updates the runbook's `lastRehearsedAt`. *Rationale:* an unrehearsed runbook is a hope, not a capability. *Priority:* Must. *Acceptance:* "draft → publish → rehearse flow updates readiness evidence" passes; rehearsal results store `{item, done, note?}` entries; only published runbooks count toward readiness. *Dependencies:* FR-060.

**FR-062 — Handover creation (owner-only).** An owner starts a Handover (`HND-0001`) naming a recipient and contact; status starts `preparing`. *Rationale:* succession must be initiated deliberately by the authority holder, not by anyone else. *Priority:* Must. *Acceptance:* "only owners may start/complete handovers" passes; references are unique per tenant; creation is audited. *Dependencies:* FR-004, FR-070.

**FR-063 — Readiness computed from seven criteria (BR-HND-001).** Readiness is computed from verifiable facts: (1) at least one published runbook, (2) a published runbook rehearsed within 30 days, (3) rehearsal evidence recorded in the last 30 days, (4) at least one approved sentence, (5) zero open dead-letter tickets, (6) settings documented for the handover pack, and (7) the audit chain verifying intact. Each criterion reports satisfied status and a detail message naming what is missing. *Rationale:* a successor must inherit provable continuity; every criterion is a fact the system can check. *Priority:* Must. *Acceptance:* "is ready when all seven criteria are satisfied" passes; each unmet criterion lists exactly what to fix ("reports unmet count so the founder knows what to fix"); readiness is stored on the handover row. *Dependencies:* FR-061, FR-016, FR-035, FR-072, FR-093.

**FR-064 — Completion blocked until all criteria hold.** A handover may be completed only when readiness is fully satisfied, and only by an owner; completion records `completedAt` and `completedByMemberId`. *Rationale:* "ready" must be a gate, not a checkbox the founder ticks under pressure. *Priority:* Must. *Acceptance:* "handover completion is blocked until ALL criteria are satisfied" passes; the completion attempt otherwise fails with the unmet criteria reported. *Dependencies:* FR-063, FR-062.

**FR-065 — Handover page.** The Handover page lists runbooks with rehearsal recency, shows the handover's seven criteria with satisfied/unmet details, and exposes the owner-only completion action. *Rationale:* the founder preparing a handover needs one screen that says "here is what is still red". *Priority:* Should. *Acceptance:* criteria render with their `detail` messages; the completion control is present only for owners with satisfied readiness. *Dependencies:* FR-003, FR-063, FR-064.

### 6.8 Audit module (cross-cutting)

**FR-070 — Audit event on every governance mutation.** Sentence transitions, gate runs and overrides, ticket lifecycle and queue control changes, document lifecycle, capacity charges, settings updates, reserved-action transitions, and handover actions each append an audit event recording `eventType`, `actorType` (`human`/`agent`/`system`), `actorId`, resource type and id, action, summary, and payload. *Rationale:* the audit chain is the product's spine; governance that is not recorded did not happen. *Priority:* Must. *Acceptance:* module suites assert audit appends per transition ("every transition appended an audit event in order", "queue mutations are audited", "memory decisions are audited", "settings updates are audited", "reserved transitions are audited with human actors"). *Dependencies:* FR-071.

**FR-071 — Per-tenant append-only hash chain (BR-AUD-001).** Each tenant's events form a chain: the first event's `prevHash` is the 64-hex-zero `GENESIS` constant; every event's `entryHash` is SHA-256 over canonical JSON of `seq`, `tenantId`, `eventType`, `actorType`, `actorId`, `resourceType`, `resourceId`, `action`, `payload`, `prevHash`, and `createdAt`. *Rationale:* tamper-evidence requires that every record commit to its predecessor's bytes. *Priority:* Must. *Acceptance:* "genesis event uses the zero prev hash and links subsequent events" passes; `tests/audit-chain.test.ts` verifies deterministic entry hashes and that a changed payload or payload-independent linkage breaks verification. *Dependencies:* FR-011 (canonical JSON).

**FR-072 — Verification endpoint.** `GET /api/audit/verify` recomputes every entry hash in sequence order and checks `prevHash` linkage, returning validity, event count, and the sequence number where a break occurs with a reason. *Rationale:* tamper-evidence is only real if anyone can check it on demand. *Priority:* Must. *Acceptance:* "DB-level tampering is detected by verification" passes; an empty chain verifies as valid; a broken chain reports `brokenAtSeq` with a reason ("previous-hash mismatch" or "entry-hash mismatch at seq N"). *Dependencies:* FR-071.

**FR-073 — Concurrent appends never fork the chain.** Concurrent audit appends serialize through a database advisory lock so that two writers never attach to the same `prevHash`. *Rationale:* a forked chain would be indistinguishable from tampering. *Priority:* Must. *Acceptance:* "concurrent appends never fork the chain (advisory lock)" passes in `tests/integration-audit-capacity.test.ts`. *Dependencies:* FR-071.

**FR-074 — Audit browsing.** The Audit page lists events for the tenant with event type, actor, resource, action, and time, backed by `GET /api/audit/events`. *Rationale:* investigations start by reading, and the chain's content must be as legible as it is verifiable. *Priority:* Should. *Acceptance:* only the member's tenant's events are returned (chains are tenant-isolated, verified by test); events render in sequence order. *Dependencies:* FR-003, FR-070.

**FR-075 — Evidence exports.** `GET /api/exports/audit` exports the tenant's audit trail, and `GET /api/exports/bundle.zip` produces a zip bundle of governance evidence. *Rationale:* auditors, acquirers, and successors need evidence they can carry away, not only read. *Priority:* Must. *Acceptance:* exports contain only the requesting tenant's records in portable formats; the export action itself is audited. *Dependencies:* FR-071, FR-004.

### 6.9 Reserved actions module

**FR-080 — Request a reserved action.** Any actor (human, agent, or system) may create a reserved-action request specifying `action` (`send`/`delete`/`pay`), resource type and id, and payload; the system computes and stores the required confirmation phrase and a 24-hour expiry. *Rationale:* the dangerous verbs must funnel through one observable, expiring request object. *Priority:* Must. *Acceptance:* the phrase is deterministic: uppercase verb, uppercase resource type, resource id (for example `PAY INVOICE INV-2026-001`); status starts `pending`; requests are tenant-scoped and audited. *Dependencies:* FR-004, FR-070.

**FR-081 — Human-only authorization with typed phrase (BR-RES-002, BR-RES-003).** Only a human may authorize a pending request, and only by typing the exact stored phrase; a mismatched, stale (wrong resource), or empty confirmation is refused with the expected phrase stated. *Rationale:* the phrase binds consent to the specific resource, so a stale or misdirected confirmation cannot match. *Priority:* Must. *Acceptance:* "phrase binds to the specific resource (stale phrase cannot authorize)" and "full lifecycle: request → authorize (typed) → execute" pass; authorization records `authorizedByMemberId` and `authorizedAt`. *Dependencies:* FR-080.

**FR-082 — Execution requires authorization and validity (BR-RES-004).** Execution is permitted only for requests in status `authorized` whose `expiresAt` has not passed; executed requests cannot execute again. *Rationale:* authorization must be consumed in order, and expired consent is not consent. *Priority:* Must. *Acceptance:* `canExecuteReservedAction` refuses non-authorized statuses with a reason naming the state, refuses expired authorizations ("Authorization expired — request a new reserved-action request."), and refuses re-execution ("Already executed."). *Dependencies:* FR-081.

**FR-083 — Denial, expiry, and cancellation paths.** A pending request may be denied with a recorded reason; unclaimed requests expire after their TTL; requests may be cancelled. *Rationale:* every request must reach a terminal state; dangling authority is a governance hole. *Priority:* Must. *Acceptance:* "deny path works for pending requests" passes; statuses cover `pending`/`authorized`/`executed`/`denied`/`expired`/`cancelled`; denial records `denialReason`. *Dependencies:* FR-080.

**FR-084 — Reserved page.** The Reserved page lists requests with action, resource, requester, status, required phrase (for authorized humans to type), and the authorize/deny/execute controls per role. *Rationale:* an agent's request must be answerable in one glance with full context. *Priority:* Should. *Acceptance:* the page renders all tenant requests ("list shows all requests for the tenant"); authorization via the UI performs the same phrase check as the API. *Dependencies:* FR-003, FR-080..FR-083.

### 6.10 Settings module

**FR-090 — Tenant settings read and update.** `GET /api/settings` returns the tenant's settings and `PUT /api/settings` updates them; values are stored per (tenant, key) with the updater recorded. *Rationale:* budgets, unit costs, and ceilings are policy, and policy must be inspectable and attributable. *Priority:* Must. *Acceptance:* settings are unique per tenant and key; updates record `updatedByMemberId` and are audited. *Dependencies:* FR-004, FR-070.

**FR-091 — Documented defaults.** A fresh tenant receives default settings providing the daily review-unit budget (100), warn threshold (80), unit costs (`sentence_approval` = 5 units), and the daily spend ceiling (`$50.00` as `50_000_000` micros). *Rationale:* governance must be safe out of the box; a missing default is an unbounded budget. *Priority:* Must. *Acceptance:* "default settings provide budgets and unit costs" passes in `tests/integration-audit-capacity.test.ts`. *Dependencies:* FR-090.

**FR-092 — Settings updates are audited.** Every settings mutation appends an audit event with the changed keys and values. *Rationale:* the person who loosened a ceiling must be findable. *Priority:* Must. *Acceptance:* "settings updates are audited" passes; the event names the setting keys involved. *Dependencies:* FR-070, FR-090.

**FR-093 — Settings documentation flag for handover.** Settings carry a documentation state consumed by handover readiness criterion 6 (`settings_documented`). *Rationale:* the criterion must reflect an explicit human statement, not an inference. *Priority:* Should. *Acceptance:* marking settings documented flips the handover criterion's detail from guidance to confirmation. *Dependencies:* FR-063, FR-090.

**FR-094 — Authentication mode selection.** The console uses Clerk sessions when configured and otherwise falls back to the deterministic dev identity (`x-dev-member-id`) documented in the README and sign-in page. *Rationale:* every feature must be usable offline and in tests, while production deployments get real identity. *Priority:* Must. *Acceptance:* seeded members in every role are listed by the dev sign-in page; middleware resolves the member or rejects the request; the mode is a deployment configuration, not a runtime choice. *Dependencies:* FR-004.

---

## 7 — Non-Functional Requirements

**NFR-001 — Tenant isolation.** Every business table carries `tenant_id`, every query is tenant-scoped, and unique references are unique per tenant (for example `sentences_tenant_reference_uq`). *Verification:* "tenant isolation: another tenant cannot read the sentence (SEC)", "tenant isolation on documents", and "tenant chains are isolated" pass in the integration suites. *Priority:* Must.

**NFR-002 — Least privilege by role.** The four roles map to capability checks enforced server-side, not by hiding buttons; an `auditor` session cannot mutate even via direct API calls. *Verification:* "auditor role can read but cannot mutate"; "only owners may start/complete handovers". *Priority:* Must.

**NFR-003 — Tamper-evident history.** Audit chains, sentence versions, attempt ledgers, document versions and chunks, review ledger, and cost entries are append-only; retroactive edits are detectable through hash recomputation. *Verification:* `tests/audit-chain.test.ts` ("detects a tampered payload", "detects a broken linkage"); "DB-level tampering is detected by verification". *Priority:* Must.

**NFR-004 — Fixed-precision money.** All monetary values are integer micros (`bigint`), conversions go through `toMicros`/`fromMicros`, and display formatting never introduces float arithmetic. *Verification:* "money is fixed-precision integer micros, never floats (BR-CAP-004)"; "rejects non-integer micros (never floats)". *Priority:* Must.

**NFR-005 — Deterministic test foundation.** Pure engines (canonical, gate, queue policy, capacity, memory, readiness, reserved rules) have no I/O, clock, or randomness, and integration suites run against a real SQL engine (embedded PGlite), so tests are stable and offline-capable. *Verification:* `tests/*.test.ts` run via `npm test` without external services. *Priority:* Must.

**NFR-006 — Auditability coverage.** Every governance mutation in every module produces an audit event in the same chain format; there is no side door that mutates governance state without an event. *Verification:* per-module assertions ("every transition appended an audit event in order", "queue mutations are audited", "memory decisions are audited", "settings updates are audited"). *Priority:* Must.

**NFR-007 — Idempotent writes.** Write endpoints honor an `Idempotency-Key` header: replay of the same key and request hash returns the stored snapshot; the same key with a different payload or endpoint is a `409` conflict. *Verification:* "BR-IDM-001: same idempotency key replays the same ticket"; "BR-IDM-002: same key with different payload conflicts". *Priority:* Must.

**NFR-008 — Availability without infrastructure.** The application runs fully against embedded PGlite with no external database or identity provider, so demos, tests, and interrupted-environment operation never require Neon or Clerk keys; production simply points `DATABASE_URL` and Clerk configuration at real services. *Verification:* the documented quick start runs `npm run dev` with no keys. *Priority:* Must.

**NFR-009 — Performance characteristics.** Governance writes are short transactions with index-backed lookups (`tickets_due_idx`, `audit_events_tenant_seq_idx`, `cost_entries_tenant_time_idx`), and evaluation hot paths are pure functions; the chain append serializes through an advisory lock that is held only for the hash-linking step. *Verification:* `npm run smoke` boots and exercises the HTTP surface; per-suite test runtimes remain small. *Priority:* Should.

**NFR-010 — Scale posture.** v1 targets single-tenant operational scale (thousands of sentences, tickets, and documents per tenant) with per-tenant indexes and sequential references; horizontal multi-tenancy is a roadmap concern, not an implicit claim. *Verification:* schema indexes listed in `src/db/schema.ts`; no cross-tenant aggregation queries exist. *Priority:* Should.

**NFR-011 — Maintainability.** TypeScript strict mode, a layered structure (pure `src/core` engines, transactional `src/services` modules, thin `src/app` routes and pages), and a generated canon (`scripts/gen-canon.py`) keep the codebase navigable and publications honest. *Verification:* `npm run typecheck` passes in CI (`.github/workflows/ci.yml` runs typecheck, tests, and build). *Priority:* Must.

**NFR-012 — Portability.** Evidence leaves the system in open formats (JSON audit exports, zip bundle); data model changes flow through versioned SQL migrations (`db/migrations`) so deployments are reproducible; no vendor-specific storage features are required. *Verification:* `GET /api/exports/audit` and `GET /api/exports/bundle.zip` return portable artifacts; `npm run db:migrate` applies plain SQL. *Priority:* Must.

**NFR-013 — Accessibility baseline.** The console is built from semantic UI primitives (`src/components/ui/`: table, tabs, select, label, button) rather than bespoke widgets, keeping keyboard navigation and assistive-technology labeling on a standard path. *Verification:* manual review of console pages; no custom event handling outside the primitives. *Priority:* Should.

**NFR-014 — Fail-closed reliability.** Unknown gate checks fail, unsupported questions are refused, exhausted budgets block, engaged shutters block, expired authorizations block, and revoked sentences are immutable: wherever a default exists between permissive and restrictive, the system picks restrictive. *Verification:* "unknown check types fail closed"; "refuses when there is no approved knowledge at all"; "budget enforcement blocks governance work past the ceiling"; "engaged shutter blocks claims for its type". *Priority:* Must.

**NFR-015 — Data integrity constraints.** The schema enforces uniqueness where governance demands it (references, citation ids, breaker and shutter rows per type, idempotency keys, dead letters per ticket, attempt numbers per ticket), foreign keys with explicit cascade behavior, and enums for every state domain. *Verification:* index and constraint definitions in `src/db/schema.ts`; migration SQL in `db/migrations`. *Priority:* Must.

---

## 8 — User Journeys

Each journey names the actual pages and API routes involved and states what is audited. All journeys assume an authenticated member (Clerk session or dev identity) and tenant scoping throughout.

### 8.1 Creating and approving a Sentence

1. The founder opens `/sentences` and creates a draft (title, statement, scope, permitted tools); the API `POST /api/sentences` assigns reference `SEN-0001` and creates v1 with a content hash. *Audited:* sentence creation.
2. The founder submits it for approval via the detail page (`/sentences/[id]`), calling `POST /api/sentences/[id]/transition` with verb `submit`; status becomes `pending_approval`. *Audited:* `sentence.submitted`.
3. A reviewer opens the same detail page, reviews statement, scope, tools, and the version history with hashes, and approves with a rationale; the transition verb is `approve`. *Audited:* `sentence.approved` with reviewer identity.
4. The system binds the approval: `approvedVersion`, `approvedHash`, `approvedAt`, and `approvedByMemberId` are set, and an `approvals` row records the decision. *Audited:* the approval record itself is the evidence.
5. The capacity engine charges the reviewer's daily budget for `sentence_approval` (5 units), appending to `review_ledger`. *Audited:* ledger entry.
6. If the reviewer rejects instead, the rationale is stored in `rejectionReason` and the sentence stays unusable until revised. *Audited:* `sentence.rejected` with rationale.

### 8.2 Evaluating a release gate

1. The operator opens `/gates` and runs a gate with `POST /api/gates/[id]/run`, supplying typed evidence (tests, build, audit verification, spend, review capacity, knowledge staleness). *Audited:* gate run creation.
2. The pure engine (`src/core/gate-engine.ts`) evaluates each check; a run row (`RUN-0001`) and one `gate_checks` row per check are stored with `observed` evidence and messages. *Audited:* the run and its checks are the evidence.
3. The verdict aggregates: any fail means `failed` and the release is blocked; no fails but some warns means `warned` and the run is overridable; otherwise `passed`.
4. On a warn, an authorized human may override via `POST /api/gate-runs/[id]/override` with a rationale; the run status becomes `overridden` and records `overrideMemberId`, `overrideRationale`, `overriddenAt`. *Audited:* override event.
5. A failed run offers no override; the operator fixes the failing evidence and runs the gate again, producing a new run with a new reference. *Audited:* each run is immutable history.

### 8.3 Processing a customer ticket

1. An agent (or operator) creates a commitment via `POST /api/tickets`; the system assigns `TIK-0001`, status `pending`, and honors an idempotency key so a retried request replays the same ticket instead of duplicating the promise. *Audited:* ticket creation.
2. The worker loop `POST /api/queue/tick` claims the due ticket atomically (status `in_progress`, `claimedBy`/`claimedAt` set) and executes the operator's integration-point executor. *Audited:* claim and attempt.
3. On success, an attempt row (attempt 1, outcome `succeeded`) is appended and the ticket completes with `completedAt`. *Audited:* attempt ledger.
4. On failure, the attempt records the error; the queue policy schedules the retry with deterministic backoff and sets `nextAttemptAt`. *Audited:* attempt with error message.
5. If the type's breaker opens (5 consecutive failures), claims of that type are refused with the breaker reason; the operator sees it on `/queue` and either waits out the 5-minute cooldown for a half-open probe or engages a shutter to stop the type deliberately. *Audited:* breaker and shutter changes.

### 8.4 Recovering a dead-letter ticket

1. The operator opens `/queue`'s dead-letter section (or `GET /api/dead-letters`) and sees the ticket that exhausted `max_retries` with its recorded reason and final `lastError`. *Audited:* the dead letter was written when the ticket moved to `dead_letter`.
2. The operator diagnoses the cause outside the console (bad address, provider outage) and fixes it.
3. The operator recovers via `POST /api/dead-letters/[id]/recover`; the system requeues the work as a fresh ticket with fresh attempts and links `recoveredTicketId`, recording `resolvedByMemberId` and `recoveredAt`. *Audited:* recovery event.
4. The worker loop processes the fresh ticket like any other; the original ticket remains in `dead_letter` history with its full attempt ledger. *Audited:* attempts of the recovered ticket.
5. Handover readiness criterion 5 (`no_open_dead_letters`) turns green only when no unresolved dead letters remain.

### 8.5 Approving a knowledge document

1. A member registers a document on `/memory` (`POST /api/documents`); reference `DOC-0001` is assigned at status `registered`. *Audited:* registration.
2. Content is added as a version (`POST /api/documents/[id]/transition`, verb `add_version`); the service chunks it around the 800-character target and stamps chunks `DOC-0001#v1#c1`, `#c2`, … with per-chunk hashes. *Audited:* version addition.
3. A reviewer opens `/memory/[id]`, reads the version content, and approves (verb `approve`); `approvedByMemberId` and `approvedAt` are set and the chunks become evidence. *Audited:* `document.approved`.
4. A question arrives via `POST /api/answers`; the engine scores approved chunks (0.7 coverage + 0.3 specificity, thresholds 0.34/0.5). *Audited:* the answer is stored with its decision.
5. A supported answer joins the cited chunk text with a `Sources:` line of citation ids; an unsupported question receives the fixed refusal text and status `refused_unsupported`. *Audited:* both outcomes are stored answers.
6. Archiving the document (verb `archive`) removes its evidence immediately; subsequent questions lose its citations. *Audited:* archive event.

### 8.6 Investigating an audit event

1. The auditor opens `/audit` and filters events by type, actor, or resource via `GET /api/audit/events`; all rows shown belong to their tenant. *Audited:* the events themselves are the record.
2. The auditor opens an event and reads the payload, actor type and id, resource, action, and sequence position in the chain. *Audited:* nothing new is written — investigation is read-only by design for this role.
3. The auditor runs `GET /api/audit/verify`; the endpoint recomputes every entry hash and checks linkage, returning `valid`, event count, and any `brokenAtSeq` with a reason. *Audited:* verification is a read.
4. If verification fails, the auditor documents the break; the chain cannot be repaired in place — repair is an operator decision, and the discrepancy stays detectable.
5. The auditor exports the evidence with `GET /api/exports/audit` or `GET /api/exports/bundle.zip` for the report. *Audited:* export actions are audited.

### 8.7 Managing review capacity

1. The owner opens `/capacity` in the morning: today's budget (100 units), spent units, status, and the ledger are visible.
2. The owner approves two sentences during the day; each charge of 5 units appends to `review_ledger`, and the page's status moves toward `warn` as spending passes 80 units. *Audited:* ledger entries.
3. Near the ceiling, a further governance action costing more than the remainder is blocked with the remaining units stated; the founder defers non-urgent governance to tomorrow instead of borrowing from it. *Audited:* the blocked attempt and the ledger.
4. The owner records a cost entry via `POST /api/costs` (provider, model, operation, micros) or reviews agent-reported ones; the spend total feeds the `budget_within_ceiling` gate check. *Audited:* cost entry attribution.
5. If spending looks wrong, the owner adjusts ceilings in Settings (`PUT /api/settings`); the change is recorded with the updater. *Audited:* settings update.

### 8.8 Performing a founder handover

1. The owner opens `/handover` and starts a handover (`POST /api/handovers`), naming the recipient; status `preparing`. *Audited:* handover creation (owner-only).
2. The owner publishes the refund procedure on `/handover`'s runbook section (`POST /api/runbooks`, verb `publish`) and rehearses it (`verb rehearse`), recording per-item checklist results and a `pass` outcome. *Audited:* runbook and rehearsal records.
3. The owner clears open dead letters (recovering or otherwise resolving each) so criterion 5 is satisfied. *Audited:* each recovery.
4. The owner verifies the audit chain (`GET /api/audit/verify`) and marks settings documented in Settings. *Audited:* settings update.
5. The readiness panel recomputes the seven criteria and shows each with its detail; any unmet criterion names exactly what to fix. *Audited:* nothing — computation is derived from facts.
6. Only when all seven are satisfied may the owner complete the handover (`POST /api/handovers/[id]`); `completedAt` and `completedByMemberId` are recorded. *Audited:* handover completion.

---

## 9 — Success Metrics

Metrics are computed from system records; none rely on external analytics. Each formula names its source tables.

**M-1 — Gate first-pass rate.** `passed runs / total completed runs` over `gate_runs` in the period (statuses `passed`, `warned`, `failed`, `overridden`). A rising first-pass rate means evidence quality, not gate leniency, is improving; a rate near 100% with rising overrides means the gate is theater.

**M-2 — Override rate.** `overridden runs / warned runs` over `gate_runs`. Overrides are legitimate judgment; a high rate signals thresholds set wrong, and every override names its human and rationale for follow-up.

**M-3 — Dead-letter rate.** `tickets reaching dead_letter / total tickets created` over `tickets`. This is the broken-promise rate; the target is a rate that trends to zero, with every occurrence recoverable (FR-038).

**M-4 — Ticket success rate.** `tickets with status succeeded / tickets created` over a period. Complements M-3 by including still-retrying tickets in the denominator's gap.

**M-5 — Breaker trip count.** Count of `closed → open` transitions in `queue_breakers` per period and per ticket type. Frequent trips on one type localize a failing dependency.

**M-6 — Sentence approval latency.** Mean of `approvals.decidedAt − sentence_versions.created_at` for the approved version. Long latency means governance is the bottleneck; latency near zero combined with a healthy M-10 is the goal.

**M-7 — Capacity utilization.** `units spent in review_ledger / budgetUnits from review_capacity` per tenant-day. Sustained utilization above the 80-unit warn threshold predicts blocked governance work; sustained utilization near zero predicts a budget nobody uses.

**M-8 — Spend vs ceiling.** `SUM(costMicros) / ceilingMicros` per tenant-day from `cost_entries`. Warn behavior starts at 80%; exceedances must be explained by recorded cost entries, each attributable to provider, model, and optionally ticket.

**M-9 — Citation coverage.** `supported answers with at least 1 citation / all questions answered` over `answers`. For `supported` answers this is structurally 100% (the engine cannot produce a citationless supported answer), so the metric's real signal is the refusal share.

**M-10 — Refusal rate.** `refused_unsupported answers / all answers` over `answers`. Not a failure metric: a moderate, visible refusal rate with a growing approved corpus (M-11) is the knowledge cage working; a near-zero rate should be checked against corpus breadth, not celebrated blindly.

**M-11 — Approved knowledge growth.** Count of documents in status `approved` and their chunk counts over time from `documents`/`document_versions`. Declining growth with rising refusals (M-10) is the earliest signal of a starving knowledge base.

**M-12 — Chain verification success rate.** `valid verifications / total verification calls` from `GET /api/audit/verify` outcomes. Any failure is an immediate incident; the metric exists to make its history undeniable.

**M-13 — Handover readiness ratio.** `satisfied criteria / 7` for the active handover from the computed readiness. Progress is monotone work: publish, rehearse, resolve dead letters, document settings, verify.

**M-14 — Reserved-action responsiveness.** Mean of `authorizedAt − createdAt` (and `executedAt − authorizedAt`) over `reserved_action_requests`. Long pending times mean agents stall on dangerous work; the 24-hour TTL bounds the damage of neglect.

**M-15 — Idempotency replay rate.** `replayed writes / total keyed writes` observable from stored idempotency keys and response snapshots. A high rate indicates aggressive client retries; a nonzero conflict rate (same key, different payload) indicates client bugs worth fixing.

---

## 10 — Risks and Constraints

**R-1 (Technical) — Lexical matching misses paraphrases.** The memory engine scores token overlap; a question phrased differently from the approved text can be refused although the knowledge exists. *Mitigation:* by design this fails toward refusal, never toward a wrong answer (NG-3); the refusal text tells the user to add or approve a document; corpus authors are guided to write question-adjacent phrasing. Semantic matching is Planned (not implemented in v1) and would be layered on top of, never instead of, the citation guarantee.

**R-2 (Technical) — Single-writer audit chain throughput.** Concurrent appends serialize on an advisory lock; a very high write rate would queue behind the lock. *Mitigation:* measured posture — v1 targets single-tenant operational scale (NFR-010); the lock is held only for hash linking; the risk is stated in the SRD rather than hidden.

**R-3 (Technical) — Integration-point executors are operator code.** The console records attempts but the ticket executor and reserved-action effects are wired by the deployer; a bad executor makes the queue look unhealthy. *Mitigation:* attempt ledgers and breaker telemetry localize the fault to the executor; the canon labels these as integration points so nobody mistakes them for shipped providers (NG-2).

**R-4 (Commercial) — Governance demands attention in a market that sells autonomy.** Buyers are sold "agents that just work"; Greymatter's honest answer is "agents that work under control". *Mitigation:* position on the cost of incidents the console prevents (lost commitments, unauthorized refunds, unauditable releases); the Six Practices map to anxieties buyers already have, as Chapter 2 shows.

**R-5 (Operational) — Budget ceilings block urgent governance work.** A founder at the daily ceiling cannot approve an urgent sentence. *Mitigation:* the block is loud and states the remainder (FR-051); ceilings are adjustable in Settings by an owner with an audited change (FR-092); the warning band at 80% exists precisely to make this visible before it bites.

**R-6 (Operational) — Runbook and rehearsal staleness.** Readiness accepts a rehearsal within 30 days; a team could rehearse for the audit and neglect procedures afterwards. *Mitigation:* the criterion recurs — readiness recomputes continuously, so staleness re-blocks completion of the next handover; rehearsal outcomes record `issues_found` honestly.

**R-7 (Security) — Dev identity fallback in production.** `x-dev-member-id` authentication is for development; deployed with Clerk absent, it would let anyone claim a seeded identity. *Mitigation:* documented deployment (`docs/deployment-guide.md`) requires Clerk configuration for real deployments; the fallback is a deliberate offline capability (NFR-008), not a production mode; operators are warned in the docs.

**R-8 (Security) — Typed-phrase social engineering.** An attacker who can prompt-inject an agent might try to trick a human into typing the confirmation phrase. *Mitigation:* the phrase binds to the specific resource id (a stale phrase cannot authorize — verified by test), requests expire in 24 hours, every transition is audited with human actors, and authorization requires a human session that agents cannot hold.

**R-9 (Human) — Approval fatigue and rubber-stamping.** Volume turns reviewers into click-through approvers. *Mitigation:* review units are budgeted and charged (FR-050..FR-052), making fatigue visible; unit economics (5 units per approval against a 100-unit day) cap how many approvals a human should be asked for; gates shift quality control from per-item judgment to evidence.

**R-10 (Human) — Override abuse.** Overrides are the one human escape valve; habitual overriding would hollow out gates. *Mitigation:* only warn runs are overridable, never fails; each override names its human and rationale and is audited; M-2 tracks the rate so the pattern is measurable.

**Honest constraints.** v1 is deliberately single-tenant in administration (row-level isolation exists; provisioning UI does not). Memory matching is lexical by design, not a limitation to be silently "fixed". Provider integrations are integration points, not shipped features. The audit chain is tamper-evident, not tamper-proof: it cannot stop a database administrator from corrupting storage, only make the corruption undeniable. These constraints are stated in the canon and repeated here so no publication oversells the system.

---

## 11 — Product Roadmap

**Stage 1 — Foundation (IMPLEMENTED in v1).** Tenancy and identity: tenants, members with the four roles, agent inventory, Clerk or dev-identity authentication (`src/lib/auth.ts`, `src/middleware.ts`); canonical JSON and SHA-256 identity (`src/core/canonical.ts`); the per-tenant append-only audit chain with verification (`src/core/audit-chain.ts`, `src/services/audit.ts`); settings with audited updates and governance-safe defaults (`src/services/settings.ts`); idempotent writes (`src/core/idempotency.ts`); the 28-table schema with versioned SQL migrations (`db/migrations`).

**Stage 2 — Initial operational release (IMPLEMENTED in v1).** All six practices operational: Sentence lifecycle with bound approvals and expiry (sentences module); deterministic gates with warn-only overrides (gates module); durable queue with attempts, backoff, dead letters, breakers, shutters, and recovery (queue module); governed memory with citations and refusal (memory module); review-unit budgets and fixed-precision cost entries with ceilings (capacity module); runbooks, rehearsals, and evidence-computed handover readiness (handover module); human-reserved `send`/`delete`/`pay` with typed confirmation phrases (reserved-actions module); evidence exports. Verified by the thirteen test suites in `tests/` plus `npm run smoke`, executed in CI (`.github/workflows/ci.yml`).

**Stage 3 — Governance maturity.** Planned (not implemented in v1): reviewer rotation and approval delegation policies; scheduled gate runs with stored evidence feeds instead of operator-supplied evidence; audit event retention and archival policies; role-scoped dashboards for reviewers; notification of pending decisions and open dead letters. Each item extends the existing services without changing the invariants.

**Stage 4 — Advanced automation.** Planned (not implemented in v1): a built-in scheduler for `POST /api/queue/tick` and gate runs; reference executor implementations for common providers, still labeled as integration points and configurable, never implicit; semantic (embedding-based) matching layered above the lexical engine with citation semantics unchanged; webhook publication of audit events to operator sinks; richer cost analytics beyond the linear forecast.

**Stage 5 — Multi-tenant evolution.** Planned (not implemented in v1): tenant provisioning and lifecycle management; a platform administrator role above `owner`; per-tenant billing on top of cost entries; cross-tenant operator tooling with enforced isolation guarantees identical to v1's row-level model. The v1 schema (tenant_id everywhere, per-tenant sequences and chains) is the foundation this stage extends.

---

## 12 — Acceptance Criteria

The matrix below traces product-level acceptance criteria to requirements and to their verification: automated test names as they appear in `tests/` (file per the canon §7 list), API behavior, or manual procedure. Bold column is the criterion.

| **Acceptance criterion** | FR IDs | Verified by |
|---|---|---|
| A sentence's content hash is identical regardless of tool order or key order | FR-011, FR-017 | `tests/canonical.test.ts` — "canonicalHash is deterministic across key order"; `tests/integration-sentences.test.ts` — "hash is deterministic over content, independent of tool order (BR-SEN-001)" |
| Approval binds the exact version and hash, and requires a reviewer | FR-012, FR-013 | `tests/integration-sentences.test.ts` — "approval binds version + hash and requires reviewer role (BR-SEN-003, BR-SEN-005)" |
| A revised approved sentence returns to draft as a new version | FR-014 | `tests/integration-sentences.test.ts` — "revising an approved sentence creates v2 and resets to draft (BR-SEN-004)" |
| Revoked sentences are immutable; approved sentences expire without a cron job | FR-015, FR-016 | `tests/integration-sentences.test.ts` — "revoked sentences are immutable; re-vocation fails"; "lazily expires approved sentences past expiry (BR-SEN-005)" |
| An auditor can read but cannot mutate anything | FR-004, FR-074 | `tests/integration-sentences.test.ts` — "auditor role can read but cannot mutate" |
| Gate verdicts are deterministic; fail beats warn | FR-021, FR-022 | `tests/gate-engine.test.ts` — "evaluation is deterministic (same input, same output)"; "fail beats warn regardless of order" |
| Unknown gate checks fail closed; missing evidence is skipped, never passed silently | FR-023 | `tests/gate-engine.test.ts` — "unknown check types fail closed"; "missing evidence yields skipped checks and a pass verdict" |
| Only warn runs can be overridden, with rationale, and overrides are audited | FR-024 | API behavior of `POST /api/gate-runs/[id]/override` (fail runs refused); audit event asserted in module suites |
| Budget and capacity gate checks match the live budget state, including warning bands | FR-026, FR-052, FR-054 | `tests/gate-engine.test.ts` — "budget_within_ceiling warns inside the warning band"; "budget_within_ceiling fails past the ceiling"; `tests/capacity-engine.test.ts` — "spendStatus: ok, warn band, exceeded (BR-CAP-003)" |
| Retries exhaust into a dead letter; recovery requeues with fresh attempts | FR-035, FR-038 | `tests/integration-queue.test.ts` — "retries with backoff, then dead-letters after max retries (BR-QUE-001)"; "dead-letter recovery requeues with fresh attempts (BR-QUE-005)" |
| Breakers trip on consecutive failures and block claims; probes are single-shot | FR-036 | `tests/queue-policy.test.ts`; `tests/integration-queue.test.ts` — "breaker opens after consecutive failures and blocks claims (BR-QUE-003)" |
| An engaged shutter blocks all claims of its type | FR-037 | `tests/queue-policy.test.ts`; `tests/integration-queue.test.ts` — "engaged shutter blocks claims for its type (BR-QUE-004)" |
| Same idempotency key replays; reused key with different payload conflicts (409) | FR-031, NFR-007 | `tests/integration-queue.test.ts` — "BR-IDM-001: same idempotency key replays the same ticket"; "BR-IDM-002: same key with different payload conflicts" |
| Unapproved or archived documents provide no evidence; content changes version the document | FR-040, FR-043 | `tests/integration-memory.test.ts` — "unapproved documents provide no evidence"; "archiving removes evidence immediately"; "content changes create new versions with new hashes" |
| Supported answers cite `DOC-XXXX#vN#cM` chunks; unsupported questions are refused verbatim | FR-042, FR-045, FR-046 | `tests/memory-engine.test.ts` — "BR-MEM-002: buildChunks stamps citation ids DOC-XXXX#vN#cM"; "BR-MEM-003: supports when evidence covers the question"; "composeAnswer builds a refusal that never improvises (BR-MEM-004)" |
| Governance work is blocked past the review-unit ceiling; money is integer micros only | FR-051, FR-053 | `tests/capacity-engine.test.ts` — "canAffordUnits blocks actions that would exceed the budget (BR-CAP-002)"; "money is fixed-precision integer micros, never floats (BR-CAP-004)"; `tests/integration-audit-capacity.test.ts` — "rejects non-integer micros (never floats)" |
| Settings ship with safe defaults and every settings change is audited | FR-090, FR-091, FR-092 | `tests/integration-audit-capacity.test.ts` — "default settings provide budgets and unit costs"; "settings updates are audited" |
| Handover readiness computes from seven verifiable criteria and blocks completion | FR-063, FR-064 | `tests/handover-readiness.test.ts` — "is ready when all seven criteria are satisfied"; "fails with open dead letters"; `tests/integration-handover.test.ts` — "handover completion is blocked until ALL criteria are satisfied" |
| Only owners start and complete handovers | FR-062, FR-064 | `tests/integration-handover.test.ts` — "only owners may start/complete handovers" |
| Every audit event hashes into a per-tenant chain; tampering and linkage breaks are detected | FR-070, FR-071, FR-072 | `tests/audit-chain.test.ts` — "detects a tampered payload (entry hash mismatch)"; "detects a broken linkage (prevHash mismatch)"; `tests/integration-audit-capacity.test.ts` — "DB-level tampering is detected by verification" |
| Concurrent audit appends never fork the chain | FR-073 | `tests/integration-audit-capacity.test.ts` — "concurrent appends never fork the chain (advisory lock)" |
| Reserved actions authorize only for a human with the exact resource-bound phrase; expired or re-executed requests are refused | FR-081, FR-082, FR-083 | `tests/reserved-actions.test.ts` — "phrase binds to the specific resource (stale phrase cannot authorize)"; "full lifecycle: request → authorize (typed) → execute"; "deny path works for pending requests" |
| Exports carry only the tenant's evidence in portable formats | FR-075, NFR-012 | API behavior of `GET /api/exports/audit` and `GET /api/exports/bundle.zip`; tenant scoping asserted in module suites; manual procedure: export, unpack, inspect |
| The full system runs without external services and the HTTP surface boots clean | FR-002, FR-094, NFR-008 | Manual procedure: `npm install`, `npm run db:migrate`, `npm run db:seed`, `npm test`, `npm run smoke` with no Neon/Clerk keys |
