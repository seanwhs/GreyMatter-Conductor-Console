---
title: "Tutorial 06 — Expiry, Renewal and Revocation: Closing the Sentence Lifecycle"
version: 1.0
date: 2026-12-28
status: Reviewed
audience: Operators who manage standing instructions over time; auditors verifying that lapsed and withdrawn grants are handled correctly.
scope: Lazy expiry of approved Sentences (**BR-SEN-005**), renewal (**BR-SEN-006**), revocation and the immutability it creates, and the reserved `superseded` enum value. Assumes the create/submit/approve/revise mechanics of Tutorial 05.
---

# Tutorial 06 — Expiry, Renewal and Revocation: Closing the Sentence Lifecycle

**Series context:** Part 6 of the Greymatter Conductor Console tutorial series (tutorials 01–06), and the final hands-on tutorial. Tutorials 04–05 built a Sentence and moved it to approval; this one covers how a grant ends — by the calendar, by extension, or by a human decision — and why one enum value sits in the schema without ever being written.

## Learning objectives

- Explain lazy expiry: *when* `expireDueSentences` runs, what it changes, and how the event is audited with `actorType` system and `actorId` `greymatter` (**BR-SEN-005**).
- Renew an approved Sentence and state exactly whom renewal is for (**BR-SEN-006**: approved only; it extends `expires_at`).
- Revoke a Sentence and demonstrate the immutability it creates — revise fails, a second revoke fails.
- Account for every lifecycle audit event a Sentence can produce, human and system.
- Describe the reserved `superseded` value honestly: present in `sentence_status`, unreachable through any v1 transition.
- Close the loop with `GET /api/audit/verify` after terminal-state operations.

## Prerequisites

- The Tutorial 03 environment: console running on a real `DATABASE_URL`, members seeded, ids exported as `$SAM`, `$ROBIN`, `$ALEX`, `$ARI`.
- Tutorial 05 completed in practice: you have approved at least one Sentence and know the transition endpoint's shape.
- `curl`, `jq`, and (for one demonstration step only) a `psql` connection to your *disposable walkthrough database*.
- Canon references: **BR-SEN-004**, **BR-SEN-005**, **BR-SEN-006**, and §8 for the v1 non-goals.

## Core concepts

### Why grants end

An approval that lasts forever is an approval nobody re-reads. A standing instruction granted in January may be obsolete by June — the vendor changed, the policy tightened, the tool was retired. The console gives every approved Sentence an optional `expires_at` (settable when the Sentence is created or revised, renewable later). What happens when that timestamp passes is the first half of this tutorial; what a human does to kill a grant early is the second half.

### Lazy expiry: the system acts when someone looks

**BR-SEN-005** works like this: `expireDueSentences(tenantId, now)` in `src/services/sentences.ts` finds approved Sentences whose `expires_at` is before `now` and moves them to status `expired`. It is *lazy* — there is no background worker and no cron to schedule. The function is invoked in the Sentence list path, so the expiry pass runs whenever Sentences are listed: `GET /api/sentences`, or opening the Sentences page in the console. The first listing after the timestamp passes is the moment the state changes.

This is a deliberate design trade, and it is worth understanding rather than merely tolerating. A scheduler can fail silently — a dead cron job leaves expired grants looking live. Lazy evaluation cannot: correctness does not depend on anything running on time, only on someone eventually looking at the list, which for a governance console is the normal act of reviewing. The queue module, by contrast, does have a worker entry point (`POST /api/queue/tick`) because queue work must *progress*, not just be re-read. Expiry needs no tick; it needs an observer.

Expiry is a system action and the audit chain says so (**BR-AUD-001** vocabulary): the event is recorded with `actorType` of `system` and `actorId` of `greymatter`, not with any human member's id. When you audit a tenant later, a Sentence that moved to `expired` without a human actor is not an anomaly — it is the calendar doing its job, witnessed.

### Renewal: extending the window, for approved sentences only

**BR-SEN-006** is narrow on purpose: only approved Sentences can be renewed, and renewal's only effect is to extend `expires_at` to a new timestamp. The transition is `{"action":"renew","expiresAt":"<ISO datetime>"}` on the same endpoint as every other lifecycle move. It is audited as a human action (`sentence.renewed`) carrying the new expiry in its payload, so the chain shows both the extension and who made it.

The narrowness answers the question people ask first: *can I revive an expired Sentence by renewing it?* No. Renewal requires status `approved`; an expired Sentence's status is `expired`. The honest path back is the one from Tutorial 05 — revise, which creates `v(N+1)` and resets to `draft`, then submit and earn a fresh approval. That is not bureaucracy for its own sake: a grant that lapsed should be re-read by a reviewer before it lives again, and the lifecycle makes that the only route.

### Revocation: a human decision that freezes the record

Revocation is the `revoke` transition with a reason: `{"action":"revoke","rationale":"..."}`. It sets status `revoked`, stamps `revoked_at`, and appends `sentence.revoked` with the human actor and the reason in the summary. What revocation does *not* do is delete anything — the Sentence, its versions and its approvals remain exactly as they were, which is the point: a withdrawn grant is evidence too.

What revocation *does* do is make the record immutable. **BR-SEN-004**'s second clause: revoked sentences are immutable. Attempt `revise` on a revoked Sentence and the service refuses with the error "Revoked sentences are immutable. Create a new sentence instead." — you cannot rewrite history under a dead grant; if the intent lives on in a new form, you author a new Sentence with a new identity and a fresh approval chain. Attempt `revoke` again and the service refuses with "Sentence is already revoked." The terminal state is idempotent in the strict sense: getting there twice is a bug in your script, not a supported operation.

### The reserved value: `superseded`

The `sentence_status` enum holds seven values — `draft`, `pending_approval`, `approved`, `rejected`, `revoked`, `expired`, `superseded` — and the service file's lifecycle line names the terminal trio: `approved → (revoked | expired | superseded)`. But no v1 transition writes `superseded`. It is a reserved value: a named, typed slot for a *replacement* flow — one Sentence superseding another with its lineage intact — that v1 does not implement. The style guide's honesty rule applies: presenting `superseded` as a working feature would be promising a non-goal. Treat it as schema real estate; do not script against it, and do not claim transitions to it.

## Step-by-step walkthrough

### 1. Approve a Sentence with a short lease

As Sam, create a Sentence with `expiresAt` set, then submit and approve it as Robin exactly as in Tutorial 05:

```bash
BASE=http://localhost:3000
ID=$(curl -s -X POST $BASE/api/sentences \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"statement":"Probe the vendor status endpoint every 15 minutes.",
       "scope":{"domains":["vendor.example.com"],"environment":"production"},
       "permittedTools":["http_probe"],
       "expiresAt":"2027-03-31T23:59:59.000Z"}' | jq -r '.id')

curl -s -X POST $BASE/api/sentences/$ID/transition \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"action":"submit"}' > /dev/null

curl -s -X POST $BASE/api/sentences/$ID/transition \
  -H "x-dev-member-id: $ROBIN" -H "Content-Type: application/json" \
  -d '{"action":"approve","rationale":"Probing is read-only; 90-day lease to force a review."}' | jq '.status'
```

The lease rationale is the practice this tutorial teaches: approval *and* an expiry, so the grant forces its own re-review.

### 2. Renew before expiry

```bash
curl -s -X POST $BASE/api/sentences/$ID/transition \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"action":"renew","expiresAt":"2027-06-30T23:59:59.000Z"}' | jq .
```

Status stays `approved`; `expires_at` moves to the end of June. The audit chain now carries `sentence.renewed` with the new timestamp in its payload and Sam as the human actor. Check it: `curl -s $BASE/api/sentences/$ID -H "x-dev-member-id: $ARI" | jq '.sentence.expiresAt'` (field names in JSON context; the service code says `expiresAt` on the row too).

### 3. Renewal is not for drafts — prove it

Create a second Sentence and leave it in `draft`, then try to renew it:

```bash
curl -s -X POST $BASE/api/sentences/$DRAFT_ID/transition \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"action":"renew","expiresAt":"2027-06-30T23:59:59.000Z"}' | jq .
```

The service refuses: "Only approved sentences can be renewed." (**BR-SEN-006**). A grant that was never granted has no window to extend.

### 4. Let it lapse — and watch lazy expiry fire

For the demonstration you do not want to wait until June. On your disposable walkthrough database only, move the timestamp into the past:

```bash
psql "$DATABASE_URL" -c \
  "UPDATE sentences SET expires_at = now() - interval '1 hour' WHERE id = '$ID';"
```

> **Warning:** This SQL step is for demonstration on a throwaway database. In any real deployment, expiry dates change through the console's own transitions, never through direct SQL.

Now do the only thing lazy expiry needs — *list* the Sentences:

```bash
curl -s "$BASE/api/sentences" -H "x-dev-member-id: $ARI" | jq '.[0:5]'
```

Inside that request the service ran `expireDueSentences` first; your Sentence came back with status `expired`. The system also wrote its own audit event. Confirm both halves:

```bash
curl -s "$BASE/api/sentences/$ID" -H "x-dev-member-id: $ARI" | jq '.sentence.status'
curl -s "$BASE/api/audit/events" -H "x-dev-member-id: $ARI" \
  | grep -o '"actorType":"system"' | sort | uniq -c
```

The expiry event's actor is `system` / `greymatter` — no member, no session, just the invariant (**BR-SEN-005**) executed in the observer's own transaction (**BR-AUD-002**).

### 5. Renewal cannot resurrect it

Repeat the renew call from step 2 on the now-expired Sentence. It fails, and for the reason stated in Core concepts: renewal requires status `approved`. The recovery route is revise → submit → approve, which produces a new version and a fresh decision by a reviewer — exactly the re-read a lapsed grant deserves.

### 6. Revoke — and test the walls

Approve a third Sentence (or reuse an approved one), then revoke it as Sam:

```bash
curl -s -X POST $BASE/api/sentences/$ID2/transition \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"action":"revoke","rationale":"Vendor endpoint retired; grant no longer needed."}' | jq '.status'
```

Status `revoked`; `sentence.revoked` in the chain with the reason in the summary. Now push on both walls:

```bash
# revise must fail — immutability (BR-SEN-004)
curl -s -X POST $BASE/api/sentences/$ID2/transition \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"action":"revise","statement":"This rewrite must be refused."}' | jq .

# a second revoke must fail
curl -s -X POST $BASE/api/sentences/$ID2/transition \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"action":"revoke","rationale":"already revoked"}' | jq .
```

First call: "Revoked sentences are immutable. Create a new sentence instead." Second call: "Sentence is already revoked." Both refusals are correct behavior, and both would have been audit-chain events had they succeeded — the absence of new events after these two calls is itself the expected state.

### 7. Verify the chain and close the series

```bash
curl -s "$BASE/api/audit/verify" -H "x-dev-member-id: $ARI" | jq .
```

Human decisions and system actions now share one chain: created, submitted, approved, renewed, expired-by-system, revoked — every entry's `entry_hash` recomputed and linked. If your tenant's vocabulary is complete, `grep -o 'sentence\.[a-z]*'` over `GET /api/audit/events` shows the full set this series covered: `sentence.created`, `sentence.submitted`, `sentence.approved`, `sentence.rejected`, `sentence.revised`, `sentence.renewed`, `sentence.revoked`, plus the system expiry event.

## A complete runnable example

The condensed end-to-end script (member ids exported as in Tutorial 03):

```bash
BASE=http://localhost:3000

# approved sentence with a lease
ID=$(curl -s -X POST $BASE/api/sentences \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"statement":"Retry failed webhook deliveries for 24 hours, then dead-letter.",
       "scope":{"domains":["hooks.example.com"],"environment":"production"},
       "permittedTools":["http_forward"],
       "expiresAt":"2027-01-31T23:59:59.000Z"}' | jq -r '.id')

curl -s -X POST $BASE/api/sentences/$ID/transition -H "x-dev-member-id: $SAM" \
  -H "Content-Type: application/json" -d '{"action":"submit"}' > /dev/null
curl -s -X POST $BASE/api/sentences/$ID/transition -H "x-dev-member-id: $ROBIN" \
  -H "Content-Type: application/json" \
  -d '{"action":"approve","rationale":"Matches retry policy; 30-day lease."}' > /dev/null

# renew (approved only)
curl -s -X POST $BASE/api/sentences/$ID/transition -H "x-dev-member-id: $SAM" \
  -H "Content-Type: application/json" \
  -d '{"action":"renew","expiresAt":"2027-02-28T23:59:59.000Z"}' | jq '{status}'

# revoke, then prove immutability
curl -s -X POST $BASE/api/sentences/$ID/transition -H "x-dev-member-id: $SAM" \
  -H "Content-Type: application/json" \
  -d '{"action":"revoke","rationale":"Webhook vendor decommissioned."}' | jq '{status}'
curl -s -X POST $BASE/api/sentences/$ID/transition -H "x-dev-member-id: $SAM" \
  -H "Content-Type: application/json" \
  -d '{"action":"revise","statement":"rewriting a revoked sentence"}' | jq .

# chain integrity after terminal states
curl -s $BASE/api/audit/verify -H "x-dev-member-id: $ARI" | jq .
```

Expected: `approved` after the lease approval, `approved` again after renew (with a new `expires_at`), `revoked` after the revoke, the immutability error from the revise attempt, and a verification pass on the final chain.

## Common pitfalls

- **Waiting for a cron that does not exist.** Expiry is lazy (**BR-SEN-005**); nothing changes until a list request runs. If your monitoring polls Sentences periodically, that polling *is* the expiry engine.
- **Misreading system events as anomalies.** An expiry audit event with `actorType` `system` and `actorId` `greymatter` is the designed signature of **BR-SEN-005**, not evidence of a break-in.
- **Renewing the dead.** Renewal requires status `approved`. Expired, rejected, drafted and revoked Sentences all refuse it; the approved route back into service is revise → submit → approve.
- **Thinking revoke deletes.** Nothing is deleted. Revocation freezes — versions and approvals stay as evidence, and revise fails with the immutability error.
- **Revoking twice.** The second revoke fails ("Sentence is already revoked."). If your automation retried a revoke, treat the failure as confirmation, not as an error to alert on.
- **Scripting transitions to `superseded`.** It is a reserved enum value with no v1 transition. Claiming it works would violate the canon's non-goals; if you need replacement semantics today, revoke the old Sentence and approve a new one.
- **Setting expiry dates through SQL in anything but a throwaway lab.** Direct database edits to live rows undermine the audit chain's promise; use create/revise/renew.

## Exercises

1. **Full expiry drill.** Approve a Sentence with a lease, simulate the lapse with SQL on your disposable database, list, and then find the system audit event. Verify the chain. Write down the event's `actorType` and `actorId` and explain in one sentence why they are not a member.
2. **The refusal matrix.** Attempt each of these and record the outcome: `renew` on a `draft`; `renew` on an `expired`; `revise` on a `revoked`; `revoke` twice. For each refusal, cite the invariant (**BR-SEN-004**, **BR-SEN-005**, **BR-SEN-006**) that explains it.
3. **The enum audit.** Open `src/db/schema.ts`, list the seven `sentence_status` values, and mark which ones a v1 tenant can actually reach through transitions. For the unreachable one, write two sentences: what flow it is reserved for, and why reserving the value now (rather than adding it later) keeps the enum stable for integrations.

## Summary

A governance grant is only as trustworthy as its ending. Greymatter closes the Sentence lifecycle three ways. The calendar: approved Sentences past `expires_at` expire lazily the next time Sentences are listed — no cron, no drift, an audit event written by the system itself with `actorType` system and `actorId` `greymatter` (**BR-SEN-005**). The extension: renewal, approved sentences only, extends `expires_at` and is audited as the human action it is (**BR-SEN-006**) — a lapsed grant cannot be renewed back to life, it must be revised and re-approved. The decision: revocation freezes the record, refusing revise with the immutability error and refusing a second revoke, while keeping every version and approval as evidence (**BR-SEN-004**). And one name in the enum — `superseded` — is reserved for a replacement flow v1 does not implement, held honestly as schema rather than dressed up as a feature. With that, the series is complete: the why (Tutorial 01), the practices (Tutorial 02), the first run (Tutorial 03), the hash (Tutorial 04), the lifecycle (Tutorial 05) and now the endings — all of it checkable at any moment with `GET /api/audit/verify` and exportable with `GET /api/exports/audit` and `GET /api/exports/bundle.zip`.

## Completion checklist

- [ ] I can explain lazy expiry and name the function that implements it.
- [ ] I know the audit signature of a system-performed expiry.
- [ ] I can state **BR-SEN-006** and its consequence for expired Sentences.
- [ ] I have revoked a Sentence and triggered both the immutability refusal and the double-revoke refusal.
- [ ] I can say what `superseded` is and is not, without overclaiming.
- [ ] My final `GET /api/audit/verify` passed after terminal-state operations.

**Series complete.** This is the last tutorial (tutorials 01–06). Continue with the canon, `publications/SYSTEM-REFERENCE.md`, for the full invariant list, or take evidence out of the console with `GET /api/exports/audit` and `GET /api/exports/bundle.zip` (manifest, JSON bundle and operational markdown, sealed with the chain digest).

## Revision history

| Version | Date       | Status   | Notes                     |
|---------|------------|----------|---------------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication       |
