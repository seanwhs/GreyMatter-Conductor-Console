---
Title: "Tutorial 18 — The Audit Chain and Evidence Exports"
Version: 1.0
Publication date: 2026-12-28
Status: Reviewed
Intended audience: Developers implementing or auditing the evidence layer, and operators establishing a daily and weekly operating rhythm
Scope: BR-AUD-001 and BR-AUD-002 — the per-tenant append-only hash chain, canonical-JSON entry hashing, genesis and linkage, transactional serialized appends, verification and tamper detection, the summary limitation, the evidence export endpoints, and the operating rhythm that closes the series
Revision history:

| Version | Date       | Status   | Notes               |
|---------|------------|----------|---------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication |

---

# Tutorial 18 — The Audit Chain and Evidence Exports

**Series context:** Tutorial 18 of 18 in the Greymatter Conductor Console tutorial series — the finale. Every tutorial before this one ended the same way: the action you took was recorded as an audit event in the tenant's chain. Approvals, overrides, recoveries, shutdowns, rehearsals, settings changes, handover transitions (Tutorial 17's `handover.started` / `handover.completed`) — all of them landed here. This tutorial opens that cross-cutting evidence layer up: how each entry is hashed, how the chain resists quiet rewriting, how you verify it, and how you export it as evidence. It ends with the operating rhythm that ties the whole series together.

## Learning objectives

By the end of this tutorial you will be able to:

- Explain the per-tenant append-only chain: genesis `prevHash` of 64 zeros, the global `seq`, and the `prev_hash` → `entry_hash` linkage (BR-AUD-001).
- Recite the entry-hash formula — exactly which eleven fields are canonicalized and hashed, and which field is not.
- Explain why hashing runs over canonical JSON (sorted keys) and why that recipe is shared with Sentence hashes.
- Describe the transactional append discipline of BR-AUD-002: the audit row is written in the same transaction as the mutation, and appends serialize per tenant — advisory lock on pooled Postgres, in-process mutex on PGlite.
- Use `GET /api/audit/verify`, interpret `brokenAtSeq`, and state the documented limitation: `summary` is not covered by the hash.
- Produce evidence exports — `GET /api/exports/audit` (JSON, `?download=true`) and `GET /api/exports/bundle.zip` (manifest with counts and `chainDigest`, JSON bundle, operational markdown pack) — and adopt the daily/weekly operating rhythm that closes the series.

## Prerequisites

- The tutorials before this one: you should have made some audited actions already (approvals, gate runs, recoveries, at least one `handover.started`).
- An `auditor`-role member for export exercises — exports are the auditor's tool; reads need `auditor` and above.
- The repository checked out, so you can read `src/services/audit.ts`, `src/core/audit-chain.ts`, `src/core/canonical.ts` and `src/services/exports.ts` alongside this tutorial.
- Tutorial 17 — the seventh handover criterion is `audit_chain_intact`, which is computed from the verification endpoint you will use throughout this tutorial.

## Core concepts

**Tamper-evident, not tamper-proof.** Governance only works if the record cannot be quietly rewritten. The console does not pretend to make the database unwritable — anyone with DB credentials can run an UPDATE. What it does is make every rewrite *visible*: audit events are append-only (nothing in the application ever updates or deletes one), and each entry embeds the hash of the previous one. Change any hashed field of any entry, delete a middle entry, or reorder entries, and the chain no longer verifies. That is the honest contract: you can tamper, but you cannot tamper and pretend you did not. Detection still requires someone to run verification — which is why this tutorial ends in a rhythm, not just an API.

**Canonical JSON.** The single hashing recipe lives in `src/core/canonical.ts`. `canonicalJson` serializes an object with its keys sorted, recursively, so the hash of a record depends only on its content — never on the order the fields happened to be written in. The same recipe produces Sentence version hashes (`content_hash = SHA-256(canonicalJson({statement, scope, permittedTools}))`, BR-SEN-001) and the audit entry hashes here. One recipe, tested in `tests/canonical.test.ts`, reused everywhere.

**The entry hash.** Every audit event stores an `entry_hash` computed over exactly these eleven fields:

```text
entry_hash = SHA-256(canonicalJson({
  seq, tenantId, eventType, actorType, actorId,
  resourceType, resourceId, action, payload, prevHash, createdAt
}))
```

`payload` is the typed detail of what happened (an approval's version and `approvedHash`, an override's rationale, a handover's unmet count); `prevHash` is the previous entry's `entry_hash`; `createdAt` binds the entry to the moment it was appended. Naming follows the usual convention: `prev_hash` / `entry_hash` in DB and JSON contexts, `prevHash` / `entryHash` in TypeScript.

**Genesis and linkage.** The first entry in a tenant's chain has no previous entry to embed, so its `prevHash` is 64 zeros (`0000…0000`), the agreed "genesis" marker. Every later entry embeds the hash of the one before it, so the chain is a linked list you can re-derive from row 1. One subtlety from the canon: `audit_events.seq` is a *global* bigserial — the same sequence is handed out across all tenants — but a *chain* is per-tenant, obtained by filtering `tenant_id`. Verification always scopes to one tenant and walks that tenant's entries in `seq` order.

**Transactional append (BR-AUD-002).** Two guarantees, one mechanism. First, an audit event is written in the *same database transaction* as the mutation it records: a committed mutation always carries its audit event, and a rolled-back mutation leaves no half-record behind. Second, appends serialize per tenant — because two concurrent writers in one tenant would both read the same "latest entry" and fork the chain. On pooled Postgres the serialization is a PostgreSQL advisory lock; on PGlite (the embedded driver for tests and offline use, single-process by design) it is an in-process mutex. The result: every entry's `prevHash` is provably the chain's true previous head at commit time, with no forks and no gaps *within a tenant*.

**Verification and tamper detection.** `GET /api/audit/verify` recomputes every entry's hash from the stored fields — `seq` through `createdAt` via `canonicalJson` — and checks linkage: each entry's `prevHash` must equal the previous entry's `entry_hash`, and the first entry must embed genesis. Intact chains come back `ok`. A broken chain comes back with `brokenAtSeq`: the sequence number of the first entry that fails. The integration suite (`tests/integration-audit-capacity.test.ts`) demonstrates the whole story in miniature: it appends real events, then edits a `payload` *directly in the database* — bypassing the service, exactly as an attacker or a careless DBA would — and the next verify reports `brokenAtSeq` at the edited row. Rewriting hashed fields, deleting a middle row, or reordering rows all fail the same way.

**The documented limitation.** `summary` is a human-readable line rendered in the UI — and it is *not* among the eleven hashed fields. A tamperer can edit a summary without breaking the chain.

> **Warning:** Treat `summary` as advisory text, never as evidence. The evidence is in `payload` and the identity fields, which are hashed; if a fact matters, it must be in a hashed field, not only in the summary.

This is written into the canon (§8, non-goals) rather than hidden: the console tells you exactly what the hash does and does not protect.

**Evidence exports.** Two endpoints turn the chain and its neighbors into portable evidence. `GET /api/exports/audit` returns the audit trail as JSON; adding `?download=true` delivers it as a file attachment. `GET /api/exports/bundle.zip` (built with jszip in `src/services/exports.ts`) returns a ZIP containing a manifest, a JSON bundle of the tenant's data, an operational markdown pack (runbooks and checklists in `- [ ] item` form, ready to print), and a README that carries the chain digest. The manifest records counts per table plus `chainDigest` — the SHA-256 over the chain's sequence of entry hashes (see `src/services/exports.ts` for the exact serialization). The digest is the chain compressed to one string: if the digest in last month's README equals the digest in this month's export, no entry changed in between; if it differs, *something* in the chain changed and verify will tell you where. Only `auditor` and above can call either endpoint — the person who watches can always collect evidence, and can never write it.

## Step-by-step walkthrough

**Step 1 — Watch an event land.** As an operator, create a Sentence, then run `GET /api/audit/events`. One illustrative row (DB/JSON naming; shape simplified for space):

```json
{
  "seq": 41,
  "event_type": "sentence.approved",
  "actor_type": "member",
  "actor_id": "m_reviewer",
  "resource_type": "sentence",
  "resource_id": "SEN-0007",
  "action": "approve",
  "payload": { "version": 3, "approvedHash": "6463622f7ef95618…" },
  "prev_hash": "c41d8f0a93bb2107…",
  "entry_hash": "9f2c11b47ad0e5f2…",
  "summary": "Approved v3 of SEN-0007",
  "created_at": "2026-12-28T09:14:03.214Z"
}
```

Hashes are truncated with ellipses here; stored values are 64 hex characters. Note what is hashed and what is not: `payload` is evidence; `summary` is display text.

**Step 2 — Verify a healthy chain.** Call `GET /api/audit/verify`. On an untampered tenant the response reports the chain intact — every entry recomputed, every link checked, genesis confirmed. If Tutorial 17's criterion 7 is green, you have already seen this pass.

**Step 3 — Watch tampering get caught.** Run the integration suite from the repository root:

```bash
npx vitest run tests/integration-audit-capacity.test.ts
```

The tamper case appends real events against a real migration-backed PGlite database, then issues a raw UPDATE against a `payload` — no service, no API, no audit event, exactly like a forger with DB credentials — and asserts that `GET /api/audit/verify` reports `brokenAtSeq` at the edited row. To forge silently instead, the attacker would have to rewrite the edited entry's hash *and every later entry's hash* to restore linkage — and if you have kept a previous export's `chainDigest`, even a perfect rewrite of the tail cannot match the digest you already hold.

**Step 4 — Export the audit trail as JSON.** As the auditor:

```bash
curl -s "$BASE/api/exports/audit?download=true" \
  -H "x-dev-member-id: $AUDITOR" -o audit-export.json
```

The file contains the tenant's audit events in chain order, ready for independent recomputation.

**Step 5 — Export the full evidence bundle.**

```bash
curl -s "$BASE/api/exports/bundle.zip" \
  -H "x-dev-member-id: $AUDITOR" -o bundle.zip
unzip -l bundle.zip
unzip -o bundle.zip -d bundle
cat bundle/README.md
```

The ZIP contains the manifest (counts per table and the `chainDigest`), the JSON bundle, the operational markdown pack, and the README carrying the digest. Record the `chainDigest` somewhere outside the database — a notebook, a commit message, a printed page. Next week's bundle should reproduce it unless the chain grew; a *changed* digest is normal after new events (the chain is append-only), but a changed digest with *no new events* is an alarm.

**Step 6 — The operating rhythm.** Everything the series built now runs as a loop. Daily sweep:

| Cadence | Sweep | Where | What good looks like |
|---|---|---|---|
| **Daily** | Overview | `GET /api/overview` | The whole company on one screen; nothing surprising. |
| **Daily** | Queue | `GET /api/dead-letters`, breakers/shutters, `POST /api/queue/tick` | No open dead letters (this also keeps handover criterion 5 green); breakers `closed`; shutters released. |
| **Daily** | Sentences | `GET /api/sentences` | Approvals within budget; expiries renewed before they lapse. |
| **Daily** | Memory | `GET /api/documents`, `GET /api/answers` | Pending documents reviewed; answers `supported` with citations. |
| **Daily** | Audit | `GET /api/audit/verify` | Intact — every single day, no exceptions. |
| **Weekly** | Gate | `POST /api/gates/[id]/run` | The release gate passes with live evidence (Tutorial 07). |
| **Weekly** | Rehearsal | Runbook transition (Tutorial 16) | A rehearsal on a published runbook, 10 units — keeps handover criteria 2 and 3 alive. |
| **Weekly** | Export | `GET /api/exports/bundle.zip` | Bundle saved outside the machine; `chainDigest` recorded next to last week's. |

The loop closes the series: Own the Sentence, Conduct the Vibe, Remember the Queue, Cage the Memory, Release the Boy and Teach One Person all write into this chain; the daily verify proves each day's record; the weekly export takes the proof somewhere the database cannot reach. Run the rhythm and handover readiness stops being a scramble — the criteria stay satisfied as a side effect of operating honestly.

## A complete runnable example

Boot offline (`GM_DB_DRIVER=pglite npm run dev` from the repository root), then run this script. It generates one audited action, verifies the chain, and produces both exports. Member ids are your dev-identity members (`src/lib/auth.ts`); response shapes are simplified.

```bash
#!/usr/bin/env bash
set -euo pipefail

BASE=http://localhost:3000
OWNER=replace-with-your-dev-member-id
AUDITOR=replace-with-your-auditor-member-id

# 1. One audited action: draft a Sentence (write endpoints accept Idempotency-Key).
curl -s -X POST "$BASE/api/sentences" \
  -H "x-dev-member-id: $OWNER" -H "Content-Type: application/json" \
  -H "Idempotency-Key: demo-sentence-1" \
  -d '{"statement": "Never pay an invoice without a typed confirmation.", "scope": "spend"}'

# 2. Verify the chain after the write.
curl -s "$BASE/api/audit/verify" -H "x-dev-member-id: $AUDITOR"

# 3. Export the audit trail (JSON file) and the full bundle.
curl -s "$BASE/api/exports/audit?download=true" -H "x-dev-member-id: $AUDITOR" -o audit-export.json
curl -s "$BASE/api/exports/bundle.zip"      -H "x-dev-member-id: $AUDITOR" -o bundle.zip
unzip -o bundle.zip -d bundle && grep -i digest bundle/README.md

# 4. Re-verify and re-export: the digest only moves because the chain grew.
curl -s "$BASE/api/audit/verify" -H "x-dev-member-id: $AUDITOR"
curl -s "$BASE/api/exports/bundle.zip" -H "x-dev-member-id: $AUDITOR" -o bundle-week2.zip
unzip -p bundle-week2.zip README.md | grep -i digest
```

Expected behavior: step 2 reports the chain intact; step 3 writes `audit-export.json` and `bundle.zip` next to the script, and the README prints a 64-character digest; step 4 verifies intact again and produces a second bundle whose digest differs from the first only because step 1 appended an event.

## Common pitfalls

- **Calling the chain tamper-proof.** It is tamper-evident. Anyone with DB write access can rewrite the tail of a chain; detection comes from verification and from digests you stored *outside* the database. If you never run `verify` and never keep an old `chainDigest`, the chain protects nothing.
- **Trusting the summary.** `summary` is not hashed — the canon lists this as a documented limitation (§8). An edited summary leaves the chain intact by design. Evidence lives in `payload` and the identity fields; keep the facts there.
- **Forgetting the chain is per-tenant.** `seq` is a global bigserial, so another tenant's events appear as gaps in your `seq` range. That is not corruption; verification scopes by `tenant_id` and walks only your tenant's entries.
- **Writing audit events outside the mutation transaction.** BR-AUD-002's guarantee — committed mutation implies audit event, rolled-back mutation implies nothing — only holds if the append shares the transaction. A fire-and-forget append after commit can lose events; an append before commit can record mutations that never happened.
- **Forking under concurrency.** The per-tenant serialization (advisory lock on pooled Postgres, in-process mutex on PGlite) exists because two writers reading the same head would embed the same `prevHash`. Do not parallel-bypass the service's append path, and do not expect the PGlite mutex to be a scaling story — the canon gives PGlite no horizontal worker scaling guarantee.
- **"Just fixing" a row in the database.** A well-meant `UPDATE` to correct a typo in an old event is tampering, exactly as in Step 3. Append a corrective event instead — the chain records what happened, including mistakes.

## Exercises

1. **Recompute an entry hash by hand.** Pull one event from `GET /api/audit/events`, rebuild the eleven-field object in canonical form (keys sorted: `action`, `actorId`, `actorType`, `createdAt`, `eventType`, `payload`, `prevHash`, `resourceId`, `resourceType`, `seq`, `tenantId`), and hash it with `node -e "console.log(require('crypto').createHash('sha256').update(JSON.stringify(obj)).digest('hex'))"` using a sorted-key serializer. Your hex string must equal the stored `entry_hash` exactly — this is the strongest possible check that you understand the formula. (`tests/canonical.test.ts` shows the recipe.)
2. **Prove the limitation to yourself.** After running the tamper test, write a variant that edits only the `summary` of an event — leaving all eleven hashed fields untouched — and confirm that `GET /api/audit/verify` still reports the chain intact. You have now personally demonstrated the documented limitation; treat summaries accordingly.
3. **Digest discipline.** Export a bundle and record its `chainDigest`. Make one audited change (draft a Sentence), export again, and confirm the digest changed. Then export twice more with *no* activity in between and confirm the digest is identical both times. You have just practiced the weekly export habit that makes silent rewriting detectable.

## Summary

The evidence layer is the console's cross-cutting practice: every mutation of every module appends an audit event in the same transaction, serialized per tenant so the chain never forks, and each event binds itself to the past with `entry_hash = SHA-256(canonicalJson({seq, tenantId, eventType, actorType, actorId, resourceType, resourceId, action, payload, prevHash, createdAt}))` — genesis marked by a 64-zero `prevHash`, linkage checked entry by entry. `GET /api/audit/verify` recomputes everything and reports `brokenAtSeq` at the first forgery, as the integration suite demonstrates by editing a payload directly in the database; `summary` alone is unprotected, a limitation the canon states rather than hides. `GET /api/exports/audit` and `GET /api/exports/bundle.zip` carry the record out of the database — JSON trail, manifest with counts, `chainDigest` over the entry-hash sequence, operational markdown — so an auditor (or a successor) can hold proof the database cannot take back. The rhythm makes it real: verify daily, export weekly, rehearse weekly, and the seven handover criteria stay green as a side effect of operating honestly.

## Completion checklist

- [ ] I can recite the eleven hashed fields and name the one field that is not hashed.
- [ ] I can explain genesis, the per-tenant chain over a global `seq`, and the advisory-lock/mutex serialization.
- [ ] I have run `GET /api/audit/verify` on a healthy chain and seen `brokenAtSeq` in the tamper test.
- [ ] I have produced both exports and know what `chainDigest` does and does not prove.
- [ ] I can run the daily sweep and the weekly gate/rehearsal/export rhythm from memory.

## Where to go next

The series is complete: eighteen tutorials, six practices, one evidence layer underneath. Two publications take you further.

- **The book** — `publications/book/parts/`: each part expands one practice beyond the tutorial's depth — the design reasoning and trade-offs the tutorials could only state in passing. Start with `part1.md` if you want the foundations retold as one continuous argument.
- **The workbook** — `publications/workbook/Greymatter-Workbook.md`: practice drills, fill-in scenarios and templates for each tutorial, including the daily sweep and weekly rhythm from Step 6. If the tutorials taught you to read the console, the workbook drills you until you can run it.

Operate the rhythm, keep the chain intact, and the console's promise holds: a one-person company whose every decision is approved, budgeted, rehearsed — and provable.
