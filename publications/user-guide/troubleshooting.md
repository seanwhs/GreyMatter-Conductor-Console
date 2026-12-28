# Greymatter Conductor Console — Troubleshooting Guide

| Field | Value |
|---|---|
| **Title** | Greymatter Conductor Console — Troubleshooting Guide |
| **Version** | 1.0 |
| **Publication date** | 2026-12-28 |
| **Status** | Reviewed |
| **Intended audience** | The founder/operator; each section is written to be followed during the problem, not after it |
| **Scope** | Fifteen recurring symptoms across every module — setup, approvals, capacity, queue, breakers and shutters, Memory, Gates, Reserved Actions, Audit and Settings — each with symptom, likely cause, step-by-step resolution and the audit trail to check |
| **Revision history** | See below |

| Version | Date       | Status   | Notes                     |
|---------|------------|----------|---------------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication       |

How to use this file: find the symptom, read the likely cause, follow the resolution steps, then check the named audit trail on the **Audit** page — its search box matches event type, summary and resource id, so searching for a reference like `SEN-0001` is the fastest route. Two habits solve most incidents first: read the exact error text, and check who you are signed in as (the sidebar footer shows role · tenant).

---

### 1. Sign-in page says "No members found"

**Symptom.** The sign-in page shows "No members found. Run `npm run db:migrate` then `npm run db:seed` first." instead of member buttons.

**Likely cause.** The database is reachable but empty — migrations or the seed have not run against *this* database, or embedded PGlite mode is in effect (see symptom 3).

**Resolution.**
1. Open `.env` and confirm the mode: a real `DATABASE_URL` (persistent) or `GM_DB_DRIVER="pglite"` (in-memory, per process — see symptom 3).
2. Run `npm run db:migrate`, then `npm run db:seed`, and refresh the sign-in page.
3. If seeding says "Demo tenant already exists — seed skipped." but members still do not render, the dev server points at a different `DATABASE_URL` — align them.

**Audit trail.** After a successful seed, search the Audit page for `tenant.seeded`.

### 2. First page load fails: "DATABASE_URL is not set"

**Symptom.** `npm run dev` boots, but pages error with a `DATABASE_URL is not set` error.

**Likely cause.** No `.env` file (or unexported variables), so the console has no database configuration.

**Resolution.**
1. Run `cp .env.example .env` from the repository root.
2. Set `DATABASE_URL` to a PostgreSQL URL, or uncomment `GM_DB_DRIVER="pglite"` for the embedded mode (with the limits in symptom 3).
3. Restart `npm run dev` — Next.js reads `.env` at startup.

**Audit trail.** None — the failure precedes any tenant work.

### 3. `npm run db:seed` fails: relation "tenants" does not exist

**Symptom.** Seeding under `GM_DB_DRIVER=pglite` aborts with `Seed failed: … relation "tenants" does not exist`.

**Likely cause.** Verified behavior, not corruption: embedded PGlite is in-memory and per-process. The migration ran in its own process and its schema died with it, so the seed starts from an empty database.

**Resolution.**
1. Accept that migrate, seed and dev cannot share an embedded PGlite across processes.
2. For a walkthrough that needs seeded members, switch to persistent mode: set `DATABASE_URL` to a real PostgreSQL (Neon free tier or local), then migrate and seed.
3. Keep `GM_DB_DRIVER=pglite` for what it is built for: `npm test` and `npm run smoke`, which run in a single process.

**Audit trail.** None — the seed failed before creating the tenant.

### 4. Approval refused: "Approvals require reviewer or owner role"

**Symptom.** Pressing **Approve** (Sentence or document) fails with a role error.

**Likely cause.** You are signed in as a member whose role is `operator` or `auditor`. Only reviewer and owner pass the approval check (`requireApprovalRole`), even for the founder — the boundary is the point (BR-SEN-003).

**Resolution.**
1. Confirm your role in the sidebar footer.
2. Press **Sign out**, then sign in as Robin Reviewer or Alex Founder.
3. Retry the approval with a written rationale.

**Audit trail.** Check the Sentence's **Approval record** table — the accepted decision with rationale and reviewer should be the only entry there.

### 5. Governance action refused with a capacity error

**Symptom.** An approval, review, override, rehearsal or authorization fails saying the daily budget would be exceeded (API: 429).

**Likely cause.** The day's charged actions consumed the budget (100 by default; approvals 5, rejections 2, document reviews 4, dead-letter reviews 8, overrides 3, rehearsals 10, authorizations 5), and the charge is taken before acceptance (BR-CAP-002).

**Resolution.**
1. Open **Capacity** and read **Review units today** — the bar shows spent/budget and the warn threshold.
2. Stop governance work for the day; do not raise the ceiling mid-day.
3. If the budget is chronically wrong, change **Daily review-unit budget** in **Settings** as an owner, as a considered, audited decision.

**Audit trail.** The **Review ledger** card on the Capacity page lists every charge with day, activity, units and reference.

### 6. An approved Sentence changed status on its own

**Symptom.** A Sentence you approved now reads expired though nobody touched it.

**Likely cause.** Its `expires_at` date passed. Approved Sentences are lazily expired when lists are read, audited with actor `system` (BR-SEN-005).

**Resolution.**
1. Open the Sentence detail page.
2. If the policy still stands, pick a new date and press **Renew** (renewal is for approved Sentences, BR-SEN-006).
3. If the policy is dead, let it stay expired or **Revoke** it with a reason.

**Audit trail.** Search the Audit page for the Sentence's reference; the system expiry event sits alongside your original approval.

### 7. A ticket stopped retrying and became a dead letter

**Symptom.** The Queue tile or status cards show `dead_letter` above zero; the ticket no longer retries.

**Likely cause.** Attempts exceeded the ticket's max-retries budget (a ticket dead-letters when attempt N fails and N ≥ 1 + max_retries, BR-QUE-001). This is a stuck customer commitment.

**Resolution.**
1. Open **Queue → Dead letters (N)** and read the **Reason**.
2. Search the Audit page for the ticket reference and read the attempt history.
3. Fix the root cause (provider config, payload, account limits), then type a **note** describing the fix and press **Requeue** — the ticket re-enters the queue with a fresh attempt budget. One recovery per dead letter; there is no delete.

**Audit trail.** The ticket reference in the Audit search shows the attempts, the failure and the recovery.

### 8. Tickets of one type stop being claimed — breaker open

**Symptom.** A whole ticket type sits pending while the worker tick runs.

**Likely cause.** The circuit breaker for that type opened after 5 consecutive failures (BR-QUE-003); it blocks claims through a 5-minute cooldown, then admits one half-open probe.

**Resolution.**
1. Open **Queue → Breakers & shutters** and read the breaker's failure count against the threshold.
2. Investigate the failures (Audit page, ticket type) and fix the cause.
3. Wait for the 5-minute cooldown and let the half-open probe run: success closes, failure reopens.
4. Press **Reset** only after a root-cause investigation; the reset is audited under your member id.

**Audit trail.** Search the Audit page for the ticket type — breaker transitions and the probe outcome are recorded.

### 9. Tickets of one type stop being claimed — shutter engaged

**Symptom.** Same symptom as above, but the breaker is closed.

**Likely cause.** A shutter for that type is engaged — the manual per-type kill switch blocks all claims (BR-QUE-004), possibly engaged days ago.

**Resolution.**
1. On **Breakers & shutters**, look for the red **ENGAGED** row and its reason.
2. Confirm the underlying concern is resolved, then press **Release** on that row. Re-engaging later is one form away — leave a reason when you do.

**Audit trail.** The engage and release events each name the member who acted; search the Audit page for the ticket type.

### 10. Memory refuses a question: "I cannot answer this from approved knowledge…"

**Symptom.** Asking the knowledge base returns the fixed refusal (status refused_unsupported) instead of an answer.

**Likely cause.** No approved chunk provided sufficient evidence: the best chunk must score at least 0.34 and cover at least half the question's tokens (BR-MEM-003, BR-MEM-004). The refusal is designed behavior — never improvised content.

**Resolution.**
1. Check whether a document covering the topic exists at all.
2. If it exists but is `under_review`, get it approved (reviewer/owner) — only approved documents serve evidence.
3. If it is approved, rephrase the question closer to the document's own words, or add a version whose wording matches how you ask, then expect a supported answer ending with `Sources: DOC-XXXX#vN#cM`.

**Audit trail.** The answer is stored under **Recent answers** on the Memory page; the document's approval is under its reference on the Audit page.

### 11. A gate run failed and cannot be overridden

**Symptom.** The run's verdict is fail; the override path is not available.

**Likely cause.** By policy only warn verdicts are overridable, with a written rationale; fail never is (BR-GAT-002). Unknown check types fail closed.

**Resolution.**
1. Read the run's summary to see which check failed.
2. Fix the underlying condition — tests, build, chain integrity, budget, review capacity or knowledge currency.
3. Press **Run evaluation** again with honest, current evidence.

**Audit trail.** Search the Audit page for the gate's `GAT-XXXX` reference; runs and any warn-override with its rationale are recorded.

### 12. Reserved action won't authorize

**Symptom.** Typing the confirmation phrase and pressing **Authorize** is rejected, or the request expired.

**Likely cause.** Either the typed text does not match the required phrase exactly (it binds verb, resource type and resource id, e.g. `PAY INVOICE INV-2026-001`), or the 24-hour window passed (BR-RES-003, BR-RES-004). Agents and system actors are rejected outright (BR-RES-002).

**Resolution.**
1. Copy the phrase from the request row ("confirm: …") character for character, including spacing.
2. If expired, create a new request in **Request a reserved action**; a fresh request gets a fresh 24-hour window.
3. After authorizing, execute within the window: type an **effect summary** and press **Execute** (execution is an integration point — the real-world effect is whatever your provider wiring does).

**Audit trail.** Every transition (request, authorize, deny, execute, expiry) is recorded with the human actor.

### 13. Chain integrity says BROKEN at seq N

**Symptom.** The Audit page's **Chain integrity** card shows a fail badge and "BROKEN at seq N: <reason>" instead of Chain intact.

**Likely cause.** Recomputation found an entry whose hash no longer matches its content or whose linkage is broken — tampering, corruption, or a partial backup restore. Treat it as an incident.

**Resolution.**
1. Freeze writes: engage shutters for every active ticket type on **Breakers & shutters**.
2. Note `brokenAtSeq` and the reason from the card.
3. Restore the most recent consistent backup (the weekly ZIP export proves which archives were intact), record the incident in a rehearsal's evidence notes, and review database access before unfreezing.

**Audit trail.** The pre-incident weekly exports are your baseline: their README chain digest tells you what the chain looked like when it was whole.

### 14. A write answers 409 idempotency_conflict

**Symptom.** Creating a ticket (or another API write) returns 409 idempotency_conflict.

**Likely cause.** The same `Idempotency-Key` was reused with a different payload (BR-IDM-002). Same key and same payload would instead replay the original result (BR-IDM-001, BR-IDM-003).

**Resolution.**
1. Decide which payload is correct.
2. If the first one was right, do nothing — replay it with the same key and payload.
3. If the new one is right, send it under a fresh idempotency key.

**Audit trail.** Search the Audit page for the resource type; the original successful write is recorded there.

### 15. Settings won't save

**Symptom.** The Settings form refuses to save, or fails with a role error.

**Likely cause.** Settings writes are owner-only, and the **Review-unit costs (JSON)** field must parse as JSON.

**Resolution.**
1. Confirm the sidebar footer shows the owner role; only the owner can save.
2. Validate the JSON — each key like `sentence_approval` maps to a number, e.g. `{"sentence_approval": 5}`; a trailing comma breaks it.
3. Press **Save settings** and confirm the **Current values** card updates.

**Audit trail.** Every accepted change is a `settings.updated` audit event naming the member and the patch.
