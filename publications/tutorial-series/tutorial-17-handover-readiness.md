---
Title: "Tutorial 17 — Handover Readiness: Proving Someone Else Could Take Over"
Version: 1.0
Publication date: 2026-12-28
Status: Reviewed
Intended audience: Developers implementing or extending the handover module, and owners preparing to prove the company could survive their absence
Scope: BR-HND-001 — the seven readiness criteria and the verifiable facts behind each, the pure readiness engine, the handover lifecycle (preparing → completed), owner-only start and completion, blocked completion with the unmet-count message, the stored readiness JSON, and the handover API
Revision history:

| Version | Date       | Status   | Notes               |
|---------|------------|----------|---------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication |

---

# Tutorial 17 — Handover Readiness: Proving Someone Else Could Take Over

**Series context:** Tutorial 17 of 18 in the Greymatter Conductor Console tutorial series — the second of two on Teach One Person. Tutorial 16 built the raw materials: runbooks, checklist items and rehearsals. This tutorial computes the verdict those artifacts exist to produce — could another person run this company tomorrow, based only on what the system can prove? Tutorial 18 closes the series with the evidence layer that the final criterion depends on.

## Learning objectives

By the end of this tutorial you will be able to:

- Name the seven readiness criteria of BR-HND-001 and the verifiable fact each one is computed from.
- Explain why `computeHandoverReadiness` in `src/core/handover-readiness.ts` is a pure function, and why purity is the whole point of the design.
- Describe the handover lifecycle (`preparing` → `completed`) and the owner-only rule for starting and completing a handover.
- Explain how completion is blocked with an unmet-count message until all seven criteria are satisfied — no partial credit, no exceptions.
- Locate the readiness JSON stored on the handover row and the `handover.started` / `handover.completed` events in the tenant's audit chain.
- Drive the full lifecycle through `POST /api/handovers`, `GET /api/handovers/[id]` and `POST /api/handovers/[id]`.

## Prerequisites

- Tutorial 16 — runbooks, checklist items and rehearsals. Two of the seven criteria are computed directly from those tables, so the vocabulary there (Runbook, Checklist item, Rehearsal, runbook status) is assumed.
- The owner role. Starting a handover and completing one are owner-only actions; every other role receives HTTP 403. Reading works for `auditor` and above.
- The repository checked out, so you can read `src/services/handover.ts` and `src/core/handover-readiness.ts` alongside this tutorial.
- Tutorial 14 — recording a rehearsal charges 10 review units against the daily budget, so a readiness sprint can collide with a 429.

## Core concepts

**Measured, not asserted.** "Could someone else take over?" is exactly the kind of question a founder answers badly — with optimism. The console refuses to accept an answer in prose. Instead, BR-HND-001 computes readiness exclusively from verifiable facts: rows the system itself produced while you actually operated the company. Saying "my runbook is solid" earns nothing; a rehearsal recorded against a published runbook within the last 30 days earns a satisfied criterion. Saying "I documented the settings" earns nothing; the owner setting `handoverSettingsDocumented` in the operating settings earns the criterion — and because that change is itself audited, the claim leaves a trail. This is the same discipline the console applies everywhere else: gates collect live evidence rather than trusting caller claims (Tutorial 07), and the budget counts ledger rows rather than intentions (Tutorial 14). Handover readiness is that discipline pointed at the founder.

**The seven criteria.** `computeHandoverReadiness` evaluates seven criteria, each answerable by a query against data the system already recorded:

| **#** | Criterion | The question it answers | Verifiable fact (source) |
|---|---|---|---|
| 1 | Published runbook | Is there at least one operating manual a successor could read? | At least one runbook with status `published` (runbooks table). |
| 2 | Rehearsal within 30 days | Has someone actually practiced the work recently? | At least one rehearsal created in the last 30 days (rehearsals table). |
| 3 | Rehearsal on a published runbook | Was that practice done on a manual the successor can actually read? | A rehearsal inside the window whose runbook is `published` — rehearsal evidence, not just rehearsal activity. |
| 4 | Approved sentence | Is standing instruction formally approved rather than improvised? | At least one Sentence with status `approved`. |
| 5 | No open dead letters | Is the queue healthy, with nothing stuck awaiting human recovery? | Zero unresolved dead letters. A dead letter can be recovered once (BR-QUE-005). |
| 6 | Settings documented | Are the operating settings explained for a successor? | The `operating` settings carry `handoverSettingsDocumented`, set by the owner via `PUT /api/settings`. |
| 7 | Audit chain intact | Is the record itself trustworthy? | `GET /api/audit/verify` recomputes the tenant chain and reports it intact (Tutorial 18). |

Notice what is absent: no self-assessment fields, no "confidence" input, no free-text justification. Six of the seven criteria are computed from database rows; the seventh is computed from a verification pass over those rows' hash chain. If you cannot back a criterion with a row, the criterion is unmet — and that is the feature.

**A pure engine behind an impure question.** The verdict itself is computed by `computeHandoverReadiness` in `src/core/handover-readiness.ts`, a pure function: it takes a snapshot of facts (counts, the freshest rehearsal, the settings flag, the chain-verify result) plus a reference date, and returns the per-criterion verdict and the overall satisfied/unmet tally. It touches no database and reads no clock — the "now" that defines the 30-day window is passed in. Purity matters for trust: the same facts always produce the same verdict, the 30-day boundary is deterministic and pinned by `tests/handover-readiness.test.ts`, and the JSON stored on a handover row can be recomputed later from the same facts to confirm nothing was quietly massaged. All database access, tenant scoping and date arithmetic live in the service layer, `src/services/handover.ts`.

**The lifecycle.** A Handover moves through two statuses: `preparing` → `completed`. The owner starts one with `POST /api/handovers`; the console assigns the next per-tenant reference (`HND-0001`, `HND-0002`, … — sequential, count-based via `nextSeqReference`), computes the initial readiness verdict, stores it on the new row, and appends a `handover.started` event to the audit chain. Only the owner can complete one, via `POST /api/handovers/[id]`; the reference format's four-digit padding is part of the style contract (see the Style Guide §2). There is no intermediate "reviewing" state and no cancel in v1 — a handover you abandon simply stays `preparing` forever, which is honest: the readiness work is the deliverable, not the row.

**Blocked completion.** Completion is where the module earns its name. Attempting to complete a handover whose criteria are not all satisfied is rejected — not warned, not downgraded to a soft status — with a message that names the unmet count:

> Handover cannot be completed: 3 of 7 readiness criteria are unmet.

(The exact wording is representative; the service returns the concrete count from the stored verdict.) Because completion recomputes readiness from live facts before deciding, the blocker reflects reality at the moment you click, not the moment you started. Seven of seven or nothing — the console would rather tell you "3 unmet" a hundred times than let a half-ready handover complete once.

**The stored verdict.** The `handovers` table carries a computed readiness JSONB column. Whatever verdict the console produced is written to the row — at start, and again at the completion attempt — so the handover is self-describing: `GET /api/handovers` and `GET /api/handovers/[id]` return the status, the stored readiness and the evidence behind each criterion (which runbook, which rehearsal, the verify result). A shape simplified for space; `src/core/handover-readiness.ts` is authoritative for field names:

```json
{
  "criteria": [
    { "criterion": "published_runbook", "satisfied": true },
    { "criterion": "recent_rehearsal", "satisfied": false },
    { "criterion": "rehearsal_on_published_runbook", "satisfied": false },
    { "criterion": "approved_sentence", "satisfied": true },
    { "criterion": "no_open_dead_letters", "satisfied": true },
    { "criterion": "settings_documented", "satisfied": false },
    { "criterion": "audit_chain_intact", "satisfied": true }
  ],
  "satisfied": 4,
  "unmet": 3
}
```

**Audited at both ends.** Both lifecycle transitions write audit events — `handover.started` on start, `handover.completed` on completion — into the tenant's append-only hash chain, with the owner as the human actor. The changes you make while closing gaps are audited too: settings updates as `settings.updated`, approvals through the approval path, recoveries through the dead-letter path. By the time a handover completes, its own row plus the chain around it form a record of *who proved what, when* — which is the answer to the successor's first question: "how do I know this was really ready?"

## Step-by-step walkthrough

**Step 1 — Read the pure engine.** Open `src/core/handover-readiness.ts`. You will find `computeHandoverReadiness` taking a facts object and a date, evaluating the seven criteria, and returning per-criterion satisfaction plus the satisfied/unmet tally. Look at what it does *not* do: no `db` import, no `new Date()`, no settings lookup. Then open `tests/handover-readiness.test.ts` — the unit tests exercise the function directly with fabricated facts, which is only possible because the function is pure. The 30-day boundary is a fact comparison against the passed-in date, so the tests can walk a rehearsal to day 29, day 30 and day 31 without freezing a clock.

**Step 2 — Watch the service gather facts.** Open `src/services/handover.ts`. At start, and again at each completion attempt, it assembles the snapshot: whether any runbook is `published`; the rehearsals inside the 30-day window and the status of the runbook each belongs to; the count of approved sentences; the count of unresolved dead letters; `handoverSettingsDocumented` from the tenant's `operating` settings; and the result of verifying the audit chain (the service wraps `src/services/audit.ts`, which Tutorial 18 covers in depth). The snapshot goes into `computeHandoverReadiness`, and the verdict comes back out to be stored. (The grouping here is simplified for space; see the file for the exact queries.)

**Step 3 — Start a handover.** As the owner, call `POST /api/handovers`. The console creates the row (`status: "preparing"`, reference `HND-0001`), computes the first readiness verdict from today's facts, stores it, and records `handover.started`. Try the same call with an operator's identity: it fails with HTTP 403, because starting the countdown to "someone else could take over" is an owner decision.

**Step 4 — Read the verdict.** `GET /api/handovers` lists the handovers with their stored readiness; `GET /api/handovers/[id]` returns one with the evidence attached — the published runbook reference (say `RUN-0003`), the rehearsal reference (say `RB-0001`) and its date, the approved sentence reference, the dead-letter count, the settings flag, and the chain-verify result. This is the screen you would show a potential successor: not a promise, a list of receipts.

**Step 5 — Close the gaps, one criterion at a time.** Each unmet criterion maps to an action you already know from earlier tutorials: publish a runbook and rehearse it via the runbook transition endpoint (Tutorial 16 — the rehearsal charges 10 review units); approve a sentence (the approval path, 5 units); recover open dead letters (8 units per review); set `handoverSettingsDocumented` with `PUT /api/settings` as the owner; and for criterion 7, simply operate honestly — the chain verifies because nothing tampered with it. After closing gaps, re-check: the next completion attempt (or a fresh read of the recomputed verdict) reflects the new facts. A rehearsal on a *draft* runbook closes criterion 2 but not criterion 3 — publish first, then rehearse, then publish the improved checklist, then rehearse again if you want both criteria solidly green.

**Step 6 — Complete, or be refused.** As the owner, call `POST /api/handovers/[id]` to complete. If any criterion is unmet, the console recomputes readiness from live facts and rejects the request with the unmet-count message from the Core concepts section — nothing is written except your attempt's audit trail. When all seven are satisfied, the handover flips to `completed`, the final readiness JSON is stored on the row, and `handover.completed` lands in the chain. The verdict is now a fact like any other: hashed, linked, and exported with the rest of the evidence (Tutorial 18).

## A complete runnable example

Boot the console offline first (`GM_DB_DRIVER=pglite npm run dev` from the repository root), then run this script. Replace the member id with your dev-identity member (the `x-dev-member-id` header from `src/lib/auth.ts`). Request bodies are simplified; each route validates with Zod and its schema is authoritative.

```bash
#!/usr/bin/env bash
set -euo pipefail

BASE=http://localhost:3000
OWNER=replace-with-your-dev-member-id

# 1. Start a handover (owner only — anyone else gets 403).
curl -s -X POST "$BASE/api/handovers" \
  -H "x-dev-member-id: $OWNER" -H "Content-Type: application/json" \
  -H "Idempotency-Key: hnd-start-demo" -d '{}'

# 2. Read the stored verdict and its evidence.
curl -s "$BASE/api/handovers" -H "x-dev-member-id: $OWNER"

# 3. Attempt completion too early — blocked with the unmet-count message.
curl -s -X POST "$BASE/api/handovers/HND-0001" \
  -H "x-dev-member-id: $OWNER" -H "Content-Type: application/json" \
  -d '{"action": "complete"}'

# 4. Close one criterion: mark the settings documented (owner-only).
curl -s -X PUT "$BASE/api/settings" \
  -H "x-dev-member-id: $OWNER" -H "Content-Type: application/json" \
  -d '{"operating": {"handoverSettingsDocumented": true}}'

# 5. Attempt completion again — still blocked, but the count dropped by one.
curl -s -X POST "$BASE/api/handovers/HND-0001" \
  -H "x-dev-member-id: $OWNER" -H "Content-Type: application/json" \
  -d '{"action": "complete"}'
```

Expected behavior: step 1 returns `HND-0001` with `status: "preparing"` and the initial readiness JSON; step 3 is rejected naming the unmet count; step 4 writes the settings flag (and appends a `settings.updated` audit event); step 5 is rejected again with the count one lower. The remaining gaps — a published runbook rehearsed within 30 days, an approved sentence, zero open dead letters — close through the runbook, approval and recovery flows, not through this endpoint.

## Common pitfalls

- **Asserting readiness in prose.** No field on the handover accepts a self-assessment. Writing documentation, updating the runbook text, or telling the console the settings are fine does nothing; only the recorded facts move the criteria.
- **Rehearsing a draft runbook.** Criterion 3 requires the rehearsed runbook to be `published`. A rehearsal against a draft satisfies criterion 2 (recent rehearsal) but leaves criterion 3 unmet — publish, then rehearse.
- **Letting the rehearsal go stale.** The 30-day window is a hard boundary computed at each evaluation. A handover that was completable three weeks ago can silently become uncompletable; the weekly rhythm in Tutorial 18 exists precisely to keep criteria 2 and 3 alive.
- **Flipping the flag without doing the work.** `handoverSettingsDocumented` is an owner-set boolean, not a generated one. The console cannot read your documentation to check it — but the setting change is audited, and criterion 7 means the audit chain will show exactly when you flipped it. The flag binds *you*, not the system.
- **Leaving a dead letter open.** Criterion 5 needs zero unresolved dead letters, and recovery is a once-per-dead-letter human action (BR-QUE-005) that charges 8 review units. An ignored dead letter is a handover blocker you created weeks earlier.
- **Completing with a non-owner identity.** Start and completion require `owner`; operator, reviewer and auditor get HTTP 403. Reading the verdict, however, needs only `auditor` — a successor in an auditor role can inspect readiness without being able to fake it.
- **Ignoring the budget.** Closing gaps costs review units (rehearsal 10, dead-letter review 8, approval 5). On a 100-unit day, a readiness sprint can hit `CapacityExceededError` → 429; spread the work or raise the budget (Tutorial 14).

## Exercises

1. **Boundary walk.** Write a small `npx tsx` script that calls `computeHandoverReadiness` twice with identical facts except the freshest rehearsal: once dated 29 days before the passed-in reference date, once dated 31 days before. Confirm criteria 2 and 3 flip between `satisfied: true` and `satisfied: false`, and that the satisfied/unmet tally moves accordingly. No database is needed — that is the point of the pure engine.
2. **Blocked completion, counted.** On a fresh tenant, start a handover and immediately attempt completion. Capture the unmet-count message from the error body. Then close exactly one criterion (the settings flag is the cheapest) and attempt completion again. Confirm the count dropped by exactly one — and confirm the console still refused.
3. **Evidence trail.** After completing a handover (or in the integration test `tests/integration-handover.test.ts`), pull `GET /api/audit/events` and locate the `handover.started` and `handover.completed` events. Note their `seq` values and their position relative to the `settings.updated`, approval and recovery events that closed your gaps. In Tutorial 18 you will verify the integrity of exactly that sequence.

## Summary

Handover readiness turns the founder's hardest question — "could someone else run this?" — into seven criteria computed only from verifiable facts: a published runbook, a rehearsal within 30 days, rehearsal evidence on a published runbook, at least one approved sentence, zero unresolved dead letters, `handoverSettingsDocumented` in the operating settings, and an audit chain that verifies intact. The verdict comes from `computeHandoverReadiness`, a pure function in `src/core/handover-readiness.ts` with no database and no clock, so the same facts always yield the same verdict. Handovers live a two-status lifecycle, `preparing` → `completed`, started and completed only by the owner; completion is blocked with an unmet-count message until all seven criteria are satisfied, and the readiness JSON is stored on the handover row with its evidence. `handover.started` and `handover.completed` anchor the story in the audit chain — which is the one criterion this tutorial could only point at. The chain is next.

## Completion checklist

- [ ] I can name all seven readiness criteria and the verifiable fact behind each.
- [ ] I can explain why `computeHandoverReadiness` is pure and why the 30-day date is passed in.
- [ ] I have started a handover as owner and confirmed a non-owner gets HTTP 403.
- [ ] I have seen completion blocked with the unmet-count message, and the count drop after closing a criterion.
- [ ] I can find the readiness JSON on the handover row and the `handover.started` / `handover.completed` audit events.

**Next tutorial:** Tutorial 18 · The audit chain and evidence exports — `tutorial-18-audit-chain-and-exports.md`, where the series finale opens up the evidence layer every other tutorial has been writing into: the per-tenant hash chain, tamper detection, and the exports that carry your readiness verdict to the person who takes over.
