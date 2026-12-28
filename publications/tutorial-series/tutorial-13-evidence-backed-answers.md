---
Title: "Tutorial 13 — Evidence-Backed Answers: Lexical Scoring and Refusal"
Version: 1.0
Publication date: 2026-12-28
Status: Reviewed
Intended audience: Operators and developers configuring or extending the Greymatter Conductor Console's governed-memory answer path
Scope: BR-MEM-003 and BR-MEM-004 — the lexical scoring model, the 0.34/0.5 support thresholds, citation enforcement, the fixed refusal text, and the POST /api/answers contract (200 vs 422)
Revision history:

| Version | Date       | Status   | Notes               |
|---------|------------|----------|---------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication |

---

# Tutorial 13 — Evidence-Backed Answers: Lexical Scoring and Refusal

**Series context:** Tutorial 13 of 18 in the Greymatter Conductor Console tutorial series — the second of three tutorials on the Cage the Memory module (see Tutorial 12 for document versioning and approval).

## Learning objectives

By the end of this tutorial you will be able to:

- Explain how the answer engine scores an approved chunk against a question using 70% question coverage plus 30% specificity, and why the scoring is deliberately lexical rather than embedding-based.
- Apply the two support thresholds (best chunk score ≥ 0.34 and coverage ≥ 0.5) to predict whether a question will be answered or refused.
- Trace how citation ids of the form `DOC-0001#v1#c3` are stamped, and how the engine enforces that only chunks of approved documents are citable.
- Recite the fixed refusal text and explain why refusing beats improvising (BR-MEM-004).
- Call `POST /api/answers` correctly and interpret the 200 (supported) and 422 (refused_unsupported) responses.

## Prerequisites

- Tutorial 12 (approved documents, versions and chunks) — you need an approved document in your tenant before any question can be answered.
- Working Greymatter Conductor Console with `GM_DB_DRIVER=pglite` for local experiments, or a deployed instance.
- A member identity the console recognizes: in development, pass the `x-dev-member-id` header (see `src/lib/auth.ts`).
- Basic comfort with HTTP APIs and JSON.

## Core concepts

The Conductor Console answers questions **only** from approved knowledge. The canon states this twice: BR-MEM-002 makes the chunks of approved documents the only citable evidence, and BR-MEM-003/004 define how evidence is scored and what happens when it is insufficient. This tutorial walks that scoring path end to end.

**Chunking and citation ids.** When content is added to a document (`addDocumentVersion` in `src/services/memory.ts`), the pure engine `src/core/memory-engine.ts` splits it on blank lines and packs paragraphs into chunks of roughly 800 characters (`TARGET_CHUNK_CHARS = 800`). It never cuts mid-sentence: an oversized paragraph becomes its own chunk. Every chunk is stamped with a citation id — `${documentReference}#v${version}#c${index + 1}` — so chunk 3 of version 1 of DOC-0001 is citable as `DOC-0001#v1#c3`, and each chunk gets its own SHA-256 content hash over canonical JSON.

**Why lexical, not embeddings?** Planned capabilities that the canon lists as non-goals must not be claimed, and vector search is one of them: the canon's §8 explicitly says "No embeddings/vector search (lexical matching only, by design)". The reason is transparency. A cosine similarity number from an embedding model cannot be explained to a reviewer; a token-overlap score can. Every accept/reject decision in this engine is explainable by looking at the words involved — `scoreChunks` even returns `matchedTokens`, the exact question tokens that hit the chunk, so an auditor can re-derive the score by hand.

**The scoring model.** `scoreChunks(question, chunks)` in `src/core/memory-engine.ts` tokenizes both sides: lowercase, strip punctuation except apostrophes and hyphens, drop single-character tokens, and drop a built-in stopword list that includes question words ("what", "why", "how", "does", …). Questions must therefore score on their content words. For each chunk it computes two fractions:

- **Coverage** — the fraction of the question's distinct tokens that appear in the chunk.
- **Specificity** — the fraction of the chunk's tokens that the question hits (a long chunk that merely contains one question word scores low here, which penalizes vague dumps).

The blended score is `Math.round((0.7 * coverage + 0.3 * specificity) * 1000) / 1000` — 70% coverage, 30% specificity, rounded to three decimals.

**The two thresholds.** Two constants govern the decision:

- `SUPPORT_THRESHOLD = 0.34` — the minimum blended score for a chunk to count as evidence at all.
- `COVERAGE_THRESHOLD = 0.5` — the best chunk must additionally cover at least half of the question's distinct tokens.

`decideSupport` returns `supported: true` if and only if the best chunk's score is ≥ 0.34 **and** its coverage is ≥ 0.5. Failing either condition means refusal. When supported, the engine collects every chunk scoring ≥ 0.34, sorts by score descending, and keeps at most **5** as citations.

**Refusal over improvisation (BR-MEM-004).** When the evidence is insufficient, `composeAnswer` returns a `refused_unsupported` decision with a fixed text and zero citations:

> "I cannot answer this from approved knowledge. No approved document provides sufficient evidence for this question, and I will not improvise. Add or approve a document covering it, then ask again."

The console never generates invented content — there is no language model on this path at all. The refusal text is a constant in `src/core/memory-engine.ts`, which makes it testable and identical across every tenant.

## Step-by-step walkthrough

**Step 1 — Get an approved document.** The answer engine (`answerQuestion` in `src/services/memory.ts`) first selects documents where `status = "approved"`, then loads the **latest version of each approved document** and its chunks. A document in `registered`, `under_review` or `rejected` status contributes nothing; an **archived** document is removed from citable evidence immediately (BR-MEM-002). Register the document (`POST /api/documents`), add content as a new version (which also charges 4 review units for `document_review` per BR-CAP-002), and approve it with an account holding the `reviewer` or `owner` role.

**Step 2 — Ask a question through the API.** The endpoint is `POST /api/answers` (`src/app/api/answers/route.ts`). Both `GET` and `POST` on this route run under `withApi("auditor", …)`, so any member with the `auditor` role or higher may ask. The body is validated by Zod: `{ "question": string }` with 1–1000 characters.

```bash
curl -s -X POST http://localhost:3000/api/answers \
  -H "content-type: application/json" \
  -H "x-dev-member-id: <your-member-id>" \
  -d '{"question": "What is the refund window for annual plans?"}'
```

**Step 3 — Read the verdict from the status code.** The route returns `jsonOk(decision, { status: decision.status === "supported" ? 200 : 422 })`. HTTP **200** means supported: `status: "supported"`, an `answerText` that concatenates the cited chunk contents followed by a `Sources:` line, and a `citations` array of citation ids. HTTP **422** means refused: `status: "refused_unsupported"`, the fixed refusal text, and `citations: []`. The refusal is a successful, well-formed response — the system did exactly what it promises — so 422 signals "unsupported", not "error".

A supported response looks like this (hash-free fields shown; chunk content abbreviated):

```json
{
  "status": "supported",
  "answerText": "Annual plans can be refunded within 14 days of purchase, provided usage stays under 10 seats.\n\nSources: DOC-0001#v1#c2",
  "citations": ["DOC-0001#v1#c2"]
}
```

**Step 4 — Every answer is recorded.** `answerQuestion` inserts an `answers` row (`producedBy: "engine"`) and appends an audit event `memory.answer_recorded` with `actorType: "system"` and `actorId: "greymatter"`, in the same transaction (BR-AUD-002). The event's `action` is `answer` for supported and `refuse` for refused, and the payload carries the citations and status. Rejections and answers are therefore part of the tenant's hash chain (see Tutorial 18).

**Step 5 — Predict the outcome by hand.** Take the question "refund window annual plans" (after stopword removal the tokens are roughly `refund`, `window`, `annual`, `plans`). If chunk c2 contains all four tokens among 20 tokens total: coverage = 4/4 = 1.0, specificity = 4/20 = 0.2, score = 0.7×1.0 + 0.3×0.2 = **0.76** ≥ 0.34 and coverage ≥ 0.5 → supported. If instead the knowledge base only mentions "refunds" in a 400-token policy chapter: coverage = 1/4 = 0.25 < 0.5 → refused, even though the word appears. Writing precise, question-shaped chunks is how you make the knowledge base answer well.

## A complete runnable example

This script exercises the pure engine directly — no database required — so you can verify thresholds with your own texts. Save it as `scripts/demo-answer-scoring.ts` and run it with your usual TypeScript runner (`npx tsx scripts/demo-answer-scoring.ts`), importing from the repository root.

```typescript
import {
  chunkContent,
  tokenize,
  scoreChunks,
  decideSupport,
  composeAnswer,
  SUPPORT_THRESHOLD,
  COVERAGE_THRESHOLD,
} from "../src/core/memory-engine";

const policy = `Annual plans can be refunded within 14 days of purchase, provided usage stays under 10 seats.
Monthly plans are not refundable once the billing period has started.`;

// 1. Chunking: paragraphs pack into ~800-char chunks, no mid-sentence cuts.
const chunks = chunkContent(policy).map((content, i) => ({
  citationId: `DOC-0002#v1#c${i + 1}`,
  content,
}));
console.log("chunks:", chunks.length, "sizes:", chunks.map((c) => c.content.length));

// 2. Tokenization: lowercase, stopwords and 1-char tokens dropped.
console.log("question tokens:", tokenize("What is the refund window for annual plans?"));

// 3. Scoring: 0.7 * coverage + 0.3 * specificity, rounded to 3 decimals.
const scored = scoreChunks("What is the refund window for annual plans?", chunks);
for (const s of scored) {
  console.log(s.citationId, "score", s.score, "matched", s.matchedTokens);
}

// 4. Decision: supported ⇔ best score >= 0.34 AND coverage >= 0.5.
const match = decideSupport("What is the refund window for annual plans?", chunks);
console.log("thresholds:", SUPPORT_THRESHOLD, COVERAGE_THRESHOLD, "supported:", match.supported);

// 5. Composition: supported answers cite up to 5 chunks; otherwise fixed refusal.
const decision = composeAnswer("What is the refund window for annual plans?", match);
console.log(decision.status, JSON.stringify(decision.citations));

// 6. An unrelated question is refused, never improvised.
const refused = composeAnswer("Who won the 1998 world cup?", decideSupport("Who won the 1998 world cup?", chunks));
console.log(refused.status, refused.answerText.slice(0, 60) + "…");
```

Expected behavior: the first question is `supported` with citation `DOC-0002#v1#c1`; the second is `refused_unsupported` with the fixed refusal text.

## Common pitfalls

- **Expecting semantic matching.** The engine matches tokens, not meanings. "Can I get my money back?" will not strongly match a chunk about "refunds" because the word *refund* never appears in the question. Write knowledge-base content using the same vocabulary your questions use.
- **Feeding long, rambling chunks.** Specificity punishes chunks that contain many tokens the question does not use. A 800-character wall of policy text dilutes specificity to near zero. Keep chunks focused on one topic.
- **Forgetting that only approved documents count.** Adding a version puts the document into `under_review`; until a `reviewer`/`owner` approves it, its chunks are invisible to the answer path. Approval binds the *current* version's chunks — adding v2 resets citability to v2 only.
- **Treating 422 as a failure.** A refused answer is correct behavior (BR-MEM-004). Automations should branch on `status`, not on HTTP status alone, and log the fixed refusal text as a normal outcome.
- **Questions over 1000 characters.** The Zod schema rejects them with a 400 validation error before the engine runs.
- **Assuming archiving hides content gradually.** `archiveDocument` removes the document's chunks from citable evidence immediately — answers that were supported yesterday can be refused today, by design.

## Exercises

1. **Threshold probing.** Using the runnable example, construct a chunk and a question where the best score is exactly between 0.30 and 0.40 and coverage is above 0.5. Confirm the answer is refused (score < 0.34), then add one missing question token to the chunk and confirm it flips to supported. Record the before/after scores.
2. **Coverage vs specificity.** Write two questions against the same chunk: one using 3 content words all present in the chunk, one using 8 content words of which only 3 are present. Compute both scores by hand (0.7·coverage + 0.3·specificity), then verify with `scoreChunks`. Which threshold does the second question fail?
3. **End-to-end refusal audit.** Through the API, ask three questions your approved documents cannot answer. Fetch `GET /api/answers` and confirm all three were stored as `refused_unsupported`; then fetch `GET /api/audit/events` and find the three `memory.answer_recorded` events with `action: "refuse"`.

## Summary

The answer path is a pipeline of pure, explainable steps: chunk approved content into ~800-character citation-stamped pieces, tokenize the question without stopwords, score each chunk as 70% question coverage plus 30% specificity, and support the answer only when the best chunk reaches 0.34 and covers at least half the question's tokens, citing up to 5 chunks. Anything less produces `refused_unsupported` with the fixed refusal text — the console refuses rather than improvises, and both outcomes are recorded in the tenant's audit chain. Lexical scoring was chosen over embeddings so every decision can be audited by reading the words; vector search remains a canon non-goal.

## Completion checklist

- [ ] I can state both support thresholds (0.34 best-chunk score, 0.5 coverage) and the 70/30 blend.
- [ ] I can explain why the scoring is lexical instead of embedding-based, citing transparency.
- [ ] I have called `POST /api/answers` and observed both a 200 supported response with a `DOC-XXXX#vN#cM` citation and a 422 refused response with the fixed refusal text.
- [ ] I understand that only chunks of approved (non-archived) documents are citable evidence.
- [ ] I completed at least two of the three exercises.

**Next tutorial:** Tutorial 14 · Review capacity — `tutorial-14-review-capacity.md`, where the review units you spend approving documents (4 per `document_review`) become part of a daily human-attention budget.
