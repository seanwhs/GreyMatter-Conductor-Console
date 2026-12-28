---
title: "Tutorial 01 — Why an AI Company Needs Governance"
version: 1.0
date: 2026-12-28
status: Reviewed
audience: Founders and operators of one-person and small AI companies; technically curious readers deciding whether to adopt the console.
scope: Motivation and mental model only. No code changes, no commands beyond a passing glance at the product surface. Details are developed in Tutorials 02–06.
---

# Tutorial 01 — Why an AI Company Needs Governance

**Series context:** Part 1 of 5 conceptual tutorials in the Greymatter Conductor Console tutorial series (tutorials 01–06); this one sets up the problem before any code.

## Learning objectives

- Name the eight operational problems that appear when an AI agent does real work for a real company.
- Explain, for each problem, which Greymatter Conductor Console module answers it and which mechanism carries the guarantee.
- Distinguish governance (human decisions, recorded) from automation (agent actions, governed).
- Identify which guarantees are cryptographic (hashes, chains) and which are procedural (roles, budgets).
- Tour the Six Practices and know where each lives in the product.
- Know what the console does *not* do in v1 (the canon's non-goals), so you never over-promise it.

## Prerequisites

- No code is required in this tutorial. Comfort with the words API, database and audit log is enough.
- The authoritative reference for everything claimed here is `publications/SYSTEM-REFERENCE.md` (the canon). This tutorial paraphrases it; when in doubt, the canon wins.

## Core concepts

An AI company is a strange kind of company. Most of the daily "work" — drafting replies, paying invoices, deploying changes, answering customer questions — is proposed or executed by an agent that has no judgment of its own, no memory it can be held accountable for, and no sense of money. The human founder is the only party with judgment, and the founder's attention is the scarcest resource in the system. Governance, in Greymatter's sense, is the set of structures that make the agent's behavior inspectable, reversible and bounded *without* requiring the human to watch everything.

Two ideas recur throughout the console.

**Identity before authority.** Before you can control what an agent does, you have to know exactly *what it was told to do*. Greymatter's atomic unit is the **Sentence**: a versioned, attributable, hash-identified standing instruction. A Sentence says, in one sentence, what the agent may do, in which scope, with which tools. Because every version's content is hashed with SHA-256 over a canonical JSON form, "what was approved" is a mathematical fact, not a memory of a conversation.

**Every guarantee is either a hash or a procedure.** Cryptographic guarantees (canonical hashing, the tamper-evident audit chain) prove that records were not altered. Procedural guarantees (roles, review budgets, reserved actions) constrain what humans and agents *may* do. The console deliberately uses both, because neither alone is enough: hashes can't stop a bad approval, and procedures can't survive tampering.

The eight problems below are the reason each module exists. They are not hypothetical; each one corresponds to a module that is implemented in this repository today.

## The eight operational problems

### 1. Uncontrolled permissions

If you tell an agent "handle my inbox" in a chat message, nothing records which tools that grant covers, in which environment, until when. Permissions granted in conversation evaporate; permissions granted in configuration files drift. The console answers this with the **Sentences** module: each Sentence carries `scope` (domains plus an environment — `production`, `staging`, `development` or `internal`) and `permittedTools`, and approval binds the grant to a specific content hash (invariant **BR-SEN-001** and **BR-SEN-003**).

### 2. Unrecorded instructions

Chat history is not an instruction register. Nobody can later answer "what exactly was the agent told on March 4th, and who approved that wording?" The console stores every instruction as an immutable version row in `sentence_versions` (**BR-SEN-002**: every content change creates a new version; versions are never edited), with the decision recorded in the `approvals` table and the audit chain.

### 3. Subjective release decisions

"Looks fine to me" is not a release process. When an agent's work goes live, the decision is usually one person's mood. The **Gates** module makes release decisions mechanical: a Gate is a list of Checks, each produces a verdict of `pass`, `warn` or `fail`, and aggregation follows **BR-GAT-001** (any fail ⇒ fail; else any warn ⇒ warn; else pass). Overrides are possible but constrained by **BR-GAT-002**: only `warn` verdicts, only by operator rank or above, only with a written rationale, always audited. A `fail` can never be overridden.

### 4. Lost commitments

Work items assigned to an agent live in chat threads and die there. Retries are invisible; failures disappear. The **Queue** module gives work a durable lifecycle: **Tickets** with 1-based **Attempts**, exponential backoff (base 60 s × 2^(n−1), capped at 30 minutes), dead letters after the retry budget (**BR-QUE-001**), and a worker entry point at `POST /api/queue/tick`.

### 5. Unverified knowledge

An agent that answers from its own training or its own improvisation will eventually invent a policy that costs you a customer. The **Memory** module stores Documents, chunks them (**BR-MEM-001**, ~800-character paragraph chunks stamped `DOC-0001#v1#c3`), and only lets *approved* document versions serve as evidence (**BR-MEM-002**). Answers are evidence-backed with transparent lexical scoring (**BR-MEM-003**), and unsupported questions are refused rather than improvised (**BR-MEM-004**).

### 6. Uncontrolled spend

Agent loops can burn provider budget faster than a human notices. The **Capacity & Spend** module keeps a daily spend ceiling (default 50,000,000 micros — $50.00 — with a warn band at 80%, per **BR-CAP-003**), records every cost as a **Cost entry** in integer micros (**BR-CAP-004**, never floats), and feeds that status into gate checks.

### 7. Attention depletion

The founder's review attention is finite, but nothing in a normal toolchain rations it. Greymatter charges **Review units** per governance activity — `sentence_approval` costs 5, `sentence_rejection` 2, `document_review` 4, `dead_letter_review` 8, `gate_override` 3, `handover_rehearsal` 10, `reserved_action_authorization` 5 — against a daily budget (**BR-CAP-001**, **BR-CAP-002**). When the budget would be exceeded, the action is rejected. Attention becomes a visible, budgeted resource.

### 8. Knowledge loss

If the founder steps away, whatever lived only in their head is gone. The **Handover** module computes seven readiness criteria from verifiable facts — published runbook, rehearsal within 30 days, rehearsal evidence, at least one approved Sentence, no open dead letters, documented settings, verified audit chain — and blocks completion until all seven hold (**BR-HND-001**).

### One more thing: irreversible actions

Money, deletion and outbound messages deserve their own wall. `send`, `delete` and `pay` are **reserved actions** (**BR-RES-001**): anyone (including an agent via the API) may *request* one, but only a human may *authorize* it (**BR-RES-002**), authorization requires typing the exact per-resource phrase such as `PAY INVOICE INV-2026-001` (**BR-RES-003**), and execution requires the `authorized` state inside a 24-hour window (**BR-RES-004**).

And underneath everything, the **audit chain** (**BR-AUD-001**): a per-tenant, append-only sequence of audit events where each `entry_hash` is SHA-256 over the canonical JSON of the entry and the previous entry's hash, with a genesis `prev_hash` of 64 zeros. `GET /api/audit/verify` recomputes the whole chain and detects tampering with any hashed field.

## Step-by-step walkthrough: mapping problems to the product

Open the repository and follow along; this is a reading tour, no commands needed.

1. **Look at the module map.** In `publications/SYSTEM-REFERENCE.md` §1 you will find the practice ⇄ module table. Each practice has a service layer (`src/services/*.ts`, where transactions and authorization live) and a pure core engine (`src/core/*.ts`, where the deterministic rules live). The split matters: pure engines are unit-tested without a database; services compose them with SQL, roles and audit events.
2. **Look at the invariant list.** Canon §4 enumerates the BR-* rules. Every publication — including this series — cites those IDs, so a claim like "approval binds a hash" is always BR-SEN-003, everywhere.
3. **Look at the API surface.** Canon §6 lists the routes. Notice the shape: narrow resources (`/api/sentences`, `/api/gates`, `/api/tickets`), explicit lifecycle transitions (`POST /api/sentences/[id]/transition` with an `action` field), one worker entry (`POST /api/queue/tick`), and two export endpoints for evidence.
4. **Look at what is NOT there.** Canon §8 lists the v1 non-goals: no real provider integrations, no embeddings or vector search, no multi-tenant UI switching, no automated member provisioning from Clerk, no horizontal worker scaling on PGlite, and the audit `summary` field is not hashed. This series will respect those limits, and so should you when describing the product.

## A complete runnable example (orientation only)

You do not need to run anything yet, but one command proves the claim that the rules are tested, not just asserted. From the repository root:

```bash
npm test
```

Vitest runs 13 test files — 122 tests (70 pure-engine + 52 integration) — against real SQL (embedded PGlite) with the real migrations. The pure engine suites, such as `tests/canonical.test.ts` and `tests/gate-engine.test.ts`, are the executable form of the BR-* invariants. Tutorial 03 runs the full application; here we only prove the rules exist as code.

## Common pitfalls

- **Treating governance as surveillance.** The console records decisions; it does not watch agents continuously. The unit of governance is a recorded human decision (an Approval, an Override, an Authorization), not a stream of screenshots.
- **Promising the non-goals.** The ticket executor and the reserved-action effect are *integration points* (callbacks where a real provider would plug in), not shipped integrations. The memory engine is lexical, not semantic. Say so.
- **Confusing the two ledgers.** The `review_ledger` rations *human attention* in review units; `cost_entries` record *money* in micros. They are separate append-only tables with separate budgets.
- **Calling the audit log "a log".** Style guide terms it the audit chain, with genesis, `seq`, `prev_hash` and `entry_hash`. It is verifiable, which a log is not.

## Exercises

1. From memory (then checked against canon §4), write down the BR rule ID for: (a) hash determinism of a Sentence version, (b) the forbid-override-of-fail rule, (c) refusal of unsupported answers, (d) the seven handover criteria.
2. Pick one of the eight problems and trace it to a service file and a core engine file in the canon's §1 table. Which one did you pick, and which file would you open first to change its behavior?
3. List the three v1 non-goals most likely to be overstated in a sales conversation, and write the one-sentence honest description of each.

## Summary

Greymatter Conductor Console exists because an AI company's real risks — permissions nobody recorded, instructions nobody can retrieve, releases approved on vibes, commitments nobody tracked, knowledge nobody verified, spend nobody capped, attention nobody rationed, and knowledge that dies with the founder — are all failures of *record-keeping and constraint*, not of intelligence. The console answers each with a module whose rules are enumerated as BR-* invariants, implemented in service + pure-engine pairs, enforced through roles and validated by 122 tests. The Six Practices give those modules a human-scale vocabulary, and they are the subject of the next tutorial.

## Completion checklist

- [ ] I can name all eight operational problems without looking.
- [ ] I can name the module that answers each problem.
- [ ] I can cite at least five BR-* invariant IDs and say what each guarantees.
- [ ] I know the difference between review units and cost micros.
- [ ] I know what the console does not do in v1.
- [ ] I understand why every guarantee is either a hash or a procedure.

**Next tutorial:** [tutorial-02-six-practices.md](tutorial-02-six-practices.md) — the Six Practices mental model in depth.
