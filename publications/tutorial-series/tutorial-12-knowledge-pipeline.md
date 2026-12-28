---
Title: "Tutorial 12 — The Knowledge Pipeline: Documents, Versions and Approved Evidence"
Version: 1.0
Publication date: 2026-12-28
Status: Reviewed
Intended audience: Developers and operators who build and govern the Greymatter Conductor Console knowledge base
Scope: BR-MEM-001 and BR-MEM-002 — document registration, immutable versions, paragraph-based chunking and citation ids, the approval gate over citable evidence, and archiving
Revision history:

| Version | Date       | Status   | Notes               |
|---------|------------|----------|---------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication |

---

# Tutorial 12 — The Knowledge Pipeline: Documents, Versions and Approved Evidence

**Series context:** Tutorial 12 of 18 in the Greymatter Conductor Console tutorial series — the first of the Cage the Memory tutorials. Tutorial 13 continues the module with the evidence-backed answer path; every document you register and approve here becomes the evidence that tutorial scores and cites.

## Learning objectives

By the end of this tutorial you will be able to:

- Explain the three-table model behind the knowledge base — `documents`, `document_versions`, `document_chunks` — and why versions are immutable rows that are never edited in place.
- Register a document, add a version through the transition API, and predict the sequential `DOC-XXXX` reference the console assigns per tenant.
- Describe the paragraph-based chunking algorithm (~800-character target, no mid-sentence cuts) and the `DOC-0001#v1#c3` citation id format, including per-tenant uniqueness.
- Walk the `document_status` lifecycle (`registered` → `under_review` → `approved` / `rejected` → `archived`) and state which roles may approve, reject, and archive.
- Reason about the evidence gate: only the latest approved version of an approved document is citable, adding a version darkens the document until re-approval, and archiving removes evidence immediately (BR-MEM-002).

## Prerequisites

- Working Greymatter Conductor Console with `GM_DB_DRIVER=pglite` for local experiments, or a deployed instance.
- A member identity the console recognizes: in development, pass the `x-dev-member-id` header (see `src/lib/auth.ts`).
- Two member identities for the role exercises: one `operator` (to register documents) and one `reviewer` or `owner` (to approve them). An operator cannot approve.
- `curl` and `jq` available on your command line.
- Basic comfort with HTTP APIs and JSON. No database access is required, though reading `src/db/schema.ts` alongside this tutorial is instructive.

## Core concepts

The Cage the Memory module exists because a governance console is only as trustworthy as the knowledge it is allowed to cite. In Greymatter Conductor Console, knowledge is not a wiki page anyone can edit: it is a versioned, hashed, chunked, approval-gated evidence store. The service logic lives in `src/services/memory.ts` and the pure engine in `src/core/memory-engine.ts`; the console's Memory pages (`src/app/(console)/memory/page.tsx` and `src/app/(console)/memory/[id]/page.tsx`) are thin views over the same service calls you will make with `curl` in this tutorial.

**Documents, versions, chunks.** Three tables carry the model. A `documents` row is the identity: it holds the human-readable reference (`DOC-0001`, `DOC-0002`, assigned sequentially per tenant by `nextSeqReference`) and the current `document_status`. A `document_versions` row is one immutable snapshot of content: when content changes, a new version row is inserted and the old one is never edited — the same immutability rule the Sentences module applies to sentence versions (BR-SEN-002). Each version stores a content hash: a hex SHA-256 over the canonical JSON of its content, following the hashing conventions implemented in `src/core/canonical.ts`, so any later tampering with stored content is detectable. Finally, `document_chunks` rows hold the reviewable pieces of one version, each with its own content hash and its citation id.

**Chunking is paragraph-based and deliberate.** When content is added (`addDocumentVersion` in `src/services/memory.ts`), the pure engine `chunkContent` in `src/core/memory-engine.ts` splits it on blank lines and packs paragraphs into chunks of roughly 800 characters (`TARGET_CHUNK_CHARS = 800`). It never cuts mid-sentence: paragraphs are accumulated while they fit, and an oversized paragraph becomes its own chunk. The algorithm is deterministic — the same content always produces the same chunks — which means citation ids and chunk hashes are reproducible, a property the audit chain relies on. The schema also carries a `document_source` enum so a document can record where its content came from; the enum's values live in `src/db/schema.ts`.

**Citation ids.** Every chunk is stamped `${documentReference}#v${version}#c${index + 1}` — chunk 3 of version 1 of DOC-0001 is citable as `DOC-0001#v1#c3`, unique per tenant. This id is the address of evidence: Tutorial 13's answer engine cites chunks by id, and an auditor can retrieve the exact text behind any citation without guessing which version was in force. Note the one-based chunk index and four-digit zero padding in the document reference; never invent a reference format the console cannot produce.

**The status lifecycle.** The `document_status` enum has five values, and every transition is an explicit, audited action:

| **Status** | Meaning | Set by |
|---|---|---|
| registered | The document shell exists; no version content yet | `POST /api/documents` |
| under_review | A version was added and is awaiting review | `add_version` transition |
| approved | The current version passed review; its chunks are citable evidence | `approve` (reviewer/owner) |
| rejected | The current version failed review; not citable | `reject` (reviewer/owner) |
| archived | Removed from the evidence path entirely | `archive` (operator+) |

Approving and rejecting require the `reviewer` or `owner` role (`requireApprovalRole`), mirroring sentence approvals: an operator who tries gets HTTP 403. Regular writes need `operator`; reads need `auditor` or higher. Adding a version to an already approved document returns the document to `under_review` — approval binds to a version, so new content must earn approval again.

**The evidence gate (BR-MEM-002).** Only chunks of approved documents — specifically the latest approved version — are citable evidence. Two consequences matter in daily operation. First, editing an approved document unpublishes it: the moment v2 is added, the document is `under_review` and none of its chunks (old or new) answer questions until a reviewer approves v2. Approval then binds v2's chunks; citations move to `DOC-0001#v2#cN`. Second, archiving is immediate: `archiveDocument` removes the document's chunks from citable evidence at once, with no grace period. A question that was answered yesterday from an archived document is refused today, by design.

**The cost of review.** Adding a version charges 4 review units for `document_review` (BR-CAP-002, charge-before-accept). If the day's budget is exhausted, the write is rejected with a `CapacityExceededError` (HTTP 429) — Tutorial 14 covers that budget in depth. Every mutation here is also appended to the tenant's audit chain in the same transaction (BR-AUD-002), so the lifecycle you are about to drive is fully reconstructable from `GET /api/audit/events`.

![Figure 1](#figure-1)

```mermaid
flowchart LR
    R[registered] -->|add_version| U[under_review]
    U -->|approve · reviewer/owner| A[approved]
    U -->|reject · reviewer/owner| J[rejected]
    A -->|add_version| U
    A -->|archive| X[archived]
```

Figure 1: Document status transitions; node labels are `document_status` enum values. The `approved → under_review` edge is the evidence reset: new content always re-enters review.

What to notice: there is no edge from `rejected` back to `approved` and no edit-in-place path at all. The only way forward from a rejected version is to add a new version and have it approved — history is preserved, never overwritten.

## Step-by-step walkthrough

**Step 1 — Register the document.** `POST /api/documents` creates the document shell. The body is validated by Zod in `src/app/api/documents/route.ts`; the examples below show the essential fields, simplified for space — see the route file for the full schema. The route accepts an `Idempotency-Key` header (BR-IDM-003): a replayed request with the same key and payload returns the original response instead of creating a duplicate. The response carries the next sequential reference for your tenant, e.g. `DOC-0001`, and `status: "registered"`.

**Step 2 — Add version 1.** `POST /api/documents/[id]/transition` with an `add_version` action inserts the immutable version row. The service hashes the content, runs `chunkContent` over it (paragraph packing to ~800 characters, no mid-sentence cuts), and stamps each chunk `DOC-0001#v1#c1`, `DOC-0001#v1#c2`, … uniquely per tenant. The document moves to `under_review`, and 4 review units are charged for `document_review` before the write is accepted (BR-CAP-002).

**Step 3 — Approve with the right role.** A member with the `reviewer` or `owner` role calls the transition endpoint with `approve`. The document becomes `approved`, and its current version's chunks become citable evidence. Verify the role gate by repeating the call as the operator — the console answers 403, because `requireApprovalRole` accepts only `reviewer` and `owner`. The symmetric `reject` action produces the `rejected` status; a rejected document is not approved, so its chunks stay out of evidence until a new version is added and approved.

**Step 4 — Confirm the chunks are citable.** Ask a question through `POST /api/answers` (any role from `auditor` up): "What is the refund window for annual plans?" With the refund policy from the runnable example approved, the answer comes back `supported` with citations like `DOC-0001#v1#c1`. The scoring rules that produced that citation are Tutorial 13's subject; here you only need the causal chain: registered → versioned → approved → citable.

**Step 5 — Add version 2 and watch evidence reset.** Add revised content. The document returns to `under_review` immediately — including the previously approved v1 chunks, which stop being citable because the document as a whole is no longer approved. Re-ask the question from step 4: it is now refused (`refused_unsupported`, HTTP 422). Approve v2 and the citations move to `DOC-0001#v2#cN`; the "latest approved version" rule means v1's chunks are no longer cited, though the answers table still preserves historical citations to v1 as records of what was said at the time.

**Step 6 — Archive and confirm the off-switch.** Call the transition endpoint with `archive`. BR-MEM-002 gives archiving no grace period: the document's chunks leave the citable evidence set at once, and the same question is refused again. Check `GET /api/documents` for the `archived` status and `GET /api/audit/events` for the transition events — the entire lifecycle you just drove is on the tenant's hash chain.

## A complete runnable example

This bash script drives the full lifecycle against a local console. Replace the member ids with ones that exist in your tenant. `jq` extracts the document id from the create response; field names follow `src/app/api/documents/route.ts`.

```bash
#!/usr/bin/env bash
set -euo pipefail

BASE=http://localhost:3000
OPERATOR="<operator-member-id>"   # operator role
REVIEWER="<reviewer-member-id>"   # reviewer or owner role

# 1. Register the document shell (Idempotency-Key guards against duplicates).
DOC=$(curl -s -X POST "$BASE/api/documents" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $OPERATOR" \
  -H "Idempotency-Key: refund-policy-v1" \
  -d '{"title": "Refund policy"}')
echo "registered: $DOC"
DOC_ID=$(echo "$DOC" | jq -r '.id')

# 2. Add version 1 — charges 4 review units (document_review).
curl -s -X POST "$BASE/api/documents/$DOC_ID/transition" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $OPERATOR" \
  -d '{"action": "add_version", "content": "Annual plans can be refunded within 14 days of purchase, provided usage stays under 10 seats.\n\nMonthly plans are not refundable once the billing period has started.\n\nRefunds are issued to the original payment method within 5 business days of approval."}'
# → status "under_review"; chunks DOC-0001#v1#c1… stamped   (abbreviated)

# 3. An operator CANNOT approve — expect HTTP 403.
curl -s -o /dev/null -w "operator approve → %{http_code}\n" -X POST \
  "$BASE/api/documents/$DOC_ID/transition" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $OPERATOR" \
  -d '{"action": "approve"}'

# 4. Approve as reviewer — chunks become citable evidence.
curl -s -X POST "$BASE/api/documents/$DOC_ID/transition" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $REVIEWER" \
  -d '{"action": "approve"}'

# 5. Ask a question — supported, citing DOC-0001#v1#c1 (see Tutorial 13).
curl -s -X POST "$BASE/api/answers" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $OPERATOR" \
  -d '{"question": "What is the refund window for annual plans?"}'
# → {"status": "supported", "citations": ["DOC-0001#v1#c1"], …}

# 6. Add version 2 — the document returns to under_review; evidence goes dark.
curl -s -X POST "$BASE/api/documents/$DOC_ID/transition" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $OPERATOR" \
  -d '{"action": "add_version", "content": "Annual plans can be refunded within 14 days of purchase, provided usage stays under 10 seats. Refunds are issued within 5 business days of approval."}'

# 7. Re-ask before approving v2 — refused (422), nothing citable.
curl -s -o /dev/null -w "during review → %{http_code}\n" -X POST \
  "$BASE/api/answers" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $OPERATOR" \
  -d '{"question": "What is the refund window for annual plans?"}'

# 8. Approve v2 — citations move to DOC-0001#v2#cN. Then archive:
curl -s -X POST "$BASE/api/documents/$DOC_ID/transition" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $REVIEWER" \
  -d '{"action": "approve"}'
curl -s -X POST "$BASE/api/documents/$DOC_ID/transition" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $OPERATOR" \
  -d '{"action": "archive"}'

# 9. Re-ask after archiving — refused immediately (BR-MEM-002).
curl -s -o /dev/null -w "after archive → %{http_code}\n" -X POST \
  "$BASE/api/answers" \
  -H "content-type: application/json" \
  -H "x-dev-member-id: $OPERATOR" \
  -d '{"question": "What is the refund window for annual plans?"}'
```

Expected behavior: step 3 prints `operator approve → 403`; step 5 returns a supported answer citing `DOC-0001#v1#c1`; steps 7 and 9 print `422` because an under-review document and an archived document both contribute zero citable chunks.

## Common pitfalls

- **Editing an approved document and expecting old evidence to survive.** Adding a version flips the document to `under_review`; every chunk of that document — including the previously approved version's — stops being citable until the new version is approved. Plan edits for moments when a brief evidence gap is acceptable.
- **Trying to approve as operator.** Approvals require `reviewer` or `owner` (`requireApprovalRole`); the console answers 403. This is the same gate as sentence approvals and it is not configurable per request.
- **Assuming chunking cuts sentences.** `chunkContent` packs whole paragraphs and never cuts mid-sentence; an oversized paragraph becomes one large chunk. If you want smaller citations, restructure the source content into more, shorter paragraphs — do not look for a "chunk size" setting.
- **Forgetting the 4-unit charge.** Every `add_version` charges 4 review units for `document_review` (BR-CAP-002). Near the daily budget the write fails with 429 even though the content itself is fine; retry after the budget resets or after the budget is raised (Tutorial 14).
- **Treating archive as a soft hide.** `archiveDocument` removes evidence immediately (BR-MEM-002). Automations that answer questions can visibly change behavior the moment an archivist clicks archive — that is the intended fail-closed behavior, not a bug.
- **Hardcoding citation ids across tenants.** Citation ids are unique per tenant; `DOC-0001#v1#c1` in tenant A and tenant B are different chunks. Carry the tenant alongside any stored citation.
- **Replaying document creation without the idempotency key.** Without `Idempotency-Key`, two identical `POST /api/documents` calls create two documents (`DOC-0001`, `DOC-0002`). With it, the second call replays the first response (BR-IDM-003).

## Exercises

1. **Chunk boundary probing.** Register a document whose content contains three paragraphs — one ~500 characters, one ~400, one ~1,200. Add the version and inspect the stored chunks (the Memory page or the API). Verify the first two paragraphs pack into one chunk only if their combined size fits the ~800-character target, and that the oversized paragraph becomes its own chunk with no sentence cut. Record the citation ids you observed.
2. **Role gate drill.** With your operator identity, attempt `approve` and `reject` on an `under_review` document and confirm both return 403. Then repeat with the reviewer identity and confirm both transitions work. Finish by listing `GET /api/audit/events` and finding the events for all four attempts — the denied ones are recorded too.
3. **Evidence lifecycle drill.** Drive the exact sequence from the runnable example (approve v1 → supported answer → add v2 → refused → approve v2 → supported with v2 citations → archive → refused). Write down, for each point in the sequence, which version's chunks were citable and why, in one sentence each.

## Summary

The knowledge pipeline turns raw content into governed evidence in four audited moves: register a document to get its sequential `DOC-XXXX` reference, add an immutable hashed version (4 review units per `document_review`) whose paragraphs are packed into ~800-character chunks stamped `DOC-XXXX#vN#cM` unique per tenant, pass the `reviewer`-or-`owner` approval gate that makes the latest approved version's chunks citable, and — when knowledge must disappear — archive, which removes evidence immediately. Versions are never edited; new content always re-enters `under_review` and darkens the document until it is approved again. Every transition lands on the tenant's audit chain in the same transaction, so the full history of what was knowable, and when, is reconstructable from the chain alone.

## Completion checklist

- [ ] I can name the three tables (`documents`, `document_versions`, `document_chunks`) and state why versions are immutable.
- [ ] I can explain the chunking rules: blank-line split, ~800-character target, no mid-sentence cuts, oversized paragraph as its own chunk.
- [ ] I have driven a document through `registered` → `under_review` → `approved` and seen a supported answer cite `DOC-XXXX#vN#cM`.
- [ ] I have observed the evidence reset (add v2 → refused) and the archive off-switch (archive → refused immediately).
- [ ] I can state who may approve (reviewer/owner only) and what the 4-unit `document_review` charge buys.
- [ ] I completed at least two of the three exercises.

**Next tutorial:** Tutorial 13 · Evidence-backed answers — `tutorial-13-evidence-backed-answers.md`, where the approved chunks you created here are scored with 70% question coverage plus 30% specificity to decide between a supported answer and a refusal.
