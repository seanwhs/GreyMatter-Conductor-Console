# Greymatter Practical Workbook

**Version:** 1.0 · **Publication date:** 2026-12-28 · **Status:** Reviewed

**Intended audience:** solo operators and small teams who are setting up (or taking over) a real instance of the Greymatter Conductor Console and want to practice every governance motion hands-on before they run it live.

**Scope:** twelve practical modules covering the six practices of the console — Own the Sentence, Conduct the Vibe, Remember the Queue, Cage the Memory, Release the Boy, Teach One Person — plus the cross-cutting practices (Audit & Evidence, Reserved Actions, Settings). Each module is a worked exercise against the real console pages, APIs and commands; nothing here describes planned behavior. Four fill-in templates live in `templates/`.

**Revision history:**

| Version | Date       | Status   | Notes               |
|---------|------------|----------|---------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication |

---

## How to use this workbook

Work the modules in order. Module 1 through Module 3 are design work done mostly on paper (with the console open for reference); Module 4 onward are hands-on exercises against a running console. Every module ends with a Fill-in worksheet (complete it in your copy, or in the matching file under `templates/`) and a Checkpoint that tells you how to verify success using the console itself, the audit chain, or the test suite. Cross-references use the style "see Tutorial 09 · Deterministic gates" and "see the canon §4 (BR-GAT-001)".

Setup you need once, before Module 4: a running console (see `docs/deployment-guide.md`), a member account with the `owner` role (membership is an explicit, auditable insert — see `db/seed.ts` and `docs/auth.md`), and, for offline practice, `GM_DB_DRIVER=pglite`. Every write endpoint accepts an `Idempotency-Key` header where supported; the workbook reminds you when it matters.

---

## Module 1 — Define Your AI Company

### Why this module exists

The console cannot govern what you have not declared. Before any Sentence, Gate or Ticket exists, you need a plain answer to three questions: which agents act for you, which domains of your business they touch, and which environment they run in. Every later module hangs off this inventory: Scopes name domains, Gates guard domains, capacity budgets are set per domain of work. Companies that skip this step end up with Sentences that say "always" and "never" without saying *where*, which the console then enforces far more broadly than the author intended. This module turns a vague mental model into a written inventory that the rest of the workbook can reference by name.

### What you will produce

- A one-page agent inventory: every agent, what it may do, which tools it uses.
- A domain list (3–6 named domains, e.g. `customer-email`, `invoicing`, `content`).
- An environment declaration: where the console runs, which database driver, who the members are.

### Prerequisites

- The console deployed or running locally; you can reach the Overview page.
- Your `owner` member exists (see `docs/auth.md`); in development you can also act via the `x-dev-member-id` header.

### Step-by-step exercise

1. Open the console Overview page (`src/app/(console)/page.tsx`, backed by `GET /api/overview`). Record what it already knows: your tenant, your member and role, and the zero-state counts for Sentences, Gates, Tickets, Documents and Handovers. This is your "before" snapshot.
2. On paper (or in `templates/` worksheets), list every agent you operate today, including "me doing it by hand". For each, write: name, what it does, which tools it calls, which domain it belongs to. Be honest about humans — a person who approves invoices is an actor in this inventory.
3. Name your domains. Keep them small enough that a Sentence can name one domain in its `scope` field without ambiguity, and few enough that you can hold them in your head: 3–6 is right for a first pass.
4. Open the Settings page (`GET/PUT /api/settings`; settings are stored as JSONB under the key `operating`). As `owner`, write your inventory into the operating settings: agent names, domains, and a short environment note. This matters later — "settings documented" is one of the seven Handover readiness criteria (canon §4, BR-HND-001).
5. Decide your environment deliberately: production uses PostgreSQL (Neon in production), tests and offline practice use embedded PGlite (`GM_DB_DRIVER=pglite`). Write down which one you are practicing in; Module 4 writes real data, and you want to know where it lands.

### Fill-in worksheet

| Field | My answer |
|---|---|
| Console environment (pglite / postgres) | ______ |
| My tenant name | ______ |
| My member reference and role | ______ |
| Domain 1 name | ______ |
| Domain 2 name | ______ |
| Domain 3 name | ______ |

Agent inventory — one row per agent:

| Agent (or "me") | Domain | What it does | Tools it may use |
|---|---|---|---|
| ______ | ______ | ______ | ______ |
| ______ | ______ | ______ | ______ |
| ______ | ______ | ______ | ______ |

### Checkpoint

- `GET /api/health` returns healthy, and `GET /api/overview` returns your tenant with the counts you expect.
- `GET /api/settings` returns your `operating` JSON containing every domain name from the worksheet.
- Run `npm run typecheck && npm test` (the suite is 122 tests as of canon v1.0) to confirm the instance itself is sound before you put real governance data in it.

### Common mistakes

- Declaring domains so broad ("operations") that no Sentence scope can be precise. Split until each domain maps to one kind of work.
- Recording the inventory only on paper. If it is not in Settings, the Handover check "settings documented" will fail later (Module 11).
- Inventorying software but not people. Approvals, overrides and reserved actions are all human decisions; the humans belong in the inventory.
- Practicing in production by accident. Check `GM_DB_DRIVER` before Module 4.

---

## Module 2 — Write Your Requirements

### Why this module exists

The console implements a specific set of controls: approval-gated Sentences, Gates with evidence, a queue with retries and dead letters, approval-gated knowledge, capacity budgets, and a tamper-evident audit chain. Your job in this module is to translate your business needs into requirements-shaped statements, each pointing at the console mechanism that will carry it. This is the discipline that stops "we should probably double-check the AI" from becoming a sentence (lowercase) that never gets implemented. When you finish, every requirement you care about has an ID, an owner, and a named console object that will enforce it — or an honest note that v1 does not cover it (the canon §8 non-goals list tells you which those are).

### What you will produce

- A requirements table mapping each business need to an FR-style ID and a console mechanism.
- An explicit "not covered in v1" list, so nothing is silently assumed.

### Prerequisites

- Module 1 worksheet completed (domains and agents named).
- The canon (`publications/SYSTEM-REFERENCE.md`) open, especially §1 (practice mapping) and §8 (non-goals).

### Step-by-step exercise

1. List 8–12 needs as plain sentences: "no money moves without a human deciding", "the assistant only answers from our own documents", "I want to know what changed and who changed it".
2. For each need, find the mechanism in the canon and write the mapping. Use the practice table in canon §1: needs about standing instructions map to Sentences (`src/services/sentences.ts`), needs about release checks map to Gates (`src/core/gate-engine.ts`), needs about task execution map to the Queue (`src/core/queue-policy.ts`), knowledge needs map to Memory (`src/core/memory-engine.ts`), attention and money map to Capacity (`src/core/capacity-engine.ts`), continuity maps to Handover (`src/core/handover-readiness.ts`), and "prove it later" maps to Audit & Evidence (`src/core/audit-chain.ts`).
3. Give each requirement an FR-style ID in your own numbering (for example `FR-101`, `FR-102`). Keep the numbering stable; you will cite these IDs in Gate definitions in Module 5.
4. Mark each requirement as covered or not-covered-in-v1. The canon's non-goals are explicit: no real provider integrations (the ticket executor and reserved-action effect are integration points), no embeddings or vector search (lexical matching only), no automated member provisioning, no multi-tenant UI switching. A need like "the executor emails the customer" is an integration point you must build, not a console feature.
5. Re-read each requirement and sharpen it into the shape the console can enforce: a subject, an action, a condition. "Be careful with money" becomes "no payment is executed unless a reserved `pay` action is authorized by a human with a typed confirmation".

### Fill-in worksheet

| Req ID | My need (plain words) | Console mechanism | Covered in v1? |
|---|---|---|---|
| FR-___ | ______ | Sentence / Gate / Queue / Memory / Capacity / Handover / Audit | Yes / No |
| FR-___ | ______ | ______ | Yes / No |
| FR-___ | ______ | ______ | Yes / No |
| FR-___ | ______ | ______ | Yes / No |

My "explicitly not covered in v1" list:

| Need | Why v1 does not cover it | What I do instead |
|---|---|---|
| ______ | ______ | ______ |

### Checkpoint

- Every FR row names exactly one mechanism, and every mechanism you named exists in canon §1 (no invented modules).
- Every "No" row also names your manual substitute. If a row says "No" with a blank substitute, the requirement is not done.
- Read the list aloud once; if two requirements would be enforced by the same Sentence or Gate, merge them.

### Common mistakes

- Writing requirements the console cannot see ("the model must be polite"). The console governs facts it can verify — approvals, verdicts, budgets, audit events. Rewrite those as Gates with evidence.
- Ignoring the non-goals and assuming v1 sends real email or pays real invoices. It does not; those are integration points.
- Numbering requirements by module instead of by need, then renumbering everything when Module 5 arrives. Pick stable IDs now.
- Burying the human in the requirement. If a control needs a human decision, name the role (`reviewer`, `owner`, `operator`) in the requirement text.

---

## Module 3 — Design Your Architecture

### Why this module exists

The console is one product with a fixed shape: Next.js 16 App Router pages in `src/app/(console)/`, service modules in `src/services/`, and pure engines in `src/core/` that hold the actual policy. Designing "your architecture" means deciding which of your modules (from Module 1's inventory) leans on which console service, and being explicit about the two seams the console deliberately leaves open: the ticket executor and the reserved-action effect. Doing this on paper first prevents the classic failure of bolting your integration onto the wrong layer — for example, putting business policy in an integration point where no Gate, budget or audit event will ever see it.

### What you will produce

- A mapping table: each of your agents/domains → console module → service → core engine.
- A decision record for your two integration points: what your executor does on ticket claim, and what your `send`/`delete`/`pay` effect actually does.

### Prerequisites

- Module 1 inventory and Module 2 requirements table.
- Canon §1 (module ⇄ practice mapping) and §2 (technology stack) at hand.

### Step-by-step exercise

1. Copy the practice mapping from canon §1 into your notes. It is the authoritative skeleton: Sentences → `src/services/sentences.ts` over `src/core/canonical.ts`; Gates → `src/services/gates.ts` over `src/core/gate-engine.ts`; Queue → `src/services/queue.ts` over `src/core/queue-policy.ts`; Memory → `src/services/memory.ts` over `src/core/memory-engine.ts`; Capacity & Spend → `src/services/capacity.ts` over `src/core/capacity-engine.ts`; Handover → `src/services/handover.ts` over `src/core/handover-readiness.ts`.
2. For each domain from Module 1, write which practice carries it. A domain can lean on several (invoicing typically needs Sentences + Queue + reserved `pay`), but write them all down row by row.
3. Design your ticket executor. The canon is explicit: the console's executor is an integration point that returns a summary; v1 has no provider integrations. Decide what your implementation does when it claims a Ticket of each type, and where that code lives in your repo.
4. Design your reserved-action effect. `send`, `delete` and `pay` are human-reserved (BR-RES-001): any actor may request, only a human may authorize, and execution calls *your* callback. Write down what each verb physically does in your stack.
5. Confirm the non-negotiables you must not move: money is integer micros (`src/core/capacity-engine.ts`), hashes are SHA-256 over canonical JSON (`src/core/canonical.ts`), the audit event is appended in the same transaction as the mutation (BR-AUD-002), and Zod validates every write endpoint (`src/lib/api.ts`).

### Fill-in worksheet

| My domain | Console module | Service file | Core engine file |
|---|---|---|---|
| ______ | Sentences / Gates / Queue / Memory / Capacity / Handover | `src/services/______.ts` | `src/core/______.ts` |
| ______ | ______ | ______ | ______ |
| ______ | ______ | ______ | ______ |

Integration point decisions:

| Integration point | My implementation (what actually happens) | Where the code lives |
|---|---|---|
| Ticket executor, type: ______ | ______ | ______ |
| Reserved action `send` | ______ | ______ |
| Reserved action `delete` | ______ | ______ |
| Reserved action `pay` | ______ | ______ |

### Checkpoint

- Every domain row's service and engine files exist in the canon file tree (§ "Full file tree"); if you wrote a file path the console does not have, the design is wrong, not the console.
- Both integration points have a named implementation and a location. "TODO" is not a decision.
- Sanity-check the stack assumptions against canon §2: Next.js 16, PostgreSQL via Drizzle (PGlite for tests/offline), Clerk or dev-identity auth, Vitest with 122 tests. Run `npm run typecheck` once; a design that fights the type system will fight you at runtime too.

### Common mistakes

- Putting policy inside the executor. Policy belongs in Sentences, Gates and the queue policy engine; the executor should only *do* what policy already allowed.
- Assuming the reserved-action effect ships with the console. The authorization lifecycle is real and audited; the physical effect is yours.
- Planning around embeddings. Answers are scored lexically (70% question coverage + 30% specificity) by design; design your documents for that, not for a vector database.
- Forgetting that one member maps to one tenant. If you imagine team switching UI, you are designing a non-goal.

---

## Module 4 — Govern Your Instructions

### Why this module exists

Sentences are the console's core idea: short, hash-locked, versioned statements of how your company behaves, each requiring a human Approval before it has force. Everything else — Gates that check compliance, audits that record decisions — assumes the Sentence exists and was approved by a person in a role that may approve. This module walks the full lifecycle with real references: draft → submit → approve → (later) revise → re-approve. You will see the content hash change when content changes, see the Approval bind a version and a hash, and see the whole thing appear in the audit chain.

### What you will produce

- Three approved Sentences in your running console (draft them in `templates/sentences-worksheet.md` first).
- Their reference numbers (`SEN-0001`, `SEN-0002`, `SEN-0003`), version hashes, and Approval records.

### Prerequisites

- Modules 1–3 worksheets done; console running with your `owner` member plus a second member with the `reviewer` role if you want to practice non-self-approval.
- At least 15 review units of daily budget headroom (approvals charge 5 units each — BR-CAP-002).

### Step-by-step exercise

1. Draft three Sentences on the worksheet before touching the console. Good first three: one standing rule per key domain, e.g. "We answer customer questions only from approved documents", "No invoice is paid without a human-authorized `pay` action", "Every release to customers passes Gate GAT-____ first". Each Sentence has exactly three content fields: `statement`, `scope`, `permittedTools`.
2. Open the Sentences page (`src/app/(console)/sentences/page.tsx`) and create the first Sentence via the form (API: `POST /api/sentences`). It enters status `draft` as v1 and receives reference `SEN-0001`. Note the console shows the `content_hash` — SHA-256 over canonical JSON of `{statement, scope, permittedTools}` with tools sorted (BR-SEN-001). Change nothing; just observe it.
3. Submit the Sentence for approval (`POST /api/sentences/[id]/transition`). Status becomes `pending_approval`.
4. Switch to a member with the `reviewer` or `owner` role and approve (BR-SEN-003). The Approval records the decision, a rationale, and binds `approved_version` and `approved_hash` — the approval is pinned to that exact hash, not to "whatever the Sentence says now". The action charges 5 review units (BR-CAP-002); check the Capacity page afterward.
5. Prove immutability and re-approval: revise `SEN-0001` (a wording tweak). The console creates v2 with a new hash and resets status to `draft` (BR-SEN-004); the v1 approval stays bound to v1. Submit and approve v2, then verify on the Sentence detail page (`src/app/(console)/sentences/[id]/page.tsx`) that both versions and both approvals are listed.
6. Open the Audit page and find the events for your Sentence: creation, submission, approval — each with actor and payload in the per-tenant chain.

### Fill-in worksheet

| Field | Sentence 1 | Sentence 2 | Sentence 3 |
|---|---|---|---|
| My sentence: ______ | ______ | ______ | ______ |
| Scope (domain from Module 1) | ______ | ______ | ______ |
| Permitted tools (sorted) | ______ | ______ | ______ |
| Reference | SEN-______ | SEN-______ | SEN-______ |
| v1 content hash (first 8 chars) | ______ | ______ | ______ |
| Approved by (role) | ______ | ______ | ______ |
| v2 hash after revision (if done) | ______ | ______ | ______ |

My sentence, full text: ______________________________________________

### Checkpoint

- The Sentences page shows all three with status `approved`, and the Approval panel shows `approved_version` and `approved_hash` matching the version hash you recorded.
- The Capacity page (or `GET /api/capacity`) shows `sentence_approval` entries of 5 units each in today's ledger; if you hit 429 `CapacityExceededError`, your budget was too small — that rejection is itself correct behavior (BR-CAP-002).
- The Audit page (`GET /api/audit/events`) lists creation, submit and approve events for each `SEN-` reference, and `GET /api/audit/verify` still reports the chain intact.
- Approve a Sentence while signed in as `operator` on purpose: it must fail with 403, because approvals require `reviewer` or `owner` (`requireApprovalRole`).

### Common mistakes

- Writing policy essays. A Sentence is a sentence: one rule, one scope, an explicit tool list. Split compound rules into separate Sentences.
- Editing a Sentence and expecting the approval to carry over. Every content change creates a new version and resets to `draft` (BR-SEN-004); approvals never float.
- Self-approving as a one-person company without recording it. The console records `selfApproval` in the approval payload as a documented residual risk — leave the rationale honest.
- Setting an `expires_at` you will not honor. Approved Sentences past expiry are lazily expired by the system (actor `system`, BR-SEN-005); expired is a state you will meet in Module 12, not a surprise.

---

## Module 5 — Create Your Gates

### Why this module exists

A Sentence says what your company does; a Gate proves it on a given day. Gates turn vague reassurance into a Verdict — pass, warn or fail — computed from checks backed by evidence. The engine is deliberately strict: any FAIL means fail, unknown check types fail closed, and missing evidence is recorded as `skipped` rather than silently ignored. This module has you define a real Gate, collect its evidence, run it, and practice the only escape hatch the console allows: overriding a `warn` with a written rationale. `fail` can never be overridden, and after this module you will know why.

### What you will produce

- One defined Gate (`GAT-0001`) with a named set of checks, tied to your requirements from Module 2.
- One Gate run with a recorded Verdict and evidence; optionally one audited override.

### Prerequisites

- Module 4's approved Sentences (a gate check can reference compliance with them).
- Your `operator` member for running gates and overriding warns; `owner`/`reviewer` not required here.
- Check `templates/gate-checklist.md` — you will fill it in as you go.

### Step-by-step exercise

1. Open `templates/gate-checklist.md` and write your Gate definition before touching the console: name, what release it guards, and 3–5 checks. Each check has a type and the evidence it needs. Derive checks from your Module 2 requirements (for example, "spend under ceiling", "audit chain verified", "required Sentences approved").
2. Create the Gate on the Gates page (`src/app/(console)/gates/page.tsx`, `POST /api/gates`). It receives reference `GAT-0001`. Configure its checks exactly as drafted; if a check type is unfamiliar, leave it out — the engine FAILS CLOSED on unknown check types (BR-GAT-001), so a mis-typed check is a guaranteed fail, not a skipped line.
3. Gather evidence. Two kinds exist (BR-GAT-003): system evidence (audit, capacity, spend, knowledge) is collected live by `collectEvidence` when the run executes; test/build evidence is caller-supplied — you attach it from CI or your own verification commands (`npm test`, `npm run build`, `npm run smoke`).
4. Run the Gate: `POST /api/gates/[id]/run` or the Run button on the Gates page. Inspect the Gate run: every Check shows status, and the aggregated Verdict follows the rule any FAIL ⇒ fail, else any WARN ⇒ warn, else pass. Missing evidence shows `skipped` and passes — so treat `skipped` as a follow-up item, never as a success.
5. Practice the override path once: engineer a `warn` (for example, a warn-band spend condition from Module 8), then override it as `operator` or higher via `POST /api/gate-runs/[id]/override`, writing a real rationale. The override is audited and charges 3 review units (BR-CAP-002). Then try to override a `fail` — the console must refuse (BR-GAT-002).
6. Re-run the Gate after fixing the warn condition and record the clean pass.

### Fill-in worksheet

| Field | My answer |
|---|---|
| Gate name | ______ |
| Guards what release/change | ______ |
| Requirement IDs covered (Module 2) | FR-______, FR-______ |
| Reference | GAT-______ |

| Check # | Check type | Evidence source (live / CI / operator) | Pass condition |
|---|---|---|---|
| 1 | ______ | ______ | ______ |
| 2 | ______ | ______ | ______ |
| 3 | ______ | ______ | ______ |

First run: Verdict ______ · Checks failed ______ · warned ______ · skipped ______.
Override (if used): what I overrode, and why it was safe: ______________________________________________

### Checkpoint

- The Gates page shows `GAT-0001` with at least one Gate run whose Verdict and per-check statuses match your worksheet.
- If you overrode a warn: the Audit page contains the override event with your member id and rationale text, and `GET /api/capacity` shows the 3-unit `gate_override` charge.
- Confirm the fail-closed behavior deliberately: add a check with a type the engine does not know, run the Gate, and verify the Verdict is `fail` with that check failed, not skipped.
- `GET /api/audit/verify` still passes after all of this activity.

### Common mistakes

- Defining checks you cannot supply evidence for. Every check needs a source; an always-`skipped` check is decoration.
- Treating `skipped` as pass in your head. The engine passes a run with skipped checks, which is exactly why your Gate checklist must list evidence owners per check.
- Trying to "override" a fail or asking an agent to do it. Only warn verdicts, only operators and above, always with rationale (BR-GAT-002).
- Bundling unrelated checks into one mega-Gate. Split by decision: one Gate per release or change kind, so a warn points at the thing that actually moved.

---

## Module 6 — Design Your Queue

### Why this module exists

Work your agents cannot do instantly goes through the Queue: Tickets with types, attempts, retries, and — when everything fails — a dead letter that waits for a human. Around the queue sit three protection mechanisms: idempotency (so the same work is never created twice), circuit breakers (so a failing type stops consuming work), and shutters (so a human can stop a type instantly). This module makes you design your ticket types and retry budgets on paper, then break things on purpose with the drill mode so you have seen every sad path before it happens for real.

### What you will produce

- A queue design: ticket types, priority rules, per-type retry budgets and breaker policy.
- Hands-on evidence: created Tickets, a forced dead letter, a recovered ticket, and an observed breaker open/half_open cycle.

### Prerequisites

- Module 3's executor decision (you will create tickets your integration point will "execute").
- Your `operator` member (queue control is operator+).

### Step-by-step exercise

1. Design on paper first. For each ticket type (the `ticket_type` enum in the canon defines what your tenant can use), write: what a Ticket of this type means, its priority rule, its `max_retries`, and its breaker policy. Default mechanics to design around: backoff is exponential, base 60 s × 2^(n−1), capped at 30 minutes (BR-QUE-001), and attempts are 1-based.
2. Create a Ticket on the Queue page (`POST /api/tickets`), passing an `Idempotency-Key`. It receives reference `TIK-0001` and enters the queue. Immediately POST the exact same request with the same key and payload: the console replays the original Ticket and flags `replayed: true` (BR-IDM-001). Then try the same key with a different payload: you must get error 409 `idempotency_conflict` (BR-IDM-002).
3. Advance work with `POST /api/queue/tick` (in production this is scheduled with a cron). Each tick claims work atomically (`FOR UPDATE SKIP LOCKED`, BR-QUE-002), honoring shutters and breakers per type.
4. Force the sad path: run ticks against a ticket whose executor fails, using the drill mode `POST /api/queue/tick?simulate=fail`. Watch attempts accumulate with the backoff schedule, and confirm that once attempts exceed `max_retries`, the ticket becomes a dead letter.
5. Recover the dead letter: `POST /api/dead-letters/[id]/recover` requeues it with a fresh attempt budget and records the recovery in-row (BR-QUE-005). Note the 8-unit `dead_letter_review` charge on the Capacity page. Recover it, break it, and dead-letter it again: a dead letter can be recovered only once.
6. Trip the breaker: with `?simulate=fail`, fail one type 5 times consecutively. The breaker state must go open (BR-QUE-003); after the 5-minute cooldown it allows exactly one probe (half_open) — success closes it, failure reopens it. Try a manual reset and find the audit event.
7. Practice the Shutter: engage it for one type (per-type kill switch, BR-QUE-004), confirm ticks claim nothing of that type, then release it. Both actions are audited with your member id.

### Fill-in worksheet

| Ticket type | Meaning | Priority rule | max_retries | Breaker policy |
|---|---|---|---|---|
| ______ | ______ | ______ | ______ | open → probe after ______ |
| ______ | ______ | ______ | ______ | ______ |

Drill log:

| What I forced | What the console did | Audit event? (Y/N) |
|---|---|---|
| replay with same idempotency key | ______ | ______ |
| 409 conflict (same key, new payload) | ______ | ______ |
| dead letter after ______ attempts | ______ | ______ |
| breaker open at ______ failures | ______ | ______ |
| shutter engaged for type ______ | ______ | ______ |

### Checkpoint

- The Queue page shows your tickets with correct attempt counts and the dead letter section lists the ticket you killed; `GET /api/dead-letters` agrees.
- The Audit page shows: ticket creation, every attempt outcome, dead-letter transition, the recovery, breaker transitions, and both shutter actions.
- Backoff arithmetic check: with `max_retries` 3 and base 60 s, delays are 60 s, 120 s, 240 s — confirm against the attempt timestamps on the ticket.
- Capacity page shows the 8-unit dead_letter_review charge; audit chain still verifies.

### Common mistakes

- Setting `max_retries` out of politeness. Every retry costs 30 more minutes in the worst case; a retry budget is a business decision, not a default shrug.
- Creating tickets without idempotency keys. Retries, webhooks and human double-clicks all duplicate; the key is the cure (BR-IDM-003 also covers write endpoints generally).
- Fixing dead letters by deleting rows. There is no delete; recovery with a note is the only path (see `docs/operations-guide.md`).
- Ignoring a half_open probe result. The probe is the breaker's question "is it better?"; answering it by force-resetting instead of fixing the cause just reopens the circuit.

---

## Module 7 — Govern Your Knowledge

### Why this module exists

The console's answers come only from approved Documents — never from improvisation. Documents are versioned, hashed, chunked, and approval-gated: only chunks of the latest approved version are citable evidence, and archiving removes them immediately. When a question is not supported by evidence, the console refuses with a fixed refusal text instead of inventing content. This module teaches the full document lifecycle and then attacks it with a canary question — one your documents cannot answer — to prove the refusal behavior works on your tenant.

### What you will produce

- One registered, approved Document (`DOC-0001`) with chunk citations visible.
- Two answers: one supported (with citations), one `refused_unsupported`.
- Evidence of the approval-gating rule (archive → evidence disappears).

### Prerequisites

- Module 4 complete (you know the approval flow; documents behave analogously).
- A `reviewer` or `owner` member to approve, and 4 review units of headroom per document review (BR-CAP-002).
- A short real document from your business — a policy, a FAQ, a runbook excerpt.

### Step-by-step exercise

1. Register the Document on the Memory page (`src/app/(console)/memory/page.tsx`, `POST /api/documents`): title, source, and content. It enters `draft` as v1 with reference `DOC-0001`, and the console hashes the content and splits it into chunks by paragraphs (~800 characters, never mid-sentence — BR-MEM-001). Open the document detail page (`src/app/(console)/memory/[id]/page.tsx`) and read the chunk list.
2. Submit for approval and approve as `reviewer`/`owner` (`POST /api/documents/[id]/transition`). This charges 4 review units. From this moment, chunks of v1 are citable evidence.
3. Ask a question the document genuinely answers, via the console or `POST /api/answers`. Record the answer status: `supported`, with up to 5 chunk citations in the format `DOC-0001#v1#c3`. Verify at least one citation actually contains the supporting text.
4. Ask your canary question — something no document covers (a deliberate trap, e.g. "What is our refund rate for 2029?"). The answer must be `refused_unsupported` with the fixed refusal text, and zero citations (BR-MEM-004). The console never improvises; if you ever see a confident answer without citations, stop and investigate.
5. Revise the document: register new content as v2, re-approve it, and ask the same question again. Citations should now stamp `#v2#`, proving only the latest approved version speaks.
6. Prove the gate is real: archive the document (`transition` to archived) and re-ask the answerable question. The console must now refuse — archiving removes evidence immediately (BR-MEM-002). Restore by approving a version again.
7. Try to game it once, on purpose: ask a question that shares words with the document but is not actually answered by it. Note the score behavior — answers are supported only when the best chunk scores at least 0.34 and covers at least 0.5 of your question tokens (BR-MEM-003), under transparent lexical scoring (70% question coverage + 30% specificity).

### Fill-in worksheet

| Field | My answer |
|---|---|
| Document title | ______ |
| Reference / version | DOC-______ / v______ |
| Chunk count | ______ |
| Approved by (role) | ______ |
| Review units charged | ______ |

| Question I asked | Status | Citations returned |
|---|---|---|
| ______ (answerable) | ______ | ______ |
| ______ (canary) | refused_unsupported | none |
| ______ (after archive) | ______ | ______ |

### Checkpoint

- The Memory page shows `DOC-0001` approved with its chunk list; citation ids follow `DOC-XXXX#vN#cM` exactly.
- The canary question returned `refused_unsupported` — this is your tenant's honesty test, and it is the single most important checkpoint in this module.
- After archiving, previously answerable questions refuse; after re-approval, they answer again with fresh citations.
- Audit page shows register, submit, approve, revise and archive events; `GET /api/audit/verify` passes.

### Common mistakes

- Writing documents for a search engine. Scoring is lexical by design — no embeddings in v1 — so write concrete sentences containing the words a real question would use.
- Approving a draft-quality document "just to test". Everything citable becomes evidence for real answers; garbage in, cited garbage out.
- Replacing the whole document instead of versioning it. v2 must go through review too; otherwise you are governing with unapproved text.
- Treating the refusal as a bug and lowering thresholds. 0.34 / 0.5 are the canon's calibrated line between "supported" and "refuse"; tune your documents, not the numbers.

---

## Module 8 — Budget Human and AI Capacity

### Why this module exists

Governance itself costs attention, and agents cost money. The console accounts for both: human governance work charges Review units against a daily budget, and agent spend accumulates Cost entries against a daily ceiling. Both have warn bands, both reject work that would exceed them, and both are stored exactly — money as integer micros, never floats. This module has you set real numbers for your company, feel a rejection on purpose, and learn the correct response: stop, do not raise the ceiling mid-day.

### What you will produce

- Your unit-cost decisions (which activities cost what) and daily budget, with a warn threshold.
- Your spend ceiling and warn band, with Cost entries recorded against it.
- One deliberate budget rejection and one warn-band observation.

### Prerequisites

- Modules 4–7 done, so the ledger already has real charges to inspect.
- `owner` role for settings changes (`GET/PUT /api/settings`).
- Money facts from the canon: default ceiling 50,000,000 micros = $50.00/day, warn band at 80% (BR-CAP-003); default unit costs sentence_approval 5, sentence_rejection 2, document_review 4, dead_letter_review 8, gate_override 3, handover_rehearsal 10, reserved_action_authorization 5 (BR-CAP-002).

### Step-by-step exercise

1. Open the Capacity page (`src/app/(console)/capacity/page.tsx`, `GET /api/capacity`) and read your current day: units used by activity (from the append-only `review_ledger`), status (`ok` / `warn` / `exceeded`), and spend so far. This page is your daily fuel gauge; learn its layout now.
2. Choose your numbers. Start from the canon defaults, then adjust to your reality: if your day is mostly approvals, budget for approvals. Write the decisions in the worksheet: daily review budget, warn threshold, spend ceiling, warn band. Store them in Settings as `owner` (`PUT /api/settings`) so they are documented for the Handover criterion later.
3. Record a real spend: `POST /api/costs` with a Cost entry attributed to provider and model. Money goes in as integer micros (1 unit = 1,000,000 micros); `$1.25` is `1250000`. Enter a float amount on purpose once and observe the boundary rounding (BR-CAP-004) — then never rely on it.
4. Feel the rejection: lower your daily budget in Settings to a value below tomorrow's expected approvals, then attempt an approval you cannot afford. The console must reject the *charge* with `CapacityExceededError` (HTTP 429). Important documented nuance: a governance decision that already succeeded is not rolled back when its charge fails — the ledger stays honest even under misconfiguration.
5. Cross the warn band on purpose: post Cost entries until spend passes 80% of your ceiling and watch the Capacity status flip to `warn`. This status feeds Gate checks (canon BR-CAP-003), so run your Module 5 Gate now and see the spend condition report `warn` — evidence flowing from budget to release decision.
6. Reset your budget and ceiling to your real operating numbers, and record both in `templates/gate-checklist.md` if your Gate checks them.

### Fill-in worksheet

| Decision | Canon default | My value |
|---|---|---|
| Daily review budget (units) | ______ | ______ |
| Budget warn threshold | ______ | ______ |
| Spend ceiling (micros) | 50_000_000 ($50.00/day) | ______ |
| Spend warn band | 80% | ______ |
| sentence_approval units | 5 | ______ |
| dead_letter_review units | 8 | ______ |
| handover_rehearsal units | 10 | ______ |

Spend log:

| Cost entry | Provider / model | Micros | Display |
|---|---|---|---|
| ______ | ______ | ______ | $______ |
| ______ | ______ | ______ | $______ |

Observed 429: activity attempted ______, budget at the time ______ units.

### Checkpoint

- `GET /api/capacity` reflects your chosen budget and ceiling, and today's ledger sums match the activity you actually did (compare against Modules 4–7 counts: approvals ×5, document reviews ×4, gate override ×3, dead-letter review ×8).
- The deliberate 429 happened and is visible in the API response pattern (capacity errors map to HTTP 429 — canon §5).
- Your Gate run shows the spend-based check transitioning pass → warn as you crossed the band.
- Every Cost entry on the page is an integer-micros figure with provider/model attribution; none is a float.

### Common mistakes

- Treating the warn band as decoration. It exists so the Gate layer can say "not today"; if your Gates don't check capacity status, you wired nothing.
- Raising the ceiling mid-day to unblock yourself. The operations guide is blunt: the correct response to a exceeded budget is to stop, not to inflate the budget.
- Thinking in floats. All storage is integer micros; floats are rounded at the boundary, and non-integer micros are rejected outright (BR-CAP-004).
- Forgetting that unit costs are defaults, not laws. They are your settings to own — but every change is a governance decision and belongs in Settings, documented.

---

## Module 9 — Build Operational Continuity

### Why this module exists

Modules 4–8 produced governance objects that describe *what* your company does. None of them says *what you do on a bad day*. That gap is what continuity practice closes, and the console models it as first-class objects: Runbooks (references `RB-0001` and up; `runbooks 1—N rehearsals` in the canon data model) live on the Handover page and are written as checkbox steps — literal `- [ ]` markdown lines — so a rehearsal can tick them one by one. A runbook that exists but has never been rehearsed is decoration, which is why the readiness engine in canon §4 (BR-HND-001) counts two separate facts: a *published* runbook and a *rehearsal within the last 30 days*. Rehearsal is also the moment you discover your runbook is wrong — a step assumes a button that moved, or needs a role you never granted — and it is far better to discover that in a drill than during a real incident. This module makes you write one real runbook, publish it, and rehearse it end-to-end through the console's checkbox form, recording an honest outcome (`pass` or `issues_found`).

### What you will produce

- One runbook (`RB-0001`) with steps written as `- [ ]` checklist lines, published on the Handover page.
- One recorded rehearsal with outcome `pass` or `issues_found`, with notes.
- A verified `lastRehearsedAt` timestamp on the runbook, inside the last 30 days.

### Prerequisites

- Modules 4–8 complete — your runbook will reference real Sentences, Gates and Queue controls.
- Your `operator` member: runbooks are operator+ work per canon §5.
- `templates/runbook-template.md` open for drafting.
- At least 10 review units of headroom — a rehearsal charges 10 units (`handover_rehearsal`, BR-CAP-002).

### Step-by-step exercise

1. Draft on paper first, in `templates/runbook-template.md`. Pick one scenario you will actually face: "recover a dead letter", "a Gate run failed before release", "rotate who approves while I am away". Write the when-to-use line, then steps as `- [ ]` lines, each starting with a verb and naming the page or API route it uses. If a step cannot be ticked ("keep an eye on things"), it is not a step — split it until it is.
2. Create the runbook on the Handover page (`src/app/(console)/handover/page.tsx`, `POST /api/runbooks`). It receives reference `RB-0001` and enters status `draft`. Paste your checklist lines in as `- [ ]` markdown — the rehearsal form renders and ticks them item by item, so the structure matters.
3. Publish it: `POST /api/runbooks/[id]/transition` to `published`. "Published runbook" is readiness criterion 1 of BR-HND-001; a draft does not count, because nobody can be taught from a draft.
4. Rehearse it for real. Open the runbook, work through every checkbox in the form, physically performing each step against the running console as you tick it. Submit the rehearsal with outcome `pass` if every step worked, or `issues_found` with notes naming the broken steps. This charges 10 review units — watch the charge land in the ledger on the Capacity page.
5. Verify `lastRehearsedAt` on the runbook now shows today. The readiness engine requires rehearsal ≤ 30 days, so this timestamp is not trivia; it is a countdown that starts now.
6. If you recorded `issues_found`: fix the runbook text, re-publish, and rehearse again. Never mark a rehearsal `pass` out of optimism — an honest `issues_found` with notes is worth more than a flattering `pass`, because Module 11 reads these facts, not your intentions.
7. Open the Audit page and find the runbook events: creation, the publish transition, and the rehearsal with its outcome and your member id.

### Fill-in worksheet

| Field | My answer |
|---|---|
| Runbook scenario (which bad day it covers) | ______ |
| Reference | RB-______ |
| Number of `- [ ]` checklist steps | ______ |
| Published by (role) | ______ |
| Rehearsal outcome (pass / issues_found) | ______ |
| Issues found (if any) and fix applied | ______ |
| lastRehearsedAt (date) | ______ |
| Review units charged | ______ |

Step inventory — one row per checklist step:

| Step # | Step (first words) | Page or API route it uses | Worked on rehearsal? (Y/N) |
|---|---|---|---|
| 1 | ______ | ______ | ______ |
| 2 | ______ | ______ | ______ |
| 3 | ______ | ______ | ______ |

### Checkpoint

- The Handover page shows `RB-0001` with status `published`, its steps listed as checkbox items, and `lastRehearsedAt` within the last 30 days.
- The rehearsal record shows your outcome (`pass` or `issues_found`) and notes; if `issues_found`, a later rehearsal shows `pass`.
- `GET /api/capacity` shows a 10-unit `handover_rehearsal` charge on the rehearsal day.
- The Audit page lists create, publish and rehearsal events, and `GET /api/audit/verify` still reports the chain intact.

### Common mistakes

- Writing prose runbooks. Only `- [ ]` lines can be ticked in the rehearsal form; paragraphs cannot be rehearsed.
- Rehearsing in your head and submitting the form from memory. Rehearsal evidence is a stored fact; a ticked form for steps you did not perform is a fabricated fact in your own audit chain.
- Publishing a draft because "it is basically done". Criterion 1 counts published runbooks only.
- Ignoring the 30-day clock. `lastRehearsedAt` goes stale silently and fails Module 11's readiness check a month later — the weekly loop in Module 12 exists to prevent exactly that.

---

## Module 10 — Run the Evidence Loop

### Why this module exists

Every action in Modules 4–9 appended events to your tenant's audit chain, but evidence you have never queried, verified and exported is evidence you cannot actually use — after an incident, a dispute or a handover, "it is in the database somewhere" is not an answer. The Evidence Loop has three motions you practice until they are boring. *Search*: the Audit page (`src/app/(console)/audit/page.tsx`, `GET /api/audit/events`) filters the per-tenant chain by resource, event type and actor. *Verify*: `GET /api/audit/verify` recomputes every entry hash — SHA-256 over canonical JSON of `{seq, tenantId, eventType, actorType, actorId, resourceType, resourceId, action, payload, prevHash, createdAt}` (BR-AUD-001) — and checks the prev/entry linkage from genesis (prevHash of 64 zeros) to the newest event. *Export*: `src/services/exports.ts` produces a JSON bundle and a ZIP bundle containing the manifest, the JSON bundle, operational markdown, and a README stamped with the chain digest. The loop closes when the numbers agree: the manifest counts match the page, and the digest matches what verify just told you.

### What you will produce

- Search results for your key references (`SEN-0001`, `GAT-0001`, `RB-0001`).
- A verify call returning `valid: true`, plus one deliberate tamper-detection drill.
- Two export artifacts: the JSON bundle (`?download=true`) and the ZIP bundle, with manifest counts and `chainDigest` checked.

### Prerequisites

- Modules 4–9 done, so the chain holds real events worth finding.
- `auditor`+ role for reads and exports (canon §5) — your `owner` member passes.

### Step-by-step exercise

1. Open the Audit page and search by resource reference. Find every event for `SEN-0001` (create, submit, approve, revise…), then for `GAT-0001` and `RB-0001`. Record the count per reference; you will compare against the export manifest later.
2. Verify the chain: run `GET /api/audit/verify` (the Verify control on the Audit page). It must report `valid: true` — verification recomputes every entry hash and checks linkage; it does not trust the stored hashes.
3. Tamper drill (offline PGlite only, never production): directly UPDATE one event's `payload` in the database, then re-verify. Verification must flip to `valid: false` and name the broken entry. Restore the original payload and confirm `valid: true` again. Note what is *not* protected: the `summary` field is not covered by the entry hash — a documented limitation (canon §8) worth knowing before you lean on summaries in a dispute.
4. Export the JSON bundle: `GET /api/exports/audit?download=true`. Open the file and count the events; the total must match your step-1 counts for the whole tenant.
5. Export the ZIP bundle: `GET /api/exports/bundle.zip`. Unpack it and check the manifest: event counts against the JSON bundle it ships, and the `chainDigest` stamped into the README.
6. Close the loop: re-run verify and compare. The digest binds the bundle to the chain state at export time; if a bundle's digest no longer matches a fresh verify, events were appended *after* the export — which is normal, but it tells you a bundle is a snapshot, not a live view. File both artifacts with the export date.

### Fill-in worksheet

| Field | My answer |
|---|---|
| Events found for SEN-0001 | ______ |
| Events found for GAT-0001 | ______ |
| Events found for RB-0001 | ______ |
| Verify result before tamper drill | valid = ______ |
| Tamper drill: broken entry detected? (Y/N) | ______ |
| JSON bundle event count | ______ |
| ZIP manifest event count | ______ |
| chainDigest (first 12 chars) | ______ |

### Checkpoint

- `GET /api/audit/verify` returns `valid: true` before and after the exports, and the tamper drill demonstrably produced `valid: false` for the modified entry.
- The JSON bundle's event count equals the Audit page total; the ZIP manifest counts match the JSON bundle it contains.
- The `chainDigest` in the ZIP README is present and changes once new events are appended after the export.
- Both artifacts are filed somewhere you can find them without the console.

### Common mistakes

- Exporting without verifying first. A bundle of a broken chain is a souvenir of corruption, not evidence.
- Treating the ZIP's operational markdown and README as decoration. The README carries the digest that makes the bundle self-describing.
- Trusting `summary` fields in a dispute. They sit outside the hash; payloads and identity fields are what the chain protects.
- Exporting once and calling it done. The loop is a habit; Module 12 schedules it weekly.

---

## Module 11 — Rehearse Your Handover

### Why this module exists

The sixth practice — Teach One Person — is enforced, not encouraged. The Handover readiness engine (`src/core/handover-readiness.ts`) computes seven criteria from verifiable facts, and canon BR-HND-001 states the rule plainly: completion is BLOCKED unless all seven are satisfied. The seven: (1) a published runbook; (2) a rehearsal within 30 days; (3) rehearsal evidence; (4) at least one approved sentence; (5) no open dead letters; (6) settings documented; (7) audit chain verified. Every one is checked against data, not against your self-assessment — which is the point. Handovers carry the computed readiness as JSONB, so the record "this company was handover-ready on this date" is itself auditable. Your job here is to read the readiness panel honestly, satisfy anything unmet, and walk a full handover from start to `completed` as `owner`.

### What you will produce

- A readiness panel showing all 7 criteria satisfied, with the fix recorded for each one you had to close.
- A handover (`HND-0001`) taken from start to status `completed`, with its readiness JSONB stored on the record.

### Prerequisites

- Modules 4–10 complete; Module 9's runbook published and rehearsed within the last 30 days.
- Your `owner` member: handover completion and settings-owner actions need `owner` (canon §5); lower roles get 403.
- No open dead letters — recover or resolve any first (Module 6; remember a dead letter can be recovered only once).

### Step-by-step exercise

1. Open the Handover page and read the readiness panel: seven criteria, each met or unmet, each computed from facts. Write the current state in the worksheet before fixing anything — the gap list is the syllabus.
2. Satisfy the unmet ones, cheapest first. *Approved sentence*: Module 4 already gave you three. *Rehearsal ≤ 30 days and rehearsal evidence*: re-rehearse `RB-0001` if `lastRehearsedAt` is stale or the evidence row is missing (Module 9; 10 units). *Audit chain verified*: run `GET /api/audit/verify` (Module 10). *No open dead letters*: recover or accept them in the Queue.
3. Document your settings: open the Settings page as `owner` and use **Mark settings as documented** to record that the operating settings (`GET/PUT /api/settings`, JSONB under key `operating`) are current and explained. If your settings still hold placeholder text from Module 1, fix that first — marking garbage documented is worse than leaving the criterion open.
4. Attempt completion early, on purpose, while any criterion is still unmet: start the handover (`POST /api/handovers`), try to complete it, and observe the block. This is the drill that proves the rule — completion is refused while facts are missing.
5. Start the real handover as `owner` (`POST /api/handovers`). It receives reference `HND-0001`, and the engine computes readiness at that moment and stores it on the handover.
6. Complete it (`POST /api/handovers/[id]`) once all seven criteria are satisfied. Status becomes `completed`, and the readiness JSONB — all seven criteria with their supporting facts — is preserved on the record.
7. Find the audit events for start and completion. Export or screenshot nothing extra: the handover record and its readiness JSON are the evidence, and the chain proves nobody edited them afterward.

### Fill-in worksheet

| # | Readiness criterion | Met at start? | What I did to satisfy it | Fact that now proves it |
|---|---|---|---|---|
| 1 | Published runbook | ______ | ______ | RB-______ |
| 2 | Rehearsal ≤ 30 days | ______ | ______ | lastRehearsedAt ______ |
| 3 | Rehearsal evidence | ______ | ______ | ______ |
| 4 | ≥ 1 approved sentence | ______ | ______ | SEN-______ |
| 5 | No open dead letters | ______ | ______ | ______ |
| 6 | Settings documented | ______ | Mark settings as documented | ______ |
| 7 | Audit chain verified | ______ | ______ | valid = ______ |

Handover log:

| Field | My answer |
|---|---|
| Reference | HND-______ |
| Started at (date, by role) | ______ |
| Blocked-completion attempt observed? (Y/N) | ______ |
| Final status | ______ |
| Criteria satisfied at completion | ______ of 7 |

### Checkpoint

- The Handover page shows `HND-0001` with status `completed` and its stored readiness JSONB listing all 7 criteria as satisfied, each backed by a fact.
- The premature-completion attempt (step 4) was refused while a criterion was unmet — you saw the block, not just read about it.
- Only `owner` could complete it: repeat the completion call as `operator` and confirm 403.
- Audit events for start and completion exist, and `GET /api/audit/verify` still passes.

### Common mistakes

- Writing the readiness panel's conclusions by hand. The criteria are computed; "fixing" readiness with documents the engine never reads changes nothing.
- Rehearsing the wrong runbook, or a draft one. Criterion 1 says published; criteria 2–3 tie to that runbook's rehearsal.
- Marking settings documented while `expires_at` fields or budgets in Settings are stale. The flag records a claim you make; keep it true.
- Treating completion as the end of continuity. The 30-day rehearsal clock keeps ticking — Module 12's weekly loop is how it stays green.

---

## Module 12 — Your First Operating Week

### Why this module exists

Every previous module was a first time. Operations is the opposite: the same small motions, repeated when nothing is wrong, so that the day something *is* wrong you notice immediately. This module installs two loops. The *daily sweep* takes 10–20 minutes and reads the console the way a pilot reads instruments — five stations in fixed order: overview tiles, queue, sentences, memory canary, audit verify. Fixed order matters; it turns a vague "check the console" into a drill you can run half-asleep, and each station has a known-good answer, so drift is visible. The *weekly loop* does the heavier work a daily sweep would waste time on: run the Gate, rehearse a runbook, export and file the evidence bundle. The week ends with a self-assessment checklist, and the fill-in log is the deliverable — a written week of operations is the difference between "I know how it works" and "I have run it".

### What you will produce

- Five completed daily sweep log entries, one per operating day.
- One completed weekly loop record: a gate run, a rehearsal, an export.
- A finished self-assessment checklist with every box ticked and dated.

### Prerequisites

- Modules 1–11 complete; your Gate (`GAT-0001`), runbook (`RB-0001`) and canary question from Modules 5, 9 and 7.
- Review budget with weekly headroom — at least 10 units for the rehearsal (check your Module 8 numbers).
- Five consecutive working days with 15 minutes each. Pick a real week and commit to it.

### Step-by-step exercise

**The daily sweep — repeat every day, same order, and fill the log table immediately after:**

1. *Overview tiles* (`GET /api/overview`): sentence, gate, ticket, document and handover counts against yesterday's. Any unexplained jump is today's first question.
2. *Queue*: dead letters must be zero (or a known one with a plan), breaker states `closed`, and no shutter left engaged from yesterday's work.
3. *Sentences*: scan for status changes — lazily expired sentences (actor `system`, BR-SEN-005) appear here without anyone acting; decide renewal (BR-SEN-006) or accept expiry deliberately.
4. *Memory canary*: ask your Module 7 canary question. The only correct answer is `refused_unsupported` with zero citations (BR-MEM-004). If it suddenly answers, evidence got in that should not exist.
5. *Audit verify*: run `GET /api/audit/verify`; it must say `valid: true`. If it does not, stop all other work — a broken chain outranks every other item on this list.

**The weekly loop — run once this week:**

6. Run the Gate (`POST /api/gates/[id]/run`) and record the verdict; treat any `warn` as a work item and any `fail` as a stop.
7. Rehearse one runbook end-to-end (10 review units) — this keeps `lastRehearsedAt` inside the 30-day readiness window.
8. Export the ZIP bundle (`GET /api/exports/bundle.zip`), check the manifest counts and `chainDigest`, and file it with the week's date.

**Then the self-assessment:** complete the checklist at the end of this module honestly; anything unticked is next week's first job.

### Fill-in worksheet

Daily sweep log — one row per day:

| Day | Date | Overview delta noted | Dead letters | Breakers | Sentence changes | Canary result | Verify | Sweep minutes |
|---|---|---|---|---|---|---|---|---|
| 1 | ______ | ______ | ______ | ______ | ______ | ______ | ______ | ______ |
| 2 | ______ | ______ | ______ | ______ | ______ | ______ | ______ | ______ |
| 3 | ______ | ______ | ______ | ______ | ______ | ______ | ______ | ______ |
| 4 | ______ | ______ | ______ | ______ | ______ | ______ | ______ | ______ |
| 5 | ______ | ______ | ______ | ______ | ______ | ______ | ______ | ______ |

Weekly loop:

| Motion | Reference / artifact | Result | Units or digest |
|---|---|---|---|
| Gate run | GAT-______ | verdict ______ | checks failed ______ |
| Runbook rehearsal | RB-______ | outcome ______ | ______ units |
| Export | bundle.zip, date ______ | manifest counts match? (Y/N) | chainDigest ______ |

Self-assessment:

- [ ] I completed the sweep on all five days, in order, filling the log the same day.
- [ ] Every sweep ended with `valid: true`, or I stopped and escalated instead of continuing.
- [ ] The canary refused on every day it was asked.
- [ ] The weekly Gate run verdict is recorded, and any `warn` has a follow-up noted.
- [ ] The weekly rehearsal is recorded and `lastRehearsedAt` is inside 30 days.
- [ ] This week's ZIP export is filed, with manifest counts checked against the bundle.
- [ ] Nothing on any day was resolved by raising a budget, ceiling or threshold.

### Checkpoint

- All five log rows are filled with real dates and real values, not copies of day one.
- `lastRehearsedAt` on `RB-0001` is this week, and the Handover readiness panel still shows all 7 criteria met.
- The week's ZIP bundle is filed outside the console and its `chainDigest` matches the export of record.
- Your review ledger for the week shows the rehearsal's 10 units and nothing you cannot explain line by line.

### Common mistakes

- Skipping stations when "nothing changed". The sweep exists precisely to catch what you did not know changed.
- Copying yesterday's log row. Five identical rows fail this module; the drill is noticing small drift.
- Letting the rehearsal slip a week. Day 31 silently breaks handover readiness — and you re-learn that lesson in Module 11 the hard way.
- Fixing a `warn` verdict by ignoring it. The Gate exists to make ignoring expensive later.
