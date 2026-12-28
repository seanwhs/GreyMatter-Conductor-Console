# Greymatter: Running an AI Company Under Human Control — The Conductor Console Book

**Version:** 1.0 · **Publication date:** 2026-12-28 · **Status:** Reviewed

| Field | Value |
|---|---|
| Title | Greymatter: Running an AI Company Under Human Control — The Conductor Console Book |
| Version | 1.0 |
| Publication date | 2026-12-28 |
| Status | Reviewed (checked against `publications/SYSTEM-REFERENCE.md`; not yet independently Verified against the implementation) |
| Intended audience | Founders and solo operators running AI-driven work, engineers building governance into agent systems, technical reviewers who want to know exactly what Greymatter does and does not do |
| Scope | The complete Greymatter Conductor Console: the idea, the six operating practices, the engineering behind them, the build, and the daily operation of a one-person AI company. Covers the implemented v1 system as defined in the canon, including its honest boundaries (canon §8) |

**Revision history**

| Version | Date       | Status   | Notes                     |
|---------|------------|----------|---------------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication       |

---

## Preface

Most software that promises to "run your company with AI" is a demo wearing a suit. Greymatter Conductor Console is the opposite kind of project: a working, tested governance and operations console whose entire reason to exist is to keep a human in charge of AI workers — not as a slogan, but as invariants written into the database schema, the API contract, and a tamper-evident audit chain.

This book is the complete account of that system. It is written for three readers at once. If you are an operator, Parts I, II and V tell you how to run an AI company under human control, day after day. If you are an engineer, Parts III and IV walk the real implementation — file by file, table by table, rule by rule — of a Next.js 16 / PostgreSQL codebase in `src/`. If you are a skeptic, good: this book is written to be checked. Every governance claim is tied to a numbered rule (BR-SEN-001 through BR-HND-001), every number to the canon, and every claim of capability stops where the code stops.

That last point deserves one paragraph of honesty up front. Greymatter v1 has no real provider integrations: the ticket executor and the reserved-action effect are declared integration points, not shipped connections to email or payment providers. Memory is lexical, not vector-based, and that is a deliberate design choice, not a missing feature. There is one member per tenant, no automated member provisioning, and the audit chain does not cover one human-readable field. Where this book reaches those edges, it says so, in the same words every time: *Planned (not implemented in v1)*, or a reference to canon §8. A book about governance that overstated its own system would be a bad omen about the system.

Read Part I if you want the argument. Read Part II if you want to operate. Read Parts III and IV if you want to build. Read Part V if you want to keep it running without burning out. The appendices are the reference shelf: commands, API surface, all 32 governance invariants, the glossary, and the evidence bundle format.

---

## Table of contents

**Part I — The Idea**

- Chapter 1 · The One-Person Company
- Chapter 2 · The Problem with Unbounded Autonomy
- Chapter 3 · Designing a Human-Controlled AI Company
- Chapter 4 · The Six Practices of Greymatter

**Part II — The Practices**

- Chapter 5 · Own the Sentence
- Chapter 6 · Conduct the Vibe
- Chapter 7 · Remember the Queue
- Chapter 8 · Cage the Memory
- Chapter 9 · Release the Boy
- Chapter 10 · Teach One Person

**Part III — The Engineering**

- Chapter 11 · Product and Requirements Engineering
- Chapter 12 · System Architecture
- Chapter 13 · Database Architecture
- Chapter 14 · Authentication and Authorization
- Chapter 15 · Cryptographic Integrity
- Chapter 16 · Reliable Distributed Workflows
- Chapter 17 · Evidence-Based Knowledge Systems

**Part IV — The Build**

- Chapter 18 · Establishing the Development Environment
- Chapter 19 · Building the Interface
- Chapter 20 · Implementing Governance
- Chapter 21 · Implementing Operations
- Chapter 22 · Testing and Security
- Chapter 23 · Deployment and Production Operations

**Part V — The Operation**

- Chapter 24 · A Daily Operating Rhythm
- Chapter 25 · Handling Failures and Exceptions
- Chapter 26 · Measuring Governance Effectiveness
- Chapter 27 · Scaling Beyond One Person
- Chapter 28 · The Future of Governed AI Operations

**Appendices**

- Appendix A · Command reference
- Appendix B · API quick reference
- Appendix C · The BR-* rule catalog
- Appendix D · Glossary
- Appendix E · Evidence bundle format

---

# Part I — The Idea

## Chapter 1 · The One-Person Company

Somewhere between "AI does everything" and "a human checks every keystroke" there is a workable company, and this book is about building and running it. The premise of Greymatter is deliberately modest on the human side and deliberately ambitious on the machine side: one person — the owner — operates a company whose workforce is largely artificial. Agents draft, execute, summarize, and propose. The human sets standing instructions, approves what matters, budgets attention and money, and reads an audit trail that cannot quietly rewrite itself. Everything in the Greymatter Conductor Console exists to make that division of labor real rather than aspirational.

The word "company" is doing real work here. A company is not a chat transcript. It has standing commitments ("we refund within 30 days"), quality bars before anything ships, a work queue with retries and failure handling, institutional knowledge that can be cited, a budget, and — critically for a one-person firm — a way to hand the whole thing to someone else when the founder is unavailable. Chat products have none of those things, because chat ends when the window closes. Greymatter is built as a set of durable records in PostgreSQL: 28 tables covering Sentences, Gates, Tickets, Documents, capacity ledgers, runbooks, handovers, and an append-only audit chain. When you close the browser, the company persists. When an agent finishes a task, the record of what it did, under whose authority, and at what cost persists too.

The console itself is a Next.js 16 application you can see in `src/app/(console)/`: pages for sentences, gates, queue, memory, capacity, reserved actions, runbooks and handover, plus an audit view and settings. Each page is a window onto one practice. There is no "agent chat" page, and that absence is the thesis of the product in miniature: the interesting object in a governed AI company is not the conversation, it is the decision. Who approved instruction v3? Did gate run GAT-0001 pass with live evidence, or did someone override a warning? Was that payment request authorized by a human who typed a per-resource confirmation phrase, or did an agent authorize itself? Those are database rows, not chat bubbles.

A concrete opening day, to make this less abstract. The owner logs in (Clerk in production; a deterministic dev identity in development via the `gm_dev_member` cookie). The overview page, backed by `GET /api/overview`, shows the state of the company: open tickets, breaker states, today's review budget, spend against the daily ceiling, and whether the audit chain verified on the last check. The owner's first act is writing a Sentence — a standing instruction such as "Refund requests under $50 are approved automatically; anything above requires my typed confirmation." That Sentence becomes `SEN-0001` v1, hashed with SHA-256 over canonical JSON in `src/core/canonical.ts`. It is a draft until a human with the reviewer or owner role approves it, and the approval binds the exact version hash — not the idea of the instruction, but those exact bytes.

Then the machine side starts. Agents file tickets into the queue (`POST /api/tickets`), and a worker — a scheduled call to `POST /api/queue/tick` — claims work, executes it through a declared integration point, and records every attempt. When something fails five times, it becomes a dead letter, and dead-letter review costs the owner eight review units, because reading a failure is the most expensive attention a one-person company spends. When an agent asks the knowledge base a question, the answer either cites approved document chunks (`DOC-0001#v1#c3`) or refuses with a fixed refusal text. There is no third option, because the third option is improvisation, and improvisation is the failure mode this entire system exists to prevent.

If you have read about AI agent frameworks, much of this will sound unfamiliar in a useful way. There is no autonomous planner with a goal and a long leash. There is no "trust score" for agents, no vector store of everything ever said. Instead there are six practices — Own the Sentence, Conduct the Vibe, Remember the Queue, Cage the Memory, Release the Boy, Teach One Person — each small enough to explain at dinner, each backed by numbered invariants and tests. The test suite is real: 13 files, 122 tests (70 pure-engine, 52 integration) running against actual SQL on an embedded Postgres, with real migrations. When this book says the console refuses an unsupported answer, that is not marketing; it is `tests/integration-memory.test.ts`.

The rest of this book takes you from the argument (Part I), through the six practices as lived experience (Part II), down into the engineering (Part III), through the build itself (Part IV), and finally into the long, quiet discipline of daily operation (Part V). One person can run this. The system's job is to make sure one person never has to run it perfectly.

## Chapter 2 · The Problem with Unbounded Autonomy

Before describing the cure, spend a chapter on the disease. "Unbounded autonomy" means an AI worker that can decide what to do, when, with what authority, and with no structural stop between its conclusion and its effect on the world. Every failure below is a pattern that appears in real deployments, and each one is a shape of the same mistake: trusting a probabilistic text generator with an authority that only a deterministic system should hold.

**Failure 1 — Instruction drift.** A standing instruction lives in a system prompt or a notes file, edited informally, with no version, no approval, and no record of who changed what. Three weeks later nobody can say which wording was in force when the agent sent the wrong email. The fix is not "be careful"; it is making instructions versioned, hashed records whose changes require re-approval — which is exactly the Sentence model of Chapter 5 (BR-SEN-002, BR-SEN-004).

**Failure 2 — Confident fabrication.** An agent asked "what is our refund policy?" answers fluently from the shape of its training data, and the answer is plausible, specific, and wrong. Downstream, a customer is told a policy that does not exist. Greymatter's countermeasure is structural: answers must be supported by citations to approved document chunks, with lexical scoring thresholds (best chunk at least 0.34 and covering at least half the question's tokens), or the system returns `refused_unsupported` with fixed refusal text (BR-MEM-003, BR-MEM-004). Refusal is a feature, not an error.

**Failure 3 — Duplicate side effects.** A network timeout makes an agent retry a "send invoice" action; the recipient gets two invoices; nobody can prove which send was intentional. Distributed-systems engineers solved this decades ago with idempotency keys; most agent stacks simply omit them. Greymatter applies idempotency at two layers: ticket creation replays the original ticket on identical payload (BR-IDM-001), and every write endpoint honors an `Idempotency-Key` header with snapshot replay and a 409 conflict on payload mismatch (BR-IDM-002, BR-IDM-003).

**Failure 4 — Retry storms and poison queues.** A failing task type is retried aggressively until the queue, the budget, and the operator's patience all burn. Greymatter bounds this three ways: exponential backoff (60 seconds doubling, capped at 30 minutes), a hard attempt budget after which the ticket becomes a dead letter, and a circuit breaker that opens after 5 consecutive failures of one type, sends a single probe after a 5-minute cooldown, and only closes on probe success (BR-QUE-001, BR-QUE-003). A manual per-type shutter sits above all of it for the moments when the correct retry count is zero (BR-QUE-004).

**Failure 5 — Irreversible actions without a human token.** The most dangerous failure, and the most common in demos: the agent can send, delete, and pay on its own authority. Greymatter reserves those three verbs constitutionally. Anyone — including an agent through the API — may *request* a reserved action, but only a human may *authorize* one, and authorization requires typing a per-resource phrase such as `PAY INVOICE INV-2026-001` (BR-RES-001 through BR-RES-004). The phrase binds verb, resource type, and resource id together, so a stale or misdirected confirmation cannot match. Agents trying to authorize are rejected in code, not by prompt politeness.

**Failure 6 — Silent cost runaway.** An agent loops on a task, each iteration costing tokens and API calls, and the first human to notice is the finance team. Greymatter measures both sides of the ledger daily: review units for scarce human attention (charge-before-accept: an approval costs 5 units, and an action that would exceed the budget is rejected with HTTP 429), and spend in integer micros against a default daily ceiling of $50.00 with a warning band at 80% (BR-CAP-001 through BR-CAP-004). Money is never a float, because money that is a float is eventually money that is wrong.

**Failure 7 — Audit opacity.** "The logs are in the agent framework dashboard" is not an audit trail; it is an alibi. Records can be edited after the fact, and there is no way to prove they were not. Greymatter writes an audit event in the same transaction as every mutation, chains each entry's hash to the previous one per tenant (genesis `prev_hash` is 64 zeros), and ships a verification endpoint that recomputes every hash (`GET /api/audit/verify`) (BR-AUD-001, BR-AUD-002). Tampering with payload or identity fields is detectable by construction.

**Failure 8 — Knowledge and bus-factor collapse.** The company's memory is a chat history nobody can cite, and its procedures live in the founder's head. One sick week and the operation stalls. Greymatter keeps knowledge as versioned, approved, chunked documents and procedures as runbooks that must be *rehearsed* within 30 days before a handover can complete; the handover readiness check computes seven criteria from verifiable facts and blocks completion until all seven pass (BR-HND-001, BR-MEM-001, BR-MEM-002).

| Failure | Shape of the damage | Greymatter countermeasure |
|---|---|---|
| Instruction drift | Nobody knows which rule was in force | Sentences + versioned approvals (BR-SEN-*) |
| Fabrication | Plausible, wrong answers reach customers | Citations or refusal (BR-MEM-003/004) |
| Duplicate effects | The same action fires twice | Idempotency at API and ticket layers (BR-IDM-*) |
| Retry storms | Budget and patience burn on a broken type | Backoff, dead letters, breaker, shutter (BR-QUE-*) |
| Unguarded verbs | send / delete / pay without a human | Reserved actions + typed confirmation (BR-RES-*) |
| Cost runaway | Spend and attention quietly explode | Review budget + micros ceiling (BR-CAP-*) |
| Audit opacity | History can be edited invisibly | Transactional hash chain (BR-AUD-*) |
| Bus factor | The company lives in one head | Runbooks, rehearsals, readiness (BR-HND-001) |

Notice what all eight countermeasures have in common: none of them is "make the model smarter" or "add a better prompt." They are all structures around the model — records, thresholds, budgets, chains — implemented in ordinary TypeScript and SQL that you can read and test. That is the quiet claim of this book: AI safety at company scale is mostly ordinary software engineering, applied relentlessly, in the places where improvisation used to be able to enter.

## Chapter 3 · Designing a Human-Controlled AI Company

Every system answers a question it never states out loud: where does authority sit? In most agent frameworks the answer, read from the code rather than the marketing, is that authority sits with the model. The model decides what to do next; the framework obliges; the human appears, if at all, as a notification recipient. Greymatter starts from the opposite premise and holds it without exception: **authority for consequential actions stays human**, and the system's entire architecture exists to make that division enforceable rather than aspirational. The model may draft, propose, execute delegated work, and summarize. It may not decide, on its own authority, to send, delete, or pay — and "may not" here means a code path that returns an error, not a guideline in a prompt.

"Consequential" has a precise meaning in this codebase. Three verbs are reserved constitutionally: `send`, `delete`, and `pay` (BR-RES-001). Anyone — including an agent calling the API — may *request* a reserved action, and requests are welcome, because requests are how work surfaces to the surface where a human can see it. But only a human may *authorize* one, and the authorization path rejects agent and system actors in code, before any prompt is consulted (BR-RES-002). Authorization itself requires typing a per-resource phrase such as `PAY INVOICE INV-2026-001`, which binds verb, resource type, and resource id together, so a stale confirmation for one invoice cannot be replayed against another (BR-RES-003). Execution then requires status `authorized` inside an unexpired 24-hour window, and every transition is audited with the human actor attached (BR-RES-004). Notice what this design assumes: the agent will be competent, and the human will still decide.

The second design decision is that the console is a **control plane, not a cockpit**. A cockpit implies continuous operation: hands on the yoke, attention on every maneuver. Greymatter does not want your continuous attention; it wants your decisive attention, applied at the moments the system has been engineered to make cheap and legible. That is why there is no agent-chat page in `src/app/(console)/`, and why the pages that do exist — sentences, gates, queue, memory, capacity, reserved actions, runbooks and handover, audit, settings — are each a window onto one class of decision. You steer the company by editing the records that define authority: approve a version, engage a shutter, recover a dead letter, authorize a payment. The conversation is not the interesting object. The decision is.

Under that philosophy sit four engineering principles, and each is a bet that ordinary software discipline is enough.

The first is **pure engines**. Every piece of decision logic that governance depends on lives in `src/core/` as a pure function: `canonical.ts` for hashing, `gate-engine.ts` for verdicts, `queue-policy.ts` for backoff and breaker transitions, `memory-engine.ts` for scoring, `capacity-engine.ts` for budgets, `handover-readiness.ts` for readiness criteria, `audit-chain.ts` for hash chaining, `reserved-actions.ts` for typed confirmations, `idempotency.ts` for replay. Pure means no database, no network, no clock reads — time and inputs arrive as arguments. The payoff is testability with a capital T: 70 of the system's 122 tests are pure-engine tests that run in milliseconds against nothing but functions, which means each rule can be pinned exhaustively rather than spot-checked. The service layer in `src/services/` wraps each engine with tenancy, roles, and transactions; the engine never knows a database exists, and the database never improvises a rule.

The second is **fail-closed**. Wherever the system does not know, it refuses, and the refusals are structural rather than polite. A gate check of an unknown type fails closed (BR-GAT-001), so a check type added next quarter cannot silently pass by default. A knowledge query that lacks sufficient evidence returns `refused_unsupported` with fixed refusal text rather than an improvised answer (BR-MEM-004). An agent attempting to authorize a reserved action is rejected outright (BR-RES-002). A governance action that would exceed the review budget is refused with HTTP 429 (BR-CAP-002). In every case the open path is opt-in and the closed path is the default, because in a one-person company the dangerous failure is not the feature that does not work — it is the feature that works when it should not.

The third is **audit everything**. Every mutation writes an audit event in the same database transaction as the change itself (BR-AUD-002), so there is no window in which the state moved and the record did not. Each event chains to the previous one per tenant: `entry_hash` is SHA-256 over canonical JSON of the sequence number, actor, resource, action, payload, previous hash, and timestamp, with the tenant's first entry pointing at a genesis `prev_hash` of 64 zeros (BR-AUD-001). `GET /api/audit/verify` recomputes every hash in the chain and reports breakage; `GET /api/exports/bundle.zip` ships the whole evidence bundle with the chain digest printed in its README. The honesty clause matters too: the human-readable `summary` field is not covered by the entry hash — payload and identity fields are — and this book says so every time the chain is mentioned (canon §8). An audit trail that overclaimed its own integrity would be worth exactly nothing.

The fourth is **budgets for attention and money**. Scarcity is modeled as data, not as a feeling. Human attention is priced in review units, charged to an append-only ledger against a daily budget of one row per tenant per day (BR-CAP-001, BR-CAP-002). Machine spending is recorded as cost entries in integer micros, attributed to provider and model, summed daily against a ceiling (BR-CAP-003, BR-CAP-004). Chapter 9 gives this practice its full treatment; here it matters as a principle: a control system the operator cannot afford to operate is a control system that will eventually be switched off, so affordability is an invariant, not a hope.

Now the negative space, because "human-controlled" is a phrase that attracts exactly the wrong interpretations. It does **not** mean a human clicks approve on every action. Agents execute delegated work continuously — tickets are claimed, attempts recorded, answers grounded in citations — with no human in the loop for any of it. It does **not** mean autonomy theater, the pattern where a "human approval" checkbox exists but the approver has no context, no evidence, and ninety seconds of attention to spend on it. In Greymatter an approval is a chargeable, audited, hash-bound act with the evidence attached, because a meaningless approval is worse than none: it launders the agent's decision through a human's cursor. It does **not** mean the illusion of separation of powers, either. This is a one-person company, so the same brain wears auditor, reviewer, operator, and owner — but the hats remain distinct. The console still refuses to let the operator role approve a sentence; it still demands the typed phrase from a human hand; it still records self-approval as `payload.selfApproval`, an honestly documented residual risk rather than a pretended control (BR-SEN-003). And it does **not** mean surveillance after the fact, because watching a dashboard is not control. Control is the ability to define authority in advance (Sentences), verify it in the middle (Gates), bound it continuously (Capacity), and revoke it cleanly (revocation, shutters, expiry). Everything else in this book is machinery for those four verbs.

With the philosophy fixed, the rest of Part I describes the six practices that carry it.

## Chapter 4 · The Six Practices of Greymatter

A governance system that cannot be held in one head will not be held at all. Greymatter could have organized itself around database tables, API endpoints, or agent lifecycle events; instead it organizes around six practices, each small enough to explain at dinner and each load-bearing enough to be backed by numbered invariants and a test file. Own the Sentence. Conduct the Vibe. Remember the Queue. Cage the Memory. Release the Boy. Teach One Person. The names are mnemonic on purpose: an operator under pressure should be able to recite the whole constitution from memory, and then find every clause waiting as a page in the console.

Each practice maps to one console module, one service, and one pure engine, and the mapping is worth memorizing because it is how you will navigate both the product and the code:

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

The layering repeats everywhere, and once you see it you can predict how any feature is built. A page in `src/app/(console)/<module>/page.tsx` renders the records; server actions in `src/app/actions/` handle form submits; a service in `src/services/` enforces tenancy, roles, validation, and the audit write; a pure engine in `src/core/` makes the actual decision. The engine is where the invariant lives, which is why the invariants are testable without a database, and the service is where the invariant becomes unavoidable, which is why they hold in production and not just in tests.

The mapping is also the navigation manual for everything that follows. When something in the console surprises you, the descent is always the same three steps: start at the page the surprise appeared on (`src/app/(console)/<module>/page.tsx`), find the server action or API route that wrote the row, and land in the service that enforced the rule — at which point the invariant itself will be sitting in `src/core/` as a function you can call with two arguments and a clock. Parts III and IV of this book follow exactly that descent, module by module, until every cell of the table above has been walked. And notice what the table does *not* contain: there is no row for "the agent framework," because there is no agent framework to point at. Agents reach the system through the same API surface the human uses, under the same tenancy, subject to the same roles, priced by the same budgets. The map has no territory reserved for the machine to rule itself; every row is a practice a human owns.

**Own the Sentence** is the practice of writing standing instructions as versioned, hashed, human-approved records. A Sentence is the atom of authority: the statement ("refunds under $50 are approved automatically"), the scope it applies to, and the tools agents may use under it. Nothing an agent does is authorized by a vibe or a system prompt that anyone can edit; it is authorized by an approved Sentence version whose exact bytes are pinned by hash.

**Conduct the Vibe** is the practice of replacing the release manager's gut feeling with deterministic checks. A Gate is a named checklist of checks; a Gate run executes them against collected evidence and produces a verdict of pass, warn, or fail per check. Warnings can be overridden by a human with a written rationale; failures cannot be overridden at all. The vibe still exists — a human conducts it — but it must be conducted in public, on the record, one check at a time.

**Remember the Queue** is the practice of treating every commitment as a durable row rather than an intention. Tickets persist before anything executes, attempts are recorded per try, failures back off exponentially and then become Dead letters that stay visible until a human recovers or abandons them. The queue's promise is simple: nothing the company said it would do can quietly stop existing.

**Cage the Memory** is the practice of allowing answers only from approved, citable knowledge. Documents are versioned and chunked into stamped pieces (`DOC-0001#v1#c3`); only chunks of approved documents are citable; a question either earns supported citations under transparent lexical scoring or receives a fixed refusal. The cage is not a limitation on what the company may know — it is a limitation on what the company may say without receipts.

**Release the Boy** is the practice of budgeting the two resources that actually run out: your attention and your money. Review units are charged before governance actions are accepted, against a daily budget; spending is recorded in integer micros against a daily ceiling with a warning band. The name is deliberate: releasing the workforce into the world is the whole point of the company, and the budget is what makes the release safe to leave running overnight.

**Teach One Person** is the practice of making the company operable by someone who is not you. Runbooks carry executable `- [ ]` checklists, rehearsals prove the runbook works, and a Handover cannot complete until seven readiness criteria — each computed from verifiable facts, not attested intentions — are all satisfied at once.

Around the six runs a **cross-cutting evidence layer**. The audit service (`src/services/audit.ts`) writes the hash-chained event stream inside every mutation; the exports service (`src/services/exports.ts`) turns that stream into the JSON audit export and the ZIP evidence bundle with its chain digest; the reserved-action service (`src/services/reserved.ts`) enforces the human-only verbs from Chapter 3; and settings plus the overview (`src/services/settings.ts`, `src/services/overview.ts`) give the operator one page that answers "what is the state of the company right now?" The evidence layer is what makes the practices more than habits: a practice you can prove you followed is a control, and a practice you merely remember following is a story.

The practices also interlock mechanically, and the interlocks are the real architecture. Sentences authorize agents — a ticket executes under the authority of an approved version. Gates verify — before a release or a state transition is trusted, a run checks audit integrity, capacity status, spend status, and knowledge coverage against live evidence. The queue commits — the work the other practices agree to happens as tickets with attempts, retries, and dead letters. Memory grounds — whatever the work says to customers must cite approved chunks or refuse. Capacity limits — every approval, override, review, rehearsal, and authorization charges the ledger, and every dollar of provider spend lands in `cost_entries`. Handover transfers — and its seven readiness criteria are just the six other practices measured: an approved sentence, a verified chain, no open dead letters, documented settings, a rehearsed runbook. Follow one refund request through the day and you touch all six: an email becomes a Ticket; the agent drafts the reply from Memory; the refund above the threshold becomes a reserved action awaiting a typed phrase; the gate run confirms the audit chain verifies before the release ships; the reviewer's approval charges five review units; and next month's handover rehearsal walks the whole path as evidence. That is the design in one sentence: six small practices, wired to each other through records, so that the company can only operate in ways that leave proof.

Part II now takes the practices one at a time, in the order you would actually meet them.

# Part II — The Practices

## Chapter 5 · Own the Sentence

Everything an agent is allowed to do traces back to a Sentence. A Sentence is a standing instruction — the durable, governing form of the things founders otherwise leave in a system prompt or a notes file — and it carries three fields that make it machine-checkable: the `statement` itself, the `scope` it governs, and the `permittedTools` agents may exercise under it. "Refund requests under $50 are approved automatically; anything above requires my typed confirmation" is a Sentence. "Be helpful and careful" is not, because it cannot be verified, and an instruction that cannot be verified cannot be enforced — only regretted.

The first property is immutability of versions (BR-SEN-002). Content never changes in place: every change creates a new version row, and existing versions are never edited. This sounds bureaucratic until you remember what it replaces, which is a prompt file whose history is `ctrl+z` and folklore. When a dispute arises — which wording was in force when that email went out? — the answer is a row, not an argument.

The second property is deterministic hashing (BR-SEN-001). Each version's `content_hash` is SHA-256 over canonical JSON of exactly `{statement, scope, permittedTools}`, computed by `src/core/canonical.ts`. Canonicalization is the quiet hero: object keys are sorted, and `permittedTools` is sorted, so the hash of a version is independent of the order in which the fields or tools happened to be supplied — a property the tests in `tests/canonical.test.ts` pin down explicitly. Two approvals that display the same text but hash differently are different instructions, and the system can tell you so in 64 hexadecimal characters. This is why an approval can bind *bytes* rather than intentions.

The lifecycle is deliberately short. A new Sentence starts as `draft`; a transition moves it to `pending_approval`; a reviewer or owner either approves or rejects it. Transitions run through `POST /api/sentences/[id]/transition`, and rejection is a first-class outcome, not an error — the instruction was considered and refused, which the record should preserve. Two terminal states complete the map: `revoked`, which permanently withdraws the Sentence (and a revoked Sentence is immutable — it cannot be resurrected by editing, only replaced by a new one), and `expired`, which time applies for you.

Approval is the act that turns text into authority, and its shape is the most important detail in the chapter (BR-SEN-003). Approving sets the status to `approved` and binds two fields on the approval record: `approved_version` and `approved_hash`. The approval therefore names not "the refund policy" but version 3, hash `ab41…`, the exact bytes that were reviewed. Approvals also demand the right hat: the `requireApprovalRole` check accepts only `reviewer` or `owner`, so an operator — the role that runs the day-to-day — cannot approve, and authorization failures map to HTTP 403. The decision, the rationale, and the reviewer's identity are written to the `approvals` table and to the audit chain in the same transaction. And in a one-person company the reviewer and the owner are usually the same person, so the system records `payload.selfApproval` and calls it what it is: a documented residual risk, visible in the data instead of hidden in the org chart.

It is worth pausing on why the console bothers with roles at all when one brain occupies them all. The ranks are auditor (read-only everywhere, plus exports), reviewer (approves sentences and documents), operator (runs the day: gates, queue control, runbooks, the reserved-action lifecycle), and owner (settings and handovers, which also passes the approval role). Approvals additionally require the `reviewer` or `owner` role explicitly, so the operator hat — the busiest hat, the one that runs ticks and engages shutters — cannot approve no matter how urgent the day feels. The point is not to impersonate a four-person company; it is to keep the *acts* distinct even when the actor is singular. An approval attempted from the operator role is refused with HTTP 403, so the record always shows that the decision was made in the decision-making posture, with review units charged and rationale attached. A second discipline lives in the Sentence's own fields: a good Sentence is narrow. Scope should name the surface it governs — `customer support`, `billing`, `content publishing` — and `permittedTools` should list the minimum tool set the instruction actually needs, sorted and explicit. A broad Sentence with every tool permitted is not authority; it is a blank check with better grammar.

Revision is where many governance systems quietly cheat, so Greymatter makes the honest path the only path (BR-SEN-004). Revising an approved Sentence creates version N+1, resets the status to `draft`, and clears the approved hash. Read that second consequence again: while v2 sits in draft, the Sentence as a whole is unapproved. You cannot edit an instruction into continued effect; the authority pauses until a human approves the new bytes. The old version remains an immutable historical row, so the question "what was in force on the 14th?" always has an answer.

Time is handled rather than ignored. Approved Sentences carry an `expires_at`, and listing sentences lazily runs `expireDueSentences`, demoting anything past its date to `expired` — an audited change with actor `system` (BR-SEN-005). Expiry exists because standing instructions rot: the world changes, the wording does not, and an instruction nobody has re-read in a year should have to earn its authority again. Renewal is the deliberate counterpart (BR-SEN-006): only an approved Sentence can be renewed, renewal extends `expires_at`, and the act of renewal is itself a small, recorded decision by a human who has just re-read the instruction.

A concrete walkthrough makes the mechanics tangible. The owner creates SEN-0001: statement "Refund requests under $50 are approved automatically; anything above requires my typed confirmation," scope `customer support`, permittedTools `refund_issue` and `ticket_read`. The service writes version 1 and computes the hash; status `draft`. A transition submits it, moving the status to `pending_approval`. The owner switches to the reviewer hat and approves: `requireApprovalRole` passes, five review units are charged against today's budget (BR-CAP-002 — approvals are not free, by design), the approval row binds version 1 and its hash, and an audit event lands in the chain in the same transaction. Agents may now operate under SEN-0001 v1. Three weeks later the owner adds store-credit preference to the policy: the revise action creates version 2, status returns to `draft`, and the approved hash clears — authority suspended, exactly as designed. The reviewer approves v2; a second approval row binds the new version and its new hash; the chain now tells the whole story: created, submitted, approved v1, revised to v2, approved v2 — each with actor, timestamp, and rationale.

**Failure story — the unversioned prompt change.** A support team kept its refund rules in a prompt file. One Friday, "escalate refunds over $50" was edited to read "over $500" — a hasty tweak, no review, no record. The agents obliged instantly, and for two weeks customers talked the bot into automatic refunds of several hundred dollars each. The pattern surfaced through a bank dispute, and the postmortem could not even establish which wording had been live on which day, because the file had no history. Every ingredient of the disaster is a property Greymatter removes: the edit would have created version 2 in `draft` with a new hash, agents would have continued operating under the approved v1 bytes, and the change would have reached effect only through an approval row naming the approver, the version, and the hash. Instruction drift does not die through vigilance. It dies when drifting requires a record.

The Sentence is the atom because every other practice references it. Gates check evidence about operations that Sentences authorize; the queue executes work under their scope; handover readiness demands at least one approved Sentence as proof the company has defined authority at all. Own the sentence, and everything downstream has something true to stand on.

## Chapter 6 · Conduct the Vibe

Every engineering culture has a release process, and too many of them are a mood. The build looks fine, the demo went well, the senior person squints at the diff and says "looks good to me" — and that sentence, unrecorded and unrepeatable, is the entire quality gate. The failure is not that human judgment is bad; it is that unitemized judgment cannot be questioned, improved, or audited. Conduct the Vibe is Greymatter's answer: keep the human judgment, but force it to conduct a deterministic band rather than hum along with a feeling.

The objects are Gate, Gate run, and Check. A Gate is a named, versioned checklist — the conditions this release must satisfy. Running it (`POST /api/gates/[id]/run`) creates a Gate run and evaluates each Check, producing per-check verdicts of `pass`, `warn`, or `fail` plus an overall verdict for the run. Every verdict is computed by the pure engine in `src/core/gate-engine.ts` from evidence, never from prose, and the run's evidence is stored as typed JSONB on the run row itself.

The standard checks come in two provenance classes, and the distinction is BR-GAT-003. Four checks are collected live at run time by `collectEvidence`: the audit chain verifies (the integrity of the company's own history), review-capacity status (is today's attention budget healthy), spend status (is today's ceiling healthy), and knowledge coverage (does approved memory exist for the domains this release touches). Live means the gate reaches into the running system and measures it — nobody pastes in a screenshot. Two checks are caller-supplied: test evidence and build evidence, which arrive from CI or from the operator running them, and are stored with the run alongside who supplied them. The split is honest about physics — the system can observe its own state, but only the outside world can run its test suite — and honest about trust, because a stored record of who claimed the tests passed is worth more than a verbal assurance.

Aggregation is intentionally boring (BR-GAT-001): any check that fails fails the run; otherwise any warning warns it; otherwise it passes. Missing evidence yields a `skipped` check, which counts toward pass — the documented semantics, made visible by the evidence provenance stored next to each verdict, so a run full of skipped checks looks exactly as unimpressive as it is. And one rule carries the whole fail-closed philosophy of Chapter 3: a check of an unknown type fails closed. If a future version introduces a check this engine does not recognize, the engine does not shrug; it fails, loudly, because an unverifiable check must never be allowed to count as a satisfied one.

Then there is the override, and the override is where most systems sell their souls. Greymatter's policy (BR-GAT-002) is narrow on purpose: only a `warn` verdict may be overridden, only by an operator or above, only with a written rationale, and the override is audited. A `fail` can never be overridden — not by the owner, not by anyone — because the run's whole value is that some outcomes are not purchasable with enthusiasm. The override endpoint (`POST /api/gate-runs/[id]/override`) exists for the real world, where a warning is sometimes genuinely acceptable; it just refuses to let that acceptance be silent. Months later, the audit chain can answer "why did we ship with that warning?" with the actual sentence someone wrote at the time, which is more than most postmortems extract.

Choosing what a gate checks is itself a governance decision, and the warn/fail boundary is where the philosophy lives. A check should fail when the condition it guards makes the release untrustworthy — a chain that does not verify means the company cannot prove what has happened, so nothing should ship on top of it. A check should warn when the condition is a signal worth a human's eyes but not an automatic stop — a review budget running hot is information, not a veto. Teams that mark everything `fail` train themselves to override as a reflex; teams that mark everything `warn` train themselves to ignore. The six standard checks have already made those calls deliberately, and any gate you add inherits the burden of making them just as consciously.

A run in practice takes seconds. The operator defines a gate — say, "release: support flows v1," with all six standard checks — and calls `POST /api/gates/[id]/run`. The service collects live evidence at that moment: the chain verifies; today's capacity status is `ok`; spend is `warn` at 83% of ceiling; knowledge coverage exists for the scopes the release touches. Test and build evidence arrive from CI with their origin recorded, and the engine produces a verdict per check. The run row now holds the whole story in typed JSONB — verdicts, evidence, provenance, timestamps — and the overall verdict is whatever the aggregation rule says it is. Suppose it comes back `warn` because of the spend signal. The operator reads the evidence, judges the month-end spike known and acceptable, and overrides with a written rationale, three review units charged for the privilege (BR-CAP-002). Had the audit-chain check failed instead, no such option would exist; the release waits until the chain verifies. Both outcomes are rows, and both are honest about who decided them.

The checks also wire the practices together, which is by design. Capacity status feeding a gate check (BR-CAP-003) means a company burning its ceiling cannot pass a release gate, and the gate says why. The audit-chain check means a tampered history blocks releases — the company's memory of itself must verify before it is allowed to move forward. Knowledge coverage ties releases to Memory: shipping a support flow whose questions have no approved coverage fails or warns, because a flow that cannot cite its knowledge will improvise. The gate is not a separate bureaucracy; it is the place where the other practices get a vote before anything consequential happens.

**Failure story — "looks good to me."** A release went out on a Thursday because the demo had gone well and the engineer closest to the code was on holiday and someone said the fatal sentence: looks good to me. A regression shipped, customers hit it over the weekend, and the postmortem found the worst part: two reviewers had noticed something off and said nothing, because there was no itemized list on which "something off" had a slot to land. Nothing about the people was wrong; the process had no place for a half-formed doubt to be recorded as a warning with a rationale. Under a gate, the same Thursday looks different: the run executes, the checks produce verdicts from evidence, a warning forces a written decision — override with rationale, or hold — and the release either carries its recorded acceptance of risk or waits. The vibe is still conducted by a human. It is just conducted on the record now, one check at a time, with the failures nailed shut.

A gate run is a small thing — a few rows, some verdicts, a chain entry. But multiplied across every consequential transition, it changes what kind of arguments a company has. "I felt fine about it" is not a row. "Check `spend_ceiling` was `warn`, overridden by the owner at 16:42 with rationale 'known month-end spike, ceiling already being raised'" is. Part II keeps returning to that difference.

## Chapter 7 · Remember the Queue

A promise made at two in the morning has to survive until nine, when the human wakes up. That is the whole problem the queue solves, and it is a harder problem than it looks, because the things that break promises are ordinary: a process crash, a network timeout, a retry that fires twice, a failure nobody sees. Remember the Queue is the practice of converting every commitment — send this email, process this refund, run this job — into a durable row that exists before any work starts and remains visible after any failure. The chat window closes; the ticket does not.

The anatomy is three tables. A Ticket is the commitment: a type, a payload, a status, a human-readable reference like `TIK-0001`, and a retry budget (`max_retries`). Ticket attempts are the execution history: one row per try, each with its outcome, so the question "what happened on attempt 3?" is a query, not an inference. A Dead letter is what a ticket becomes when its attempt budget is spent — a 1-to-1 record that stays on the books, with its recovery status recorded in-row. Together they mean the queue's state is always legible: nothing is "in flight" in the sense of being unrecorded.

Before any of that can matter, creation itself must be trustworthy, which is where idempotency enters (BR-IDM-001). Ticket creation is keyed: the same tenant submitting the same idempotency key with the same payload does not create a second ticket — it receives a replay of the original, marked `replayed: true`. The same key with a *different* payload is a conflict, surfaced by the API as HTTP 409 `idempotency_conflict` (BR-IDM-002), because a reused key that silently attaches to new content is how duplicate side effects are born. And the pattern is not special to tickets: every write endpoint in the console accepts an `Idempotency-Key` header, stores a snapshot of the first response, replays that snapshot — with an `x-idempotent-replay: true` response header — when the same request hash arrives again, and returns 409 on a hash mismatch (BR-IDM-003). Retries are expected in distributed work; what is forbidden is a retry that has a different effect than the original.

Execution is deliberately unspectacular. The worker is `POST /api/queue/tick`, a single endpoint a scheduler calls on a cadence in production; one tick claims work, executes it through the declared integration point, and records the attempt. The executor is honest about being an integration point (canon §8): v1 returns a summary rather than connecting to a real email or payment provider, which means the queue's reliability machinery — claims, retries, dead letters, recovery — is fully real even where the last-mile effect is not yet wired. For drills, `?simulate=fail` forces failure paths so that backoff, breakers, and dead letters can be rehearsed on demand instead of being discovered during an incident.

What belongs in a ticket deserves a paragraph of discipline, because the payload is the contract the executor will be trusted with. A ticket should carry the smallest payload that fully determines the work: the operation, the resource references, the approved Sentence it executes under, and the idempotency key that makes a resubmission safe. Anything the executor must *infer* — a decision the payload does not determine — is authority that was never granted, and belongs in a Sentence or a human decision instead. With that discipline, the attempt history becomes a clean biography: each row's outcome, timestamp, and error summary tell the story of the work without requiring the reader to reconstruct intent from context.

Claiming work is the classic race condition of every job system, and Greymatter solves it the way PostgreSQL has solved it for decades (BR-QUE-002): claims are made with `FOR UPDATE SKIP LOCKED`, so two workers ticking simultaneously each lock different tickets and neither can claim a row the other holds. Claims also respect the levers in priority order — an engaged Shutter blocks all claims of a type outright, and a tripped breaker reshapes what may be claimed. In the breaker's half-open state, a probe claims exactly one ticket: not a batch, one, so a recovering system tests the water with a single toe.

Failure has a shape, and it is exponential (BR-QUE-001). A failed attempt schedules a retry with base 60 seconds doubling each time — 60 seconds, then 2 minutes, 4, 8 — capped at 30 minutes, so a broken dependency is probed patiently instead of hammered. The attempt budget is hard: attempt N fails the ticket when N ≥ 1 + max_retries, and at that point the ticket becomes a Dead letter. The dead letter is the queue's most important UX decision. A failing task does not vanish, does not loop forever, does not hide in a log line; it becomes a visible row on a page the overview counts, waiting for a human decision. In a one-person company, visibility *is* the escalation path.

Two circuit-level controls sit above individual retries. The Circuit breaker (BR-QUE-003) is the automatic reflex: 5 consecutive failures of one ticket type open the breaker, everything of that type stops being claimed, after a 5-minute cooldown the breaker goes half-open and sends a single probe, probe success closes it and probe failure reopens it — and a manual reset is audited, because "I clicked it back on" should be a record. The Shutter (BR-QUE-004) is the deliberate choice: a manual per-type kill switch whose engage and release are both audited with the member id. The distinction matters operationally — the breaker answers "is this type currently failing?", the shutter answers "do I *want* this type running at all right now?" — and a shutdown you intend should never look like a malfunction you suffered.

When a dead letter is reviewed, recovery is possible — once (BR-QUE-005). `POST /api/dead-letters/[id]/recover` requeues the ticket with a fresh attempt budget and records the recovery in the dead-letter row. A second recovery of the same dead letter is refused. That refusal is a policy with teeth: repeated recovery is how a patient operator becomes a retry storm with good manners, and the system declines to host that loop. Recover it once, watch the fresh attempts; if it dies again, the second dead letter is telling you the task itself is broken, and the fix belongs in the task, not in the retrying.

**Failure story — the lost customer email.** A small support operation ran its email replies through an in-process job runner: jobs lived in worker memory, marked done after the send. One Tuesday the worker crashed between receiving a job and executing it. The customer had already received the automated acknowledgment — "we're on it" — so from their side the company had promised. The promise existed nowhere but in a dead process's RAM. Nobody replied for nine days, and the relationship ended not with the original problem but with the silence. Walk the same Tuesday through the Greymatter queue: the ticket row is written before any execution begins, so the promise is durable; the crash leaves an unexecuted ticket that the next tick claims; each try lands in `ticket_attempts`; a genuinely broken task exhausts its budget and becomes a dead letter that the overview page counts every time the owner logs in. Loss, which is silent by nature, has been converted into visible work — the one form of failure a one-person company can actually act on.

The queue completes the sentence-gate pair from the previous chapters: Sentences say what agents may do, gates verify conditions before release, and the queue is where the agreed work actually happens, with its whole biography recorded. What the work *says* — to customers, to partners, to anyone — is the next practice's jurisdiction.

## Chapter 8 · Cage the Memory

Ask a chatbot a question about your company and you get an answer whose provenance is a probability distribution. Sometimes that is fine; for a company's official statements it never is. Cage the Memory is the practice of restricting what the workforce may say to what the company has approved and can cite — knowledge behind bars, in the good sense: every piece accounted for, every exhibit labeled, nothing wandering the corridors unsupervised. The cage's rule is absolute: an answer either cites approved document chunks or it is a refusal. There is no third register of speech called "just this once."

Knowledge enters through Documents, and Documents are versioned like everything else with authority (BR-MEM-001). Each version's content is hashed, so the exact text an approval covered is pinned. Versions are chunked by paragraph, targeting roughly 800 characters, with a hard rule that cuts never fall mid-sentence — chunk boundaries respect the prose, because a half-sentence is evidence of nothing. Every chunk is stamped with a citation id of the form `DOC-0001#v1#c3`, unique per tenant: document, version, chunk, readable by a human and queryable by a machine. The citation id is the atomic unit of company speech — when an agent says something, it says it *with* one of these.

Approval gates the evidence (BR-MEM-002): only chunks belonging to an approved document — the latest approved version — are citable. Draft documents contribute nothing; superseded versions contribute nothing. And the gate swings instantly: archiving a document removes its evidence *immediately*, so deprecation is not an eventual-consistency afterthought but a synchronous withdrawal of speech rights. This property is what makes the memory trustworthy as history: if the refund policy is revised, answers cannot keep citing last year's version while the new one sits unapproved in review.

Documents flow through a lifecycle of their own, mirroring sentences in miniature: a new document starts in `draft`, moves through review, reaches `approved` — at which point its chunks become citable — and can later be `archived`, which withdraws its evidence in the same motion. Transitions run through `POST /api/documents/[id]/transition`, and reviewing a document costs 4 review units (BR-CAP-002), because knowledge that binds the company's speech is paid for in attention like everything else. The review is not ceremonial. The reviewer is certifying that these exact bytes — the content hash is computed over them — are true enough to be cited to customers. That is why the version hash matters here as much as it does for sentences: an approval of "the refund policy" approves nothing in particular, while an approval of version 2's hash approves exact bytes that cannot quietly change.

Answering is scoring, and the scoring is deliberately transparent (BR-MEM-003). A question's tokens are matched against chunk text with a blend of 70% question coverage and 30% specificity, producing a score every human can recompute by hand. The support rule has two thresholds: an answer is `supported` if and only if the best chunk scores at least 0.34 *and* covers at least half of the question's tokens. Supported answers cite up to 5 chunks; every answer row records its status, so the console's memory page shows not just what was said but what backed it. Transparency is the point — with a similarity score you can explain to a customer, an auditor, or yourself exactly why the system believed it was grounded, and tune the thresholds as company policy rather than model mood.

And when the bar is not met, the system refuses (BR-MEM-004): the answer comes back `refused_unsupported` with fixed refusal text, never invented content. Refusal here is not the system failing; it is the system doing exactly the thing it was built to do. A customer-facing agent that says "I can't answer that from our approved documents" is telling the truth, and the truth routes the question to a human who can either answer it or approve a document that lets the machine answer it next time. Every refusal is a work order for the knowledge base.

The conversation with the cage happens over `GET` and `POST /api/answers`. An agent with a question posts it; the memory engine scores the approved corpus; and one of two things comes back. A supported answer returns its text and up to five citation ids, ready to be quoted with receipts. A refusal returns the fixed refusal text and the status `refused_unsupported`. Either way the exchange is persisted as an answer row — question, status, citations — which quietly turns the memory page into a quality instrument. Questions that keep refusing name the gaps in the knowledge base; answers that keep being cited name the documents doing real work. Over a month, the operator can see exactly which approved knowledge earns its keep and which needs keep hitting the bars of the cage, and the next review session starts from data instead of vibes.

The obvious question is why there are no embeddings — why lexical scoring, in an era when vector search is the default answer to everything. The reasons are design, not deficiency. Governance needs explanations, and vector similarity resists them: "the cosine was 0.81" is not an explanation a reviewer or a customer can interrogate. Governance needs determinism: the same question against the same approved corpus must produce the same verdict, or the audit trail describes a system nobody can reproduce. Governance needs independence: grounding decisions should not silently inherit the biases and update schedule of an embedding model — the cage should not have a tenant who can move the bars. The cost is real and stated plainly (canon §8): lexical matching misses paraphrases and synonyms a vector index would catch. The mitigation is structural — good chunking, well-phrased documents, and the refusal path that turns every miss into an explicit knowledge gap instead of a confident improvisation. For a system whose first duty is never to speak without receipts, that trade is correct. It is also a bet that can be revisited honestly: if paraphrase sensitivity ever becomes the binding constraint, a vector layer can be added *around* the cage — retrieval may improve, but the bars stay where they are, because the rules about what may be cited are enforced by the engine, not by the index.

**Failure story — the confidently wrong answer.** A customer asked an agent, "what is your refund window?" The answer came back fluent and specific: "90 days, no questions asked." The real policy was 30. The agent had not consulted anything — it had completed the pattern the way language models complete patterns, and the shape of its training data said 90 is a normal number for such policies. The customer repeated the number in a chargeback dispute, and the company lost the argument along with the money and some of the reputation. Run the same question through the cage: if no approved document states a refund window, the answer is `refused_unsupported`, fixed text, and the gap is visible as an unanswered question rather than a fictional policy. If the policy document is approved, the answer cites `DOC-0007#v2#c1` and the dispute ends with a receipt. And if last year's document was archived during a revision, its chunks stopped being citable in the same transaction that archived them — the stale answer is not merely discouraged; it is structurally unavailable. A memory you can cite is a memory you can trust; everything else is a liability with good grammar.

## Chapter 9 · Release the Boy

A workforce of agents has an appetite, and the two things it eats are exactly the two things a one-person company cannot regenerate overnight: the owner's attention and the owner's money. Release the Boy is the practice of putting both on a meter — not because generosity is bad, but because unmeasured resources are spent by accident, and accidents of appetite are how agent projects die. The name carries the attitude: the boy — the eager, tireless, slightly literal-minded workforce — should absolutely be released into the world every day. The budgets are what make the release safe to leave running while you sleep.

Attention is the scarcer resource, so it is modeled first (BR-CAP-001). The `review_capacity` table holds one row per tenant per day: a budget of review units, a warn threshold, and a status of `ok`, `warn`, or `exceeded`. Charges accumulate in the append-only `review_ledger`, one row per governance activity, so today's attention spend is a sum over facts, never a guess. The price list (BR-CAP-002) is short and worth reading as philosophy: a sentence approval costs 5 units, a sentence rejection 2, a document review 4, a dead-letter review 8, a gate override 3, a handover rehearsal 10, a reserved-action authorization 5. The prices encode priorities. Reading a failure is the most expensive routine attention in the company — a dead letter is eight units, because a dead letter is a task that defeated the machine and deserves a human reading carefully. Rehearsal is the most expensive single activity of all at ten units, which is the system telling you that skipped rehearsals are the most expensive thing a company does. Rejection is cheaper than approval because rejection requires less certainty. Nobody chose these numbers to be fair; they were chosen to make the operator feel, in a currency, where the day's judgment is actually going.

Charges are collected **before acceptance**. A governance action that would exceed the remaining budget is refused — a `CapacityExceededError`, surfaced by the API as HTTP 429 — and the action does not happen. The sequencing matters: the budget is not a report you read after overspending; it is a gate you pass before acting. One documented boundary keeps the semantics honest: a decision that has already succeeded is not rolled back when a subsequent charge fails (BR-CAP-002). You cannot un-approve something; the ledger records what actually occurred, and the budget governs entry into governance, not retroactive undo. This is the difference between an invariant and a fantasy — the fantasy version silently rewrites history to keep the numbers pretty.

Money is the second leash, and it is handled with the paranoia money deserves (BR-CAP-003, BR-CAP-004). Every amount is an integer number of micros — 1 unit equals 1,000,000 micros — and floats are nowhere in the storage path: float inputs are rounded once at the boundary, and non-integer micros are rejected outright, because money that is a float is eventually money that is wrong by a penny and wrong in court by a precedent. Cost entries are append-only and attributed to provider and model, so "what did GPT-class calls cost us Tuesday?" is a query. The default daily ceiling is 50,000,000 micros — $50.00 — with a warning band at 80%: the system begins telling you at $40, not at $50, because a budget you learn about at 100% is a history lesson. And the spend status does not merely inform; it feeds gate checks, so a company burning its ceiling fails release gates until the human decides what to do about it.

The meter reaches even the most human moments in the system. Authorizing a reserved action — the typed confirmation from Chapter 3, the most deliberately manual act Greymatter contains — still charges 5 review units by default (BR-CAP-002). That is not bureaucratic spite; it is the budget doing its job where gravity is strongest. Verbs like `pay` and `send` are where an inattentive moment does the most damage, and a budget that makes such moments count is a budget worth having. The same philosophy explains why `review_ledger` is append-only, like the audit chain itself: attention spent is a fact, and facts about spending should be immune to revision. A ledger you can edit is a budget you will edit; today's numbers stay as they landed, and the only thing that changes tomorrow's numbers is tomorrow's behavior or a deliberate settings change.

Over a day the status walks a legible path — `ok` through a quiet morning, `warn` as the afternoon's approvals stack up, `exceeded` if the evening brings a dead-letter hunt. Each transition is computed from the ledger's sum against the budget and its warn threshold, and both the capacity page and the overview display it, so the operator is never surprised by a number that was crossing a line all day. Budgets that whisper at 80% and speak at 100% turn resource management from an archaeology of invoices into a practice of noticing.

Both ledgers surface where the operator actually looks. The overview page opens the day with review budget remaining and spend against the ceiling, next to breaker states and audit-chain health; the capacity page holds the ledgers themselves (`GET /api/capacity`, `POST /api/costs`). The design intent is that raising a budget is never something that happens silently — the daily numbers reset, but the decision to raise the *configured* budget or ceiling lives in settings, made by the owner role, recorded in the audit chain. Appetite can grow; it just has to grow on purpose, in a place with receipts.

**Failure story — the runaway bill and the burned-out reviewer.** Two failures, usually found together, because they cause each other. In one real-shaped pattern, a misconfigured retry loop sent the same research job night after night; Monday's invoice was four hundred dollars, and the first human to notice was the finance team, three days after the money left. In its mirror, a founder adopted a "review everything" policy and spent each evening approving ninety items, until approvals became three-second rubber stamps — which is the failure *inside* the human, the operator's attention exhausted into automatic yes. Each problem is the other's cause: runaway machine spend generates exactly the review volume that burns out the reviewer, and the burned-out reviewer stops catching the runaway spend. The budgets break the loop from both ends. The ceiling trips at $50 — the loop is refused its next iteration rather than discovered on an invoice — and the warn band flags it at $40 while the decision is still cheap. The review budget trips with a 429, and the operator is forced into the only two honest options: deliberately raise the budget in settings, an act that is itself recorded, or reduce the work arriving for review. Neither option is rubber-stamping. The practice does not make the operator rich in time — it makes the operator *expensive on purpose*, and systems that must spend you spend you carefully.

Capacity is the practice that keeps the other five operable. A control system you cannot afford to operate is a control system you will quietly turn off, which is why the budgets are invariants and not reports. The last practice turns from keeping the company running to the question that outlasts every operator: can it run without you?

## Chapter 10 · Teach One Person

A company whose procedures live in the founder's head has a bus factor of one, and one is a number that resolves to zero on any given Tuesday. The test is brutal in its simplicity: if the founder spends a week unreachable — flu, hospital, a family emergency with no broadband — does the company operate? Not perfectly; *operate*. Can someone approve a sentence, recover a dead letter, authorize the payment waiting on a typed phrase? In most one-person AI companies the answer is no, and the discovery is made during the emergency, which is the worst possible time to learn it. Teach One Person is the practice of making the company operable by someone who is not you, and — this is the part founders miss — by you-in-six-months, who has forgotten everything the you-of-today knows.

Procedures become Runbooks: durable records with human-readable references (`RB-0001`) and bodies built from `- [ ]` checklist items. The checkbox syntax is a contract, not a decoration — a checklist item is a step that can be executed, verified, and marked, which makes the difference between documentation ("consider the retry settings") and a procedure ("set max_retries to 4; run one tick; confirm the attempt row appears"). Runbooks move through their own lifecycle toward published, because an unpublished runbook is a draft of a promise, and the handover readiness check will not accept drafts.

A runbook that has never been executed is a hypothesis, so the practice requires Rehearsals. A rehearsal runs the checklist end to end and records an outcome; the act is priced at 10 review units — the most expensive single activity in the company, per Chapter 9's price-list philosophy, because the rehearsal you skip is always the one that mattered. Freshness has a number: a rehearsal counts for handover purposes only within the last 30 days. Procedures rot — URLs change, thresholds move, the runbook says "click the blue button" and the button is now gray — and the 30-day rule is how the system admits that no document proves itself forever.

The Handover itself is where attestation ends and computation begins. A handover carries human-readable reference `HND-0001`, and its readiness is computed by the pure engine in `src/core/handover-readiness.ts` — not filled in on a form by the person who wants to leave. Seven criteria (BR-HND-001), each a query against verifiable facts: a published runbook exists; a rehearsal occurred within 30 days; rehearsal evidence is recorded; at least one approved Sentence exists (the company has defined authority); no open dead letters remain (the queue has been left clean); settings are documented (the configuration can be understood, not just observed); and the audit chain verifies (the history the successor inherits is provably intact). The computed readiness is stored as JSONB on the handover row, so the snapshot of "was this company operable on the day of transfer?" is itself a durable, auditable record.

Look at the seven and notice they are the other five practices, measured. The approved sentence is Own the Sentence; the verified chain is the evidence layer; the clear queue is Remember the Queue; documented settings are the configuration surface; the rehearsed runbook is the procedure. Handover readiness is not a seventh bureaucracy bolted on — it is a comprehension test the company runs on itself, and a criterion that fails names the exact practice that needs work before anyone can be handed the keys. Completion is blocked until all seven are satisfied at once — not six and a promise about the seventh — and completing a handover requires the owner role, because transferring a company should not be something any other hat can do by accident.

Preparing a handover, then, is a week of small verifiable acts rather than a departure memo. Publish the runbooks the successor will actually need — not twelve of them; the three that cover the refund flow, queue recovery, and payment authorization. Rehearse each one end to end and let the outcomes record themselves, ten review units apiece. Call `GET /api/audit/verify` and confirm the chain is intact. Work the dead-letter page to empty — which usually means either recovering the recoverable once or consciously writing off the rest, each with its rationale. Walk through `GET /api/settings` and write down, in a document the memory can eventually cite, why each knob sits where it sits. Then create the handover, have readiness computed, and read the result like a preflight checklist: any unmet criterion is not a formality to argue with but the name of a practice that needs an hour of work. When all seven are satisfied, completion as owner takes one click — and the click is boring, which is the entire point.

A runbook and a document are different species, and confusing them is a common early mistake. A document states what is true — the refund policy, the vendor list, the escalation contacts — and earns citation ids and approval like any knowledge. A runbook states what to *do*, step by step, with checkboxes that turn execution into evidence. The best runbooks read as if written by someone mildly annoyed at ambiguity: every step atomic, every step verifiable ("run one tick; confirm the attempt row appears"), every external reference a real path or endpoint rather than "the usual place." If a step cannot be verified by someone who does not share your instincts, it is not a checklist item yet — it is a paragraph in a document, waiting to be made executable.

**Failure story — the bus factor of one.** A founder went into the hospital for an appendectomy on a Monday, expecting to be back Thursday, and was back the following Tuesday instead. The agents kept working — the queue ticked, tickets flowed, the machinery of Chapters 5 through 9 hummed along unattended, which is exactly what it was built to do. But four dead letters accumulated with nobody entitled and nobody trained to recover them; a supplier invoice's reserved action sat unauthorized past its window; a new refund policy waited in `pending_approval` behind a human who was unconscious. Nothing failed. Everything stalled. The company had been designed to need its founder constantly, and that design was the failure. Walk the same week through a handover-ready company: a substitute member — a contractor, a co-founder, even the founder's own future self returning fuzzy — logs in; the readiness snapshot says the runbook is published and rehearsed, at least one sentence is approved, the chain verifies; the substitute follows RB-0003's checklist to recover the dead letters, charges the eight review units, and the company's week costs the founder nothing but a phone battery. The readiness check cannot prevent appendicitis. It converts "I hope things are fine" into a list of seven things that are *known* to be fine, which is the entire difference between a company and a job with stock options.

Teach One Person closes the set. Own the Sentence defined authority; Conduct the Vibe verified it; Remember the Queue committed the work; Cage the Memory grounded the speech; Release the Boy paid for it all with budgeted attention and money; Teach One Person made the whole arrangement transferable. Six practices, one evidence layer, zero places where improvisation can enter quietly. Part III now opens the engine room and shows, file by file, how each practice became TypeScript and PostgreSQL — starting with how the requirements themselves were engineered.
# Part III — The Engineering

| Field | Value |
|---|---|
| Title | The Greymatter Book — Part III: The Engineering (Chapters 11–17) |
| Version | 1.0 |
| Publication date | 2026-12-28 |
| Status | Draft |
| Intended audience | Engineers implementing or extending Greymatter Conductor Console |
| Scope | How the console actually works: requirements method, architecture, data, auth, integrity, workflows, knowledge |
| Revision history | \| Version \| Date \| Status \| Notes \| / \| 1.0 \| 2026-12-28 \| Draft \| First draft, checked against SYSTEM-REFERENCE.md \| |

Greymatter Conductor Console is governed by a simple claim: every consequential behavior in the product traces to a written rule, an implementation file, and a test. Part III shows the engineering behind that claim. Seven chapters walk the system bottom-up: the requirements method that keeps promises explicit (Chapter 11), the architecture that keeps code honest (Chapter 12), the database that keeps facts durable (Chapter 13), the identity model that keeps actions attributable (Chapter 14), the hash chain that keeps history tamper-evident (Chapter 15), the queue machinery that keeps work reliable (Chapter 16), and the knowledge pipeline that keeps answers evidence-backed (Chapter 17).

## Chapter 11 — Product and Requirements Engineering

Governance software fails in a predictable way: the rules live in a slide deck, the code implements a rough approximation, and six months later nobody can say which behavior is a promise and which is an accident. Greymatter was built to make that failure mode structurally impossible. Its requirements method has three layers — a product requirements document, a system requirements document, and a rule catalog — and one spine that connects them: the BR-* catalog.

### From PRD to SRD

The product requirements document (PRD) describes what the operator of a one-person AI company needs, in the operator's language. It is organized around the Six Practices — Own the Sentence, Conduct the Vibe, Remember the Queue, Cage the Memory, Release the Boy, Teach One Person — each mapped to a console module, a service, and a pure engine. "Own the Sentence," for example, maps to the Sentences module, the service in `src/services/sentences.ts`, and the hashing machinery in `src/core/canonical.ts`. The PRD is deliberately non-technical: it talks about approval, expiry, and revocation, not about canonical JSON.

The system requirements document (SRD) translates each product need into behavior a machine can verify. The translation step is where vagueness dies. "Approved instructions must be trustworthy" becomes a precise statement: approving a Sentence binds its `approved_version` and `approved_hash` at the moment of approval, and the hash is a SHA-256 digest over canonical JSON of the version content. If a reader cannot turn a requirement into a test, it is not ready for the SRD.

### The BR-* catalog as the requirements spine

The bridge between the two documents is the BR-* catalog: 32 business rules, each with a stable identifier, each stating an invariant the system must uphold. The catalog is the spine because every layer of the project hangs off it. The PRD references rules to explain intent; the code implements them; the tests prove them; the publications cite them by ID.

| Prefix | Family | Rules | Example |
|---|---|---|---|
| BR-SEN | Sentences | 6 | BR-SEN-001 Sentence hash determinism |
| BR-GAT | Gates | 3 | BR-GAT-001 Verdict aggregation |
| BR-QUE | Queue | 5 | BR-QUE-003 Circuit breaker |
| BR-IDM | Idempotency | 3 | BR-IDM-003 API idempotency |
| BR-AUD | Audit | 2 | BR-AUD-001 Audit chain integrity |
| BR-RES | Reserved actions | 4 | BR-RES-002 Request vs authorize |
| BR-CAP | Capacity | 4 | BR-CAP-002 Charge-before-accept |
| BR-MEM | Memory | 4 | BR-MEM-004 Refusal over improvisation |
| BR-HND | Handover | 1 | BR-HND-001 Handover readiness |

Each rule has a three-part anatomy. First, the invariant, stated so that violating it is observable: "any check FAIL ⇒ fail; else any WARN ⇒ warn; else pass." Second, the enforcement point, a real file: BR-GAT-001 is enforced in `src/core/gate-engine.ts`. Third, the test that pins it: `tests/gate-engine.test.ts`. A rule without an enforcement point is a wish; a rule without a test is a rumor. The catalog has neither.

Consider BR-SEN-001 as a worked example. The invariant: version `content_hash = SHA-256(canonicalJson({statement, scope, permittedTools}))`, with `permittedTools` sorted, so the hash is independent of input key order. The enforcement point is the canonicalization code in `src/core/canonical.ts`, applied by the sentences service when a version is created. The test lives in `tests/canonical.test.ts` and constructs the same content with two different key orderings and asserts the digests match. Three artifacts, one rule, no ambiguity.

### Traceability in practice

The catalog is maintained in `publications/SYSTEM-REFERENCE.md` — the canon. The canon is partly machine-generated by `scripts/gen-canon.py` (schema tables, enums, API routes, test files, the file tree) and partly hand-completed (invariants, behaviors, roles). Generation matters: when the code changes, the mechanical half of the canon is regenerated from the repository rather than retyped, so drift between code and documentation has one cause — an out-of-date hand-written section — instead of hundreds.

Traceability runs in one direction by convention: publications cite rule IDs ("see BR-CAP-002"), never restate rules in their own words. If a document and the canon disagree, the canon's stance is printed on its title page and it is not negotiable: the document is wrong. Either the document gets fixed, or — if the code truly changed — the canon is regenerated and updated first, and only then does the document get revised against the new truth.

**Note:** The catalog is the contract between everyone who touches the project. When you add a feature, the first artifact you write is not code; it is the BR-* rule that will make the feature's promises checkable. The code and the test then exist to satisfy the rule.

### Changing a requirement

Requirements change, and the method has an order of operations for that too. Suppose the operator decides that a warn verdict should be overridable by reviewers as well as operators. Today BR-GAT-002 says only `warn` verdicts are overridable, by operator+, with a written rationale. The change proceeds: draft the new rule text, regenerate the canon so the machine-verified sections stay current, update the enforcement point in the gate service, update or extend the test, and only then update publications that cite BR-GAT-002. Reverse the order — code first, rule text later — and you eventually own a system whose documentation describes a product that no longer exists.

The economics of the method favor the one-person company precisely because it has no spare attention. Thirty-two rules is a small catalog, small enough to hold in one head, but writing them down means the head is consulted once per decision instead of continuously. That is the whole point of requirements engineering done this way: convert a recurring mental tax into a one-time written asset.

### A worked trace: from PRD line to passing test

To see the method whole, follow one requirement through its artifacts. The PRD line starts in the operator's language: "When I approve an instruction, I must be able to trust later that the thing I approved is exactly what I approved — even months afterward." That sentence names a trust property, not yet a behavior.

The SRD translation turns it into two testable statements. First: approval must bind content by digest — an approval records which version was approved and the hash of that version's content. Second: the digest must be computed identically every time — the same content always produces the same hash regardless of how the input was ordered or formatted. Each statement becomes a catalog rule: the first is BR-SEN-003 (approval binds identity), the second is BR-SEN-001 (sentence hash determinism). Notice that one PRD sentence became two rules — this is normal, and it is the step where hidden ambiguity usually surfaces. If a requirement resists becoming a rule, it is still a wish.

Each rule then gains its enforcement point and its test. BR-SEN-001 is enforced in `src/core/canonical.ts`, which produces the canonical JSON that all hashing runs over, and applied by the sentences service when a version row is written. Its test, in `tests/canonical.test.ts`, hashes identical content with different key orderings and asserts one digest. BR-SEN-003 is enforced in `src/services/sentences.ts`, where the approval path checks the approval role, then sets `approved_version` and `approved_hash` alongside the decision. Its tests, in `tests/integration-sentences.test.ts`, run the real SQL: approve a version, confirm the binding landed, and confirm an operator (rank 3) receives 403 because `requireApprovalRole` demands reviewer or owner.

The trace ends in publications, which cite the IDs rather than restating the rules — this chapter cites BR-SEN-001 and BR-SEN-003 exactly as the appendices do. Four artifact layers, one requirement, every step checkable: PRD sentence, SRD statement, catalog rule with enforcement point, test that pins it. When someone later asks "why does the console store the hash at approval time?", the answer is not an opinion; it is a rule ID with a test behind it.

The same trace shows why the method scales down as well as up. A solo operator does not need this ceremony for its own sake — but the operator does need to trust their own future decisions, and six months from now the person asking "what did I approve and why did it change?" is still you, with worse notes. The catalog is the note-taking.

## Chapter 12 — System Architecture

Greymatter is a modular monolith: one deployable Next.js 16 application, one database, one process boundary — with internal layering strict enough that it behaves like a suite of cooperating modules. This chapter explains the shape and, more importantly, the reason for it.

### Why a modular monolith

Three properties of the product drove the choice. First, transactional integrity: audit events must be written in the same transaction as the mutation they describe (BR-AUD-002). That is trivial inside one process against one database and awkward across service boundaries. Second, operational load: a one-person company cannot operate a fleet of services, and every deployment boundary is a future 2 a.m. incident. Third, the governed workflows in Chapters 16 and 20 depend on serializing appends per tenant with a database advisory lock — a mechanism that assumes shared storage.

Modularity is enforced not by the network but by the import graph. The codebase has five layers, and dependencies point in one direction only.

| Layer | Responsibility | Representative paths |
|---|---|---|
| Pages | React Server Components rendering the console | `src/app/(console)/page.tsx`, `src/app/(console)/sentences/[id]/page.tsx` |
| Actions and route handlers | Entry points: server actions and HTTP endpoints | `src/app/actions/*.ts`, `src/app/api/**/route.ts` |
| Services | Orchestration: transactions, audit appends, capacity charges | `src/services/sentences.ts`, `src/services/queue.ts` |
| Pure engines | Deterministic decision logic, no I/O | `src/core/gate-engine.ts`, `src/core/audit-chain.ts` |
| Database | Drizzle schema and connection handling | `src/db/schema.ts`, `src/db/index.ts` |

```mermaid
flowchart TD
    P["Pages — src/app/(console)"] --> A["Server actions — src/app/actions"]
    P --> R["Route handlers — src/app/api"]
    A --> S["Services — src/services"]
    R --> S
    S --> E["Pure engines — src/core"]
    S --> D["Database — src/db"]
```

Figure 12.1: The console's five layers. Notice that engines sit beside the database, below services — an engine never reads or writes storage; it computes.

### The dependency rule

The rule is simple to state: pages call actions or route handlers; actions and route handlers call services; services call engines and the database; engines call nothing but each other and pure utility code. An engine never imports a service, never touches `src/db`, never reads an environment variable. If you find yourself wanting to, the design is telling you the function belongs one layer up.

At the entry layer, validation is uniform: every write endpoint validates its input with Zod (`src/lib/api.ts`), and authentication is resolved in `src/lib/auth.ts` with route protection in `src/middleware.ts`. Services are the only layer allowed to open transactions, append audit events, and charge review units. Keeping those three powers in one layer is deliberate — it makes "did this mutation get audited?" a question you answer by looking at one file.

### Why pure engines

The nine modules in `src/core/` are pure functions in the practical sense: same inputs, same output, no side effects, no I/O, no hidden clock. `src/core/canonical.ts` serializes JSON deterministically. `src/core/gate-engine.ts` aggregates check results into a verdict of pass, warn, or fail. `src/core/queue-policy.ts` computes retry backoff and breaker transitions. `src/core/capacity-engine.ts` does budget arithmetic in integer micros. `src/core/memory-engine.ts` scores evidence coverage and specificity. `src/core/audit-chain.ts` computes entry hashes and verifies linkage. `src/core/handover-readiness.ts` evaluates the seven readiness criteria. `src/core/reserved-actions.ts` checks typed confirmation phrases. `src/core/idempotency.ts` computes request hashes.

Purity pays in three currencies. Determinism: governance decisions must be reproducible, and a function that takes time, randomness, or network state as input is not reproducible — so the engines take such things as explicit arguments instead. Testability: 70 of the 122 tests in the suite exercise the engines directly, without a database, in milliseconds. Auditability: when a verdict or a budget decision is questioned, the entire decision logic is one file you can read top to bottom, with no hidden branches through infrastructure.

The split also tells you where a change belongs. A new failure threshold for circuit breakers is an engine change (`src/core/queue-policy.ts`) plus a policy test. A new screen for tickets is a page change. A new endpoint is a route handler plus Zod schema plus a service call. Most governance-relevant changes land in engines, which means most governance-relevant changes are cheap to verify exhaustively.

**Note:** TypeScript strict mode (`tsc` with zero errors is a repository gate) is part of the architecture, not a nicety. The layers are additionally separated by convention and review discipline; strict types catch the cross-layer mistakes that conventions miss.

### What the monolith buys

The end state is a system where the hardest guarantees — the hash chain, the capacity budget, the approval binding — live in short pure files; where all writes pass through one service layer that cannot forget to audit; and where deployment is a single Next.js application on a single Postgres database. Nothing in the design prevents extracting a module later. Everything in the design prevents needing to.

## Chapter 13 — Database Architecture

The schema is the constitution of the console. Behaviors can be patched; a column that silently allowed tampering would undo the product's core promise. This chapter covers the 28 tables, the conventions that bind them, and the two database drivers the project runs on.

### Twenty-eight tables, grouped by concern

The authoritative schema is `src/db/schema.ts`. The tables group naturally:

- **Identity:** `tenants`, `members`, `agents` — who exists and for whom.
- **Sentences:** `sentences`, `sentence_versions`, `approvals` — the standing instructions and their decision records.
- **Gates:** `gates`, `gate_runs`, `gate_checks` — release checks and their evidence.
- **Queue:** `tickets`, `ticket_attempts`, `dead_letters`, `queue_breakers`, `queue_shutters` — durable work and its controls.
- **Memory:** `documents`, `document_versions`, `document_chunks`, `answers` — approved knowledge and the answers built on it.
- **Capacity:** `review_capacity`, `review_ledger`, `cost_entries` — human attention budgeted per day, money in micros.
- **Practice:** `runbooks`, `rehearsals`, `handovers` — the Teach One Person practice.
- **Integrity and platform:** `audit_events`, `idempotency_keys`, `reserved_action_requests`, `settings`.

```mermaid
erDiagram
    sentences ||--o{ sentence_versions : "has"
    sentence_versions ||--o{ approvals : "receives"
    tickets ||--o{ ticket_attempts : "records"
    tickets ||--o| dead_letters : "may become"
    documents ||--o{ document_versions : "has"
    document_versions ||--o{ document_chunks : "is chunked into"
```

Figure 13.1: The core versioning chains. A Sentence has immutable versions; an approval binds one version and its hash. A ticket may become exactly one dead letter, whose recovery is recorded in-row.

### Conventions that carry the guarantees

Four conventions apply across the schema. Every business table carries `tenant_id` as a foreign key to `tenants` — tenancy is row-level and by construction, not by configuration. Human-readable references are sequential per tenant and count-based, produced by `nextSeqReference`: `SEN-0001`, `GAT-0001`, `RUN-0001`, `TIK-0001`, `DOC-0001`, `RB-0001`, `HND-0001`, each four-digit zero-padded. Hashes are hex SHA-256 over canonical JSON, never over ad-hoc string concatenation. And `audit_events.seq` is a global bigserial: sequence numbers are unique across tenants, while chains are per-tenant, formed by filtering `tenant_id` and following `prev_hash` within that filter.

Append-only and versioned rows do the heavy lifting. `audit_events`, `review_ledger`, and `cost_entries` are append-only — corrections are new rows, never edits. `sentence_versions` and `document_versions` are immutable; a content change is a new version (BR-SEN-002). `dead_letters` holds one row per ticket (unique `ticket_id`), with recovery recorded in-row so a dead letter can be recovered once. `review_capacity` holds exactly one row per (tenant, day). `settings` stores JSONB per key — the operating configuration lives under the key `operating`. `gate_runs.evidence` and handover readiness are stored as typed JSONB, computed rather than transcribed.

### Versioned migrations with drizzle-kit

Schema change is a versioned artifact. `drizzle.config.ts` points drizzle-kit at `src/db/schema.ts`; generated SQL lands in `db/migrations/` (the current baseline is `db/migrations/0000_jazzy_zzzax.sql`) with the journal in `db/migrations/meta/_journal.json` and the snapshot in `db/migrations/meta/0000_snapshot.json`. Applying them is `db/migrate.ts`, exposed as an npm script. Two disciplines follow. Migrations are append-only history: a bad migration is corrected by a new migration, not by editing the old one. And tests run the real migrations — the test suite never shortcuts schema setup with in-code table creation, so what the tests verify is the schema you actually deploy.

### PGlite and pooled Postgres

The console speaks ordinary PostgreSQL through Drizzle ORM. In production the database is Neon. In tests and offline mode the driver is embedded PGlite, selected with `GM_DB_DRIVER=pglite` in `src/db/index.ts`. The point of the second driver is fidelity: tests execute real SQL against a real Postgres implementation, not a mock, so a query that works in CI works in production.

One behavioral difference is documented rather than hidden. Appending audit events serializes per tenant (BR-AUD-002): on pooled Postgres the serialization uses a database advisory lock; on PGlite it uses an in-process mutex. Both preserve the invariant — one append at a time per tenant — but they do it at different layers, and the canon says so explicitly. A related honesty note: PGlite is for tests and offline use only; there is no horizontal worker scaling guarantee on that driver. If you run two workers against one embedded database, the design makes no promises.

**Note:** The single migration file in the repository is not a limitation; it is a starting point. The journal exists so the second, third, and tenth migrations have somewhere ordered to live.

## Chapter 14 — Authentication and Authorization

Every governance claim — who approved, who overrode, who authorized a reserved action — is only as good as the identity system underneath it. Greymatter's model is deliberately small: one identity resolution path with a development fallback, four ranked roles, two enforcement helpers, and an error vocabulary that turns authorization failures into machine-readable signals.

### Identity: Clerk or dev fallback

Production identity is Clerk. When Clerk is configured, the console resolves the acting member from the Clerk session. When it is not — local development and tests — a deterministic fallback takes over: the browser carries cookie `gm_dev_member`, and API callers identify with the header `x-dev-member-id`. Both paths live in `src/lib/auth.ts`; route protection, including the redirect to the sign-in page, lives in `src/middleware.ts`. The fallback is deterministic on purpose: tests and local runs need the same identity every time to be reproducible.

One endpoint is exempt: `GET /api/health` is public, because a health check that requires credentials cannot be checked by the things that need to check it. Everything else requires an authenticated member.

**Warning:** The dev-identity fallback is for development and tests only. It exists so you can run the console offline, not as a second production authentication mechanism. Configure Clerk before real people touch a real tenant.

### Four roles, ranked

Authorization is a rank comparison. Each role has a numeric rank, and `requireRole` (in `src/lib/auth.ts`) demands at least a given rank.

| Role | Rank | Capabilities |
|---|---|---|
| auditor | 1 | Read-only everywhere, plus evidence exports |
| reviewer | 2 | Everything above, plus approve/reject Sentences and Documents |
| operator | 3 | Everything above, plus daily operations, gate runs, queue control, runbooks, reserved-action lifecycle |
| owner | 4 | Everything above, plus settings and handover completion |

The blanket rules: reads need `auditor` or higher; writes need `operator` or higher; settings changes and handover completion need `owner`. Ranks are numbers, not enums of behaviors, so a check is a single comparison and a new role is a schema enum value plus a rank decision rather than a web of permission tables.

### The approval exception: requireApprovalRole

One escalation deserves its own helper. Approving or rejecting a Sentence or Document additionally requires `requireApprovalRole` — an explicit check that the member is a `reviewer` or `owner`. This is the separation of duties that BR-SEN-003 encodes: the person who runs the company's daily operations (operator, rank 3) is deliberately not the person who decides what the company's standing instructions are. An operator who presses approve gets a 403, not an approval. This is why the console's permission model has two axes and not one: rank for general capability, and the approval flag for the specific decisions that define what the company believes.

### Errors as governance signals

Authorization failures are typed consistently across every endpoint:

| Condition | HTTP status |
|---|---|
| Not authenticated (no session, no dev identity) | 401 |
| Role rank insufficient, or approval role missing | 403 |
| Zod validation failed on a write | 400 |
| Capacity budget exceeded (BR-CAP-002) | 429 |
| Unknown or cross-tenant resource | 404 |

The 404 rule deserves emphasis: a resource that exists but belongs to another tenant is indistinguishable from one that does not exist. Tenancy leaks are prevented by making the leak invisible.

### Membership is a decision, not a side effect

When someone signs in with Clerk for the first time, the console does not silently create a member row. Membership is an explicit, auditable insert — an owner (or the bootstrap process) decides "this Clerk identity is this member, with this role," and the decision is recorded in the audit chain. The canon lists the absence of automated member provisioning as a v1 non-goal, and it is a non-goal worth defending: in a governance product, the moment an account exists is a governance event, and automating it would remove the one human checkpoint that stands between an external identity provider and your company's records.

The practical workflow for the one-person company is simple: you provision yourself once, as `owner`, through an explicit insert, and the audit chain records that the tenant's history began with a deliberate act. Chapter 27 returns to this procedure when a second and third person join.

## Chapter 15 — Cryptographic Integrity

A governance console accumulates a history that people will later want to dispute. An agent will claim it was told something it was not; an operator will wonder whether a setting was changed before or after an incident; an auditor will ask whether the record was edited after the fact. Greymatter's answer is not prevention — anyone with database access can eventually write anything — but detection. This chapter explains the machinery that makes editing history detectable, cheaply and with ordinary tools.

### Canonical JSON first

Hashing is only meaningful if the bytes hashed are unambiguous. Two serializations of the same object — keys in different orders, whitespace differences — produce different digests and make the hash meaningless. So every hash in the console is taken over canonical JSON, produced by `src/core/canonical.ts`: keys sorted recursively, serialization deterministic, no insignificant variation. The same content always yields the same bytes, and therefore the same SHA-256 digest.

The same discipline protects Sentence content (BR-SEN-001): a version's `content_hash = SHA-256(canonicalJson({statement, scope, permittedTools}))`, with `permittedTools` sorted before hashing so that a tool list passed in any order yields one digest. The property is tested directly — the same content with two different key orderings must produce the same hash — because "hash determinism" is exactly the kind of promise that seems obvious and fails subtly. A truncated example makes the format concrete: `6463622f7ef95618…` is a hex SHA-256 digest, shown shortened here; the full value is 64 hex characters.

### The per-tenant audit chain

The audit chain is the centerpiece. Every mutation produces an audit event, and each event's `entry_hash = SHA-256(canonicalJson({seq, tenantId, eventType, actorType, actorId, resourceType, resourceId, action, payload, prevHash, createdAt}))`. The eleven fields include the event's content (`payload`), its identity context (who and what), and `prevHash` — the entry hash of the previous event in this tenant's chain. The first event's `prevHash` is the genesis value: 64 zeros. `seq` is a global bigserial across all tenants, but chains are per-tenant: filtering `audit_events` by `tenant_id` and following the hash links yields one unbroken strand per tenant.

```mermaid
flowchart LR
    G["genesis<br/>prev_hash: 000...000 (64 zeros)"] --> E1["seq 1<br/>entry_hash: 3f9a..."]
    E1 --> E2["seq 2<br/>prev_hash: 3f9a...<br/>entry_hash: 91c4..."]
    E2 --> E3["seq 3<br/>prev_hash: 91c4...<br/>entry_hash: 0b7e..."]
```

Figure 15.1: A per-tenant chain. Each entry embeds the previous entry's hash, so changing any historical field changes that entry's hash and breaks every link after it.

### Transactional append

A chain is only trustworthy if the mutation and its audit event are inseparable. BR-AUD-002 makes it so: audit events are written in the same transaction as the mutation they describe. If the mutation commits, the audit event commits with it; if the mutation rolls back, no orphaned event exists. There is no window in which the system changed its state without leaving a matching record.

Appends also serialize per tenant, so two concurrent writers cannot interleave chains. The mechanism differs by driver, honestly and by design: on pooled Postgres the service takes a database advisory lock; on PGlite it holds an in-process mutex. Both enforce the same invariant — one append at a time per tenant — which is what allows `prev_hash` to be read and embedded safely.

### Verification

Integrity you cannot check is integrity you do not have. `GET /api/audit/verify` recomputes every entry hash from the stored fields and checks linkage: each `prev_hash` must equal the previous entry's `entry_hash`, starting from the 64-zero genesis. The recomputation uses the same canonicalization as the writer, so a verifier does not trust the writer's arithmetic — it repeats it.

What does verification catch? Any edit to a hashed field: an altered `payload`, a rewritten `actorId`, a changed `createdAt`. Because the tampered entry's hash no longer matches its content, and every later entry embeds that hash, one edit poisons the rest of the tenant's chain — the damage is loud, not silent.

And what does it not catch? The canon documents the limitation: `summary` is a human-oriented field that is not covered by the entry hash, so it can be edited without breaking the chain. The hashed fields — payload, actor, resource, action, timing — are the evidentiary core; the summary is display text. This is an honest boundary, stated in the canon rather than discovered by an auditor.

### What the chain proves

The chain proves continuity and content: that this tenant's record, from genesis to the latest event, is exactly as written when each event was appended — no gaps, no rewrites of hashed fields. It does not prove the world outside the database: an event can faithfully record a false claim made at request time. That distinction keeps the system's promise precise, and exporting evidence beyond the console's walls is the subject of the evidence bundle (Chapter 23 and Appendix E): the bundle carries the chain digest so an off-console copy can be checked against the live record later.

## Chapter 16 — Reliable Distributed Workflows

The moment work leaves the console — a message sent, a payment executed, anything touching an external system — it becomes a distributed-systems problem. Networks partition, providers time out, retries double-fire. Greymatter's answer is a durable queue with exactly-once creation semantics, bounded retries, automatic failure isolation, and a human override for the worst days. This chapter covers the machinery in `src/services/queue.ts` and its policy brain, `src/core/queue-policy.ts`.

### Tickets, attempts, and the retry ladder

Work is a ticket (`TIK-0001`, `TIK-0002`, …). Each execution pass is an attempt, numbered from 1 — there is no attempt zero. A ticket type has a `max_retries` budget, and BR-QUE-001 states the exhaustion rule precisely: attempt N fails when N ≥ 1 + max_retries, at which point the ticket becomes `dead_letter`. Between attempts, the ticket waits out an exponential backoff: base 60 seconds × 2^(n−1), capped at 30 minutes.

| Failed attempt | Next attempt waits |
|---|---|
| 1 | 60 seconds |
| 2 | 120 seconds |
| 3 | 240 seconds |
| 4 | 480 seconds |
| 6+ | 1,800 seconds (30-minute cap) |

The ladder is deliberate: give a transient provider hiccup a minute, give a real outage half an hour, and never hammer a failing dependency on your way to the dead letter.

### Atomic claims

The worker may be triggered by a cron schedule or a manual tick, and nothing prevents overlapping invocations. Claims are therefore atomic at the database: the claim query uses `FOR UPDATE SKIP LOCKED`, so two concurrent workers selecting work will each lock and receive different tickets, and a ticket being processed is invisible to the next claimer. No ticket is ever claimed twice, and no claim is ever lost — the lock lives inside the transaction that records the attempt.

Claims pass two gates first, in order. Shutters first: BR-QUE-004 makes a shutter a manual per-type kill switch, and an engaged shutter blocks ALL claims of that type. Breakers second: BR-QUE-002 honors the per-type breaker state, and when a breaker is `half_open`, the probe design claims exactly one ticket — a single cautious test, not a flood.

### Circuit breakers

A dependency that fails repeatedly should not consume the queue's patience ticket by ticket. The circuit breaker (BR-QUE-003) counts consecutive failures per ticket type: 5 consecutive failures and the breaker opens. An open breaker stops claims of that type for a cooldown of 5 minutes, after which the breaker goes `half_open` and admits a single probe ticket. Probe success closes the breaker and resumes normal flow; probe failure reopens it for another cooldown. A manual reset is always available and is audited — like everything a human does to safety machinery, it leaves a record.

```mermaid
flowchart LR
    C["closed"] -- "5 consecutive failures" --> O["open"]
    O -- "cooldown 5 min elapses" --> H["half_open"]
    H -- "probe succeeds" --> C
    H -- "probe fails" --> O
    O -- "manual reset (audited)" --> C
```

Figure 16.1: Circuit breaker states — `closed`, `open`, `half_open` — exactly the `breaker_state` enum. The probe is the design's humility: one ticket is risked, not the queue.

### Shutters: the human kill switch

Breakers are automatic; shutters are not. A shutter is the operator's deliberate statement that a ticket type must not run — engaged before a maintenance window, while investigating an incident, or when a provider is misbehaving in a way automation cannot judge. Engaging or releasing a shutter is audited with the acting member's id, so the record shows not just that the flow stopped but who stopped it. The pairing is the point: the breaker answers "has this type proven itself broken?", and the shutter answers "have I decided it must not run?".

### Dead letters and single recovery

When retries are exhausted, the ticket moves to the dead letter view — one dead letter per ticket, recovery recorded in-row. BR-QUE-005 sets the recovery rule: recovering requeues the ticket with a fresh attempt budget and records the recovery; a dead letter can be recovered once. One recovery forces the operator to fix the cause before retrying rather than pinning the ticket alive forever; if a recovered ticket dies again, it is a new dead letter and a new, conscious decision. Chapter 25 gives the full operating procedure.

### Idempotency everywhere

Distributed work needs creation that does not double-fire, and three rules provide it. BR-IDM-001: creating a ticket with the same tenant + idempotency key + payload replays the original ticket, marked `replayed: true` — safe to retry the create. BR-IDM-002: the same key with a different payload is an error, not a silent fork (409 `idempotency_conflict`). BR-IDM-003 generalizes to the API: write endpoints accept an `Idempotency-Key`; the first execution stores a response snapshot; a retry with the same request hash replays the snapshot with header `x-idempotent-replay: true`; a hash mismatch under the same key is a 409. The same discipline covers tickets, documents, gates, sentences, costs, and reserved actions.

### The worker tick

The queue runs when `POST /api/queue/tick` runs. In production that endpoint is scheduled with a cron (Chapter 23); in development you call it by hand. The tick claims due tickets, executes them through the executor integration point — the canon is explicit that v1 has no real provider integrations — records attempts, advances backoff, and updates breaker counts. A drill mode, `?simulate=fail`, forces failures so you can rehearse the entire machinery: backoff, dead letters, breakers — without waiting for a real outage.

## Chapter 17 — Evidence-Based Knowledge Systems

An AI company's answers shape its actions, and an answer that cannot cite its source is a liability wearing a confident tone. The memory module — `src/services/memory.ts` around the pure `src/core/memory-engine.ts` — implements a strict contract: documents are hashed and chunked, evidence is gated by approval, answers cite what supports them, and anything unsupported is refused. Nothing is improvised.

### Ingest: hash, chunk, stamp

A document enters as a version. Content is hashed (BR-MEM-001) and split into chunks of roughly 800 characters at paragraph boundaries — never mid-sentence — so each chunk is a coherent, quotable unit. Chunks are stamped with citation ids of the form `DOC-0001#v1#c3`: document reference, version, chunk number, unique per tenant. The citation id is the atomic unit of evidence for everything that follows; when an answer cites a chunk, it names exactly which slice of which version of which document said it.

### Approval gates evidence

Knowledge becomes citable only through the same approval discipline as Sentences. BR-MEM-002: only chunks of approved documents — the latest approved version — are citable evidence. A draft is invisible to the answering engine; a revision resets to draft and the old approval no longer counts; and archiving removes evidence immediately, not at some later reindex. The gate means the console never quotes a document a reviewer has not accepted, and the immediate removal on archive means revoked knowledge stops being evidence the moment the revocation happens.

### Scoring answers: transparent and lexical

When a question arrives, the engine retrieves candidate chunks and scores them with lexical, fully transparent matching (BR-MEM-003): 70% question coverage — how much of the question's meaningful vocabulary the chunk contains — plus 30% specificity. An answer is supported if and only if the best chunk scores at least 0.34 AND covers at least 0.5 of the question tokens; both thresholds must be met, and a supported answer cites up to 5 chunks. Both numbers are canon, both are testable, and both can be recomputed by hand from the chunk text — that is the point of lexical scoring.

```mermaid
flowchart LR
    D["draft"] --> V["version created<br/>content hashed"]
    V --> C["chunks stamped<br/>DOC-0001#v1#cM"]
    C --> AP["approved"]
    AP --> CIT["citable evidence"]
    AP -- "archive" --> ARC["archived — evidence removed immediately"]
```

Figure 17.1: The memory pipeline. Evidence exists only on the path through approval; archiving is a dead end for citations.

### Refusal over improvisation

The scoring thresholds produce three outcomes, and two of them are refusals. If no chunk clears both bars, the answer is `refused_unsupported` with a fixed refusal text — the same words every time, never generated on the fly. BR-MEM-004 is the rule and the philosophy: refusal over improvisation. The engine does not paraphrase speculatively, does not hedge with a guess, does not answer "probably." It answers with citations or it declines, and the decline is itself an auditable event recorded like any other.

For a one-person company, refusal is a feature with a daily use: the memory canary (Chapter 24) asks one question that should succeed and one that should refuse, every day. A canary that refuses when it should support — or supports when it should refuse — tells you the evidence base drifted before a customer finds out.

### Why lexical, by design

Vector embeddings would find fuzzy matches lexical scoring misses, and the canon deliberately lists embeddings as a v1 non-goal. The trade is explainability: a lexical score can be recomputed, argued with, and tuned by thresholds written in the rule catalog; a nearest-neighbor score in an embedding space cannot be explained to an auditor in one sentence. When embeddings arrive — Chapter 28 marks it as planned, not implemented — they will enter as secondary evidence alongside the transparent lexical layer, not as a replacement for it. A governed system must be able to show its work, and showing your work starts with scoring you can read.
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
# Part V (concluded) & Appendices

| Field | Value |
|---|---|
| Title | The Greymatter Book — Chapters 26–28 and Appendices A–E |
| Version | 1.0 |
| Publication date | 2026-12-28 |
| Status | Draft |
| Intended audience | The owner-operator, and engineers preparing the console for others |
| Scope | Governance metrics, scaling beyond one person, the honest roadmap; reference appendices |
| Revision history | \| Version \| Date \| Status \| Notes \| / \| 1.0 \| 2026-12-28 \| Draft \| First draft, checked against SYSTEM-REFERENCE.md \| |

The last three chapters close the argument the book opened. Governance is not a product you install; it is a practice you can measure (Chapter 26), extend (Chapter 27), and grow deliberately without breaking the guarantees that made it worth building (Chapter 28). The appendices that follow are the reference layer: commands, endpoints, the full BR-* catalog, terminology, and the evidence bundle format.

## Chapter 26 — Measuring Governance Effectiveness

A governance system that cannot show whether it is working is a ritual. The console avoids this by generating its own measurements as a side effect of operating: every review charge, gate run, dead letter, and audit event is a datum. This chapter defines five metrics, where each lives, and what good looks like.

### Review-unit burn as attention telemetry

The review ledger records every governance activity with its unit cost — approvals at 5, rejections at 2, document reviews at 4, dead letter reviews at 8, gate overrides at 3, handover rehearsals at 10, reserved action authorizations at 5. Summed per day against the budget (BR-CAP-001), the burn is a direct measurement of where human attention went. Read it two ways. As a budget signal: burn near the warn threshold means governance crowded out other work, or reality got harder — both worth knowing. As a pattern: a week heavy on dead letter reviews (8 each) says the queue is sick; a week heavy on overrides (3 each) says gates are firing warnings the operator keeps talking past, which is either tuning debt or a habit worth breaking. Attention telemetry turns the vague question "am I spending too much time governing?" into a number with a cause.

### Spend attribution

`cost_entries` append each cost in integer micros attributed to the provider and model that incurred it. The daily ceiling (default $50.00, stored as 50_000_000 micros) with its 80% warn band (BR-CAP-003) bounds the total; the attribution makes the total explainable. The useful cut is not just "how much today" but "which provider and which model" — the basis for decisions like moving work to a cheaper model or noticing that one integration's costs crept. Because entries are append-only and money never floats (BR-CAP-004), the numbers recompute identically every time they are read; attribution disputes are arithmetic, not archaeology.

### Gate pass rates

`gate_runs` record every run's verdict — pass, warn, fail — with per-check detail and typed evidence. Rate them per gate over time. A gate that always passes is a check worth questioning (is it measuring anything?); a gate that warns constantly is a threshold that no longer matches reality — tuning it is cheaper than override after override; a gate that fails occasionally and correctly is doing its job. The rate is also evidence for the releases themselves: the audit trail shows that a given release proceeded behind a pass (or an explicitly overridden warn with a written rationale), which is exactly the record a post-incident review will ask for.

### Dead-letter dwell

A dead letter's age is a measure of response time to broken work. Track the interval from a ticket entering `dead_letter` to its single recovery (BR-QUE-005) or its explicit abandonment. Short dwell means the daily sweep is catching failures as designed. Long dwell is a smell with two possible causes — the failure type is not understood yet, or triage keeps being deferred — and both argue for a fix rather than tolerance. Recurring dead letters of one type, paired with the breaker history, usually localize a failing dependency faster than any amount of log reading.

### Audit coverage

Coverage has two parts. Completeness: the audit event stream should contain an event for every state change you know about — the services guarantee this by construction (one transaction, one append), and a spot check against recent activity confirms it. Integrity: `GET /api/audit/verify` passing means the chain holds from genesis to the latest event. Coverage is the metric behind all the others — review charges, gate runs, dead letters, and exports are all recorded through the same chain — so a verify failure is not one broken metric; it is every metric's foundation in doubt. Run the verification daily (Chapter 24) and treat coverage as a yes/no property, not a percentage.

### Reading the five together

Each metric is a sentence; together they are a diagnosis. High attention burn plus high override rate plus clean gate passes says thresholds need tuning. Rising spend with flat output says a model or provider changed, and the attribution names it. Dead-letter dwell creeping up while review burn stays low says the sweep is skipping step 2. The console does not draw these conclusions for you — it surfaces the records, append-only and hash-chained, that make the conclusions defensible.

## Chapter 27 — Scaling Beyond One Person

The console was built for a one-person company, and its honesty about that shows in the design: self-approval is recorded as a documented residual risk (BR-SEN-003), membership is an explicit insert, one member maps to one tenant. Growth does not require re-architecting; it requires using the roles that were already there. This chapter covers the mechanics of adding people and, more importantly, what must not change when they arrive.

### Adding members

A new person becomes a member through an explicit, auditable insert: the owner decides this identity is this person, with this role, and the audit chain records the decision. There is no automated provisioning from Clerk — by design, listed in the canon as a v1 non-goal — because in a governed system the moment an account exists is a governance event, and automating it would delete the one human checkpoint between an external identity provider and the company's records. The procedure is small: provision the member, assign the rank, and let the first sign-in happen under a role that can read everything and write almost nothing until trust and training catch up.

### Roles as delegation patterns

The four ranked roles map to delegation patterns, not just permissions:

| Pattern | Roles involved | The property it buys |
|---|---|---|
| Maker-checker | operator proposes, reviewer approves | No standing instruction changes without a second person |
| Operator separation | operator runs, owner owns settings and handovers | Daily work and structural change are different hands |
| Read-only assurance | auditor sees everything, writes nothing | Oversight that cannot become interference |
| Human-only authorization | any actor requests, a human authorizes | Reserved verbs stay with people (BR-RES-002) |

The sharpest edge is `requireApprovalRole`: an operator cannot approve Sentences or Documents, full stop. The moment a second person holds reviewer rank, the self-approval residual risk disappears — approvals stop being one person talking to themselves and become the maker-checker pattern the rule always anticipated. This is the single highest-value hire for a governed company, and it costs one member insert with role `reviewer`.

### What changes, and what must not

What changes: capacity budgets acquire meaning (review units were always a fiction for one person; with three people they measure a real, shared attention pool — the per-day ledger makes the pool visible); delegation becomes explicit (a runbook handed to an operator, a rehearsal recorded, readiness criteria computed from facts — BR-HND-001 — rather than asserted); and the weekly export moves from archival prudence to accountability (an auditor who was not present at last month's decisions can read the bundle, verify the chain, and catch up).

What must not change: tenant isolation (each member still maps to one tenant; cross-tenant access remains a 404, not a permission); the hash chain (new members append events under their own ids; nobody, including the owner, edits history); human-only authorization of send, delete, and pay (a second person does not make typed confirmations delegable — the phrase binds verb, resource type, and resource id to a human decision, BR-RES-003); and refusal behavior in memory (an approved-evidence-only knowledge base is not relaxed because more people now vouch for it). The rules that protect the system from its operators protect it from its operators' friends too.

### Onboarding, concretely

A new member's first day, in the console's own terms: provision the member with the right role; walk them through the daily sweep of Chapter 24 (read-only if they are an auditor); have them read the runbooks and the BR-* catalog in Appendix C; and give them one governed action to perform — a document review at 4 units, a dead letter triage at 8 — so their first interaction with the console is a charge on the ledger, an audit event with their id, and a flash message naming what they did. From that moment, their work is in the chain like everyone else's, which is the only onboarding promise a governance system should make.

## Chapter 28 — The Future of Governed AI Operations

Every future in this chapter is marked for what it is: **Planned (not implemented in v1)**. The canon lists each as a non-goal, which is not a dismissal — it is a record that the v1 design chose a smaller, fully verified surface over a larger, half-verified one. The roadmap's discipline is that each item retires a non-goal without weakening the guarantees, and each has a natural home in the seams the architecture already left open.

### Real provider integrations

Today the ticket executor and the reserved-action effect are integration points that return summaries — the canon is explicit that no real provider integrations ship in v1. The first roadmap item is to fill those seams: a `send` that actually sends, a `pay` that actually pays, ticket types that drive real provider APIs. The governance around them already exists — typed confirmation binds verb, resource, and resource id (BR-RES-003); execution requires `authorized` status inside the 24-hour window (BR-RES-004); breakers and shutters bound the blast radius; every transition is audited with a human actor. The work is therefore plumbing plus policy mapping per provider, not a redesign — which was the reason the integration points were shaped as seams.

### Embeddings as secondary evidence

Lexical scoring is transparent and recomputable, and that is why it is the primary evidence scorer: a threshold dispute can be settled by reading the rule and re-running the arithmetic. Embeddings would recall paraphrases lexical matching misses — a genuine capability gap. **Planned (not implemented in v1):** embeddings enter as secondary evidence — a recall layer that proposes candidate chunks, with the lexical layer still deciding support at 0.34/0.5 and still naming citations. The rule catalog would gain a rule for how candidates are proposed; the support rule would not change. A governed answer must still show its work; embeddings would widen what it can find, not how it may claim it.

### Row-level security

Tenancy is currently row-level by convention: every business table carries `tenant_id`, every query filters it, and the test suite proves cross-tenant reads and writes fail with 404. **Planned (not implemented in v1):** Postgres row-level security policies as a second, database-enforced layer beneath the application convention — defense in depth, so that a future query that forgets its filter fails at the driver rather than leaking. The change is compatible with everything above it: same schema, same tables, same tests, one new migration and a set of policies. RLS would not have prevented anything in v1 (the query paths are few and tested), but as the surface grows — more integrations, more contributors — the database-side enforcement stops being redundant and starts being cheap insurance.

### Rate limiting

The console validates every write (Zod), prices every governance action (review units), and ceilings spend (BR-CAP-003) — but it does not yet rate-limit API traffic. **Planned (not implemented in v1):** per-member and per-key request limits at the route-handler edge, protecting the queue and the provider integrations from runaway callers, including the agents that request reserved actions. The natural companion to idempotency (BR-IDM-001 through 003): a caller that retries is safe, a caller that floods is slowed, and neither changes the governance semantics underneath.

### The non-goals that stay goals

Two items on the canon's list are not on this roadmap, and their absence is the roadmap's character. There is no plan for multi-tenant UI switching — one member maps to one tenant by construction, and that simplicity is a feature to defend, not a limitation to remove. And audit `summary` remains outside the entry hash: the documented limitation stays documented, because widening the hashed fields someday is different from pretending the boundary does not exist today.

### What governed AI operations means, going forward

The bet underneath this book is that AI companies will be governed the way Greymatter governs: standing instructions with hashes and expiries, releases behind gates with evidence, dangerous verbs behind typed confirmations, attention priced and budgeted, history chained and verifiable. The v1 console implements that bet in full at one-person scale; the roadmap extends its reach — real providers, richer recall, harder isolation, calmer traffic — without ever trading away the property that made it worth building: every consequential act is attributable, and the record of those acts is tamper-evident by arithmetic, not by trust.

## Appendix A — Command Reference

All commands run from the repository root. Scripts are defined in `package.json`; the repository's checks (typecheck, test, build, smoke) are the same gates CI runs.

| Command | Purpose | Notes |
|---|---|---|
| `npm install` | Install the locked dependency tree | Run first on a fresh clone |
| `npm run dev` | Start the Next.js development server | Use `.env` from `.env.example`; dev-identity sign-in via cookie `gm_dev_member` |
| `npm run db:migrate` | Apply versioned SQL migrations | Runs `db/migrate.ts` against the configured database; works for PGlite and Postgres |
| `npm run db:seed` | Seed development data | Creates a development tenant, members, and sample governance records |
| `npm run typecheck` | TypeScript strict compile of the whole tree | Must report zero errors |
| `npm test` | Run the Vitest suite | 13 files, 122 tests (70 pure-engine + 52 integration) against real SQL via PGlite |
| `npm run build` | Production Next.js build | Gate before deploy |
| `npm run smoke` | Boot the built server (PGlite) and verify it serves | Checks health, 401 auth enforcement, sign-in page, redirect behavior |

## Appendix B — API Quick Reference

All endpoints except `GET /api/health` require auth (Clerk session or `x-dev-member-id` in dev/test). Reads: `auditor`+. Writes: `operator`+. Handover completion and settings-owner actions: `owner`. Write endpoints are Zod-validated; those marked ⟂ accept `Idempotency-Key` (BR-IDM-003).

| Methods | Endpoint | Purpose | Access |
|---|---|---|---|
| GET/POST | `/api/answers` | Ask a question / list answers ⟂ | GET auditor+ · POST operator+ |
| GET | `/api/audit/events` | List audit events | auditor+ |
| GET | `/api/audit/verify` | Recompute and verify the tenant chain | auditor+ |
| GET | `/api/capacity` | Review-unit and spend status for today | auditor+ |
| GET/POST | `/api/costs` | List / record cost entries ⟂ | GET auditor+ · POST operator+ |
| GET | `/api/dead-letters` | List dead letters | auditor+ |
| POST | `/api/dead-letters/[id]/recover` | Recover a dead letter (once, fresh budget) | operator+ |
| GET/POST | `/api/documents` | List / create documents ⟂ | GET auditor+ · POST operator+ |
| GET/POST | `/api/documents/[id]/transition` | Document lifecycle transitions ⟂ | operator+ |
| GET | `/api/exports/audit` | Audit trail as JSON (`?download=true`) | auditor+ |
| GET | `/api/exports/bundle.zip` | Evidence bundle ZIP (manifest, JSON, markdown, README) | auditor+ |
| GET/POST | `/api/gate-runs/[id]/override` | Inspect / override a run (warn only, rationale) | operator+ |
| GET/POST | `/api/gates` | List / create gates ⟂ | GET auditor+ · POST operator+ |
| POST | `/api/gates/[id]/run` | Run a gate | operator+ |
| GET/POST | `/api/handovers` | List / create handovers ⟂ | GET auditor+ · POST operator+ |
| GET/POST | `/api/handovers/[id]` | Handover detail / completion (7 criteria) | completion: owner |
| GET | `/api/health` | Liveness probe | public |
| GET | `/api/overview` | Overview tiles data | auditor+ |
| GET/POST | `/api/queue/breakers` | List / reset breakers (reset audited) | POST operator+ |
| GET/POST | `/api/queue/shutters` | List / engage-release shutters (audited) | POST operator+ |
| POST | `/api/queue/tick` | Worker entry point (`?simulate=fail` drill) | operator+; schedule with cron |
| GET/POST | `/api/reserved-actions` | List / request reserved actions ⟂ | POST: any authenticated actor (agents may request) |
| POST | `/api/reserved-actions/[id]/transition` | Authorize/execute/deny/cancel/expire | authorize+execute: human, operator+ (agents rejected) |
| GET/POST | `/api/runbooks` | List / create runbooks ⟂ | GET auditor+ · POST operator+ |
| GET/POST | `/api/runbooks/[id]/transition` | Runbook lifecycle / rehearsals ⟂ | operator+ |
| GET/POST | `/api/sentences` | List / create sentences ⟂ | GET auditor+ · POST operator+ |
| GET/POST | `/api/sentences/[id]/transition` | Approve/reject/renew/revoke/revise ⟂ | approve/reject: `requireApprovalRole` (reviewer/owner) |
| GET/PUT | `/api/settings` | Read / write operating settings | PUT: owner |
| GET/POST | `/api/tickets` | List / create tickets ⟂ | GET auditor+ · POST operator+ |

## Appendix C — The BR-* Rule Catalog

The 32 governance invariants from the canon (`publications/SYSTEM-REFERENCE.md` §4), one line each. Cite IDs, never paraphrase, in any Greymatter publication.

| ID | Rule |
|---|---|
| BR-SEN-001 | Sentence hash determinism: `content_hash = SHA-256(canonicalJson({statement, scope, permittedTools}))`, tools sorted, key-order independent (tested). |
| BR-SEN-002 | Immutable versions: every content change creates a new version row; versions are never edited. |
| BR-SEN-003 | Approval binds identity: approving sets approved_version + approved_hash; requires reviewer/owner; decision, rationale, reviewer recorded; self-approval recorded as such (residual risk). |
| BR-SEN-004 | Revise → re-approve: revising creates v(N+1), resets to draft, clears approved hash; revoked sentences are immutable. |
| BR-SEN-005 | Expiry: approved sentences past `expires_at` are lazily expired on list; expiry audited with actor=system. |
| BR-SEN-006 | Renewal: only approved sentences can be renewed; extends `expires_at`. |
| BR-GAT-001 | Verdict aggregation: any FAIL ⇒ fail; else any WARN ⇒ warn; else pass; missing evidence ⇒ skipped (pass); unknown check types FAIL CLOSED. |
| BR-GAT-002 | Override policy: only warn verdicts are overridable, by operator+, with written rationale, audited; fail can never be overridden. |
| BR-GAT-003 | Evidence provenance: audit/capacity/spend/knowledge evidence collected live; tests/build evidence caller-supplied and stored with the run. |
| BR-QUE-001 | Max retries → dead letter: attempt N fails when N ≥ 1+max_retries ⇒ `dead_letter`; backoff 60s × 2^(n−1) capped 30 min. |
| BR-QUE-002 | Atomic claims: `FOR UPDATE SKIP LOCKED`; shutters honored, then breakers per type; half-open probes claim exactly one ticket. |
| BR-QUE-003 | Circuit breaker: 5 consecutive failures of one type ⇒ open; 5-min cooldown ⇒ single probe; probe success closes, failure reopens; manual reset audited. |
| BR-QUE-004 | Shutters: manual per-type kill switch; engaged shutter blocks ALL claims of that type; engage/release audited with member id. |
| BR-QUE-005 | Recovery: dead-letter recovery requeues with a fresh attempt budget and records the recovery; a dead letter can be recovered once. |
| BR-IDM-001 | Idempotent ticket creation: same tenant+key+payload ⇒ replay of the original ticket (`replayed: true`). |
| BR-IDM-002 | Conflict: same key, different payload ⇒ error (API 409 `idempotency_conflict`). |
| BR-IDM-003 | API idempotency: write endpoints accept `Idempotency-Key`; same request hash replays the snapshot (`x-idempotent-replay: true`); mismatch ⇒ 409. |
| BR-AUD-001 | Audit chain integrity: per-tenant append-only chain; entry hash over 11 canonical fields; genesis prevHash 64 zeros; verification recomputes and checks linkage; `summary` not hashed (documented limitation). |
| BR-AUD-002 | Transactional append: audit events written in the same transaction as the mutation; appends serialize per tenant (advisory lock on pooled Postgres; mutex on PGlite). |
| BR-RES-001 | Reserved actions: `send`, `delete`, `pay` are human-reserved. |
| BR-RES-002 | Request vs authorize: any actor (incl. agents via API) may request; only a HUMAN may authorize (agents/system rejected). |
| BR-RES-003 | Typed confirmation: authorization requires typing the exact per-resource phrase binding verb+resource type+resource id; stale or misdirected phrases cannot match. |
| BR-RES-004 | Execute-after-authorize: execution requires `authorized` status inside the 24h TTL; the effect is an integration point; every transition audited with human actor. |
| BR-CAP-001 | Daily review budget: units summed per day from the append-only `review_ledger`; status ok/warn/exceeded vs budget + warn threshold. |
| BR-CAP-002 | Charge-before-accept: activities charge units (approval 5, rejection 2, document review 4, dead letter review 8, override 3, rehearsal 10, reserved authorization 5); exceeding ⇒ `CapacityExceededError` (429); an already-succeeded decision is not rolled back when the charge fails. |
| BR-CAP-003 | Spend ceiling: daily ceiling default 50,000,000 micros ($50.00) with 80% warn band; status feeds gate checks. |
| BR-CAP-004 | Fixed-precision money: integer micros only; float inputs rounded at the boundary; non-integer micros rejected. |
| BR-MEM-001 | Versioned documents: content hashed; chunked by paragraphs (~800 chars, no mid-sentence cuts); chunks stamped `DOC-XXXX#vN#cM`. |
| BR-MEM-002 | Approval gates evidence: only chunks of the latest approved version are citable; archiving removes evidence immediately. |
| BR-MEM-003 | Evidence-backed answers: lexical scoring (70% coverage + 30% specificity); supported ⇔ best chunk ≥ 0.34 AND covers ≥ 0.5 of question tokens; up to 5 citations. |
| BR-MEM-004 | Refusal over improvisation: unsupported questions yield `refused_unsupported` with fixed refusal text; never invented content. |
| BR-HND-001 | Handover readiness: 7 criteria from verifiable facts (published runbook, rehearsal ≤30 days, rehearsal evidence, ≥1 approved sentence, no open dead letters, settings documented, chain verified); completion blocked unless all 7 hold; readiness JSON stored on the handover. |

## Appendix D — Glossary

Terms as the canon fixes them; use exactly these in every publication.

| Term | Definition |
|---|---|
| Sentence | A standing instruction of the company, versioned and hash-bound. |
| Version | An immutable snapshot of a Sentence or Document, e.g. v3. |
| Approval | The decision record binding an approver, a version, and its hash. |
| Gate | A defined set of release checks. |
| Gate run | One execution of a gate, with evidence and a verdict. |
| Check | A single evaluated condition within a gate run. |
| Verdict | A run's outcome: pass, warn, or fail. |
| Override | A human acceptance of a warn verdict, with rationale; fail is never overridable. |
| Ticket | A unit of durable queued work, e.g. `TIK-0001`. |
| Attempt | One execution pass of a ticket; numbered from 1. |
| Retry | A subsequent attempt after a failure, spaced by backoff. |
| Dead letter | A ticket whose retry budget is exhausted; recoverable once. |
| Circuit breaker | Automatic per-type failure isolation with states closed, open, half_open. |
| Shutter | A manual per-type kill switch; engaged, it blocks all claims of that type. |
| Document | A knowledge artifact, versioned and hash-bound. |
| Document version | An immutable revision of a document. |
| Chunk | A paragraph-bounded slice (~800 chars) of a document version. |
| Citation id | The chunk reference format `DOC-0001#v1#c3`, unique per tenant. |
| Answer | A memory response: supported or refused_unsupported. |
| Review unit | The measure of human attention charged for governance activities. |
| Budget | The daily review-unit allowance with its warn threshold. |
| Ceiling | The daily spend limit (default $50.00) with an 80% warn band. |
| Cost entry | An append-only spend record in integer micros, attributed to provider and model. |
| Runbook | An operational procedure stored as a markdown checklist (`- [ ] item`), e.g. `RB-0001`. |
| Checklist item | One step in a runbook checklist. |
| Rehearsal | A recorded practice run of a runbook; must be ≤30 days old to count. |
| Handover | The readiness-to-hand-off record, e.g. `HND-0001`, carrying computed readiness. |
| Readiness criterion | One of the 7 verifiable conditions for handover completion. |
| Audit event | One append-only record of a state change. |
| Chain | The per-tenant hash-linked event sequence: genesis, seq, prev_hash, entry_hash. |
| Idempotency key | A caller-supplied key making repeated writes safe and conflicts detectable. |
| Reserved action | A human-reserved verb: send, delete, pay. |
| Typed confirmation | The exact per-resource phrase required to authorize, e.g. `PAY INVOICE INV-2026-001`. |
| Member | An identified person in a tenant, with one role. |
| Role | A rank: auditor (1), reviewer (2), operator (3), owner (4). |
| Tenant | The isolation boundary; every business row belongs to exactly one. |

## Appendix E — Evidence Bundle Format

`GET /api/exports/bundle.zip` produces the evidence bundle: a ZIP with four components, defined in `src/services/exports.ts`.

| Component | Content |
|---|---|
| Manifest | Ties the bundle to its scope and moment: which tenant, when it was generated, and what the bundle contains. |
| JSON bundle | The exported records, including the audit events with their `seq`, `prev_hash`, and `entry_hash`. |
| Operational markdown | A human-readable rendering of the operational state for readers who will not open the JSON. |
| README | Carries the chain digest — the fingerprint of the tenant's chain at export time. |

The chain digest is the verification anchor: it summarizes the tenant's chain as exported, so a copy of the bundle held off-console can be compared against the live system later without trusting either side's word for it. Note honestly what the manifest does not promise: it describes the bundle's scope and contents; the cryptographic proof lives in the per-entry hashes, which the manifest summarizes but does not replace. Exact manifest field spellings are defined in `src/services/exports.ts` and its tests, not restated here.

### Verification steps

To verify a bundle — or a restored database — against a tenant's chain:

1. Call `GET /api/audit/verify` on the live console: every entry's hash is recomputed over the canonical JSON of the eleven hashed fields (`seq`, `tenantId`, `eventType`, `actorType`, `actorId`, `resourceType`, `resourceId`, `action`, `payload`, `prevHash`, `createdAt`), and linkage is checked from the genesis `prev_hash` of 64 zeros.
2. Export the bundle and record the chain digest from the README.
3. For an off-console check, recompute each entry hash independently over the same eleven fields, in canonical JSON — the verifier repeats the writer's arithmetic rather than trusting it.
4. Confirm linkage within the tenant filter: each event's `prev_hash` must equal the previous event's `entry_hash` for that tenant (the global `seq` is shared across tenants; chains are not).
5. Compare the recomputed final hash with the README's chain digest; a match means the exported copy and the live record agree.
6. Remember the documented boundary: `summary` is not covered by the entry hash, so digest equality proves the hashed fields, not the human-readable summary text.

**Note:** Verify after every restore (Chapter 23) and keep one bundle per week (Chapter 24). A bundle that has never been verified is luggage; a verified bundle is evidence.
