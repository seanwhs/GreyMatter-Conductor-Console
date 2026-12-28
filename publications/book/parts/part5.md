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
