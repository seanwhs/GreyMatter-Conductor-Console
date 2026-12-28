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
