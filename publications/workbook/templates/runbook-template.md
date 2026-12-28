# Runbook Template

Skeleton for one runbook. Create it on the Handover page (`POST /api/runbooks`), publish it (`POST /api/runbooks/[id]/transition` → `published`), then rehearse it via the checkbox form. Only `- [ ]` lines can be ticked in a rehearsal — keep every step in that form (see Workbook Module 9; readiness criteria in canon BR-HND-001 require a published runbook rehearsed within 30 days).

# Runbook: ______________________ (RB-______)

**Status:** draft / published · **Owner (role):** ______ · **Created:** ______

## When to use

Trigger: ______ (what bad day, which alert or observation starts this runbook).

Preconditions: ______ (who runs it, which role it needs, what must already be true).

## Steps

- [ ] Step 1 — ______ (page or API route: ______)
- [ ] Step 2 — ______ (page or API route: ______)
- [ ] Step 3 — ______ (page or API route: ______)
- [ ] Step 4 — ______ (page or API route: ______)

## Verify (runbook done only when all are true)

- [ ] Verification step — ______ (e.g. `GET /api/audit/verify` returns `valid: true`)
- [ ] Verification step — ______ (e.g. Queue page shows zero open dead letters)

## Rollback / abort

When to abort instead of continuing: ______

- [ ] Rollback step — ______
- [ ] Rollback step — ______
- [ ] Record what happened in the incident report (`templates/incident-report.md`)

## Escalation

If a step fails twice: stop, engage the shutter for the affected type if work is actively failing (`POST /api/queue/shutters`), and record `issues_found` on the rehearsal or incident report — do not improvise new steps mid-incident.

## Rehearsal log (filled by the console rehearsal form)

| Date | Outcome (pass / issues_found) | Notes | Rehearsed by |
|---|---|---|---|
| ______ | ______ | ______ | ______ |
