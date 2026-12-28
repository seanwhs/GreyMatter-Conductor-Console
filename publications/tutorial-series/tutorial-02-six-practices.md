---
title: "Tutorial 02 — The Six Practices Mental Model"
version: 1.0
date: 2026-12-28
status: Reviewed
audience: New contributors, operators and technical writers who need a working map of the console before touching code.
scope: The Six Practices and their module, service, engine and invariant mapping. Mechanics are covered in Tutorials 03–06.
---

# Tutorial 02 — The Six Practices Mental Model

**Series context:** Part 2 of 5 conceptual tutorials (tutorials 01–06); this one turns Tutorial 01's problem list into a single working map of the product.

## Learning objectives

- State each of the Six Practices and the problem it answers, in one sentence each.
- For each practice, name the console module, the service file, the pure core engine and the BR-* invariants that govern it.
- Explain the service ⇄ engine split and why pure engines are tested without a database.
- Describe one observable behavior per practice — something you could watch happen in the running console.
- Read the practices-to-modules flowchart and place any API route into it.

## Prerequisites

- Tutorial 01 (the eight operational problems and the idea that every guarantee is a hash or a procedure).
- The canon: `publications/SYSTEM-REFERENCE.md` — especially §1 (module mapping) and §4 (invariants). This tutorial never contradicts it.

## Core concepts

Six Practices is the human-scale vocabulary for the console. A practice is something a person does; a module is where the console supports it; a service file is where the practice's *transactional* rules live; a core engine is where its *deterministic* rules live. That split is the most important architectural habit in the repository: services (in `src/services/*.ts`) open transactions, check roles with `requireRole` / `requireApprovalRole`, and append audit events; core engines (in `src/core/*.ts`) are pure functions — same input, same output, no database — which is exactly what makes them cheap to test exhaustively. Three cross-cutting concerns (Audit & Evidence, Reserved Actions, Settings) apply to every practice rather than belonging to one.

A practice also names an accountability stance: the console is built for a one-person company that wants to *behave like a company* — separating deciding, doing, reviewing and proving even when one person wears all the hats.

## Step-by-step walkthrough: the six practices, one by one

### 1. Own the Sentence

- **The problem:** instructions granted in conversation evaporate; nobody can later prove what the agent was told.
- **Console module:** Sentences.
- **Service file:** `src/services/sentences.ts`.
- **Core engine:** `src/core/canonical.ts` (canonical JSON and SHA-256 hashing).
- **BR-* invariants:** BR-SEN-001 (hash determinism), BR-SEN-002 (immutable versions), BR-SEN-003 (approval binds identity), BR-SEN-004 (revise → re-approve), BR-SEN-005 (expiry), BR-SEN-006 (renewal).
- **One observable behavior:** revising an approved Sentence resets it to `draft` and clears `approved_version` / `approved_hash` — the UI and API both refuse to pretend the old approval still covers new content.

### 2. Conduct the Vibe

- **The problem:** "looks fine to me" is not a release process; release decisions need mechanical aggregation.
- **Console module:** Gates.
- **Service file:** `src/services/gates.ts`.
- **Core engine:** `src/core/gate-engine.ts`.
- **BR-* invariants:** BR-GAT-001 (verdict aggregation: any `fail` ⇒ fail; else any `warn` ⇒ warn; else pass; missing evidence ⇒ `skipped`, which passes; unknown check types FAIL CLOSED), BR-GAT-002 (only `warn` verdicts are overridable, by operator+, with written rationale, audited), BR-GAT-003 (evidence provenance: audit/capacity/spend/knowledge evidence is collected live via `collectEvidence`; tests/build evidence is caller-supplied).
- **One observable behavior:** a gate run whose checks return one `warn` and the rest `pass` ends with verdict `warn`, and the override button appears only because the verdict is not `fail`.

### 3. Remember the Queue

- **The problem:** work assigned to an agent dies in chat threads; retries are invisible and failures disappear.
- **Console module:** Queue.
- **Service file:** `src/services/queue.ts`.
- **Core engine:** `src/core/queue-policy.ts`.
- **BR-* invariants:** BR-QUE-001 (attempt N fails when N ≥ 1 + `max_retries`; the ticket becomes a dead letter; backoff exponential base 60 s × 2^(n−1), capped 30 min), BR-QUE-002 (atomic claims with `FOR UPDATE SKIP LOCKED`, honoring shutters then breakers per type; half-open probes claim exactly one ticket), BR-QUE-003 (5 consecutive failures of one type ⇒ breaker opens; 5-minute cooldown ⇒ single probe; probe success closes, probe failure reopens), BR-QUE-004 (shutters are manual per-type kill switches; engaging one blocks all claims of that type), BR-QUE-005 (a dead letter can be recovered once, with a fresh attempt budget), BR-IDM-001/002 (idempotent ticket creation; same key + different payload ⇒ 409 `idempotency_conflict`).
- **One observable behavior:** with a shutter engaged on a ticket type, `POST /api/queue/tick` claims nothing of that type — the tick runs, the tickets stay put.

### 4. Cage the Memory

- **The problem:** an agent that improvises answers will invent policy; answers must come from approved evidence.
- **Console module:** Memory.
- **Service file:** `src/services/memory.ts`.
- **Core engine:** `src/core/memory-engine.ts`.
- **BR-* invariants:** BR-MEM-001 (documents versioned and hashed; chunked by paragraphs, ~800 chars, no mid-sentence cuts; chunk citation ids like `DOC-0001#v1#c3`), BR-MEM-002 (only chunks of the latest approved document version are citable; archiving removes evidence immediately), BR-MEM-003 (transparent lexical scoring: 70% question coverage + 30% specificity; supported ⇔ best chunk ≥ 0.34 and covers ≥ 0.5 of question tokens; up to 5 citations), BR-MEM-004 (refusal over improvisation: unsupported questions produce `refused_unsupported` with fixed refusal text).
- **One observable behavior:** asking a question with no matching approved chunk returns `refused_unsupported` — the same question, one approved document later, returns a supported answer with citations.

### 5. Release the Boy

- **The problem:** agent loops burn money and founder attention faster than a human notices.
- **Console module:** Capacity & Spend.
- **Service file:** `src/services/capacity.ts`.
- **Core engine:** `src/core/capacity-engine.ts`.
- **BR-* invariants:** BR-CAP-001 (daily review budget summed from the append-only `review_ledger`), BR-CAP-002 (charge-before-accept: `sentence_approval` 5, `sentence_rejection` 2, `document_review` 4, `dead_letter_review` 8, `gate_override` 3, `handover_rehearsal` 10, `reserved_action_authorization` 5 units by default; exceeding the budget raises `CapacityExceededError`, HTTP 429), BR-CAP-003 (daily spend ceiling, default 50,000,000 micros = $50.00, warn band at 80%), BR-CAP-004 (money is integer micros, never floats; non-integer micros are rejected).
- **One observable behavior:** approving sentences until the daily budget runs out flips the Capacity page from `ok` to `warn` (at the warn threshold) and then to `exceeded`, and the next approval is rejected — while the decision that already succeeded is not rolled back (documented behavior of BR-CAP-002).

### 6. Teach One Person

- **The problem:** whatever lives only in the founder's head is lost when the founder steps away.
- **Console module:** Handover.
- **Service file:** `src/services/handover.ts`.
- **Core engine:** `src/core/handover-readiness.ts`.
- **BR-* invariants:** BR-HND-001 (seven readiness criteria computed from verifiable facts: published runbook, rehearsal ≤ 30 days, rehearsal evidence, ≥ 1 approved Sentence, no open dead letters, settings documented, audit chain verified; completion is BLOCKED unless all seven hold; readiness JSON stored on the handover).
- **One observable behavior:** the completion action on a handover fails while any criterion is false, and the readiness JSON on the handover row says exactly which one.

### Cross-cutting: Audit & Evidence, Reserved Actions, Settings

- **Audit & Evidence:** `src/services/audit.ts` and `src/services/exports.ts` over `src/core/audit-chain.ts`. BR-AUD-001: a per-tenant append-only chain where `entry_hash = SHA-256(canonicalJson({seq, tenantId, eventType, actorType, actorId, resourceType, resourceId, action, payload, prevHash, createdAt}))`, genesis `prev_hash` is 64 zeros, and `GET /api/audit/verify` recomputes everything. BR-AUD-002: audit events are written in the same transaction as the mutation they describe. The documented limitation: `summary` is not hashed.
- **Reserved Actions:** `src/services/reserved.ts` over `src/core/reserved-actions.ts`. BR-RES-001..004: `send`, `delete` and `pay` are human-reserved; anyone may request, only a human may authorize (typed confirmation such as `PAY INVOICE INV-2026-001`), execution requires `authorized` status within a 24-hour window. The actual effect is an integration-point callback, not a shipped provider integration.
- **Settings:** `src/services/settings.ts` and `src/services/overview.ts`, JSONB per key `operating`; owner role required for owner-level changes.

## A complete runnable example (reading + one command)

The fastest way to see that these mappings are real is the test suite, whose files mirror the practices:

```bash
npm test
```

You should see these files pass (13 files, 122 tests — 70 pure-engine + 52 integration, all against real SQL via embedded PGlite with real migrations):

```text
tests/canonical.test.ts            Own the Sentence (hashing)
tests/gate-engine.test.ts          Conduct the Vibe
tests/queue-policy.test.ts         Remember the Queue
tests/memory-engine.test.ts        Cage the Memory
tests/capacity-engine.test.ts      Release the Boy
tests/handover-readiness.test.ts   Teach One Person
tests/audit-chain.test.ts          Audit chain (cross-cutting)
tests/reserved-actions.test.ts     Reserved actions (cross-cutting)
tests/integration-sentences.test.ts      …and five integration suites
tests/integration-queue.test.ts           that exercise service + engine
tests/integration-memory.test.ts          against the real schema
tests/integration-handover.test.ts
tests/integration-audit-capacity.test.ts
```

Note the symmetry: every practice has a pure-engine suite *and* (via the integration suites) coverage of its service layer. When you add a rule, decide first whether it is transactional (service) or deterministic (engine); Tutorial 04 shows what that looks like for hashing.

## Figure: practices map to modules and engines

```mermaid
flowchart TD
    subgraph PRACTICES["Six Practices"]
        P1["Own the Sentence"]
        P2["Conduct the Vibe"]
        P3["Remember the Queue"]
        P4["Cage the Memory"]
        P5["Release the Boy"]
        P6["Teach One Person"]
    end

    subgraph MODULES["Console modules"]
        M1["Sentences"]
        M2["Gates"]
        M3["Queue"]
        M4["Memory"]
        M5["Capacity & Spend"]
        M6["Handover"]
    end

    subgraph SERVICES["Service layer (transactions, roles, audit)"]
        S1["src/services/sentences.ts"]
        S2["src/services/gates.ts"]
        S3["src/services/queue.ts"]
        S4["src/services/memory.ts"]
        S5["src/services/capacity.ts"]
        S6["src/services/handover.ts"]
    end

    subgraph CORE["Pure engines (deterministic rules)"]
        C1["src/core/canonical.ts"]
        C2["src/core/gate-engine.ts"]
        C3["src/core/queue-policy.ts"]
        C4["src/core/memory-engine.ts"]
        C5["src/core/capacity-engine.ts"]
        C6["src/core/handover-readiness.ts"]
    end

    X1["Audit & Evidence<br/>src/core/audit-chain.ts"]
    X2["Reserved Actions<br/>src/core/reserved-actions.ts"]
    X3["Settings<br/>src/services/settings.ts"]

    P1 --> M1 --> S1 --> C1
    P2 --> M2 --> S2 --> C2
    P3 --> M3 --> S3 --> C3
    P4 --> M4 --> S4 --> C4
    P5 --> M5 --> S5 --> C5
    P6 --> M6 --> S6 --> C6

    X1 -.->|"every mutation appends"| SERVICES
    X2 -.->|"send · delete · pay"| SERVICES
    X3 -.->|"operating config"| SERVICES
```

**Figure 1:** Each practice flows left to right through module → service → pure engine. The three cross-cutting concerns (dotted lines) touch every service instead of owning one. What to notice: no practice talks to the database without its service file, and no deterministic rule lives in a service — that discipline is what the test suite above verifies.

## Common pitfalls

- **Putting rules in the wrong layer.** "Only reviewers may approve" is transactional (it lives in `requireApprovalRole` in `src/lib/auth.ts` and is checked by the service). "Any fail ⇒ fail" is deterministic (it lives in the gate engine). Mixing them makes testing harder.
- **Inventing a seventh practice.** Audit, Reserved Actions and Settings are cross-cutting, not practices. The canon's table is the authority.
- **Forgetting the non-goals** (canon §8): the queue executor and reserved-action effect are integration points; the memory engine is lexical; there is no multi-tenant UI. Frame accordingly.
- **Assuming overrides are escapes.** BR-GAT-002 only allows overriding `warn`. If a gate run failed, the only path forward is fixing the failing check.

## Exercises

1. For each of the six practices, write one sentence of the form "When X happens, the console Y" using the observable behavior from this tutorial.
2. Choose a new rule you would like the console to enforce (for example, "a Sentence may not permit the `pay` tool in production"). Decide whether it belongs in the service or the engine, and name the test file where its unit test would go.
3. Draw (or describe) the sequence of tables touched when a Sentence is approved: sentences, sentence_versions, approvals, review_ledger, audit_events. Which BR-* rules constrain each touch?

## Summary

The Six Practices — Own the Sentence, Conduct the Vibe, Remember the Queue, Cage the Memory, Release the Boy, Teach One Person — map one-to-one onto the console's six modules, each implemented as a service (transactions, roles, audit) plus a pure engine (deterministic rules), with three cross-cutting concerns (audit, reserved actions, settings) shared by all. Every practice is pinned by numbered BR-* invariants, and every invariant is executable as a test. With this map in hand, the remaining tutorials walk the code path by path: first run, hashing, versioning and approvals, and the end-of-life states.

## Completion checklist

- [ ] I can recite the Six Practices and their modules from memory.
- [ ] I can name the service and engine file for each practice.
- [ ] I can cite the BR-* ranges for at least four practices.
- [ ] I can state one observable behavior per practice.
- [ ] I can explain the service ⇄ engine split and its testing consequences.
- [ ] I can place Audit, Reserved Actions and Settings as cross-cutting, not practices.

**Next tutorial:** [tutorial-03-first-run.md](tutorial-03-first-run.md) — installing, seeding and running the console end to end.
