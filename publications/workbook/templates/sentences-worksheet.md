# Sentence Worksheet

One worksheet per Sentence. Draft here before touching the console — a Sentence is created in the console as a draft and only gains force after a human Approval (canon BR-SEN-003). The version content is exactly three fields: `statement`, `scope`, `permittedTools`; the content hash is SHA-256 over canonical JSON of those three, with tools sorted (BR-SEN-001). If you change any of the three, you create a new version and reset to draft (BR-SEN-004).

## Sentence draft — SEN-______

| Field | My answer |
|---|---|
| Title (for humans; not part of the hash) | ______ |
| Statement (ONE rule, subject + action + condition) | ______ |
| Domains → `scope` (named domains from Module 1 Settings) | ______ |
| Permitted tools (will be sorted for hashing) | ______ |
| Environment (production / practice; where this rule applies) | ______ |
| Expires at (calendar date, or "no expiry" — then justify why) | ______ |

Full statement as it will be typed into the console:

> ______________________________________________

## Approval checklist (all boxes before submit-for-approval)

- [ ] One rule only — compound rules split into separate Sentences.
- [ ] Scope names a domain that really exists in Settings (Module 1).
- [ ] Permitted tools are real, minimal, and listed explicitly (no "etc").
- [ ] Expiry date is honest and in my calendar — approved Sentences past `expires_at` are lazily expired by the system (BR-SEN-005).
- [ ] Approver identified, with `reviewer` or `owner` role (an `operator` cannot approve — 403).
- [ ] Self-approval acknowledged as a documented residual risk (`payload.selfApproval`) if no second person exists.
- [ ] Review budget has ≥ 5 units headroom today (`sentence_approval`, BR-CAP-002).

## Version log

| Version | Date | Content hash (first 8) | Status | Approved by (role) | Approval binds version/hash |
|---|---|---|---|---|---|
| v1 | ______ | ______ | ______ | ______ | ______ |
| v2 | ______ | ______ | ______ | ______ | ______ |
