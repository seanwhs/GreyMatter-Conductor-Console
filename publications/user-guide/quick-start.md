# Greymatter Conductor Console — Quick Start: Zero to First Approved Sentence

| Field | Value |
|---|---|
| **Title** | Greymatter Conductor Console — Quick Start: Zero to First Approved Sentence |
| **Version** | 1.0 |
| **Publication date** | 2026-12-28 |
| **Status** | Reviewed |
| **Intended audience** | The founder/operator installing and running the console for the first time |
| **Scope** | One continuous walkthrough: install, migrate, seed, sign in, create and approve a Sentence, create and run a Gate, ask Memory a question, verify the audit chain |
| **Revision history** | See below |

| Version | Date       | Status   | Notes                     |
|---------|------------|----------|---------------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication       |

**Learning objectives.** By the end of this walkthrough you will have a running console, one approved Sentence, one evaluated Gate, one answered Memory question with citations, and a verified audit chain.

**Prerequisites.** Node.js 20.9.0 or newer (`node --version` to check), npm, and about fifteen minutes. No external services are required to boot the console; one decision about the database is explained in Step 3.

**Completion checklist.** You can name your role in the sidebar footer; SEN-0001 shows status approved; GAT-0001 has a run with a verdict; a Memory answer carries a citation id; the Audit page says Chain intact.

---

All commands are run from the repository root, `greymatter-conductor-console/`.

### Step 1 — Install dependencies

```bash
npm install
```

This installs Next.js 16, Drizzle ORM, the embedded PGlite driver and everything else the console needs. It takes a couple of minutes the first time.

### Step 2 — Create your environment file

```bash
cp .env.example .env
```

This step is optional only in the strictest sense: the dev server reaches the database through variables in `.env` (or equivalents exported in your shell), so without it the first page load fails with a `DATABASE_URL is not set` error. Copy the template and then make the one decision in Step 3.

### Step 3 — Choose the database mode

Open `.env` and pick one of the two supported modes.

**Persistent mode (recommended; needed for this full walkthrough).** Set `DATABASE_URL` to any PostgreSQL instance — a free Neon database, or a local Postgres. Data survives across commands and restarts, so the migrate, seed and dev steps all share one database. This is the mode production uses.

**Embedded mode (no external service).** Uncomment the line `GM_DB_DRIVER="pglite"`. The console then runs on an in-memory Postgres embedded in the app — nothing external to install, and this is exactly how the automated test suite and `npm run smoke` run. Know the boundary before you choose it: PGlite lives inside a single process. `npm run db:migrate` and `npm run db:seed` each run in their own process, so their data dies when they exit — and `npm run db:seed` on a fresh PGlite fails with `relation "tenants" does not exist` because the migration happened in a different process. Embedded mode is therefore for smoke tests and offline checks, not for this walkthrough. Use persistent mode for the remaining steps.

### Step 4 — Create the schema

```bash
npm run db:migrate
```

You should see `Migrations applied.` — all 28 tables now exist.

### Step 5 — Seed the demo tenant

```bash
npm run db:seed
```

This creates the tenant **Demo One-Person Company** with four members — Alex Founder (owner, `founder@demo.test`), Sam Operator (operator), Robin Reviewer (reviewer), Ari Auditor (auditor) — plus an agent named Support Copilot and a starter gate **GAT-0001 — Release readiness (starter)** with all six checks. Seeding is idempotent: running it again skips. The console prints each member's id; you do not need them for the UI walkthrough.

### Step 6 — Start the console

```bash
npm run dev
```

Open `http://localhost:3000`. Unauthenticated, you are redirected to the sign-in page.

### Step 7 — Sign in as the owner

Because Clerk is not configured locally, the page "Sign in — Greymatter Conductor Console" lists the four seeded members as buttons, each with a role badge. Click **Alex Founder (founder@demo.test)**. The Overview page greets you ("Good session, Alex Founder"), and the sidebar footer shows your name, email and `OWNER · DEMO ONE-PERSON COMPANY`. Check the four tiles: sentences approved/pending, review units today, spend today, and the queue.

### Step 8 — Create a Sentence

Go to **Sentences**. In the **New sentence** card, fill in:

- **Title:** `Support reply policy`
- **Statement:** `Always answer support tickets within one business day; never promise refunds without owner approval.`
- **Domains:** `support,billing`
- **Permitted tools:** `email.send,docs.search`
- **Environment:** leave `production`
- **Expires:** leave empty

Press **Create draft**. The table now lists `SEN-0001` with status draft.

### Step 9 — Submit for approval

Click the `SEN-0001` reference to open the detail page, then press **Submit for approval**. Status changes to `pending_approval`, and the Actions card now offers Approve and Reject — but as Alex Founder you could approve yourself. Don't: prove the boundary instead.

### Step 10 — Approve as a second member

Press **Sign out** in the sidebar footer. On the sign-in page click **Robin Reviewer (reviewer@demo.test)**, open **Sentences**, then `SEN-0001`. Type a rationale in the **Approval rationale** field (for example "Policy is concrete, bounded and testable.") and press **Approve**. The status badge turns approved, the Statement card shows the **Approved hash**, the Approval record table gains Robin's decision — and 5 review units are charged against today's budget (visible on the Capacity page). Note that Sam Operator could not have done this: approvals require the reviewer or owner role.

### Step 11 — Evaluate the starter gate

Sign out, sign back in as **Alex Founder**, and open **Gates**. The seeded **GAT-0001 — Release readiness (starter)** is already listed. In the **Evaluate a gate** card it is selected by default; leave **all tests passed** and **production build succeeded** ticked and the test count at its default, then press **Run evaluation**. The run appears in **Recent runs** with a verdict of pass, warn or fail — computed live for audit chain, budget, review capacity and knowledge checks from system evidence, and from your ticked evidence for tests and build. If a check warns, the run can be overridden with a rationale; a fail can never be overridden.

### Step 12 — Register, fill and approve a document

Open **Memory**. In **Register document**, title it `Support SLA` and press **Register**. In **Add content to a document**, select the new document and paste a paragraph stating the support SLA, then press **Add version** — the content is hashed and chunked, and the detail page lists the chunks with citation ids like `DOC-0001#v1#c3`. Sign out, sign in as **Robin Reviewer**, open **Memory**, and press **Approve** on the document's row (charges 4 review units). Only now are its chunks citable evidence.

### Step 13 — Ask the knowledge base

Back on **Memory** (any role can ask), type in **Ask the knowledge base**: `What is our support SLA?` and press **Ask**. A supported answer quotes the approved chunk and ends with a `Sources: DOC-0001#v1#c1` style line. If you ask something no approved document covers, the console refuses with "I cannot answer this from approved knowledge…" — that refusal is the product working as designed.

### Step 14 — Verify the audit chain

Open **Audit**. The **Chain integrity** card should read **Chain intact — no gaps, no tampering detected.** and name the number of entries verified. In the event table you will find the sentence creation, submission and approval, the gate run, the document approval and your question — each with its sequence number, actor and entry hash. Press **Export ZIP bundle** to keep the first evidence archive of your new company.

---

You have completed the loop: instruction, approval, gate, knowledge, evidence. From here, the daily rhythm lives in `publications/user-guide/daily-operations.md`, the full module reference in `Greymatter-User-Guide.md`, and fixes for anything that went sideways in `troubleshooting.md`.
