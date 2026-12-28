# Greymatter Conductor Console — Daily Operations Checklist

| Field | Value |
|---|---|
| **Title** | Greymatter Conductor Console — Daily Operations Checklist |
| **Version** | 1.0 |
| **Publication date** | 2026-12-28 |
| **Status** | Reviewed |
| **Intended audience** | The founder/operator working at the console; written to be followed literally, one checkbox at a time |
| **Scope** | The daily (10–20 minutes) and weekly (30 minutes) operating rhythm, the failure-handling playbook, evidence exports and the standing limits — mirroring `docs/operations-guide.md` with click-level instructions |
| **Revision history** | See below |

| Version | Date       | Status   | Notes                     |
|---------|------------|----------|---------------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication       |

The console is designed for a single operator with occasional reviewers. This checklist is the rhythm that keeps a governed AI company healthy; each item states what to click, what you expect to see, and what a bad result means. Work top to bottom — the order is triage: money and stuck commitments first, decisions second, proof last.

---

## Daily operating procedure (10–20 minutes)

Sign in with your own member identity (never anyone else's — every audit event names one actor). Then:

### 1. Overview first

- [ ] Open **Overview** and read the four tiles.
- [ ] **Sentences approved** — note the "awaiting approval" line; anything above zero is a decision waiting for you in step 3.
- [ ] **Review units today** — expected badge is ok. `warn` means the day is past its warn threshold (80 of 100 units by default); `exceeded` means governance work pauses today. Do not raise the ceiling mid-day to keep going.
- [ ] **Spend today** — compare against the daily ceiling ($50.00 by default; warn band from $40.00 at the default 0.8 ratio). An unexpected jump means a provider cost entry you did not expect — investigate in step 5's weekly view or on the Capacity page.
- [ ] **Queue** — any **dead-lettered** count above zero is investigated immediately in step 2. A dead letter is a stuck customer commitment, not a curiosity.

### 2. Queue

- [ ] Open **Queue** and the **Dead letters (N)** tab.
- [ ] For each row, read the **Reason** column, then search the **Audit** page for the ticket's reference (for example `TIK-0003`) to see the attempt history.
- [ ] Fix the root cause first (provider misconfiguration, bad payload, exhausted account).
- [ ] Type a **note** saying what you fixed and press **Requeue** — the ticket returns with a fresh attempt budget, and the note is recorded in the dead-letter row. Each dead letter can be recovered once; there is no delete.
- [ ] If a provider is actively misbehaving: on the **Breakers & shutters** tab, choose the ticket type, type a **reason**, press **Engage shutter**. Release it explicitly when resolved — the engaged row shows a red ENGAGED badge until then.
- [ ] If a breaker is open: read its failure count and the audit trail first. Press **Reset** only after you understand the cause; a breaker that re-opens via its half-open probe is telling you the cause is still there.

### 3. Sentences — decide anything pending

- [ ] Open **Sentences**; every `pending_approval` row needs a decision today.
- [ ] Open the Sentence, read the statement once more, then **Approve** or **Reject** with a written rationale. Approvals charge 5 review units; rejections charge 2.
- [ ] Approving requires your **reviewer** or **owner** identity. If you are signed in as an operator, the console will refuse — sign out and back in as the reviewer/owner member.
- [ ] While here: check for approved Sentences past their **Expires** date; press **Renew** with a new date if the policy still stands.

### 4. Memory — approve and canary

- [ ] Open **Memory**. For each document in `under_review` whose content you have actually read, press **Approve** (charges 4 review units) or **Reject**.
- [ ] Ask one **canary question** in **Ask the knowledge base** — a question whose answer you know. Expect a supported answer ending in `Sources: DOC-XXXX#vN#cM`. A refusal, or a supported answer with a stale citation, tells you approved evidence changed shape.

### 5. Audit — close the day

- [ ] Open **Audit**. The **Chain integrity** card must say **Chain intact — no gaps, no tampering detected.**
- [ ] If it instead says BROKEN at seq N: stop daily work and follow "Audit chain broken" below.

---

## Weekly procedure (30 minutes)

- [ ] **Gates.** Open **Gates**, select your release gate in **Evaluate a gate**, enter this week's honest evidence — tick **all tests passed** only if true, enter the real test count, tick **production build succeeded** only if it is — and press **Run evaluation**. Act on any fail (fix and re-run); override a warn only with a written rationale (charges 3 units).
- [ ] **Handover.** Open **Handover** and read the **Handover readiness — N/7 criteria satisfied** card. Keep at least one rehearsal inside the last 30 days: on a published runbook's card, walk the checklist for real, tick each item, write **Rehearsal notes / evidence**, press **Record rehearsal** (charges 10 units).
- [ ] **Evidence export.** On **Audit**, press **Export ZIP bundle** and store the file off-platform (object storage, another machine, anywhere the console cannot touch). The manifest's chain digest is your external proof the archive is intact.
- [ ] **Cost review.** On **Capacity**, read **Spend today**'s "By provider" line and the **Review ledger** table. Attribute every notable change to a reason you can name; record any missing spend with **Record a cost entry**.

---

## Failure handling

### Dead letters
A dead letter means a customer commitment is stuck. Read the failure reason, check the audit trail for the ticket reference, fix the root cause, then **Requeue** with a written note. Never delete a dead letter; recovery is the only path out, and it is recorded.

### Circuit breaker open
Opens after 5 consecutive failures of one ticket type; blocks claims for a 5-minute cooldown; then admits a single half-open probe — success closes it, failure reopens it. Manual **Reset** follows a root-cause investigation, never precedes one.

### Shutter engaged
The manual per-type kill switch. Engage when you suspect harm (wrong refunds, runaway sends); release explicitly when resolved. Both directions are audited with your member id, so leave a reason when engaging.

### Review capacity exceeded
Approvals and other governance work hit the ceiling and start failing. The correct response is to stop, not to raise the ceiling mid-day. If the budget is chronically wrong, change it in **Settings** as a considered, audited decision — owner role required.

### Audit chain broken (verify fails)
Freeze writes (engage shutters for all active types), identify the affected sequence from the card (`brokenAtSeq`), restore a consistent backup, and record an incident note in a runbook rehearsal's evidence. Then review who has access before resuming.

---

## Evidence exports

| Export | Contains |
|---|---|
| `GET /api/exports/audit` (`Export JSON bundle`) | JSON bundle: manifest (counts + chain digest) + all domain records + full audit chain |
| `GET /api/exports/bundle.zip` (`Export ZIP bundle`) | ZIP: manifest, JSON bundle, operational markdown pack, README with verification instructions |

Both buttons are in the **Audit** page header. The weekly ZIP is the artifact you would hand to an auditor, a successor or a lawyer.

---

## Standing limits

- Do not edit database rows manually — every governed mutation goes through the console or the API so the audit chain stays intact.
- Do not share member identities; audit events name a single actor.
- Keep one tenant per company; tenancy is the isolation boundary for every record and every chain.
