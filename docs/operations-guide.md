# Greymatter Conductor Console — Operations Guide

The console is designed for a single operator with occasional reviewers. This
guide is the daily/weekly rhythm that keeps a governed AI company healthy.

## Daily operating procedure (10–20 minutes)

1. **Overview** — check the four tiles: review units (`ok` expected; `exceeded`
   means governance work pauses), spend, queue (investigate any dead_letter >
   0 immediately), sentences pending.
2. **Queue** — recover dead letters with a written note; engage a shutter if a
   provider misbehaves; reset breakers only after you understand the cause.
3. **Sentences** — decide anything pending. Approvals charge review units.
4. **Memory** — approve documents that finished review; ask a canary question
   to confirm citations still resolve.
5. **Audit** — confirm the integrity card says *Chain intact*.

## Weekly procedure (30 minutes)

1. **Gates** — run one gate with current test/build evidence.
2. **Handover** — review readiness criteria; keep at least one rehearsal in
   the last 30 days.
3. **Evidence export** — download the ZIP bundle and store it off-platform.
4. **Cost review** — provider/model attribution on the Capacity page.

## Failure handling

### Dead letters
A dead letter means a customer commitment is stuck. Read the failure reason,
check the audit trail, fix the root cause, then **Requeue** (fresh attempt
budget) with a note. Never delete a dead letter; recovery is the only path.

### Circuit breaker open
Opens after 5 consecutive failures of one ticket type; blocks claims for the
cooldown; then allows a single probe (success closes, failure reopens). Manual
reset follows a root-cause investigation.

### Shutter engaged
Manual per-type kill switch. Engage when you suspect harm; release explicitly
when resolved. Both audited with your member id.

### Review capacity exceeded
Approvals and other governance work hit the ceiling. The correct response is
to stop, not to raise the ceiling mid-day.

### Audit chain broken (verify fails)
Freeze writes (shutters), identify the affected sequence (`brokenAtSeq`),
restore a consistent backup, record an incident note in a runbook rehearsal,
review access.

## Evidence exports

| Export | Contains |
| --- | --- |
| `GET /api/exports/audit` | JSON bundle: manifest (counts + chain digest) + all domain records + full audit chain |
| `GET /api/exports/bundle.zip` | ZIP: manifest, JSON bundle, operational markdown pack, README with verification instructions |

## Roles in daily operation

| Role | Typical use |
| --- | --- |
| owner | Settings, handovers, reserved-action authorizations |
| operator | Day-to-day tickets, documents, runbooks, gate runs |
| reviewer | Approvals (sentences, documents) |
| auditor | Read-only verification; cannot mutate |

## Limits to respect

- Do not edit database rows manually — every governed mutation goes through
  the services so the audit chain stays intact.
- Do not share member identities; audit events name a single actor.
- Keep one tenant per company.
