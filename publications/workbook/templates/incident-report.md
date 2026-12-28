# Incident Report

One report per incident, aligned with `docs/operations-guide.md` (Failure handling: Dead letters · Circuit breaker open · Shutter engaged · Review capacity exceeded · Audit chain broken (verify fails)). Write it during the incident, not after — the timeline is the part memory corrupts first.

## Summary

| Field | Value |
|---|---|
| Incident ID / date | IR-______ / ______ |
| Detected via (daily sweep station, alert, user report) | ______ |
| Failure section that applies | Dead letter / Open breaker / Shutter / Capacity exceeded / Broken chain |
| Related references | TIK-______ · RB-______ · GAT-______ |
| Severity (work stopped? money or customers affected?) | ______ |
| Declared by (member, role) | ______ |

## Timeline

| Time (UTC) | Event | Actor |
|---|---|---|
| ______ | Detected: ______ | ______ |
| ______ | First action taken: ______ | ______ |
| ______ | Containment (breaker / shutter / stopped executor): ______ | ______ |
| ______ | Cause identified: ______ | ______ |
| ______ | Fix applied: ______ | ______ |
| ______ | Normal operation confirmed: ______ | ______ |

## Section: Dead letter (BR-QUE-005)

- Ticket reference / type / attempts at death (max_retries was ______): ______
- Cause of every failed attempt (read the attempt outcomes first): ______
- Recovered? A dead letter can be recovered only once — recovery requeues with a fresh attempt budget and is charged 8 units (`dead_letter_review`, BR-CAP-002). Recovered by / note written: ______

## Section: Circuit breaker open (BR-QUE-003)

- Type affected / failures before open (5 consecutive): ______
- Cooldown probe result (half_open → success closes / failure reopens): ______
- Manual reset used? Audit event reference: ______
- Real fix for the underlying failures (a force-reset without a fix just reopens the circuit): ______

## Section: Shutter engaged (BR-QUE-004)

- Type shuttered / why / engaged by (audited with member id): ______
- Release criteria met at: ______ — released by: ______

## Section: Review capacity exceeded (BR-CAP-002)

- Activity attempted / units needed vs budget at the time: ______
- Note: a governance decision that already succeeded is NOT rolled back when its charge fails — the ledger stays honest; record what you decided anyway: ______
- Action taken (the operations guide is blunt: stop — do not raise the budget mid-day): ______

## Section: Audit chain broken (verify fails, BR-AUD-001)

- `GET /api/audit/verify` result and the entry it names: ______
- Scope of impact and who was notified: ______
- Next step taken (do not edit chain rows; preserve state and escalate): ______

## Resolution checklist

- [ ] Root cause fixed, not just the symptom.
- [ ] Breaker `closed`, shutter released, queue claims work again.
- [ ] Dead letter recovered with a written note, or explicitly accepted as settled.
- [ ] Runbook updated if the incident revealed a missing or wrong step (`issues_found` → fix → re-rehearse).
- [ ] `GET /api/audit/verify` returns `valid: true` at resolution.
- [ ] Fresh export filed (`GET /api/exports/bundle.zip`) with manifest counts and `chainDigest` checked.
- [ ] Follow-up items written down with owners and dates.
