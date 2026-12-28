---
title: "Tutorial 05 — The Sentence Lifecycle: Versions and Approvals"
version: 1.0
date: 2026-12-28
status: Reviewed
audience: Operators and reviewers who drive Sentences through the console daily; developers implementing or integrating with the transition endpoint.
scope: The Sentence state machine (draft, pending_approval, approved, rejected, revoked, expired, superseded), the immutable version rows beneath it, the approval binding, the capacity charges per decision and the audit events. Expiry, renewal and revocation mechanics are covered in Tutorial 06.
---

# Tutorial 05 — The Sentence Lifecycle: Versions and Approvals

**Series context:** Part 5 of the Greymatter Conductor Console tutorial series (tutorials 01–06). Tutorial 04 established *what* a Sentence's hash proves; this tutorial covers *how* a Sentence moves. One endpoint — `POST /api/sentences/[id]/transition` — drives the whole lifecycle, and every move is checked against roles, charged against the review budget, bound to a hash and written to the audit chain.

## Learning objectives

- Draw the Sentence lifecycle from memory: `draft` → `pending_approval` → `approved`/`rejected`, with `revise` returning to `draft` at `v(N+1)`.
- Explain why versions are immutable (**BR-SEN-002**) and what exactly an approval binds (**BR-SEN-003**).
- Drive one Sentence through create, submit, approve, reject and revise with real API calls.
- Predict the outcome of each transition attempt by role, including why an operator cannot approve.
- Account for the review-unit charges of each decision (`sentence_approval` 5, `sentence_rejection` 2, per **BR-CAP-002**).
- List the audit events the lifecycle emits: `sentence.created`, `sentence.submitted`, `sentence.approved`, `sentence.rejected`, `sentence.revised`.

## Prerequisites

- Tutorial 03's environment: the console running against a real `DATABASE_URL`, with Sam (operator), Robin (reviewer), Alex (owner) and Ari (auditor) seeded and their member ids exported as `$SAM`, `$ROBIN`, `$ALEX`, `$ARI`.
- Tutorial 04's hashing model: you know that each version row carries a `content_hash` over `{statement, scope, permittedTools}`.
- `curl` and `jq`.
- The canon for reference: **BR-SEN-002** through **BR-SEN-004**, the role table in §5, and **BR-CAP-001**/**BR-CAP-002** in §4.

## Core concepts

### The state machine

The header comment in `src/services/sentences.ts` states the happy path exactly: `draft → pending_approval → approved → (revoked | expired | superseded)`. Rejection branches from `pending_approval` instead of leading to approval. The `sentence_status` enum in `src/db/schema.ts` holds all seven values:

```
draft · pending_approval · approved · rejected · revoked · expired · superseded
```

Two of them are terminal states this tutorial only names: `revoked` and `expired` (and the reserved `superseded`) are the subject of Tutorial 06. Everything you do here starts from `draft`.

### Versions are the substrate; states are the surface

A Sentence has a current *state* (one enum value on the `sentences` row) and a version *history* (immutable rows in `sentence_versions`). **BR-SEN-002** is absolute: every content change creates a new version row; versions are never edited. The `sentences` row tracks `current_version`, so "the Sentence" is a pointer moving over an append-only ledger of content. This is why an approval can be precise about *what* was approved: it names one version and one hash.

### The approval binds identity

**BR-SEN-003** is the heart of the module: approving sets status to `approved` and records `approved_version` plus `approved_hash` — the approval points at the exact version row and carries that version's `content_hash` by value. The decision, the rationale and the reviewer are written to the `approvals` table and to the audit chain. If the content of `v1` ever became a question — a dispute, an incident review, an export read years later — the answer is arithmetic: recompute the hash per Tutorial 04 and compare it to `approved_hash`.

Two role facts govern who may do this. First, the transition endpoint (`POST /api/sentences/[id]/transition` in `src/app/api/sentences/[id]/transition/route.ts`) is registered behind the operator-level write gate, so all transitions require an operator-capable actor. Second, `approve` and `reject` additionally pass through `requireApprovalRole`, which admits only `reviewer` and `owner` — the canon is explicit that an operator cannot approve despite outranking a reviewer. Rank and approval role are two different ladders.

One residual risk is documented rather than hidden: when the same member creates and approves a Sentence, the approval row records `payload.selfApproval`. In a one-person company that is often the only way to operate; the console's answer is to make it visible in the evidence, not to pretend it did not happen.

### Decisions cost attention

Every governance decision charges **Review units** against the actor's daily budget (**BR-CAP-001**, ledgered append-only in `review_ledger`): approving a Sentence costs 5 units (`sentence_approval`), rejecting costs 2 (`sentence_rejection`). This is charge-before-accept: if a decision would push the day past the budget, the console rejects the action with a `CapacityExceededError`, surfaced by the API as HTTP 429 (**BR-CAP-002**). One documented nuance matters when you script against this: a decision that already succeeded is not rolled back if its charge then fails — the console does not un-approve reality to balance a ledger.

### Every move is witnessed

Each lifecycle mutation appends an audit event in the same transaction (**BR-AUD-002**): `sentence.created` on create, `sentence.submitted` on submit, `sentence.approved` on approval, `sentence.rejected` on rejection, `sentence.revised` on revise (Tutorial 06 adds `sentence.revoked`, `sentence.renewed` and the system-driven expiry event). After this tutorial your chain will contain the full vocabulary, and `GET /api/audit/verify` will prove it intact.

## Step-by-step walkthrough

### 1. Create — a `v1` row and a hash

As Sam:

```bash
curl -s -X POST http://localhost:3000/api/sentences \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"statement":"Refund requests over 100 dollars require a human approval.",
       "scope":{"domains":["billing.example.com"],"environment":"production"},
       "permittedTools":["issue_refund","read_orders"]}' | jq .
```

The console inserts the `sentences` row (status `draft`, `current_version` 1, reference `SEN-0004` if you followed the earlier tutorials) and the immutable `sentence_versions` row for `v1` with its `content_hash`. Audit event: `sentence.created`. Capture the id:

```bash
export SENTENCE="<id from the response>"
```

### 2. Submit — request a decision

```bash
curl -s -X POST "http://localhost:3000/api/sentences/$SENTENCE/transition" \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"action":"submit"}' | jq '.status'
```

`draft` → `pending_approval`; audit event `sentence.submitted`. Nothing is charged — submitting is work, not a governance decision.

### 3. Approve as the operator — refused

```bash
curl -s -o /dev/null -w "%{http_code}\n" -X POST \
  "http://localhost:3000/api/sentences/$SENTENCE/transition" \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"action":"approve","rationale":"I wrote it, it is fine."}'
```

403. `requireApprovalRole` admits only reviewer and owner (**BR-SEN-003**). Note what the console did *not* do: it did not lower the bar because the rationale sounded confident.

### 4. Approve as Robin — the binding

```bash
curl -s -X POST "http://localhost:3000/api/sentences/$SENTENCE/transition" \
  -H "x-dev-member-id: $ROBIN" -H "Content-Type: application/json" \
  -d '{"action":"approve","rationale":"Refund threshold matches the billing policy memo."}' | jq .
```

Status `approved`. In `GET /api/sentences/$SENTENCE` you can now see the binding: the `approvals` row names `approved_version` 1 and `approved_hash` equal to `v1`'s `content_hash`, with Robin as reviewer and the rationale attached; the audit chain gains `sentence.approved`; Robin's capacity view (`GET /api/capacity`) shows 5 units charged for the day.

### 5. The reject path — a second Sentence

Create and submit a second Sentence as Sam (a deliberately bad one), then reject it as Robin:

```bash
curl -s -X POST "http://localhost:3000/api/sentences/$BAD/transition" \
  -H "x-dev-member-id: $ROBIN" -H "Content-Type: application/json" \
  -d '{"action":"reject","rationale":"Grants unrestricted email sending; too broad for production."}' | jq '.status'
```

Status `rejected`, rationale recorded, audit event `sentence.rejected`, 2 units charged. Rejection is a first-class outcome — the evidence trail treats it exactly as seriously as approval.

### 6. Revise — `v(N+1)`, back to draft, hash cleared

Take the approved Sentence and improve it as Sam:

```bash
curl -s -X POST "http://localhost:3000/api/sentences/$SENTENCE/transition" \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"action":"revise",
       "statement":"Refund requests over 50 dollars require a human approval.",
       "changeNote":"Threshold lowered from 100 to 50 after Q4 incident review."}' | jq .
```

Three things happen at once (**BR-SEN-004**): a new immutable version row `v2` is created (with its own `content_hash`), the status resets to `draft`, and the approved hash is cleared. `v1` is untouched — the old approval's binding remains historically true, but the Sentence as a whole is no longer approved. Audit event `sentence.revised`. The revised content must now earn its own approval: submit again as Sam, approve again as Robin, and inspect the `approvals` list — two rows, binding `v1` and `v2` respectively by version and hash.

### 7. Verify the chain

```bash
curl -s "http://localhost:3000/api/audit/verify" -H "x-dev-member-id: $ARI" | jq .
```

After create → submit → approve → reject → revise → resubmit → re-approve, the chain holds every event the lifecycle emitted, linked hash to hash.

### The transition actions table

Everything `POST /api/sentences/[id]/transition` can do, in one place. The `action` enum is `["submit", "approve", "reject", "revoke", "renew", "revise"]` (from the Zod schema in the route file); revoke and renew are exercised in Tutorial 06 and listed here for completeness.

| **Action** | From status | To status | Who decides | Capacity charge | Audit event | Notes |
|---|---|---|---|---|---|---|
| `submit` | `draft` | `pending_approval` | operator-level actor | — | `sentence.submitted` | requests review |
| `approve` | `pending_approval` | `approved` | reviewer/owner (`requireApprovalRole`) | 5 units (`sentence_approval`) | `sentence.approved` | binds `approved_version` + `approved_hash` |
| `reject` | `pending_approval` | `rejected` | reviewer/owner (`requireApprovalRole`) | 2 units (`sentence_rejection`) | `sentence.rejected` | rationale recorded |
| `revise` | any non-revoked state | `draft` | operator-level actor | — | `sentence.revised` | creates `v(N+1)`, clears approved hash (**BR-SEN-004**) |
| `revoke` | approved (see Tutorial 06) | `revoked` | operator-level actor | — | `sentence.revoked` | sentence becomes immutable |
| `renew` | approved (see Tutorial 06) | `approved` | operator-level actor | — | `sentence.renewed` | extends `expires_at` (**BR-SEN-006**) |

Fields the schema accepts alongside `action`: `rationale` (max 2000 characters — include it on every approve/reject; it is stored with the decision), `expiresAt` for renew, and for revise the content fields `title` (max 200), `statement` (max 4000), `scope` (domains plus one of `production`/`staging`/`development`/`internal`), `permittedTools`, and a `changeNote` (max 500) that explains the delta.

## A complete runnable example

One script, the full lifecycle, ending with the capacity and audit evidence:

```bash
BASE=http://localhost:3000

# 1. create + submit (operator)
ID=$(curl -s -X POST $BASE/api/sentences \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"statement":"Publish the weekly metrics email only from approved documents.",
       "scope":{"domains":["reports.example.com"],"environment":"production"},
       "permittedTools":["send_email"]}' | jq -r '.id')

curl -s -X POST $BASE/api/sentences/$ID/transition \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"action":"submit"}' > /dev/null

# 2. operator approval must fail
curl -s -o /dev/null -w "operator approve: %{http_code}\n" -X POST \
  $BASE/api/sentences/$ID/transition -H "x-dev-member-id: $SAM" \
  -H "Content-Type: application/json" -d '{"action":"approve","rationale":"nope"}'

# 3. reviewer approval succeeds
curl -s -X POST $BASE/api/sentences/$ID/transition \
  -H "x-dev-member-id: $ROBIN" -H "Content-Type: application/json" \
  -d '{"action":"approve","rationale":"Approved documents only; matches memory policy."}' \
  | jq '{status, approvedVersion, approvedHash}'

# 4. revise resets to draft at v2
curl -s -X POST $BASE/api/sentences/$ID/transition \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"action":"revise","statement":"Publish the weekly metrics email only from approved documents, and only on Mondays.",
       "changeNote":"Add weekday constraint."}' | jq '{status, currentVersion}'

# 5. capacity after one approval (5 units charged today)
curl -s $BASE/api/capacity -H "x-dev-member-id: $ROBIN" | jq .

# 6. audit vocabulary so far
curl -s $BASE/api/audit/events -H "x-dev-member-id: $ARI" \
  | grep -o 'sentence\.[a-z]*' | sort | uniq -c
```

Expected: `operator approve: 403`; the approved binding showing version 1 and a 64-hex hash; status `draft` at `currentVersion` 2 after the revise; 5 review units on Robin's day; and a counted list of `sentence.created`, `sentence.submitted`, `sentence.approved` and `sentence.revised` events.

## Common pitfalls

- **Reading rank as permission.** An operator is rank 3, a reviewer rank 2 — and still only the reviewer or owner can approve. The approval-role check is a separate ladder from the write gate; memorize the two-line rule: transitions need operator capability, decisions need reviewer/owner.
- **Expecting revise to edit `v1`.** It never does (**BR-SEN-002**). Revise appends `v(N+1)` and moves the pointer; the old version row is permanent evidence.
- **Forgetting the re-approval.** After a revise the Sentence is `draft` with the approved hash cleared. An approval that predates the revise approves a hash the Sentence no longer carries — resubmit and re-decide.
- **Naming drift between contexts.** Database and JSON say `approved_hash` and `approved_version`; TypeScript says `approvedHash` and `approvedVersion`. Keep the convention straight in integrations (style guide §3).
- **Being surprised by 429.** Approvals cost 5 units each; a busy review day can exhaust the budget and the console will refuse the *next* decision rather than silently overdraw (**BR-CAP-001**, **BR-CAP-002**).
- **Assuming a failed charge un-does a decision.** The documented behavior cuts the other way: a decision that already succeeded is not rolled back when the charge fails. Capacity is rationed at the gate, not rewritten after the fact.
- **Approving your own work without noticing.** It works, and it is recorded as `payload.selfApproval` (**BR-SEN-003**). In a one-person company, know when your chain says it and say so in your own review notes.

## Exercises

1. **Capacity arithmetic.** Run one approve (5 units) and one reject (2 units) as Robin today. Predict the total before checking, then confirm against `GET /api/capacity`. At the default daily budget, how many `sentence_approval` decisions does a fresh budget allow before the first 429?
2. **Two bindings, one Sentence.** Take a Sentence through approve → revise → resubmit → re-approve as in the walkthrough, then fetch `GET /api/sentences/[id]` and compare the two `approvals` rows: which fields differ, and which `approved_hash` matches `v1`'s `content_hash`? Recompute that hash with the Tutorial 04 method as a cross-check.
3. **The role matrix.** Attempt `approve` as each of the four seeded members (Sam, Robin, Alex, Ari) on a freshly submitted Sentence. Record the status code for each and justify every one from canon §5 — including why Alex (owner) passes and Ari (auditor) fails, and what `payload.selfApproval` would record in the Alex case.

## Summary

The lifecycle is small enough to hold in your head and strict enough to trust: create writes an immutable `v1` and a `content_hash`; submit asks for a decision; approve or reject — reserved to reviewer and owner by `requireApprovalRole` — writes a binding of `approved_version` plus `approved_hash`, charges 5 or 2 review units and emits `sentence.approved` or `sentence.rejected`; revise appends `v(N+1)`, resets to `draft` and clears the approved hash, so stale approvals can never masquerade as current ones (**BR-SEN-004**). Every step appends to the audit chain in the same transaction as the mutation, and every role error is a 403 you can predict before you make the call. What you have not yet seen is how this machine ends: grants that lapse, decisions that are withdrawn, and the one enum value v1 never writes. That is the closing tutorial.

## Completion checklist

- [ ] I can draw the lifecycle, including where `rejected` branches and where `revise` returns.
- [ ] I can say what an approval binds, field by field.
- [ ] I have triggered a 403 by design and can explain `requireApprovalRole`.
- [ ] I know the charge for each decision and where the ledger lives.
- [ ] I can list all five lifecycle audit events from this tutorial.
- [ ] I understand why a revised Sentence must be approved again.

**Next tutorial:** [tutorial-06-expiry-renewal-revocation.md](tutorial-06-expiry-renewal-revocation.md) — lazy expiry, renewal and revocation, and the reserved `superseded` value.

## Revision history

| Version | Date       | Status   | Notes                     |
|---------|------------|----------|---------------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication       |
