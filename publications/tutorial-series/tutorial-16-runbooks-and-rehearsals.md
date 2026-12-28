---
Title: "Tutorial 16 — Runbooks and Rehearsals: Practice You Can Audit"
Version: 1.0
Publication date: 2026-12-28
Status: Reviewed
Intended audience: Operators and developers building the Greymatter Conductor Console's handover material
Scope: BR-HND-001 (runbook-related criteria) — runbook authoring with markdown `- [ ]` checklists, the draft → publish → rehearse lifecycle, rehearsal outcomes with checklist results, notes and evidence, the 10-unit handover_rehearsal charge, and the runbook audit events
Revision history:

| Version | Date       | Status   | Notes               |
|---------|------------|----------|---------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication |

---

# Tutorial 16 — Runbooks and Rehearsals: Practice You Can Audit

**Series context:** Tutorial 16 of 18 in the Greymatter Conductor Console tutorial series — the first of the Teach One Person tutorials. Tutorial 17 completes the module with handover readiness, where the runbook and rehearsal facts you produce here become verifiable criteria that block handover completion until all are satisfied.

## Learning objectives

By the end of this tutorial you will be able to:

- Author a runbook whose steps are markdown task-list lines (`- [ ]`) so the console's `extractChecklist` parser can identify each checklist item, including already-checked `- [x]` lines.
- Drive a runbook through the lifecycle `draft` → `published` via `POST /api/runbooks/[id]/transition`, and explain why rehearsals are only allowed for published runbooks.
- Record a rehearsal with per-item `checklistResults`, notes, and free-form evidence, and predict the outcome — `pass` when every item is done, `issues_found` otherwise.
- Account for the 10-unit `handover_rehearsal` charge (BR-CAP-002) and the `runbook.lastRehearsedAt` timestamp, and explain why both matter for handover readiness.
- Identify the four audit events (`runbook.created`, `runbook.published`, `runbook.updated`, `runbook.rehearsed`) on the tenant's chain.

## Prerequisites

- Working Greymatter Conductor Console with `GM_DB_DRIVER=pglite` for local experiments, or a deployed instance; dev identity via the `x-dev-member-id` header (see `src/lib/auth.ts`).
- A member with the `operator` role or higher — runbooks are daily-operations material, and writes need `operator`+ (reads from `auditor` up).
- Tutorial 14 · Review capacity — `tutorial-14-review-capacity.md`, because each rehearsal charges 10 review units against the daily budget.
- Comfort writing markdown; nothing more exotic than task-list syntax is required.

## Core concepts

Teach One Person is the module that turns "only the founder can operate this" into "a competent stranger could". The console approaches it in two halves: runbooks capture *how the company runs* as executable-checkable documents, and rehearsals prove *someone actually ran them*, with results and evidence. This tutorial covers the first half; Tutorial 17 consumes its outputs as readiness criteria.

**A runbook is markdown with a checkable skeleton.** A runbook row (`runbooks` table) carries a per-tenant sequential reference (`RB-0001`, assigned by `nextSeqReference` like `DOC-0001` and `SEN-0001`), a status from the `runbook_status` enum, and a markdown body. Inside that body, the lines that matter are task-list items: lines of the form `- [ ] Step description`. The pure function `extractChecklist` in `src/core/handover-readiness.ts` scans the markdown and lifts every task-list line into a checklist item, and it parses `- [x]` lines too — so a runbook you exported from an editor with items pre-ticked still yields its full checklist. Everything else (headings, prose, code blocks, plain `- item` bullets without brackets) is body text, not checklist items. Being a pure function, `extractChecklist` is fully covered by the engine tests in `tests/handover-readiness.test.ts`, and you can verify its behavior on your own markdown without a database.

**Why task-list syntax and not free prose.** The checklist is what makes a rehearsal more than a signed "I read it". When you record a rehearsal, you report a result per checklist item, and the console computes an outcome from those results. If your operating steps are ordinary bullet points, the parser finds no items and the rehearsal has nothing to verify — the document looks like a runbook but cannot behave like one. Writing steps as `- [ ]` lines is therefore not a style preference; it is the input contract for the whole rehearse path.

**The lifecycle: draft → published, then rehearse.** `POST /api/runbooks` creates a runbook in `draft` status and appends the `runbook.created` audit event. The transition endpoint `POST /api/runbooks/[id]/transition` carries the three actions this module supports — `publish`, `update`, and `rehearse`:

| **Action** | From | Effect |
|---|---|---|
| `publish` | draft | Status becomes `published`; audit event `runbook.published` |
| `update` | any | Body content is replaced; audit event `runbook.updated` |
| `rehearse` | published only | A `rehearsals` row is recorded; outcome computed; 10 units charged; audit event `runbook.rehearsed` |

Rehearsals are only for published runbooks: you rehearse the document the company actually relies on, not a private scratchpad. This constraint is what makes `published runbook` a meaningful readiness criterion in Tutorial 17 — a runbook still sitting in `draft` contributes nothing to handover. The `update` action revises the body and is audited as `runbook.updated`; after any update, check the runbook's status and republish as needed so the published artifact reflects the content you intend to rehearse.

**A rehearsal is a verified performance.** When you call `rehearse` on a published runbook, you submit three things alongside the action: `checklistResults` — one done/not-done result per checklist item, matched to the extracted items in document order; optional `notes` — free text describing what happened; and `evidence` — a JSONB field for whatever proves the run happened: command transcripts, timings, ticket ids, links. The console derives the `rehearsal_outcome` from the results, not from your mood: if every checklist item is marked done, the outcome is `pass`; if any item is not done, the outcome is `issues_found`. You cannot type an outcome — you can only report what happened per item, which is exactly the honesty-by-construction the console applies elsewhere (verdicts are aggregated, scores are computed).

**What the rehearsal leaves behind.** Three durable effects. First, the `rehearsals` row itself, with the results, notes, evidence, and outcome — runbooks relate 1—N to rehearsals, so a runbook's rehearsal history is complete. Second, `runbook.lastRehearsedAt` is updated on the runbook; Tutorial 17's readiness criteria include a rehearsal no older than 30 days, and that freshness check reads this timestamp. Third, the 10-unit `handover_rehearsal` charge (BR-CAP-002) lands in the append-only review ledger — a rehearsal is one of the most expensive governance activities in the console, priced deliberately: if nobody had time to rehearse, the handover is not ready, and the budget line proves it. As always, if the charge would exceed the daily budget, the action is rejected with `CapacityExceededError` (HTTP 429), and every effect here is appended to the audit chain in the same transaction as the mutation (BR-AUD-002).

![Figure 1](#figure-1)

```mermaid
flowchart LR
    A([POST /api/runbooks]) --> B[draft]
    B -->|transition update| B
    B -->|transition publish| C[published]
    C -->|transition update| C
    C -->|transition rehearse · 10 units| D[rehearsal row: outcome pass or issues_found]
    D -->|updates lastRehearsedAt| C
```

Figure 1: The runbook lifecycle and the rehearsal loop; status labels follow the `runbook_status` enum values. Note that `rehearse` hangs only off `published`.

What to notice: the rehearsal edge points back at the runbook rather than changing its status. Rehearsing does not modify the document — it accumulates verifiable history around it, which is why a runbook can be rehearsed repeatedly (and should be, to keep `lastRehearsedAt` inside the 30-day window).

## Step-by-step walkthrough

**Step 1 — Write the runbook body as markdown with task-list steps.** Draft the operating procedure for one recurring activity, for example closing out the day. Put each verifiable step on its own `- [ ]` line; keep prose and context in the surrounding paragraphs. Three to six items is a good first runbook — enough to be meaningful, small enough that a rehearsal fits in one sitting. The checklist the console will extract is exactly those lines.

**Step 2 — Create the runbook.** `POST /api/runbooks` with the title and the markdown body (writes need `operator`+). The response carries the sequential reference — your first runbook is `RB-0001` — and `status: "draft"`. On the tenant's audit chain, `runbook.created` now exists. Note that the canon does not list runbooks among the endpoints that accept `Idempotency-Key`; creating twice creates two runbooks.

**Step 3 — Publish.** `POST /api/runbooks/[id]/transition` with `{"action": "publish"}`. The status becomes `published` and `runbook.published` is audited. From this moment the runbook is rehearsal-eligible and counts as "a published runbook" for readiness purposes.

**Step 4 — Rehearse it for real, then record the rehearsal.** Actually perform the steps as written — ideally with a second person following the document. Then submit the rehearsal: the `rehearse` action with one `checklistResults` entry per checklist item (the exact result-item field names are validated by the route's Zod schema in `src/app/api/runbooks/[id]/transition/route.ts`; the examples below use one result per item in document order), plus `notes` and an `evidence` object with whatever the run produced. If you marked every item done, the outcome is `pass`; leave one item not done and it is `issues_found`. The console charges 10 review units for `handover_rehearsal` and stamps `runbook.lastRehearsedAt`.

**Step 5 — Verify what was recorded.** `GET /api/runbooks` shows the runbook with its fresh `lastRehearsedAt`; the rehearsal history is reachable from the Handover console pages (`src/app/(console)/handover/page.tsx`). `GET /api/audit/events` contains the four runbook events if you have done one of everything: `runbook.created`, `runbook.published`, `runbook.updated`, `runbook.rehearsed`. `GET /api/capacity` shows the 10-unit charge in the day's review ledger (Tutorial 14 explains the budget arithmetic).

**Step 6 — Update and repeat.** Real runbooks drift. Use the `update` action to replace the body when the procedure changes — the change is audited as `runbook.updated` — and rehearse the revised version. Each rehearsal is its own row, so the runbook accumulates a dated record of practice; when Tutorial 17 asks "is there a published runbook, rehearsed within 30 days, with evidence", the answer comes from exactly these rows.

## A complete runnable example

This script drives a full lifecycle including both rehearsal outcomes. Replace the member id with one that exists in your tenant; the runbook id comes from the create response.

```bash
#!/usr/bin/env bash
set -euo pipefail

BASE=http://localhost:3000
MEMBER="<operator-member-id>"   # operator or higher

# 1. Create the runbook — markdown body with three task-list steps.
RB=$(curl -s -X POST "$BASE/api/runbooks" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $MEMBER" \
  -d '{"title": "Close the day", "body": "## Close the day\n\nWork through each step in order and leave nothing half-done.\n\n- [ ] Confirm every ticket of the type support_reply is closed or dead-lettered.\n- [ ] Check the spend summary for surprises and record the total in the log.\n- [ ] Verify the audit chain with GET /api/audit/verify and confirm it reports intact.\n\nIf anything fails, write it down in the notes and continue with the rest."}')
echo "created: $RB"
RB_ID=$(echo "$RB" | jq -r '.id')
# → reference RB-0001, status "draft"   (abbreviated)

# 2. Publish — rehearsals are only for published runbooks.
curl -s -X POST "$BASE/api/runbooks/$RB_ID/transition" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $MEMBER" \
  -d '{"action": "publish"}'

# 3. Rehearse: all three items done → outcome "pass", 10 units charged.
curl -s -X POST "$BASE/api/runbooks/$RB_ID/transition" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $MEMBER" \
  -d '{"action": "rehearse", "checklistResults": [{"item": 1, "done": true}, {"item": 2, "done": true}, {"item": 3, "done": true}], "notes": "First rehearsal, clean run, 22 minutes.", "evidence": {"auditVerify": "intact", "spendDay": 12500000, "durationMinutes": 22}}'
# → outcome "pass"; runbook.lastRehearsedAt set   (abbreviated)

# 4. Update the procedure — adds a fourth checklist item (audited as runbook.updated).
curl -s -X POST "$BASE/api/runbooks/$RB_ID/transition" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $MEMBER" \
  -d '{"action": "update", "body": "## Close the day\n\nWork through each step in order and leave nothing half-done.\n\n- [ ] Confirm every ticket of the type support_reply is closed or dead-lettered.\n- [ ] Check the spend summary for surprises and record the total in the log.\n- [ ] Verify the audit chain with GET /api/audit/verify and confirm it reports intact.\n- [ ] Skim dead letters and confirm each has a recovery owner."}'

# 5. Rehearse again with item 4 not done → outcome "issues_found".
curl -s -X POST "$BASE/api/runbooks/$RB_ID/transition" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $MEMBER" \
  -d '{"action": "rehearse", "checklistResults": [{"item": 1, "done": true}, {"item": 2, "done": true}, {"item": 3, "done": true}, {"item": 4, "done": false}], "notes": "Dead letters have no named recovery owner yet.", "evidence": {"auditVerify": "intact", "openDeadLetters": 2}}'
# → outcome "issues_found"   (abbreviated)

# 6. Confirm the trail: runbook freshness, charges, and audit events.
curl -s "$BASE/api/runbooks" -H "x-dev-member-id: $MEMBER" | jq '.[0] | {reference, status, lastRehearsedAt}'
curl -s "$BASE/api/capacity" -H "x-dev-member-id: $MEMBER"   # 20 handover_rehearsal units today
curl -s "$BASE/api/audit/events" -H "x-dev-member-id: $MEMBER" | jq '.events | length'
```

Expected behavior: step 3 records a rehearsal with outcome `pass`; step 5 records a second rehearsal with outcome `issues_found` because one item was not done; step 6 shows `lastRehearsedAt` freshly set and 20 review units spent on `handover_rehearsal` for the two rehearsals.

## Common pitfalls

- **Writing steps as plain bullets.** `- Step description` is body text; only `- [ ]` (and `- [x]`) lines become checklist items. A runbook with no task-list lines has an empty checklist, and a rehearsal against it has nothing to verify — rewrite the steps as task-list items before publishing.
- **Trying to rehearse a draft.** Rehearsals are only for published runbooks; the `rehearse` action on a `draft` runbook is rejected. Publish first — that is the point of the gate.
- **Marking everything done to force a pass.** The outcome is computed from the per-item results you report, but the `evidence` JSONB and `notes` are stored alongside, and Tutorial 17's readiness criteria include rehearsal evidence. A "pass" with empty evidence undermines the handover it is meant to support — record what actually happened, and let `issues_found` be a normal outcome.
- **Forgetting the 10-unit charge.** `handover_rehearsal` is the priciest activity in the default charge table (BR-CAP-002). Two rehearsals in one day cost 20 units; near the daily budget the rehearsal is rejected with 429. Rehearse early in the day or manage the budget (Tutorial 14).
- **Letting `lastRehearsedAt` go stale.** Readiness requires a rehearsal within the last 30 days (BR-HND-001). A runbook rehearsed 31 days before the handover fails the criterion as surely as one never rehearsed — put rehearsal on a calendar cadence, not on inspiration.
- **Rehearsing once, updating forever.** The `update` action changes the body; the published artifact and the rehearsed checklist can drift apart. After a material update, rehearse the new version so the newest checklist — not the old one — is the rehearsed one.
- **Assuming rehearsals edit the runbook.** A rehearsal is a separate `rehearsals` row plus `lastRehearsedAt`; the runbook's status and body are untouched by `rehearse`. History accumulates; nothing is overwritten.

## Exercises

1. **Parser probe.** Take `extractChecklist` from `src/core/handover-readiness.ts` and feed it (via a scratch script against the pure engine, no database needed) a markdown document containing: a `- [ ]` item, a `- [x]` item, a plain `- item` bullet, a `* [ ]` bullet, and a numbered list item. Record which lines became checklist items — confirm the parser counts the `- [x]` line and ignores the rest.
2. **Both outcomes.** Create and publish a three-item runbook, then rehearse it twice: once with all items done, once with the middle item not done. Confirm the outcomes are `pass` and `issues_found` respectively, then find both `runbook.rehearsed` events in `GET /api/audit/events` and note the 20-unit total in the review ledger.
3. **Staleness check.** Using the readiness criteria from BR-HND-001, examine a handover whose runbook was rehearsed more than 30 days ago (or fabricate the situation by waiting, if you are patient). Identify exactly which criterion fails and what one action would repair it — then perform that action and confirm the criterion turns satisfiable in Tutorial 17's readiness view.

## Summary

Runbooks are how the console makes "only the founder knows how" into an auditable artifact: markdown whose `- [ ]` task-list lines are extracted by `extractChecklist` (which reads `- [x]` too) into a verifiable checklist, referenced as `RB-0001` and governed by a `draft` → `published` lifecycle. Rehearsals — allowed only on published runbooks — record per-item `checklistResults`, notes, and free-form evidence, and the console computes the outcome itself: every item done means `pass`, anything not done means `issues_found`. Each rehearsal updates `runbook.lastRehearsedAt`, charges 10 `handover_rehearsal` units against the daily budget, and appends `runbook.created`, `runbook.published`, `runbook.updated`, or `runbook.rehearsed` to the tenant's audit chain in the same transaction. The outputs of this tutorial — a published runbook, a recent rehearsal, recorded evidence — are three of the seven readiness criteria Tutorial 17 checks before a handover can complete.

## Completion checklist

- [ ] I can write a runbook body the parser accepts and explain which markdown lines become checklist items, including `- [x]`.
- [ ] I have driven `RB-0001` from `draft` to `published` and confirmed a draft cannot be rehearsed.
- [ ] I have recorded rehearsals with `checklistResults`, notes, and evidence, and seen both `pass` and `issues_found` outcomes.
- [ ] I can state the rehearsal's three durable effects: the `rehearsals` row, `runbook.lastRehearsedAt`, and the 10-unit `handover_rehearsal` charge.
- [ ] I have found all four runbook audit events on the tenant's chain.
- [ ] I completed at least two of the three exercises.

**Next tutorial:** Tutorial 17 · Handover readiness — `tutorial-17-handover-completion.md`, where the published runbook, the 30-day rehearsal window, and the rehearsal evidence you produced here become three of the seven criteria that must all pass before handover completion is allowed.
