# GREYMATTER PUBLICATIONS — STYLE GUIDE

**Version:** 1.0 · **Status:** Reviewed · **Applies to:** every file under `publications/`

The goal of this guide is consistency: a reader should never notice a seam between the PRD, the tutorials, the book, the workbook, the architecture guides and the user guide. When a term, name, state or API appears in two publications, it must be spelled, cased and capitalized identically. The authority on what the system IS is `publications/SYSTEM-REFERENCE.md` (the canon); this document governs how publications TALK about it.

---

## 1. Language and audience

- English (US spelling: behavior, organize, license).
- Clear, direct, technical prose. Short sentences beat long ones. Explain a term the first time it appears; use it normally afterwards.
- No marketing exaggeration ("revolutionary", "bulletproof", "military-grade"). State facts and trade-offs; the product's honesty IS its voice.
- Person: the product persona is second person for operators ("you approve the sentence") and third person for actors in examples ("the reviewer decides"). Agents are always "it/they", never "he/she".
- Publications never promise capabilities the canon lists as non-goals. Implemented vs planned must be explicit (see §7).

## 2. Product terminology (authoritative)

| Term | Use exactly | Never |
|---|---|---|
| Greymatter Conductor Console | full name on first mention per document, then "Greymatter" or "the console" | "GM", "the app" |
| Sentence | always capitalized in the product sense | "instruction record", "prompt rule" |
| Version (of a Sentence/Document) | "v3" in short form | "revision #3" |
| Approval | the decision record | "sign-off" |
| Gate / Gate run / Check / Verdict | pass · warn · fail | "P/F", "green/yellow/red" (may be used in charts only) |
| Override | warn-only override with rationale | "force pass" |
| Ticket / Attempt / Retry | Attempt numbers are 1-based | "try #0" |
| Dead letter | singular for one ticket; "dead letter" section for the view | "DLQ" |
| Circuit breaker states | closed · open · half_open | "tripped", "off" |
| Shutter | per-type kill switch | "kill switch" (may gloss once) |
| Document / Chunk / Citation id | `DOC-0001#v1#c3` format | "citation number" |
| Answer | supported · refused_unsupported | "hallucination block" |
| Review unit | measure of human attention | "credit", "point" |
| Cost entry | stored in micros; display `$1.25` | "cost record" |
| Runbook / Checklist item / Rehearsal | `- [ ] item` markdown checklist | "playbook" |
| Handover / Readiness criterion | 7 criteria, computed | "offboarding" |
| Audit event / Chain / entry hash | genesis · seq · prev_hash · entry_hash | "log entry" |
| Reserved actions | send · delete · pay — always lowercase in prose, bold in UI copy | "dangerous verbs" |
| Typed confirmation | e.g. `PAY INVOICE INV-2026-001` | "password phrase" |
| Member / Role / Tenant | roles: owner · operator · reviewer · auditor | "admin", "superuser" |

Reference formats: `SEN-0001`, `GAT-0001`, `RUN-0001`, `TIK-0001`, `DOC-0001`, `RB-0001`, `HND-0001`. Note the four-digit zero padding. Never invent a reference that the canon's format cannot produce.

## 3. Code and commands

- Inline code: backticks. File paths are inline code with the repo-relative path (`src/services/sentences.ts`).
- Fenced code blocks declare their language. Shell commands use `bash` and are copy-paste runnable from the repository root.
- Real code from the repository is preferred; when a tutorial simplifies, say so explicitly ("simplified for space; see the linked file for the full version").
- API examples show real request/response JSON with actual field names (`approved_hash` in DB/JSON contexts, `approvedHash` in TypeScript contexts — be explicit about which).
- Hash examples may be truncated with an ellipsis (`6463622f7ef95618…`) but the truncation must be visible.

## 4. Diagrams

- Mermaid only, `flowchart`, `sequenceDiagram`, `erDiagram`, or `graph` — syntax must render with mermaid-cli or GitHub.
- Every diagram has a numbered caption ("Figure 3: Sentence approval sequence") and one paragraph explaining what to notice.
- State names in diagrams MUST match the enum values in the canon (`pending_approval`, not "awaiting approval"). Labels may add human wording in parentheses.

## 5. Headings, lists, and structure

- Headings: `#` document title (one per file), `##` part/chapter, `###` section, `####` subsection. No deeper.
- Every tutorial chapter opens with the mandated element order from the master prompt (learning objectives → prerequisites → … → completion checklist).
- Lists are bullet or numbered; never justified prose in bullets; one idea per bullet.
- Tables for any 3+ field comparison; bold the primary key column's header.
- Blockquotes only for quoting the system (verdict summaries, refusal text) or as callouts marked with **Note:** / **Warning:**.

## 6. Numbers, identifiers and versioning

- Unit costs, thresholds and defaults must match the canon (e.g. sentence_approval = 5 units; spend ceiling default $50.00/day; breaker threshold 5; cooldown 5 min; support thresholds 0.34/0.5).
- Money: `$50.00` in prose; micros (`50_000_000`) when discussing storage or code.
- Every publication front-matter block carries: Title, Version (1.0), Publication date (2026-12-28), Status (Draft/Reviewed/Verified), Intended audience, Scope, Revision history.
- Cross-references: "see Tutorial 09 · Deterministic gates" or "see PRD §6.3 (FR-210)" — always with the identifier so the link survives renumbering.

## 7. Implemented vs planned

- Implemented features: present tense ("the console refuses unsupported answers").
- Planned capabilities: explicit marker — *"Planned (not implemented in v1): …"* — at first mention, and again in any summary table.
- The non-goals list in the canon (§8) must be respected everywhere. The tutorial series may show integration-point code (ticket executor, reserved-action effect) but must label it as an integration point, never as a shipped provider integration.

## 8. Revision history format

```text
| Version | Date       | Status   | Notes                     |
|---------|------------|----------|---------------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication       |
```

Status ladder: **Draft** (first write) → **Reviewed** (checked against the canon) → **Verified** (checked against the implementation by someone other than the author). Do not mark Verified without the check.
