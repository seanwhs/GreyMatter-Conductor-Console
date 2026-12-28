---
title: "Tutorial 03 — First Run: From npm install to an Approved Sentence"
version: 1.0
date: 2026-12-28
status: Reviewed
audience: Developers standing the console up for the first time; technical founders evaluating the console on real hardware.
scope: Environment setup, database migration and seeding, dev-identity sign-in, the first complete Sentence lifecycle pass through the API, and audit-chain verification. Hashing internals, the transition state machine and expiry are covered in Tutorials 04–06.
---

# Tutorial 03 — First Run: From npm install to an Approved Sentence

**Series context:** Part 3 of the Greymatter Conductor Console tutorial series (tutorials 01–06), and the first hands-on one. Tutorials 01–02 built the mental model — why governance, and the Six Practices. From here on you drive the real console: a real database, real HTTP calls, real audit events.

## Learning objectives

- Stand the console up from a clean clone: install, configure, migrate, seed and run, in that order.
- Explain the two database drivers the console ships and why `GM_DB_DRIVER=pglite` is ephemeral per process — and therefore why this walkthrough uses a real `DATABASE_URL`.
- Sign in through the dev-identity fallback and act as each of the four seeded members.
- Create, submit and approve a Sentence through the real API, knowing which role each step requires.
- Predict the console's authorization errors (401 versus 403) when the wrong member performs an action.
- Verify the tamper-evident audit chain with `GET /api/audit/verify` and explain what it recomputes.

## Prerequisites

- Node.js and npm on your machine, and a clone of the Greymatter Conductor Console repository. Every command below is copy-paste runnable from the repository root.
- A real PostgreSQL `DATABASE_URL`. The free tier of Neon works; so does a local Postgres (`postgresql://postgres:postgres@localhost:5432/greymatter`). **Warning:** do not plan this walkthrough on `GM_DB_DRIVER=pglite` — see Core concepts for the honest reason.
- `curl` and `jq` for the API steps.
- `publications/SYSTEM-REFERENCE.md` (the canon) open in a tab. This tutorial cites its invariant IDs (**BR-SEN-003**, **BR-CAP-002**, **BR-AUD-001**) and stays inside its facts.

## Core concepts

### Two database drivers, one honest limitation

The console talks to PostgreSQL through Drizzle ORM (`src/db/index.ts`, schema in `src/db/schema.ts`). Two drivers are shipped. In a real deployment the connection is a plain Postgres URL — Neon in production, any Postgres locally. For tests and offline work the console embeds PGlite, selected with `GM_DB_DRIVER=pglite`: the database is compiled into the Node process itself, no server, no socket.

PGlite is a genuine Postgres — the test suite runs real migrations against it, which is why 122 tests can execute real SQL. But it is embedded, and that has a consequence the console does not hide: **the database lives inside the process that created it and dies with that process.** The schema is not "installed" anywhere durable. When you run `npm run db:seed` with the PGlite driver selected, the seed script creates a schema and members inside *its own* process, and that data evaporates when the script exits. The dev server started by `npm run dev` is a *different* process; it cannot see any of it.

This is exactly why `npm run smoke` works on PGlite: the smoke script boots the built server, migrates and checks health inside one process, so nothing has to survive between processes. A walkthrough that wants seeded members to be visible in the running console needs a database that outlives any single process.

> **Warning:** In `GM_DB_DRIVER=pglite` mode the schema and data are ephemeral per process — seed data cannot reach the dev server. Every walkthrough in this series uses a real `DATABASE_URL` (Neon free tier or local Postgres). The PGlite driver remains the right choice for `npm test` and `npm run smoke`, where one process owns everything.

### Identity without an identity provider

All endpoints except `GET /api/health` require authentication (canon §6). The console supports Clerk when it is configured; when it is not, a deterministic dev-identity fallback takes over: the browser identifies a member with the cookie `gm_dev_member`, and the API identifies one with the `x-dev-member-id` header (`src/lib/auth.ts`, `src/middleware.ts`). Membership is an explicit, auditable insert — automated member provisioning from Clerk is a v1 non-goal, so the seeded members below are created by `db/seed.ts`, not by a login flow.

The sign-in page (`src/app/sign-in/page.tsx`) renders the seeded members and their identifiers. After seeding you will see four of them:

| **Member** | Role (rank) | What it can do |
|---|---|---|
| Alex Founder | owner (4) | everything, including settings and handover completion |
| Sam Operator | operator (3) | daily operations: create and revise Sentences, run Gates, control the queue |
| Robin Reviewer | reviewer (2) | read everywhere, plus approve/reject Sentences and Documents |
| Ari Auditor | auditor (1) | read-only everywhere, plus exports |

Note the asymmetry you will exercise in a moment: approval is *not* a rank question. Approvals require the `reviewer` or `owner` role explicitly (`requireApprovalRole`, **BR-SEN-003**) — an operator, despite rank 3, cannot approve.

### Every mutation leaves evidence

When Sam submits and Robin approves, the console does two things in the *same transaction* (**BR-AUD-002**): it writes the mutation and appends an audit event to the per-tenant hash chain. Each event's `entry_hash` is SHA-256 over its canonical JSON including the previous event's hash; the chain starts at a genesis `prev_hash` of 64 zeros (**BR-AUD-001**). `GET /api/audit/verify` recomputes every entry and checks the linkage. At the end of this tutorial you will run it and get your first proof that the console's history is intact — and Tutorial 03's sibling exercises will show you what tampering looks like to that endpoint.

## Step-by-step walkthrough

### 1. Install and configure

```bash
npm install
cp .env.example .env
```

Edit `.env` and set `DATABASE_URL` to your Postgres connection string. Leave `GM_DB_DRIVER` unset — setting it to `pglite` selects the embedded driver, which you do not want for this walkthrough.

### 2. Migrate

```bash
npm run db:migrate
```

This runs `db/migrate.ts`, which applies the migration in `db/migrations/0000_jazzy_zzzax.sql` (wired through `drizzle.config.ts`) and creates all 28 tables — `tenants`, `members`, `sentences`, `sentence_versions`, `approvals`, `audit_events` and the rest (canon §3).

### 3. Seed

```bash
npm run db:seed
```

`db/seed.ts` creates the tenant and the four members from the table above. This is the step that only pays off on a durable database.

### 4. Run

```bash
npm run dev
```

Next.js 16 (App Router, React 19) serves the console at `http://localhost:3000`. Health is public: `curl http://localhost:3000/api/health` returns without credentials — it is the one endpoint that does not demand auth.

### 5. Sign in as a seeded member

Open `http://localhost:3000/sign-in`. The dev-identity sign-in page lists the seeded members; pick Alex Founder and the console sets the `gm_dev_member` cookie. That cookie is all the browser needs.

For the API steps you need each member's id. The sign-in page shows them; copy the four ids into shell variables — the commands below assume you have:

```bash
export ALEX="<owner member id from the sign-in page>"
export SAM="<operator member id from the sign-in page>"
export ROBIN="<reviewer member id from the sign-in page>"
export ARI="<auditor member id from the sign-in page>"
```

### 6. Create a Sentence (as Sam)

Writes need `operator` rank or above (canon §6). Sam creates the company's first standing instruction:

```bash
curl -s -X POST http://localhost:3000/api/sentences \
  -H "x-dev-member-id: $SAM" \
  -H "Content-Type: application/json" \
  -d '{
    "statement": "Answer customer email within one business day, using only approved knowledge.",
    "scope": { "domains": ["support.example.com"], "environment": "production" },
    "permittedTools": ["search_documents", "draft_reply"]
  }' | jq .
```

The `scope` carries the domains and one of the four environments (`production`, `staging`, `development`, `internal`); `permittedTools` lists the tools the grant covers. The response shows a new Sentence — reference `SEN-0001`, status `draft`, current version `v1` — with a `content_hash` that looks like `6463622f7ef95618…` (truncated here; Tutorial 04 explains exactly what those bytes encode). Save the id for the next steps:

```bash
export SENTENCE="<sentence id from the create response>"
```

Under the hood this was `src/services/sentences.ts` inserting the `sentences` row and the first immutable `sentence_versions` row (**BR-SEN-002**), plus an audit event `sentence.created`.

### 7. Inspect before deciding

```bash
curl -s "http://localhost:3000/api/sentences/$SENTENCE" \
  -H "x-dev-member-id: $SAM" | jq '{sentence, versions, approvals}'
```

The single-Sentence GET returns the record, its version rows and its (still empty) approvals. This is the same payload the console's Sentence page renders.

### 8. Submit (as Sam)

```bash
curl -s -X POST "http://localhost:3000/api/sentences/$SENTENCE/transition" \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"action": "submit"}' | jq .
```

Status moves `draft` → `pending_approval`; the audit chain gains `sentence.submitted`. The transition endpoint (`POST /api/sentences/[id]/transition`, defined in `src/app/api/sentences/[id]/transition/route.ts`) takes an `action` field — `submit`, `approve`, `reject`, `revoke`, `renew`, `revise` — plus per-action fields you will meet in Tutorials 05 and 06.

### 9. Try to approve as Sam — and watch it fail

```bash
curl -s -X POST "http://localhost:3000/api/sentences/$SENTENCE/transition" \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"action": "approve", "rationale": "looks good"}' | jq .
```

HTTP 403. The route carries a write gate, and `approve` additionally passes through `requireApprovalRole`, which admits only `reviewer` and `owner` (**BR-SEN-003**). Sam is an operator; the console refuses regardless of rationale. This failure is a feature: the member who operates is not the member who approves.

### 10. Approve as Robin

```bash
curl -s -X POST "http://localhost:3000/api/sentences/$SENTENCE/transition" \
  -H "x-dev-member-id: $ROBIN" -H "Content-Type: application/json" \
  -d '{"action": "approve", "rationale": "Scope and tools match the support runbook."}' | jq .
```

Now it works. The console sets status `approved` and binds the approval to the exact content: `approved_version` points at `v1` and `approved_hash` stores that version's `content_hash` (**BR-SEN-003**). The decision, rationale and reviewer are recorded in the `approvals` table and in an audit event `sentence.approved`. Two side effects are worth checking immediately:

- **Capacity:** the approval charged 5 review units (`sentence_approval`) to Robin's day against the daily budget (**BR-CAP-002**). `curl -s http://localhost:3000/api/capacity -H "x-dev-member-id: $ROBIN" | jq .` shows the charge and the budget status (`ok`, `warn` or `exceeded`).
- **Self-approval:** had Robin *created* this Sentence too, the approval row records `payload.selfApproval` — a documented residual risk for a one-person company, visible rather than hidden.

### 11. Verify the audit chain

```bash
curl -s "http://localhost:3000/api/audit/verify" -H "x-dev-member-id: $ARI" | jq .
```

The endpoint recomputes every entry hash in the tenant's chain and checks each event's linkage to its predecessor (**BR-AUD-001**). After the four mutations above (created, submitted, a refused approval attempt, approved) the chain verifies. Ari, the auditor, can run this at any time — reads need only `auditor` rank.

## A complete runnable example

Copy the member ids from the sign-in page, then run end to end:

```bash
# members: copy the ids shown on http://localhost:3000/sign-in
export SAM="<operator member id>"
export ROBIN="<reviewer member id>"

BASE=http://localhost:3000

# create (operator)
SENTENCE=$(curl -s -X POST $BASE/api/sentences \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"statement":"Rotate the staging API key every 30 days.",
       "scope":{"domains":["staging.example.com"],"environment":"staging"},
       "permittedTools":["key_rotation"]}' | jq -r '.id')

# submit (operator)
curl -s -X POST $BASE/api/sentences/$SENTENCE/transition \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"action":"submit"}' > /dev/null

# approve as operator must fail with 403
curl -s -o /dev/null -w "approve-as-Sam: %{http_code}\n" -X POST $BASE/api/sentences/$SENTENCE/transition \
  -H "x-dev-member-id: $SAM" -H "Content-Type: application/json" \
  -d '{"action":"approve","rationale":"should not work"}'

# approve as reviewer succeeds
curl -s -X POST $BASE/api/sentences/$SENTENCE/transition \
  -H "x-dev-member-id: $ROBIN" -H "Content-Type: application/json" \
  -d '{"action":"approve","rationale":"30-day rotation matches policy."}' | jq '.status'

# the chain must verify
curl -s $BASE/api/audit/verify -H "x-dev-member-id: $ROBIN" | jq .
```

Expected output: `approve-as-Sam: 403`, then the approved status, then a verification result confirming the chain is intact.

## Common pitfalls

- **Seeding with PGlite and expecting to see the members.** `GM_DB_DRIVER=pglite` builds the database inside the seeding process; it dies with the process and the dev server never sees it. Use a real `DATABASE_URL` for anything interactive.
- **Mixing the two identity channels.** The browser uses the `gm_dev_member` cookie; raw API calls use the `x-dev-member-id` header. A curl call without the header is a 401, not a 403 — 401 means "no identity", 403 means "identity known, action not allowed".
- **Approving as Sam.** Rank 3 does not pass `requireApprovalRole`. Only reviewer and owner approve (**BR-SEN-003**).
- **Treating `GET /api/health` as a leak.** It is the one deliberately public endpoint (canon §6).
- **Forgetting that approvals cost attention.** Each approval charges 5 review units against the daily budget; when a charge would exceed the budget the action is rejected with 429 (**BR-CAP-002**).
- **Assuming the audit chain is a plain log.** It is a hash chain; `GET /api/audit/verify` is the check, and Tutorial 03's exercises show the difference between tampering it detects and the one field it does not cover.

## Exercises

1. **Run the flow as Ari.** Repeat steps 6–10 with `x-dev-member-id: $ARI` throughout. Record which calls fail, with which status codes, and explain each failure using the role ranks in canon §5.
2. **Produce a self-approval on purpose.** Create and submit a Sentence as Alex (owner), then approve it as Alex. Inspect the approvals row in `GET /api/sentences/[id]` and find `payload.selfApproval`. Write two sentences on why the console records this instead of blocking it.
3. **Tamper drill (disposable database only).** With `psql` connected to your walkthrough database, update one `audit_events` row's `payload` to any other value and re-run `GET /api/audit/verify` — verification must fail. Restore the value, then change only the `summary` field and re-run: verification still passes, because `summary` is not covered by the entry hash (canon §8 documents this limitation). Write down which of the two edits your exports would expose.

## Summary

You stood the console up the way it is meant to be stood up: real Postgres behind `DATABASE_URL`, migrations applied, seed members inserted, dev-identity sign-in for the browser and `x-dev-member-id` for the API. You created `SEN-0001`, submitted it, watched an operator's approval fail with 403, watched a reviewer's approval succeed and bind `approved_version` plus `approved_hash` (**BR-SEN-003**), saw 5 review units charged for the decision (**BR-CAP-002**), and finished by verifying the audit chain (**BR-AUD-001**). The one honest caveat of the day is PGlite: a fine driver for tests and smoke runs, useless as a walkthrough database because its data dies with its process. Everything you just did by hand is governed by one state machine, and that machine is the subject of the next two tutorials — first the hash that makes a Sentence's content identical to itself, then the lifecycle that moves it from draft to approval.

## Completion checklist

- [ ] I can take a clean clone to a running, seeded console in five commands.
- [ ] I can explain why `GM_DB_DRIVER=pglite` cannot back this walkthrough.
- [ ] I know which channel carries dev identity in the browser and which in the API.
- [ ] I can create, submit and approve a Sentence, and I know which role each step needs.
- [ ] I have seen a 401 and a 403 in this flow and can say what each means.
- [ ] I ran `GET /api/audit/verify` and know what it recomputes.

**Next tutorial:** [tutorial-04-canonical-hashing.md](tutorial-04-canonical-hashing.md) — the canonical JSON and SHA-256 machinery behind every `content_hash`.

## Revision history

| Version | Date       | Status   | Notes                     |
|---------|------------|----------|---------------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication       |
