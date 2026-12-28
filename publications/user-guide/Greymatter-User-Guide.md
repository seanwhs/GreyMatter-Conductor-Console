# Greymatter Conductor Console — Comprehensive User Guide

| Field | Value |
|---|---|
| **Title** | Greymatter Conductor Console — Comprehensive User Guide |
| **Version** | 1.0 |
| **Publication date** | 2026-12-28 |
| **Status** | Reviewed |
| **Intended audience** | The founder/operator using the finished console day to day; also readable by reviewers and auditors who work inside it |
| **Scope** | Every console module as implemented in v1: sign-in, Sentences, Gates, Queue, Memory, Capacity & Spend, Handover, Reserved Actions, Audit & Evidence, Settings, the daily operating rhythm, troubleshooting, glossary, FAQ and limitations |
| **Revision history** | See below |

| Version | Date       | Status   | Notes                     |
|---------|------------|----------|---------------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication       |

This guide describes the Greymatter Conductor Console as it is actually implemented. Every button label, field name, status value, charge and threshold quoted here comes from the real application; where this guide and the canon (`publications/SYSTEM-REFERENCE.md`) could disagree, the canon wins. Capabilities the canon lists as non-goals are marked as such in Chapter 15 rather than silently omitted.

---

## Chapter 1 · Introduction

### What Greymatter does

The Greymatter Conductor Console is a human-controlled governance and operations console for an AI company. It gives you, the operator, one place to hold the six things an AI-operated company must keep under human control: standing instructions the agents must follow, release gates that decide what ships, a durable queue of customer commitments, an approved knowledge base that answers only from evidence, budgets for human attention and AI spend, and a handover pack that proves someone else could take over. Every governed change is written to a tamper-evident audit chain in the same transaction that makes the change, so the record of what happened cannot drift from what actually happened.

The console is built around six operating practices. Each practice maps to one module in the sidebar, and the Overview page names the mapping explicitly so you always know which practice a screen serves.

| Practice | Console module | What you do there |
|---|---|---|
| Own the Sentence | Sentences | Write, approve, revise, renew and revoke standing instructions |
| Conduct the Vibe | Gates | Define release gates and evaluate them against evidence |
| Remember the Queue | Queue | Track tickets, retries, dead letters, breakers and shutters |
| Cage the Memory | Memory | Register and approve documents; ask the knowledge base questions |
| Release the Boy | Capacity & Spend | Watch review-unit and dollar budgets; record cost entries |
| Teach One Person | Handover | Maintain runbooks, rehearse them, and prove handover readiness |

Three cross-cutting modules sit alongside them: Reserved Actions (the send/delete/pay lifecycle that only a human may authorize), Audit & Evidence (the append-only hash chain and exports), and Settings (the operating parameters every other module reads). The Overview page lists all nine with these descriptions, so the Modules card doubles as a table of contents for the whole console.

### Moving around: the sidebar

After you sign in, the left sidebar is the navigation. It shows ten links in a fixed order: **Overview**, **Sentences**, **Gates**, **Queue**, **Memory**, **Capacity**, **Handover**, **Reserved**, **Audit** and **Settings**. The sidebar footer identifies you: your display name, your email, and a line in capitals with your role and tenant (for example `OWNER · DEMO ONE-PERSON COMPANY`). That line matters, because every page checks your role before it lets you act — an auditor can read everything but mutate nothing, and only a reviewer or owner can approve. The **Sign out** button sits directly under it.

On screens narrower than a tablet the sidebar collapses into a top header plus a horizontally scrolling strip of the same ten links, so nothing is missing on a phone; the role and tenant move into the header. The interface follows your operating system's light or dark preference automatically; there is no separate theme switch to manage.

### The four dashboard tiles

The Overview page greets you with "Good session, <your name>" and four tiles that answer the four questions you ask every morning. The first tile, **Sentences approved**, counts approved Sentences and states beneath it how many are awaiting approval — if that second number is above zero, someone is waiting on a decision. The second tile, **Review units today**, shows units spent out of your daily budget (for example `35/100`) with a status badge of ok, warn or exceeded. The third tile, **Spend today**, shows recorded AI spend against the daily ceiling with the same three-state badge. The fourth tile, **Queue**, shows the number of pending plus in-progress tickets, with the succeeded and dead-lettered counts underneath; any dead-lettered count above zero means a customer commitment is stuck and needs you today. Below the tiles, the **Recent audit events** table shows the latest entries of the hash chain with their event type and summary, so even the Overview is evidence-backed.

---

## Chapter 2 · Getting Started

### Signing in

Greymatter supports two sign-in paths, and which one you see depends on the deployment. When Clerk keys are configured (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`), Clerk owns authentication entirely and you sign in through its normal flow; membership in the console's tenant is still an explicit, auditable record created for you by the owner. When Clerk is not configured — the default for local runs — the console shows its own sign-in page, titled "Sign in — Greymatter Conductor Console", which lists every seeded member of the tenant as a button. Each button shows the member's display name and email with a small badge for role and tenant, for example `Alex Founder (founder@demo.test)` marked `OWNER · DEMO ONE-PERSON COMPANY`. Clicking a button signs you in as that member by setting the `gm_dev_member` session cookie. The page states plainly that production deployments configure Clerk keys and never see this page; that honesty is deliberate, so no one mistakes dev identities for real authentication.

If the sign-in page instead says "No members found. Run `npm run db:migrate` then `npm run db:seed` first.", the database has no members yet. Follow the Quick Start (`publications/user-guide/quick-start.md`), which walks through those two commands and the rest of the setup.

The seed script creates the demo tenant **Demo One-Person Company** with four members, one for each role: Alex Founder (owner), Sam Operator (operator), Robin Reviewer (reviewer) and Ari Auditor (auditor). It also registers an agent named **Support Copilot** and a starter gate **GAT-0001 — Release readiness (starter)** with the standard six checks, so a fresh install has something to evaluate on day one.

### Your role and tenant

Your role is not decoration; it is enforced on every action. The ranks are auditor (read-only, plus exports), reviewer (approvals of Sentences and documents), operator (daily operations, gate runs, queue control, runbooks, reserved-action lifecycle) and owner (settings and handovers). Approvals are stricter still: only `reviewer` and `owner` pass the approval-role check, so an operator — even the founder in an operator hat — cannot approve their own work (BR-SEN-003). When a role check fails the console answers with 403; when a budget would be exceeded it answers 429; invalid input gets 400; unknown records get 404. You will see these as clear error messages on the page rather than silent failures.

### The Settings page

The Settings page (owner only) is titled "Operating settings" and opens with a **Current values** card that states the live daily spend ceiling and whether handover settings are marked documented. Below it, a single form holds every operating parameter. **Daily review-unit budget** is the number of review units available per day (default 100). **Warning threshold (units)** is where the day turns warn (default 80). **Daily spend ceiling (USD)** is the daily money ceiling in dollars (default $50.00; stored internally as integer micros). **Spend warning ratio (0–1)** sets the warn band as a fraction of the ceiling (default 0.8, i.e. warn from $40.00). **Review-unit costs (JSON)** is a JSON object naming how many units each governance activity charges — for example `{"sentence_approval": 5}` — with keys for all seven activities listed in Chapter 7. The **Save settings** button writes the whole set, and every change is audited as a `settings.updated` event naming you as the actor. Because these values feed the gate checks and the capacity engine directly, treat a settings change as a governance decision, not a preference tweak.

---

## Chapter 3 · Managing Sentences

A Sentence is a versioned, hash-identified standing instruction — the durable "always do X, never do Y" that agents operate under. Everything about a Sentence follows one rule: content is immutable, so every change creates a new Version, and approval binds a specific hash of that Version (BR-SEN-002, BR-SEN-003).

### Creating a Sentence

The Sentences page shows **All sentences (N)** as a table with columns Ref, Title, Status, v and Expires, and a **New sentence** card on the right. The form takes a **title** (placeholder "Title, e.g. Support reply policy"), the **statement** itself — the exact instruction the agent must follow — a comma-separated **domains** list such as `support,billing`, an optional comma-separated **permitted tools** list such as `email.send,docs.search`, an **environment** selector (production, staging, development or internal), and an optional **Expires** date. Creating stores the Sentence as a draft with version 1. The permitted-tools list is sorted before hashing, so tool order never changes the identity of a Version (BR-SEN-001). The sentence detail page then shows the Statement card (scope domains, environment, permitted tools, the approved hash once approval exists, and the expiry date) beside an Actions card.

### Submitting, approving and rejecting

From draft, the Actions card offers **Submit for approval**, which moves the Sentence to `pending_approval`. The Approve and Reject forms appear for members with the approval role, each with a free-text rationale field ("Approval rationale" / "Rejection reason"). Approving sets the status to approved, stamps `approved_version` and `approved_hash`, records the decision, rationale and reviewer in the approval record, and charges 5 review units; rejecting charges 2 and returns the Sentence to a rejected state that displays the reason on the detail page. If you try to approve as an operator, the console refuses with a role error — this is the accountability boundary working, not a bug. Self-approval is permitted for a one-person company but is recorded as such in the audit payload (`selfApproval: true`), a documented residual risk described in Chapter 15.

### Revising, renewing and revoking

An approved Sentence offers three further actions. **Revise (new version — re-approval required)** presents the current statement, title, domains and tools for editing plus a change note; saving creates version v(N+1) and resets the status to draft with the approved hash cleared (BR-SEN-004), so the old approval never silently covers new wording. **Renew** takes a date and extends `expires_at`; only approved Sentences can be renewed (BR-SEN-006). **Revoke** asks for a revocation reason and ends the Sentence's life; a revoked Sentence is immutable — no further revisions or renewals (BR-SEN-004). Expiry needs no action from you: a list view lazily expires approved Sentences whose date has passed, audited with actor `system` (BR-SEN-005).

### Version history and the approval record

The lower half of the detail page is the evidence. The **Version history** table lists every Version with its number, the first sixteen characters of its content hash (a SHA-256 over canonical JSON of the statement, scope and permitted tools; the truncation is a display choice, the full hash is stored), the change note, and the creation date. The **Approval record** table lists each decision with its decision badge, rationale and date — "No decisions recorded yet." until the first approval. Together with the approved hash shown in the Statement card, these two tables let anyone — including a future auditor — prove exactly which words were approved, by whom, and when, without trusting anyone's memory.

---

## Chapter 4 · Working with Gates

A Gate is a named, deterministic release checklist. You define once which checks it runs; each evaluation then computes a verdict from evidence, and the same evidence always produces the same verdict. The Gates page carries the one-line promise: "Deterministic, evidence-driven evaluation. Same evidence in, same verdict out — every time."

### Defining a gate

The **Define a gate** card takes a name (placeholder "Gate name, e.g. Release v1.2"), an optional description, and a **Checks** fieldset of six checkboxes, all pre-ticked: tests pass, build succeeds, audit chain intact, budget within ceiling, review capacity available, and knowledge current. Untick anything the gate should not enforce — for instance, a documentation-only gate may not need build succeeds — then press **Create gate**. The gate gets a reference like `GAT-0001` and appears in the Gates table with its check count. The seed already gives a new tenant one starter gate with all six checks, so you can evaluate before you define anything of your own.

### Evaluating a gate

The **Evaluate a gate** card appears once at least one gate exists. Choose the gate from the selector, then supply the caller-supplied evidence: tick **all tests passed** (or untick it honestly), enter the **test count** (the form defaults to 122, the current test-suite size), and tick **production build succeeded** if the build passed. Test and build evidence is entered by you because the console cannot see your CI; the other four checks collect their evidence live from the system — audit chain integrity from the chain verifier, budget and review capacity from the capacity engine, knowledge currency from the Memory module (BR-GAT-003). Press **Run evaluation** and the console stores a gate run with per-check results and typed evidence, then lists it in **Recent runs** with its verdict and a one-line summary.

### Verdicts and overrides

Each check ends pass, warn or fail, or skipped when its evidence is unavailable — a skipped check counts as pass (BR-GAT-001). The run's verdict aggregates the checks: any fail means fail; otherwise any warn means warn; otherwise pass. Two rules protect the verdict's meaning. First, warn verdicts — and only warn verdicts — can be overridden, by an operator or above, with a written rationale; the override is charged 3 review units and audited (BR-GAT-002). Second, a fail can never be overridden: the only path past a fail is to fix the underlying problem and run the gate again. The Recent runs card states the policy on its face: "Warn verdicts can be overridden with a rationale; fail verdicts never." If you disagree with a fail, the gate is telling you something a rationale cannot erase.

---

## Chapter 5 · Operating the Queue

The Queue is the durable memory of what the company promised its customers. Each Ticket is a promise with a type, a retry budget and an audit trail of attempts. The Queue page opens with five status cards — pending, in_progress, succeeded, failed, dead_letter — each showing its live count, and a **Run worker tick** button in the page header.

### Creating tickets

Under the **Create ticket** tab, the **New ticket** form takes a type from the selector (customer_request, fulfillment, refund, escalation, content_delivery or custom), a title answering "What was promised?", an optional description, a **Priority (1 = highest)** number from 1 to 9 (default 5), and **Max retries** from 0 to 10 (default 3). Press **Create ticket** and the ticket gets a reference like `TIK-0001` and status pending. The Tickets tab lists every ticket with Ref, Type, Title, Status, Retries (shown as `retryCount/maxRetries`) and Next attempt, which is filled only while a failed ticket is waiting out its backoff. Attempts are numbered from 1, and after attempts exceed the max-retry budget the ticket becomes a dead letter (BR-QUE-001). Between failures the console waits an exponentially growing backoff — base 60 seconds doubling per attempt, capped at 30 minutes — so a flaky provider is retried patiently rather than hammered.

### Running the worker

The **Run worker tick** button claims due tickets and executes them. Claims are atomic (they honor engaged shutters first, then open breakers, per BR-QUE-002), so clicking twice quickly cannot double-execute a ticket. The checkbox beside the button, **drill (fail)**, is a rehearsal mode: a tick with drill enabled simulates failures so you can watch retries, backoff, the breaker trip and a dead letter form — on purpose, with full audit records, instead of during a real incident. The worker entry point is also an API (`POST /api/queue/tick`) that you can schedule from cron in production; the button is the manual version of the same machinery.

### Breakers and shutters

The **Breakers & shutters** tab holds the two queue controls. A **circuit breaker** trips open automatically after 5 consecutive failures of one ticket type and blocks claims of that type for a 5-minute cooldown; afterwards it allows exactly one half-open probe ticket, whose success closes the breaker and whose failure reopens it (BR-QUE-003). Each breaker row shows the type, the failure count against the threshold, and a **Reset** button whenever the state is not closed — use it only after you understand the cause, because the reset is audited under your member id. A **shutter** is the manual per-type kill switch: choose a type, enter a reason, and press **Engage shutter**; an engaged shutter shows a red ENGAGED badge with your reason and blocks all claims of that type until you press **Release** (BR-QUE-004). Both actions are audited with your identity, which is exactly why they are safe to use when something looks wrong.

### Dead letters and recovery

The **Dead letters (N)** tab lists every dead lettered ticket with its failure reason, when it failed, whether it has been recovered, and a Recover column: a small note field and a **Requeue** button. Recovery requeues the ticket with a fresh attempt budget and records the recovery note in the dead letter row (BR-QUE-005); a dead letter can be recovered once, and there is no delete — the only way out is a documented recovery or an explicit decision to leave it. The operations rhythm in Chapter 11 says it plainly: read the failure reason, check the audit trail, fix the root cause, then requeue with a note that says what you fixed. A dead letter means a customer commitment is stuck; the note is how the next person knows it isn't stuck anymore.

---

## Chapter 6 · Managing Memory

Memory is the approved knowledge repository. Its page states the contract on the tin: answers come only from approved documents and always carry citations; anything else is refused. Nothing an agent later says is allowed to be better-sourced than what you approved here.

### Registering documents and adding versions

Start with the **Register document** card: a title and the **Register** button create a document with a reference like `DOC-0001`. Then use **Add content to a document** — select the document, paste the full content (markdown or plain text) into the content area, and press **Add version**. The console hashes the content, splits it into chunks of roughly 800 characters cut on paragraph boundaries (never mid-sentence), and stamps each chunk with a citation id of the form `DOC-0001#v1#c3` (BR-MEM-001). The document's detail page shows the **Versions** table (version, truncated content hash, chunk count, created) and the **Citable chunks** list where each chunk is shown under its citation id, so you can see precisely what the knowledge base will quote.

### Reviewing and approving

A document with content sits in `under_review`, and the Decide column of the Documents table shows **Approve** and **Reject** buttons for members with the approval role; approving charges 4 review units. Only chunks of the latest approved version are citable as evidence (BR-MEM-002); a rejected document contributes nothing. An approved document shows an **Unlist** button, which is a reject action that removes it from citable evidence if it later turns out to be wrong. On the document detail page, **Archive document** removes the document from citable evidence permanently — the page warns you before you commit. Unlist when a newer version supersedes the old; archive when the knowledge should never be cited again.

### Asking the knowledge base

The **Ask the knowledge base** card takes a question and answers from approved chunks using transparent lexical scoring: 70% of the score is question coverage and 30% specificity, and an answer counts as supported only when the best chunk scores at least 0.34 and covers at least half the question's tokens (BR-MEM-003). A supported answer joins up to five chunk contents and ends with a sources line of citation ids. An unsupported question gets a refusal, quoted here exactly:

> I cannot answer this from approved knowledge. No approved document provides sufficient evidence for this question, and I will not improvise. Add or approve a document covering it, then ask again.

The refusal is the feature (BR-MEM-004): the console would rather say nothing than invent something. The **Recent answers** list shows your last questions with their status badge and the answer text, so a daily canary question — one whose answer you know — tells you within seconds whether approved knowledge still resolves to citations.

---

## Chapter 7 · Managing Capacity and Spend

Two budgets govern the console: review units for human attention and dollars for AI spend. The Capacity & Spend page shows both as cards with progress bars, and both statuses feed gate checks, so a budget problem stops releases before it stops you.

### Review units

Seven governance activities charge review units against the daily budget, recorded in an append-only review ledger:

| Activity | Units charged |
|---|---|
| **sentence_approval** | 5 |
| **sentence_rejection** | 2 |
| **document_review** | 4 |
| **dead_letter_review** | 8 |
| **gate_override** | 3 |
| **handover_rehearsal** | 10 |
| **reserved_action_authorization** | 5 |

The charge happens before the action is accepted (BR-CAP-002): if the charge would exceed the daily budget the console rejects the action with a capacity error rather than letting the budget silently overrun, and the API answers 429. One documented nuance matters in practice: a decision that already succeeded is not rolled back if its charge fails afterwards — the ledger never shows a unit charge for work that did not happen, but it also never undoes work that did. The **Review units today** card draws the day's progress bar against the budget and marks the warn threshold ("35/100 units · warn at 80" with defaults); status reads ok, warn or exceeded. When the day reads exceeded, the correct response is to stop governance work, not to raise the ceiling mid-day.

### Spend

The **Spend today** card shows recorded spend against the daily ceiling — "$12.50 of $50.00 ceiling · month to date $203.10" — with the warn band drawn from the spend warning ratio (default 0.8, so warn from $40.00). Beneath the bar, the **By provider** line attributes the day's spend per provider, which is how you notice a provider quietly costing more than the others. Spend becomes visible when you record it: the **Record a cost entry** form takes a provider (for example `openai`), an optional model (for example `gpt-5.1`), an amount in dollars such as `1.25`, a currency (default USD) and a note. Amounts are stored as integer micros — one unit is 1,000,000 micros — and never as floating-point numbers, so a recorded $1.25 is exactly $1.25 (BR-CAP-004). Recording costs is a daily habit, not bookkeeping archaeology: the ceiling only protects you if the numbers under it are current.

---

## Chapter 8 · Runbooks and Handover

The Handover module answers one question with evidence instead of optimism: if you disappeared today, could someone else run this company tomorrow? Its page is titled "Handover & continuity" and its description sets the rule: readiness is computed from evidence, never claimed.

### Writing and publishing runbooks

A runbook is markdown with `- [ ]` checklist lines; those lines become a reheasurable checklist. The **New runbook** card takes a title, a "When to use this" description, and the markdown body — the placeholder itself shows the shape: a recovery procedure whose steps are `- [ ] verify breaker state`, `- [ ] reset breaker`, `- [ ] requeue dead letters`. Press **Draft runbook** and the runbook appears with a reference like `RB-0001`, its checklist items extracted and counted. Until you press **Publish**, the runbook does not count toward readiness; publishing is what turns your notes into a company asset.

### Rehearsing

A published runbook with at least one checklist item shows a rehearsal form on the card: one checkbox per checklist item, a **Rehearsal notes / evidence** area, and a **Record rehearsal** button. Walk the procedure for real, tick each step as you complete it, and write what you observed — timings, surprises, things the runbook got wrong. Recording charges 10 review units and stores the rehearsal with an outcome of pass or issues_found depending on what the notes and ticks support; the card then shows "last rehearsed <date>" and the rehearsal count. Rehearsals older than 30 days stop counting toward readiness, so the form is designed to be used regularly, not once.

### Readiness and completing a handover

The **Handover readiness** card at the top of the page computes seven criteria from verifiable facts and shows each with a detail line and an ok/fail badge: at least one published runbook; a published runbook rehearsed within 30 days; rehearsal evidence collected (at least one rehearsal in the last 30 days); standing instructions approved and current; no unresolved dead-letter tickets; operating settings documented; and the audit chain verifying intact. The **Mark settings as documented** button sets that one criterion when your Settings page values are written down somewhere a successor can find. Pressing **Start handover** (recipient name and optional contact) creates a handover record with a reference like `HND-0001`; its **Complete** button stays blocked until every criterion is satisfied (BR-HND-001) — the console will not let you declare continuity done that you have not demonstrated. When the card finally reads "READY — operational continuity is demonstrated", completing the handover is a formality, which is the point.

---

## Chapter 9 · Audit and Evidence

Everything you did in the previous chapters was written down at the moment it happened. The Audit & Evidence page is where the record lives: an append-only hash chain of every governance mutation, appended in the same transaction as the change itself (BR-AUD-002), so the audit log cannot lag behind reality.

### Reading the chain

Each audit event carries a sequence number (a global counter; chains are read per tenant), the event type, the actor (human, agent or system, with identity), a human-readable summary, the resource it touched, and an entry hash — a SHA-256 over the event's canonical form including the previous event's hash (BR-AUD-001). The first event commits to a genesis previous-hash of 64 zeros. The **Chain integrity** card recomputes every entry on the tenant chain and checks the linkage; on success it shows an ok badge and "Chain intact — no gaps, no tampering detected." with the number of entries verified. If verification ever fails, the card names the broken sequence and the reason — treat that as an incident, not a display glitch (the operations guide's failure-handling section describes the response: freeze writes with shutters, identify `brokenAtSeq`, restore a consistent backup, and record the incident in a rehearsal's notes).

### Searching events

The search box ("Search event type, summary or resource id…") filters the last 100 events by event type, summary or resource identifier, which makes "what happened to TIK-0003" a one-click question. The event table lists Seq, Event (the type), Actor (type and identity), Summary, Entry hash (first twelve characters, truncated for display) and When. Actor types are worth a glance whenever you audit: human events name the member who acted, agent events are what the automation did, and system events — like the lazy expiry of an outdated Sentence — happened without either.

### Exporting evidence

The page header carries two buttons. **Export JSON bundle** downloads the audit export as a JSON file: a manifest with record counts and the chain digest, all domain records, and the full audit chain. **Export ZIP bundle** downloads a ZIP containing the same manifest and JSON bundle plus an operational markdown pack and a README with the chain digest and verification instructions. The weekly rhythm in Chapter 11 makes the ZIP a habit precisely because evidence stored only inside the system proves nothing after the system is gone; the digest printed in the README is what lets an outsider verify that the archive they hold is the archive you exported.

---

## Chapter 10 · Human-Reserved Actions

Three verbs — send, delete and pay — are reserved to humans. An agent, an automation, or any API caller may *request* one; only a human may *authorize* it, by typing an exact phrase; and only then may a human *execute* it (BR-RES-001, BR-RES-002). The Reserved page states the rule at the top: these actions "can never be executed by an agent."

### Requesting

The **Request a reserved action** card takes the action from a selector (send: dispatch an approved outbound message on behalf of the company; delete: permanently remove a governed record; pay: commit a monetary transfer above the automated threshold), a resource type (for example `ticket` or `invoice`), and a resource id (for example `INV-2026-001`). Pressing **Create request** creates the request in pending status and the page shows the exact confirmation phrase it generated — the verb, the resource type and the resource id joined in capitals, such as `PAY INVOICE INV-2026-001`. Because the phrase binds verb, resource type and resource id, a stale phrase for one resource cannot authorize another (BR-RES-003). Requests themselves expire after 24 hours.

### Authorizing, denying, executing

The Requests table lists each request with its action, target, the confirm phrase, status, requested time, and a Manage column. While pending, a human sees a "type phrase exactly" input with an **Authorize** button and a separate **Deny** button. Authorization succeeds only when the typed phrase matches character for character; a mismatch is rejected with the expected phrase echoed back, and authorization charges 5 review units. Denial closes the request permanently as denied. An authorized request then shows an "effect summary" input with an **Execute** button: execution requires the authorized status and an unexpired window — the authorization TTL is 24 hours — and what execution actually does is an integration point where your real provider call is wired in; the summary you type is what the audit records as the effect (BR-RES-004). Every transition — request, authorize, deny, execute, expiry — is audited with the human actor named.

---

## Chapter 11 · Daily Operating Procedure

This chapter aligns the console with the house rhythm in `docs/operations-guide.md`: ten to twenty minutes daily, half an hour weekly. The point of the rhythm is not ritual; it is that each pass catches a class of failure while it is still cheap.

### Daily (10–20 minutes)

Start on Overview, because the four tiles are the day's triage. Review units should read ok — exceeded means governance work pauses today, by design. Read the spend tile against your ceiling. Look at the Queue tile: investigate any dead-lettered count above zero immediately, because a dead letter is a stuck customer commitment. Note whether the Sentences tile shows anything awaiting approval.

Then work the queue. Open the Queue page's Dead letters tab, read each failure reason, fix the root cause, and **Requeue** with a note saying what you fixed. If a provider is misbehaving, **Engage shutter** for that ticket type with a reason, and release it when resolved. **Reset** a breaker only after you understand what tripped it.

Next, decide anything pending. On Sentences, open each `pending_approval` Sentence and approve or reject with a rationale — remember that approvals charge 5 units and require your reviewer or owner hat. On Memory, approve documents that finished review, and ask one canary question whose answer you know; a supported answer with a citation means approved knowledge still resolves.

Finish on Audit and confirm the integrity card says **Chain intact**. That single badge is the day's proof that every step above actually happened the way you remember it.

### Weekly (30 minutes)

Once a week, run one gate with current test and build evidence — tick "all tests passed" only if it is true this week, and enter the real test count. Review the Handover readiness card and keep at least one rehearsal inside the last 30 days; if none is fresh, walk a runbook and **Record rehearsal** with notes. Download the **Export ZIP bundle** and store it off-platform — the chain digest in its README is your external proof. Finally, read the Capacity page's provider attribution and cost entries and ask whether any provider's share of spend changed for a reason you can name.

### Standing limits

Three limits hold at all times. Do not edit database rows manually — every governed change must go through the console or the API so the audit chain stays intact. Do not share member identities — every audit event names exactly one actor, and shared logins make the chain unattributable. Keep one tenant per company — tenancy is the isolation boundary for every record in the system.

---

## Chapter 12 · Troubleshooting

Most problems the console can give you fall into a small set, and nearly all of them are the governance machinery doing its job. The signs to recognize:

- **The sign-in page lists no members** ("No members found…") — the database is empty or unreachable; run the migration and seed (see the Quick Start).
- **A page answers with a role error** — you are signed in as a member whose role cannot do that action; approve as Robin Reviewer or Alex Founder, not as Sam Operator.
- **An approval or review is refused with a capacity error** — the day's review budget is spent; the correct response is to stop, not to raise the ceiling mid-day.
- **A ticket stops retrying** — it reached its dead letter; recover it from the Dead letters tab after fixing the cause.
- **Tickets of one type stop claiming** — the breaker is open or a shutter is engaged; check the Breakers & shutters tab.
- **Memory answers "I cannot answer this from approved knowledge…"** — the question is unsupported; approve a document covering it and ask again.
- **A gate verdict is fail** — fix the underlying check; fail can never be overridden.
- **Authorize rejects your phrase** — the typed confirmation must match the phrase shown on the request, exactly.
- **An export or verify shows BROKEN at seq N** — freeze writes and follow the chain-incident response in Chapter 9.
- **A ticket create or API retry answers 409 idempotency_conflict** — the same idempotency key was reused with a different payload; use a fresh key.
- **An approved Sentence vanished from approved status** — it passed its expiry date; renew it.
- **Settings won't save** — only the owner role can write settings, and the review-unit JSON must parse.

The companion file `publications/user-guide/troubleshooting.md` expands each of these into symptom, likely cause, step-by-step resolution and the audit trail to check.

---

## Chapter 13 · Glossary

These are the canon's terms, used exactly as defined throughout the console and its documentation.

| Term | Definition |
|---|---|
| **Sentence** | A versioned, hash-identified standing instruction that governs what agents may do. The primary object of the Sentences module. |
| **Version** | One immutable snapshot of a Sentence or Document's content. Every content change creates a new version (v1, v2, …); versions are never edited. |
| **Approval** | The decision record binding a specific version and content hash of a Sentence, with decision, rationale and reviewer. |
| **Gate** | A named set of checks evaluated together to decide whether something may proceed. |
| **Gate run** | One evaluation of a gate, storing per-check results and the evidence used. |
| **Check** | A single named condition inside a gate, such as tests pass or audit chain intact. |
| **Verdict** | A check's or run's outcome: pass, warn or fail. Missing evidence reads as skipped (counts as pass); unknown check types fail closed. |
| **Override** | The recorded human decision to proceed past a warn verdict, allowed only with a written rationale. Fail verdicts cannot be overridden. |
| **Ticket** | A durable customer commitment in the queue, with a type, priority and retry budget. |
| **Attempt** | One execution try of a ticket, numbered from 1. |
| **Retry** | A re-execution of a failed ticket within its max-retries budget, separated by exponential backoff. |
| **Dead letter** | A ticket whose attempts exceeded its retry budget. It is kept, never deleted, and can be recovered once. |
| **Circuit breaker** | A per-ticket-type protection that opens after 5 consecutive failures, blocks claims during a 5-minute cooldown, then admits a single half-open probe. States: closed, open, half_open. |
| **Shutter** | A manual per-type kill switch that blocks all claims of that ticket type until explicitly released. |
| **Document** | A registered knowledge source in Memory, reviewed and approved before its content is citable. |
| **Document version** | One hashed, chunked snapshot of a document's content. |
| **Chunk** | A paragraph-boundary slice of a document version, about 800 characters, stored and cited individually. |
| **Citation id** | The address of one chunk, formatted `DOC-0001#v1#c3`, unique per tenant. |
| **Answer** | The Memory module's response to a question: supported (with citations) or refused_unsupported (a fixed refusal, no invented content). |
| **Review unit** | The unit in which human attention is budgeted; governance activities charge defined numbers of them. |
| **Budget** | The daily review-unit allowance; exceeding it rejects further charged actions for the day. |
| **Ceiling** | The daily spend ceiling in dollars; crossing its warn band warns, exceeding it stops. |
| **Cost entry** | One recorded AI cost with provider and model attribution, stored as integer micros. |
| **Runbook** | A markdown operating procedure whose `- [ ]` lines become a reheasurable checklist. |
| **Checklist item** | One `- [ ]` line extracted from a runbook's markdown. |
| **Rehearsal** | A recorded walk-through of a runbook, with per-item ticks, notes and an outcome of pass or issues_found. |
| **Handover** | A tracked transfer of operational control to a named recipient, completed only when readiness is proven. |
| **Readiness criterion** | One of the seven computed conditions (published runbook, fresh rehearsal, rehearsal evidence, approved sentence, no open dead letters, settings documented, chain verified) that gate handover completion. |
| **Audit event** | One append-only record of a governance change, with actor, payload and hashes. |
| **Chain** | The per-tenant sequence of audit events linked by hashes. Its first entry commits to a genesis previous-hash of 64 zeros; each entry stores seq, prev_hash and entry_hash. |
| **Idempotency key** | A caller-supplied key that makes repeated identical writes safe: the same key and payload replay the original result; the same key with a different payload is a conflict. |
| **Reserved action** | One of send, delete, pay — executable only by a human, after typed confirmation, never by an agent. |
| **Typed confirmation** | The exact per-resource phrase (for example `PAY INVOICE INV-2026-001`) a human must type to authorize a reserved action. |
| **Member** | A named human identity in a tenant, with a display name, email and role. |
| **Role** | A member's authority level: auditor, reviewer, operator or owner, enforced on every action. |
| **Tenant** | The isolation boundary for all data; every row and every audit chain belongs to exactly one tenant. |

---

## Chapter 14 · Frequently Asked Questions

**Why can't I approve a sentence even though I'm the founder?**
Because you are signed in as a member whose role is operator (Sam Operator). Approvals require the reviewer or owner role explicitly — this is the console's accountability boundary, not a permission bug. Sign out and sign in as Alex Founder or Robin Reviewer.

**What exactly happens when the review budget runs out?**
The next charged action is rejected with a capacity error, and the API answers 429. Nothing is rolled back, nothing is charged retroactively; the day simply stops accepting governance work until the budget resets. Raising the ceiling mid-day is possible for an owner but is the wrong response — the budget exists to make attention scarcity visible.

**I revised an approved sentence and now it says draft. Did I lose the approval?**
No — you triggered the designed behavior. Revision creates version v(N+1), resets status to draft and clears the approved hash, because the old approval covered the old hash (BR-SEN-004). Resubmit and re-approve the new version; the version history and old approval record remain intact.

**Can I edit an existing version or fix a typo in the hash?**
Never. Versions are immutable, and the hash is derived from the content, so "fixing" either would break the identity the whole system trusts. Create a new version with a change note explaining the correction.

**What does the drill (fail) checkbox actually do?**
It makes the next worker tick simulate failures instead of executing tickets. This lets you rehearse the failure path — retries, backoff, breaker trip, dead letter — with full audit records, without touching a real customer commitment. Uncheck it for real work.

**Why did my breaker reset itself to half_open and then go open again?**
That is the breaker working as designed. After 5 consecutive failures it opens for a 5-minute cooldown, then admits exactly one probe ticket; probe success closes it, probe failure reopens it. If it reopens, the underlying failure is not fixed — investigate before pressing Reset.

**Can I recover a dead letter more than once?**
No. Recovery requeues the ticket once, with a fresh attempt budget and your note recorded in the dead-letter row; the row then shows Recovered. There is no delete path — a dead letter is evidence.

**Why did Memory refuse to answer a question it "should" know?**
The support threshold is deliberately conservative: the best chunk must score at least 0.34 and cover at least half your question's tokens. If it refused, either no approved document covers the question yet, the covering document is not approved, or your question is phrased far from the document's words. Approve the content and ask again.

**How do I change what each activity charges in review units?**
Settings page, owner only: edit the **Review-unit costs (JSON)** field, for example `{"sentence_approval": 5, "handover_rehearsal": 10}`, and press Save settings. The change is audited and applies to subsequent actions immediately.

**I lost the confirmation phrase for a reserved action. Can I guess it?**
You don't need to guess: the phrase is shown on the request row ("confirm: PAY INVOICE INV-2026-001") and after creating a request. It is a deterministic function of verb, resource type and resource id — but it must be typed exactly, and authorization expires 24 hours after the request is created.

**Can an agent authorize a reserved action if a human asked it to?**
No. Any actor may request, but authorization is human-only; agent and system actors are rejected outright (BR-RES-002). That asymmetry is the whole point of the reserved lifecycle.

**My gate run failed. Can I override it like the warn last week?**
No. Only warn verdicts are overridable, with a rationale; fail never is. Fix the failed check — the tests, the build, the chain, the budget, whichever failed — and run the gate again.

**What is inside the ZIP export?**
A manifest with counts and the chain digest, the full JSON bundle (domain records plus the audit chain), an operational markdown pack, and a README with verification instructions. Store it off-platform weekly; it is your evidence if the platform itself is ever in question.

**Does the hash chain cover everything in an audit event?**
The payload and identity fields are hashed and therefore tamper-evident; the human-readable `summary` text is not hashed. A tampered summary would not break verification — one documented limitation to know when reading exports (see Chapter 15).

**Why did my sentence's status change without me doing anything?**
Approved sentences past their `expires_at` are lazily expired when lists are read, audited with actor system (BR-SEN-005). Renew the sentence to extend its life.

**Why did creating the same ticket twice not make a duplicate?**
Ticket creation is idempotent: the same tenant, idempotency key and payload replays the original ticket (`replayed: true`), and the same key with a different payload is rejected with 409 (BR-IDM-001, BR-IDM-002). Via the API, write endpoints accept an `Idempotency-Key` header for the same protection.

---

## Chapter 15 · Limitations

Honest limits are part of the product. The canon (§8) fixes the non-goals for v1, and this chapter states them so no one expects capabilities the console does not have.

**No provider integrations.** The ticket executor and the reserved-action effect are integration points: running a worker tick and executing a reserved action return summaries and write full audit records, but they do not call a real email, payment or hosting provider. Wiring a real provider is the documented extension work, not a hidden default.

**No embeddings or vector search in Memory.** Answering is transparent lexical scoring — 70% question coverage, 30% specificity, thresholds 0.34 and 0.5. That makes every answer explainable and every refusal honest, but it will not paraphrase-match the way an embedding index might. Covering a topic in an approved document, in words close to how you will ask about it, is the operator's craft.

**No multi-tenant UI switching.** One member belongs to one tenant; tenants are isolated by construction, and there is no tenant picker to cross them. Companies that need a second tenant create a second membership deliberately.

**No automated member provisioning from Clerk.** Signing in through Clerk authenticates you, but membership — who exists, with which role, in which tenant — is an explicit, auditable insert by the owner. New teammates appear because a human added them, not because they signed in.

**No horizontal worker scaling guarantee on PGlite.** The embedded PGlite driver exists for tests and offline runs; it is in-memory and per-process, and the worker's locking guarantees target pooled Postgres. Production queue work belongs on a real PostgreSQL URL (Neon or equivalent).

**Two documented integrity caveats.** First, the audit chain's entry hash covers the payload and identity fields but not the human-readable summary; summary text could in principle be altered without breaking verification, so treat payload fields and exports as the authoritative record. Second, self-approval is a residual risk in a one-person company: the console allows the founder to approve their own sentences and records the fact (`selfApproval` in the audit payload), because refusing would make the single-operator workflow impossible — the mitigation is the recorded flag, the reviewer role when a second person exists, and the rehearsal-and-export habits that put decisions in front of other eyes.

**Planned (not implemented in v1):** real provider integrations, embedding-based retrieval, tenant switching in the UI, automated provisioning from Clerk, and worker scaling on the embedded driver. When any of these ship, the canon is regenerated first and this guide is updated to match — never the other way around.
