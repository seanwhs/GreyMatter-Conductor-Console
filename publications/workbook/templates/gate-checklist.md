# Gate Checklist

Worksheet for defining a Gate and for collecting evidence before and during a run. Verdict rule (BR-GAT-001): any check FAIL ⇒ fail; else any WARN ⇒ warn; else pass. Missing evidence records `skipped` (passes) — so treat `skipped` as a follow-up item, never as success. Unknown check types FAIL CLOSED. Overrides: only `warn` verdicts, operator+, written rationale, audited; `fail` can never be overridden (BR-GAT-002).

## Gate definition — GAT-______

| Field | My answer |
|---|---|
| Gate name | ______ |
| Guards what release / change | ______ |
| Requirement IDs covered (Module 2) | FR-______, FR-______ |
| Created by (role) | ______ |

| Check # | Check type | Evidence source (live / CI / operator) | Pass condition | Evidence owner |
|---|---|---|---|---|
| 1 | ______ | ______ | ______ | ______ |
| 2 | ______ | ______ | ______ | ______ |
| 3 | ______ | ______ | ______ | ______ |

## Evidence checklist for a run — complete BEFORE pressing Run

- [ ] System evidence will be collected live by the run itself (audit, capacity, spend, knowledge — `collectEvidence`, BR-GAT-003).
- [ ] Test/build evidence prepared to attach: `npm test`, `npm run build`, `npm run smoke` outputs.
- [ ] Every check type is a known type — a mis-typed check is a guaranteed fail, not a skipped line (BR-GAT-001).
- [ ] Every check has a named evidence owner — an always-`skipped` check is decoration.
- [ ] If a spend/capacity check exists: budget and ceiling numbers recorded below.
- [ ] Override headroom available if a `warn` is possible today (3 units, `gate_override`, BR-CAP-002).

Capacity facts this Gate checks (from Module 8):

| Setting | My value |
|---|---|
| Daily review budget / warn threshold | ______ / ______ |
| Spend ceiling (micros) / warn band | ______ / ______ |

## Run log

| Run # | Date | Verdict | Failed | Warned | Skipped | Override used? | Rationale (if override) |
|---|---|---|---|---|---|---|---|
| 1 | ______ | ______ | ______ | ______ | ______ | ______ | ______ |
| 2 | ______ | ______ | ______ | ______ | ______ | ______ | ______ |
