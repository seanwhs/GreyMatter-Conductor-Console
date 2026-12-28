# Greymatter Conductor Console — Security Architecture Guide

| Field | Value |
|---|---|
| **Title** | Greymatter Conductor Console — Security Architecture Guide |
| **Version** | 1.0 |
| **Publication date** | 2026-12-28 |
| **Status** | Reviewed |
| **Intended audience** | Engineers deploying, extending, or auditing the console; security reviewers assessing the v1 posture |
| **Scope** | The security behavior of Greymatter Conductor Console v1 as implemented — identity, authorization, tenant isolation, audit integrity, reserved-action controls, AI-agent boundaries, and residual risks. This document describes what the code does, not what a security product would promise. |

Revision history:

```text
| Version | Date       | Status   | Notes                     |
|---------|------------|----------|---------------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication       |
```

This guide is grounded in the canon (`publications/SYSTEM-REFERENCE.md`) and the implementation files it cites. Every control described here exists in the repository; every limitation is a limitation of that code, stated plainly. No claims of certification or compliance with any external standard are made or implied.

---

## Part I — Foundations

### 1. Security objectives

The console governs an AI-operated company, and its security objectives are ranked: when two controls conflict, the higher objective wins.

1. **Human control of consequential actions.** The reserved actions — `send`, `delete`, `pay` — may be requested by any actor, including agents, but only a human may authorize them, by typing an exact per-resource confirmation phrase, and only then may they be executed within a bounded window (BR-RES-001..004 in `src/core/reserved-actions.ts`, `src/services/reserved.ts`).
2. **Tamper-evident history.** Every consequential mutation appends an entry to a per-tenant SHA-256 hash chain in the same database transaction as the mutation (BR-AUD-001/002 in `src/core/audit-chain.ts`, `src/services/audit.ts`).
3. **Tenant isolation.** Every business table carries a `tenant_id`, and every query is scoped to the acting member's tenant.
4. **Least privilege by role.** Four ranked roles — auditor, reviewer, operator, owner; every mutation names the minimum role (`src/lib/auth.ts`). Approvals carry an additional restriction beyond rank.
5. **Refusal over improvisation.** Questions the approved knowledge cannot support are refused with a fixed refusal text, never answered with invented content (BR-MEM-004 in `src/core/memory-engine.ts`). Unknown gate check types fail closed (BR-GAT-001).
6. **Fixed-precision money.** All amounts are integer micros (1 unit = 1,000,000 micros); float inputs are rounded at the boundary and non-integer micros are rejected (BR-CAP-004).

The ordering is load-bearing. Objective 1 is why an agent holding a full member session still cannot authorize its own reserved-action request: the human-only rule is an actor-type boundary, not a permission rank can grant. Objective 2 is why audit events are written transactionally — an audit trail that can be lost independently of the mutation is a weaker form of history.

### 2. Threat model summary

The protected assets: governance-record integrity (Sentences, Approvals, gate results, handovers); the audit chain as the evidentiary record; tenant-data confidentiality; the human-only boundary on consequential actions; and the review budget that meters automated consumption of human attention. The adversaries considered in v1:

- **An outsider with network reach** — unauthenticated access attempts, API probing, exploitation of any misconfiguration.
- **A compromised or misdirected AI agent** — holds legitimate credentials, follows injected instructions, tries to exceed its sentence-governed scope or trigger consequential actions.
- **A curious or malicious member** — holds a real session and attempts to exceed its role or read across tenants.
- **A knowledge-poisoning document author** — supplies a misleading document hoping it becomes citable evidence.
- **A database-level attacker or insider** — direct read/write access to PostgreSQL, bypassing the application. The strongest adversary the design takes seriously, and the one for which it is weakest (Sections 13–14, 22).
- **A careless operator** — not adversarial, but the source of real incidents: wrong resource confirmed, wrong shutter released.

Out of scope for v1: physical provider security, attacks against Clerk or Neon themselves, and client-side attacks beyond what session-cookie attributes mitigate. Part VI enumerates 26 concrete threats with controls and residuals.

### 3. Trust boundaries

The console has three hard boundaries and two soft ones. The **network-to-application boundary** is the Next.js server: everything inside it — route handlers, the service layer, the pure engines — runs in a trusted runtime, and everything outside (browsers, agent runtimes, cron schedulers) must present credentials. With Clerk configured, `src/middleware.ts` routes console pages through `clerkMiddleware` and `auth.protect()`; API routes enforce authentication inside `withApi` (`src/lib/api.ts`), resolving an actor from a Clerk session or, as a development fallback, from the `x-dev-member-id` header.

The **application-to-database boundary** is the single pooled PostgreSQL connection (`src/db/index.ts`). The application holds one service credential; there is no per-request database identity, so all authorization happens in application code and tenant scoping is a property of the queries, not of the database (Section 7).

The **console-to-agent boundary** is conceptual but real: agents are external processes the console neither executes nor sandboxes, reaching the console through the same authenticated API surface as humans. The boundary is enforced by actor-type checks (reserved actions), role checks (approvals), and budget checks — not by runtime isolation, because there is none. The two soft boundaries are the **integration points** (the ticket executor and reserved-action effect: callbacks returning summaries in v1, not shipped provider integrations, canon §8) and the **export boundary**, where evidence deliberately leaves the platform.

```mermaid
flowchart LR
    subgraph untrusted["Untrusted zone"]
        BR["Operator browser"]
        AG["AI agent runtime"]
        CR["Cron scheduler"]
    end
    subgraph idp["Identity provider (Clerk)"]
        SESS["Session verification"]
    end
    subgraph app["Console trust boundary (Next.js server)"]
        MW["middleware.ts — clerkMiddleware, auth.protect()"]
        AUTH["getActor / getApiActor (src/lib/auth.ts)"]
        API["API routes — withApi: Zod, roles, idempotency"]
        SVC["Service layer — tenant-scoped queries"]
    end
    DB[(Neon PostgreSQL — per-tenant rows)]
    EXT["Integration points (executor, reserved-action effect)"]

    BR -- "HTTPS + Clerk session" --> MW
    AG -- "HTTPS + authenticated API call" --> MW
    CR -- "authenticated POST /api/queue/tick" --> MW
    MW --> AUTH
    SESS -.-> AUTH
    AUTH --> API --> SVC --> DB
    SVC -- "callbacks, integration point" --> EXT
```

Figure 1: Security trust boundaries. Browsers, agents, and schedulers must present credentials; the database is reached only through the service layer; integration points are called by the console, never the reverse.

What to notice: agents and cron cross the same boundary as human browsers — no agent back door, no unauthenticated path into the service layer, and identity verification delegated to Clerk rather than reimplemented.

---

## Part II — Identity, authentication, authorization, and isolation

### 4. Identity management

Greymatter separates **identity** (who you are according to an identity provider) from **membership** (what you may do inside one tenant). The `members` table joins the two: each row carries an `external_id` (the Clerk user id, or a deterministic dev id), an email, a display name, a role, and exactly one `tenant_id` (`src/db/schema.ts`).

Authentication resolves a Clerk user id, but authentication alone admits nobody. `loadMemberByExternalId` (`src/lib/auth.ts`) looks up the member row by `external_id`; a Clerk user with no member row resolves to `null` and the request is not admitted. Membership is an explicit, auditable decision: canon §8 lists automated member provisioning as a non-goal, so a member exists only when someone inserts the row, and the role on that row is the role the person gets. There is no self-service path from "I have a Clerk account" to "I have a role."

The resolved **Actor** — member id, email, display name, role, tenant id, tenant name — is the single identity object threaded through every server component, server action, and API handler. One member maps to one tenant (canon §8 lists multi-tenant UI switching as a non-goal); tenants are isolated by construction, not by a tenant picker.

```mermaid
sequenceDiagram
    participant C as Client (browser or API)
    participant MW as middleware.ts
    participant A as getActor / getApiActor (src/lib/auth.ts)
    participant K as Clerk
    participant M as members table

    C->>MW: Request with Clerk session cookie
    MW->>MW: clerkMiddleware; auth.protect() on console routes
    MW->>A: Forward request
    A->>K: auth() — resolve userId from session
    K-->>A: userId (or null)
    A->>M: SELECT member WHERE external_id = userId
    alt No member row
        M-->>A: empty result
        A-->>C: null actor — 401 (API) or redirect to /sign-in (UI)
    else Member row exists
        M-->>A: member row (role, tenant_id)
        A-->>C: Actor: memberId, role, tenantId
    end
```

Figure 2: Identity and authentication flow. A verified Clerk session produces a user id; only a matching member row turns that id into an actor with a role and a tenant.

What to notice: the two-step resolution is the membership gate — the session proves identity, and the `members` lookup decides whether that identity was ever admitted. An attacker who creates a Clerk account on the same instance gains nothing without a member row.

### 5. Authentication

With `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` set, the console uses Clerk sessions. Console routes are protected in middleware; API routes resolve the actor through `auth()` in `getApiActor` (`src/lib/auth.ts`); session lifecycle (rotation, expiry, revocation) is Clerk's, not the console's.

Without Clerk keys — local development and tests — the console falls back to a deterministic dev identity provider:

- **UI path:** `/sign-in` lists the seeded members (via `findDevMembers`); selecting one calls `devSignInAction` (`src/app/actions/session.ts`), which sets the `gm_dev_member` cookie — `httpOnly`, `sameSite: "lax"`, `path: "/"`, `maxAge` 30 days — and writes an `auth.dev_sign_in` audit event with `actorType: "human"`.
- **API path:** a client sends `x-dev-member-id: <memberId>`; `getApiActor` resolves the member row by primary key. This is how tests and scripts act as a member.

**Honest assessment of the dev fallback.** It is safe in three situations: local or offline use, the automated test suite (`GM_DB_DRIVER=pglite`), and deployments where untrusted parties cannot reach the server. It is unsafe on an internet-reachable production deployment, and the reason is visible in the code: `getApiActor` consults the `x-dev-member-id` header whenever no Clerk session resolves — including when Clerk *is* configured but the request carries no session, and when Clerk is misconfigured and `auth()` throws (the catch falls through rather than crashing). The same fall-through applies to the dev cookie in `getActor`. In that state, `x-dev-member-id` is a bearer credential for any member whose UUID the caller knows, and middleware passes requests through without protection. Member UUIDs are random and not enumerable through the API, so guessing is impractical — but they appear in audit payloads, and `GET /api/exports/audit` includes actor ids, so a leaked export or log becomes a roster of bearer tokens on a misconfigured deployment. The v1 mitigation is operational discipline: production configures Clerk, keeps member ids internal, and treats the dev path as test-only tooling; a code-level gate (honoring the fallback only when `GM_ENV` is not `production`) is listed in the Recommendations. Every dev sign-in writes `auth.dev_sign_in` to the audit chain, so use of the fallback leaves evidence. `GET /api/health` is the one public endpoint, exposing status, version, driver name, and time — nothing tenant-scoped.

### 6. Authorization

Authorization is role-based within the tenant, with a strict rank order: auditor (1) < reviewer (2) < operator (3) < owner (4). `ROLE_RANK` (`src/lib/auth.ts`) defines it, and `requireRole(actor, min)` throws `AuthorizationError` when the actor's rank is below the minimum. Every API route is wrapped in `withApi(minRole, handler, opts)` (`src/lib/api.ts`), which resolves the actor, returns 401 for anonymous requests, enforces the role, and only then runs the handler. Reads require auditor or better; writes require operator or better; settings changes and handover completion require owner. The auditor is read-only everywhere plus exports: an auditor can read everything and fails with 403 on any write.

Approvals are deliberately stricter than rank. `requireApprovalRole` rejects everyone whose role is not `reviewer` or `owner` — an operator outranks a reviewer but still cannot approve or reject a Sentence or Document (BR-SEN-003). The comment in `src/lib/auth.ts` names the reason: approvals are an accountability boundary, so the person who runs daily operations cannot approve their own or others' work. Authorization errors map to HTTP 403, never to silent success.

```mermaid
flowchart TD
    R["Request reaches API route"] --> P{"POST/PUT/PATCH?"}
    P -- "yes" --> V["Parse body, Zod validation (400 on failure)"]
    P -- "no" --> Q{"minRole = public?"}
    V --> Q
    Q -- "yes (/api/health)" --> H["Handler executes"]
    Q -- "no" --> A{"Actor resolved?"}
    A -- "no" --> E401["401 unauthenticated"]
    A -- "yes" --> B{"ROLE_RANK actor.role >= minRole?"}
    B -- "no" --> E403["403 forbidden"]
    B -- "yes" --> C{"Approval action and requireApprovalRole?"}
    C -- "role not reviewer/owner" --> E403
    C -- "reviewer/owner" --> D["Handler executes; mutation and audit event commit in one transaction"]
    D --> CAP{"Capacity charge (BR-CAP-002)"}
    CAP -- "over budget" --> E429["429 capacity_exceeded"]
    CAP -- "within budget" --> OK["Success; audit event appended"]
```

Figure 3: Authorization decision flow. Role rank, the approval-role restriction, and the budget check are three separate gates, each with its own error contract.

What to notice: the gates are independent — rank gets an operator into the endpoint, the approval-role check can still stop them at the approval boundary, and the capacity check can stop anyone at the budget boundary (429). No gate can be satisfied by satisfying a different one.

### 7. Tenant isolation

Every business table in `src/db/schema.ts` carries a `tenant_id` foreign key to `tenants`, including the audit chain, the idempotency keys, and the reserved-action requests. Isolation is enforced entirely in the service layer: every query composes `eq(table.tenantId, actor.tenantId)` with its other predicates, using the tenant bound into the Actor at authentication time. The actor's tenant comes from the member row — never from a request parameter — so a caller cannot name a tenant, only belong to one. Tenant-scoped resources that do not match produce "not found in this tenant" errors, mapped to HTTP 404, which makes cross-tenant probing indistinguishable from a resource that does not exist. Per-tenant uniqueness reinforces the model: idempotency keys are unique per `(tenant_id, key)`, citation ids like `DOC-0001#v1#c3` are unique per tenant, and each tenant has its own audit chain over the global `audit_events.seq` bigserial.

**No row-level security in v1.** The database enforces nothing: rows are protected because the application always qualifies its queries, not because PostgreSQL would refuse a cross-tenant read. The defense is concentration, not depth — the service layer is the single choke point through which all SQL flows, and the test suite exercises scoping against real SQL (52 integration tests on PGlite with real migrations). The residual risk is a forgotten predicate: one new query written without the tenant filter, or one `db.select()` called directly from a route handler bypassing the services, would leak across tenants silently. Row-level security with a `tenant_id` policy is listed as a Recommendation, not a shipped control.

```mermaid
flowchart TB
    ACT["Actor resolved at authentication: memberId, role, tenantId = T1"]

    subgraph T1["Tenant 1 rows"]
        S1["members, sentences, gates, tickets, documents… all tenant_id = T1"]
        A1["audit_events — chain of T1"]
    end
    subgraph T2["Tenant 2 rows"]
        S2["members, sentences, gates, tickets, documents… all tenant_id = T2"]
        A2["audit_events — chain of T2"]
    end

    ACT -- "every query: WHERE tenant_id = actor.tenantId" --> S1
    ACT -- "verify chain: loadAuditChain(tenantId)" --> A1
    ACT -. "no query path exists; foreign rows 404" .-> S2
    ACT -. "never reachable from actor.tenantId" .-> A2
```

Figure 4: Tenant-isolation model. The actor's tenant is fixed at authentication and becomes a predicate on every query; rows of other tenants are not filtered out — they are never queried.

What to notice: the dashed edges are the honest part of the diagram. Other tenants' rows are outside the application's query vocabulary entirely — there is no deny rule to point at, which is exactly why a single unscoped query would be dangerous.

---

## Part III — Platform security

### 8. Database security

Production runs on Neon PostgreSQL through the `postgres` driver, created with `prepare: false` (`src/db/index.ts`) for pooled and serverless connection handling. The connection string in `.env.example` specifies `sslmode=require`, so the driver URL enforces TLS to the database. The console maintains one cached client (`getDb` returns a module-level singleton): the application presents a single service credential, and there is no per-request database identity — a deliberate simplicity whose consequences are discussed in Sections 7 and 22.

The embedded PGlite driver exists for tests and offline development only (`GM_DB_DRIVER=pglite` or a `pglite:` URL prefix); it is an in-memory Postgres with no network listener. Canon §8 is explicit that no horizontal worker scaling is guaranteed on PGlite — it is not a production option, and treating it as one would silently remove TLS, persistence, and pooling from the deployment.

Migrations discipline: the schema evolves through drizzle-kit migrations checked into `db/migrations/` and applied by `db/migrate.ts`; the test suite runs the real migrations against per-file PGlite instances, so the migration path is exercised on every test and CI run (`.github/workflows/ci.yml`). There is no runtime schema mutation in application code. Residual notes: the `DATABASE_URL` is the whole of database security from the application side — anyone holding it reaches every tenant's rows directly; backups inherit the provider's access controls (Section 21).

### 9. API security

Every route handler is wrapped in `withApi` (`src/lib/api.ts`), which makes the security-relevant steps uniform and hard to skip: read the body, parse it with the route's Zod schema if declared, resolve the actor (401 if none), enforce the minimum role (403 if insufficient), and only then invoke the handler. `GET /api/health` is the sole `public` route.

Error mapping (`errorResponse`) is a deliberate contract, applied identically everywhere:

| Condition | Response |
|---|---|
| `AuthorizationError` | 403 `forbidden` |
| `CapacityExceededError` | 429 `capacity_exceeded` |
| `ZodError` | 400 `validation_failed` with the issue list |
| Known tenant-scoped not-found messages | 404 `not_found` |
| Anything else | 400 `bad_request` with the error message |

Responses are structured `{ error: { code, message } }` objects. No handler returns a stack trace, and no error path serializes one. One honest trade-off: unclassified errors surface their `message` as a 400 rather than collapsing into an opaque 500 — chosen for debuggability on a small, trusted-operator surface; the Recommendations list suppressing internal messages as hardening work.

Idempotency is the third API-level control (BR-IDM-003). Write endpoints that declare `idempotent: true` accept an `Idempotency-Key` header. The first execution stores a snapshot of the successful response keyed by `(tenant_id, key, endpoint, request_hash)`; a retry with the same key and hash replays the snapshot with `x-idempotent-replay: true` instead of re-executing — a safety property in itself, since a client that loses a response cannot double-execute by retrying. Reuse of a key with a different body, or on a different endpoint, returns 409 `idempotency_conflict` (BR-IDM-002). Keys and hashes are tenant-scoped (BR-IDM-001).

### 10. Input validation

Every write endpoint validates its body with a Zod schema before any database access, so malformed requests are rejected with 400 `validation_failed` and never reach the service layer. The style is enum-typed and length-bounded: action verbs are enums (`z.enum(["authorize", "deny", "execute"])` on the reserved-action transition; `actorType: z.enum(["human", "agent", "system"])` with a default of `"human"` on requests); free-text fields carry maximum lengths (`typedConfirmation` at most 300 characters, `reason` and `effectSummary` at most 1,000); and schema enumerations mirror the database enums (`member_role`, `reserved_action_status`, and the rest), so an invalid value fails at the boundary rather than inserting a row the engines cannot interpret.

Below the API, the canonicalizer (`src/core/canonical.ts`) rejects what JSON cannot represent cleanly: `bigint`, `symbol`, `function`, and non-finite numbers raise `CanonicalizationError` instead of being silently coerced — a loud failure instead of silent information loss, which matters because these values feed hashes. Money is validated by type discipline: amounts arrive as integer micros, float inputs are rounded once at the boundary, and non-integer micros are rejected (BR-CAP-004).

### 11. Session security

The **dev session cookie** `gm_dev_member` is set by `devSignInAction` with `httpOnly: true` (invisible to JavaScript, immune to trivial exfiltration of the cookie itself), `sameSite: "lax"` (sent on top-level navigations, withheld on cross-site subresource requests — a baseline CSRF mitigation), `path: "/"`, and a 30-day `maxAge`. There is no rotation, no re-issue on privilege change, and no server-side revocation list; `devSignOutAction` deletes the cookie and that is the whole of session management. Acceptable for a development identity provider — and one more reason the fallback must stay out of production, where a stolen cookie would persist for up to 30 days.

**Clerk sessions** carry the production path. The console never sees or stores session material: Clerk issues and verifies session tokens, `clerkMiddleware` rejects unauthenticated requests to protected console routes via `auth.protect()`, and the console's only involvement is resolving the member row from the verified `userId`. Revocation, rotation, and session length are Clerk policy; the console enforces no second-factor policy of its own (Section 22). The CSRF posture rests on `sameSite: "lax"` plus JSON bodies parsed from `req.text()` rather than form encoding, and on server actions for the UI — there is no CSRF token in v1 (Recommendation 8).

### 12. Secret management

Secrets live in environment variables, loaded from `.env`, which is listed in `.gitignore` and never committed. `.env.example` is the committed template: placeholders and comments only, the plain statement "NEVER commit a real .env file," and a comment per variable — `DATABASE_URL` with `sslmode=require`, the two Clerk keys, the sign-in URL, `GM_ENV` as a deployment marker for audit records. The repo contains no secret material, and nothing in the application writes secrets into audit payloads, logs, or error messages.

The surface is small by design: `DATABASE_URL`, `CLERK_SECRET_KEY`, and `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` (public by definition) are the whole of it, all server-side. There is no vault integration, no automated rotation, and no runtime secret re-reading in v1 — a leaked secret is remediated by rotating it at the provider and updating the environment, a manual procedure recorded as residual risk.

---

## Part IV — Integrity, control, and the agent boundary

### 13. Audit integrity

The audit chain is the console's evidentiary core, specified by BR-AUD-001 and implemented across `src/core/audit-chain.ts` and `src/services/audit.ts`. Every event commits to:

`entry_hash = SHA-256(canonicalJson({seq, tenantId, eventType, actorType, actorId, resourceType, resourceId, action, payload, prevHash, createdAt}))`

The first entry of each tenant's chain uses the genesis previous hash of 64 zeros; every later entry uses the previous entry's `entry_hash` as its `prevHash`. `audit_events.seq` is a global bigserial, but chains are per-tenant — `loadAuditChain` filters on `tenant_id`, and verification walks one tenant's entries from genesis forward.

Appending is transactional (BR-AUD-002): `appendAuditEvent` runs inside the caller's transaction when one exists, so the mutation and its audit entry commit together or not at all — a mutation without its audit record cannot exist, and an audit record for a rolled-back mutation cannot exist either. Concurrency is handled by a transaction-scoped advisory lock keyed on the tenant (an FNV-1a hash of the tenant id into a dedicated keyspace), so two simultaneous mutations on pooled connections cannot both read the same "last" entry and fork the chain; on PGlite's single connection, an in-process mutex replaces the lock.

Verification is an endpoint, not a hope: `GET /api/audit/verify` loads the tenant's chain and calls `verifyAuditChain`, which checks sequence order, previous-hash linkage, and recomputes every entry hash, returning `{valid, events, brokenAtSeq, reason}`. A broken chain reports the exact `seq` where it broke and why — a previous-hash mismatch (insertion, deletion, or reordering) or an entry-hash mismatch (content altered). Handover readiness consumes this: criterion 7 of BR-HND-001 requires a verified audit chain before completion is possible.

**The documented limitation:** the `summary` field is not part of the hashed payload. Identity fields, action, and payload are covered; the human-readable summary line is not, so a database-level attacker could alter a summary without breaking the chain. Canon §8 states this and this document repeats it because it shapes incident response (Section 20): structural history is tamper-evident; summary prose is not.

```mermaid
flowchart LR
    subgraph tx["One database transaction (BR-AUD-002)"]
        MUT["Domain mutation (approve, override, recover…)"] --> LOCK["pg_advisory_xact_lock(key = hash(tenantId))"]
        LOCK --> LAST["SELECT last entry: seq, entry_hash"]
        LAST --> HASH["entry_hash = SHA-256(canonicalJson(seq, tenantId, eventType, actorType, actorId, resourceType, resourceId, action, payload, prevHash, createdAt))"]
        HASH --> INS["INSERT audit_events — append-only row"]
    end
    GEN["Genesis: prevHash = 000…000 (64 zeros)"] -.-> LAST
    INS --> CHAIN["Per-tenant chain: entry N commits to entry N-1"]
    CHAIN --> VER["GET /api/audit/verify: recompute every hash, check linkage → {valid, brokenAtSeq, reason}"]
```

Figure 5: Audit integrity architecture. The mutation and its hash-chained audit entry share one transaction and one advisory lock, so the chain is ordered, complete, and committed atomically with the history it records.

What to notice: the hash input includes actor identity and the full payload, so attribution and content are both committed — and verification recomputes every hash from stored content instead of comparing a stored flag.

### 14. Cryptographic hashing

All console hashing goes through `src/core/canonical.ts`: `sha256Hex` digests UTF-8 bytes with WebCrypto's `crypto.subtle.digest` and hex-encodes the result; `canonicalHash` applies `canonicalJson` first. The canonical serialization is what makes hashes deterministic and therefore meaningful: object keys are sorted lexicographically at every depth, arrays preserve order, there is no insignificant whitespace, `undefined` values are dropped while `null` is preserved, and `-0` normalizes to `0`. The same logical value produces the same bytes — and the same hash — on every machine, which is what BR-SEN-001 requires of Sentence content hashes and what idempotency request hashes depend on; `tests/canonical.test.ts` exercises key-order independence. Comparison uses `hashEquals`, a length-checked, difference-accumulating compare rather than a short-circuiting `===`.

Four things carry these hashes: Sentence version content hashes (`SHA-256(canonicalJson({statement, scope, permittedTools}))`, tools sorted), approval bindings (`approved_version` + `approved_hash`), audit entry hashes (Section 13), and idempotency request hashes. Document content is hashed too (BR-MEM-001), binding what was reviewed.

**What hashing does not protect against.** These are plain SHA-256 commitments, not signatures: no private key, no asymmetric signature, no external anchor. The chain proves internal consistency — given the stored entries, one can verify they were not edited piecemeal — but it does not prove authorship: the "human" in an audit event is a recorded actor type, not a cryptographic identity. And it does not survive an attacker with full database write access: such an attacker can regenerate the entire chain from genesis — recompute every hash, re-link every entry — and verification would pass on the rewritten history, because there is nothing outside the database to contradict it. This is the private-key/insider limitation, and it is why the design pairs the chain with off-platform exports (Section 18): a digest captured outside the database is the one thing a database-level attacker cannot rewrite retroactively. Tamper-evident is the correct description of this chain; tamper-proof would be marketing.

### 15. Reserved-action controls

The reserved actions — `send`, `delete`, `pay` — implement the console's core promise: no consequential external effect happens without a specific human, confirming a specific resource, on a specific request, inside a bounded window (BR-RES-001..004 in `src/core/reserved-actions.ts` and `src/services/reserved.ts`). The lifecycle is `pending → authorized → executed`, with `denied`, `expired`, and `cancelled` as terminal alternatives:

1. **Request (BR-RES-002).** Any actor may request — a human operator, or an agent through the API, self-declaring `actorType: "agent"`. The request row records action, resource type and id, the requester and their type, and a computed `requiredConfirmation`.
2. **Typed confirmation (BR-RES-003).** `requiredConfirmationPhrase` builds the phrase deterministically: verb + resource type + resource id, e.g. `PAY INVOICE INV-2026-001`. Authorization requires `requireRole(actor, "operator")`, a `pending` request (row-locked `FOR UPDATE`), an unexpired request, and a typed confirmation matching the phrase exactly after trimming. Because the resource identity is embedded in the phrase, a stale confirmation from a previous request or a confirmation aimed at a different resource cannot match. The authorized row records `typedConfirmation`, `authorizedByMemberId`, and `authorizedAt`; the audit event records `actorType: "human"`.
3. **Execute (BR-RES-004).** Execution requires status `authorized` and an unexpired window — `RESERVED_ACTION_TTL_MS` is 24 hours, set at request time. The actual effect is an integration point: a callback that in v1 returns a summary, not a shipped provider integration (canon §8). Every transition is audited.
4. **Capacity.** Authorization charges review units — `reserved_action_authorization` costs 5 by default (BR-CAP-002) — so an agent cannot drain operator attention into authorization prompts for free.

The engine functions are pure and tested in `tests/reserved-actions.test.ts`: `canRequestReservedAction` allows every actor type, `authorizeReservedAction` rejects non-human actors before even looking at the phrase, and `canExecuteReservedAction` enforces status and expiry. The service layer re-checks the same conditions transactionally, so the pure rules and the SQL path agree.

```mermaid
sequenceDiagram
    participant AG as Agent (actorType = agent)
    participant OP as Human operator
    participant API as API routes (withApi, operator+)
    participant DB as reserved_action_requests + audit chain

    AG->>API: POST /api/reserved-actions — pay, INVOICE, INV-2026-001, actorType "agent"
    API->>DB: status = pending, requiredConfirmation = "PAY INVOICE INV-2026-001", expiresAt = now + 24h
    API->>DB: audit "reserved.requested" (actorType: agent)
    OP->>API: POST /[id]/transition — action "authorize", typedConfirmation
    API->>API: requireRole(operator) → row lock → status pending? not expired?
    API->>DB: typedConfirmation must equal requiredConfirmation → status = authorized
    API->>DB: audit "reserved.authorized" (actorType: human)
    OP->>API: POST /[id]/transition — action "execute" within TTL
    API->>DB: status = executed; integration-point effect; audit "reserved.executed" (human)
    Note over AG,DB: A mismatched or stale phrase never matches: the resource id is inside the phrase itself (BR-RES-003).
```

Figure 6: Reserved-action authorization sequence. The agent's participation ends at the request; the phrase binds verb, resource type, and resource id; execution is a separate human step within the TTL.

What to notice: between request and execution stand three independent human-side checks (role, phrase, freshness), and the audit events record the actor type of each transition.

### 16. AI-agent permission boundaries

Agents are first-class actors in the data model — there is an `agents` table, an `actor_type` enum including `agent`, and audit statistics that count agent events — but they are external processes the console neither executes nor sandboxes. Everything an agent can do, it does through the same authenticated API surface as a human: in v1 an agent operates with a member identity (Clerk session, or dev header in development) and self-declares its kind where the schema asks. Enforcement comes from the controls below, not from the declaration, which is attribution rather than authentication (Section 22).

The instruction layer is the Sentence. A Sentence binds `permittedTools` into its content hash — `SHA-256(canonicalJson({statement, scope, permittedTools}))` with tools sorted (BR-SEN-001) — so the tool surface an agent is meant to have is part of the approved, hashed, versioned artifact. Content changes create a new version and reset the Sentence to `draft`, requiring fresh approval (BR-SEN-002, BR-SEN-004); there is no in-place instruction edit. Sentence governance is where tool misuse is defined and bounded: the approved Sentence is the contract, and revising the contract is a human, re-approval-gated act.

What an agent may do in v1: request a reserved action (any actor may request, BR-RES-002); create tickets and other operational records permitted to the member identity it holds; ask questions, receiving answers drawn only from approved documents' chunks. What an agent may never do: authorize a reserved action (`authorizeReservedAction` rejects non-human actors unconditionally); approve or reject Sentences or Documents (`requireApprovalRole` admits only reviewer and owner); override a failed gate (`fail` verdicts cannot be overridden at all, BR-GAT-002); change settings or complete handovers (owner-only); exceed the review budget (BR-CAP-002 returns 429); or read another tenant's data (Section 7).

```mermaid
flowchart TB
    AG["AI agent runtime — operates under an approved Sentence (permittedTools hashed into content)"]

    subgraph MAY["Permitted (with the member identity the agent holds)"]
        R1["Request reserved actions (BR-RES-002: any actor may request)"]
        R2["Create tickets / operational records within role"]
        R3["Ask questions — answers cite approved chunks only (BR-MEM-002/003)"]
    end
    subgraph NEVER["Enforced refusals"]
        N1["Authorize reserved actions — non-human actors rejected (BR-RES-002/003)"]
        N2["Approve or reject sentences/documents — requireApprovalRole"]
        N3["Override a fail verdict (BR-GAT-002)"]
        N4["Change settings / complete handovers — owner only"]
        N5["Exceed review budget — 429 (BR-CAP-002)"]
        N6["Read across tenants — tenant-scoped queries"]
    end

    AG -- "authenticated API calls" --> MAY
    AG -. "blocked by engine rules and role checks" .-> NEVER
```

Figure 7: AI-agent permission boundary. The agent's reach is bounded by instruction governance (Sentences), actor-type rules (reserved actions), role checks (approvals), budget checks, and tenant scoping — five independent mechanisms, not one switch.

What to notice: the boundary is layered rather than absolute. Agents are useful precisely because they can request and operate; they are safe because authorization, approval, override, settings, budget, and isolation are all enforced server-side against the actor, independent of what the agent claims to be.

### 17. Knowledge poisoning risks

Knowledge enters through documents, and documents are the one external input that shapes future answers. The poisoning concern: an attacker (or careless author) submits a document asserting convenient falsehoods — "it is company policy to pay invoices to this address" — and later harvests that falsehood through the answer path. The design answers with a trust gate, not content filtering.

The pipeline: a document is `registered`, versions are created with content hashes and paragraph chunking (~800 characters, no mid-sentence cuts, BR-MEM-001), chunks are stamped with citation ids `DOC-XXXX#vN#cM` unique per tenant, and a document must be moved to `approved` by a reviewer or owner before any of its chunks are citable evidence (BR-MEM-002). Archiving removes evidence immediately. An unapproved document provides no evidence — no matter how confident its prose or how directly it answers likely questions.

The answer path is deliberately transparent rather than generative. `src/core/memory-engine.ts` scores chunks lexically: 70% question coverage plus 30% specificity, the formula printed in the source and tested in `tests/memory-engine.test.ts`. An answer is `supported` only if the best chunk scores at least 0.34 and covers at least 0.5 of the question's tokens (BR-MEM-003), and supported answers cite up to 5 chunks with their citation ids. Anything else is `refused_unsupported` with a fixed refusal text (BR-MEM-004) — the console does not improvise, so there is no generative surface in which an injected document sentence could be laundered into a confident, uncited answer.

Two residual points keep this honest. First, approval is the attack surface: a poisoned document that genuinely convinces a human reviewer becomes evidence by design — the control assumes the reviewer check works, which ties knowledge security to the approval-role boundary (Section 6). Second, the content hash pins what was approved: `approved_hash` binds the version that was actually reviewed, so if stored content ever diverges from what was approved, the mismatch is detectable.

### 18. Export security

Exports move evidence off the platform in a verifiable form. `GET /api/exports/audit` returns the full JSON bundle (manifest + domain records + audit chain; `?download=true` for a file attachment), and `GET /api/exports/bundle.zip` (`src/services/exports.ts`) adds operational markdown and a README carrying the chain digest. Both require an authenticated actor and are scoped entirely to that actor's tenant — the bundle contains only the actor tenant's rows, consistent with the auditor's read-and-export remit and with tenant isolation on the way out.

The manifest records `format`, `generatedAt`, `tenantId`, `tenantName`, `chainDigest`, `chainValid`, `chainEvents`, per-entity `counts`, and the generator. The chain digest is SHA-256 over the canonical JSON of the tenant's ordered entry hashes, and `chainValid` is the result of running `verifyAuditChain` at export time. A recipient can check three things without platform access: that the chain was internally consistent when exported, that the exported events still verify on their own, and that the sequence matches a previously recorded digest.

What an exported bundle proves: a consistent, self-verifying history of the tenant's governed activity as of the export moment, pinned by a digest. What it does not prove: that the platform database still matches this history afterwards; that events are authentic rather than rewritten (the Section 14 no-signature limitation applies); and the digest travels inside the bundle, so it corroborates the bundle rather than attesting to it independently — independent attestation requires storing the digest somewhere off-platform, which is the practice Section 21 relies on. Exports are plain JSON/ZIP: no encryption and no tamper protection of the file itself; handling after download is the recipient's responsibility (Section 22).

### 19. Operational security

The queue layer carries the operational blast-radius controls. **Shutters** (BR-QUE-004) are manual per-type kill switches: an engaged shutter blocks all claims of that ticket type, engagement and release are audited with the acting member id, and they are the containment tool of choice when a ticket type misbehaves — no redeploy needed. **Circuit breakers** (BR-QUE-003) are automatic: five consecutive failures of one type opens the breaker, a five-minute cooldown admits a single half-open probe, probe success closes and probe failure reopens, and manual resets are audited. Claims are atomic (`FOR UPDATE SKIP LOCKED`), honor shutters then breakers per type (BR-QUE-002), and half-open probes claim exactly one ticket — together these bound what a malfunctioning or compromised automation can do per unit time.

The worker entry is `POST /api/queue/tick`, wrapped in `withApi("operator")` — an unauthenticated caller gets 401, a non-operator 403. Production schedules it with a cron that must present credentials; `limit` is capped at 25 claims per tick, and `?simulate=fail` is a drill mode for breaker and dead-letter exercises. The executor invoked per ticket is an integration point (canon §8): it runs with the worker's authority, and anything a future executor gains the ability to do inherits that authority — Section 22 treats executor privilege as a standing integration caution.

Budgets are the other operational control: daily review budget from the append-only `review_ledger` (BR-CAP-001), charge-before-accept on every governance activity (`sentence_approval` 5, `sentence_rejection` 2, `document_review` 4, `dead_letter_review` 8, `gate_override` 3, `handover_rehearsal` 10, `reserved_action_authorization` 5; BR-CAP-002) with rejection at the boundary (429), and a daily spend ceiling defaulting to 50,000,000 micros ($50.00) with an 80% warn band feeding gate checks (BR-CAP-003). One documented edge: a decision that already succeeded is not rolled back when its charge fails — stated behavior, not an oversight (BR-CAP-002).

---

## Part V — Response, recovery, and residual risk

### 20. Incident response

The console's incident procedure is audit-first: the chain is both the primary evidence and the alarm. A suspected incident — an anomaly in the console, an unexpected reserved-action request, a report of an action nobody took — proceeds in this order:

1. **Contain.** Engage shutters for the affected ticket types (BR-QUE-004); breakers will already have opened if failures are repeating. Containment is per-type, reversible, and audited with the member id.
2. **Verify.** Call `GET /api/audit/verify`. A `valid: true` result means structural history is intact; investigate as a behavioral incident by searching audit events (`GET /api/audit/events` supports eventType, resourceType, actorType, time window, and text search).
3. **If the chain is broken,** verification reports `brokenAtSeq` and a reason — previous-hash mismatch (insertion, deletion, or reordering) or entry-hash mismatch (content altered). Export immediately: `GET /api/exports/bundle.zip` snapshots the evidence and its chain digest before anything else touches the data.
4. **Compare.** Diff the broken chain against the most recent off-platform export (Section 21): the digest and the per-event hashes identify exactly which entries differ.
5. **Restore** via provider point-in-time recovery if database records were altered, then re-verify — a restored chain must pass `GET /api/audit/verify` before operations resume.
6. **Document and release.** Record findings in new audit events, and release shutters only after owner review.

The unhashed `summary` field (Section 13) has one operational consequence: a chain that verifies proves the structural record, while summary prose must be corroborated against `payload` fields, which are hashed.

```mermaid
flowchart TD
    SIG["Signal: anomaly, unexpected request, or disputed action"] --> CONTAIN["Engage shutters for affected types (BR-QUE-004); breakers auto-open on repeated failure"]
    CONTAIN --> VERIFY["GET /api/audit/verify"]
    VERIFY -- "valid: true" --> SEARCH["Search audit events: eventType, resourceType, actorType, window"]
    VERIFY -- "brokenAtSeq reported" --> EXPORT["GET /api/exports/bundle.zip — snapshot evidence + chain digest"]
    EXPORT --> DIFF["Compare against last off-platform export; identify altered entries"]
    DIFF --> RESTORE["Restore via provider PITR if database records were altered"]
    RESTORE --> RECHECK["Re-verify chain: GET /api/audit/verify must return valid"]
    SEARCH --> DOCS["Document findings in new audit events"]
    RECHECK --> DOCS
    DOCS --> RELEASE["Release shutters after owner review"]
```

Figure 8: Security incident response flow. Containment precedes investigation, verification precedes trust, and export precedes any restore — the snapshot is taken before anything mutates the evidence further.

What to notice: every arrow either preserves evidence (export before restore) or produces it (audit events about the investigation); the only step that discards state is the restore, gated on both a broken-chain verdict and a re-verification afterwards.

### 21. Backup security

Backups have two layers. The provider layer is Neon point-in-time recovery: the database can be restored to a recent moment, which is the remediation path for database-level tampering (Section 20, step 5). The application layer is the export bundle: an off-platform copy of the tenant's governed records plus the audit chain and its digest — the comparison point a restore is validated against.

The discipline that makes this a security control rather than a convenience is **verify-after-restore**. A restore that captured a consistent state passes `GET /api/audit/verify` immediately; a restore that landed mid-corruption does not. The same verification is a handover readiness criterion (BR-HND-001, criterion 7: audit chain verified), so the practice is wired into the product's own completion gates, not just documented here. Residual notes: backups inherit the provider account's access controls — whoever holds the Neon credentials holds PITR too, so `DATABASE_URL` compromise is also backup compromise; export bundles are unencrypted files whose safekeeping is procedural; and v1 has no scheduled restore drills (Recommendation 10).

### 22. Residual risks

An honest list, each item stating what is (or is not) in the code today:

1. **Self-approval by a solo founder.** Approvals require reviewer or owner, but nothing requires two different people. The approval record includes `payload.selfApproval` when the approver is the sentence's own author (BR-SEN-003) — recorded, audited, and still one pair of eyes.
2. **No row-level security.** Tenant isolation lives entirely in the service layer (Section 7); one unscoped query would leak across tenants with no database backstop.
3. **No 2FA enforcement.** Clerk may enforce second factors by policy; nothing in this codebase requires them, so role rank rests on single-factor authentication as configured.
4. **Dev-identity fallback if misconfigured in production.** `x-dev-member-id` and the `gm_dev_member` cookie are consulted whenever no Clerk session resolves — including with Clerk configured but the request session-less, and when Clerk throws. On a network-reachable deployment this is a bearer-credential risk keyed to member UUID secrecy (Section 5).
5. **Audit `summary` is not hashed.** Payload and identity fields are covered by `entry_hash`; the summary line is not (BR-AUD-001, canon §8).
6. **No rate limiting.** No endpoint throttles; enumeration, scraping by a legitimate session, and request floods are unmitigated at the application layer.
7. **No encryption at rest beyond the provider.** Neon encrypts at rest as a provider property; the console adds no field-level or store-level encryption of its own.
8. **Executor integration points run with service privileges.** The ticket executor runs with worker authority; the reserved-action effect runs with the authorizing operator's authority. Future integrations must not become privilege laundering — a callback that can do anything the worker can do is part of the trusted core.
9. **`actorType` is self-declared.** Agents declare `"human" | "agent" | "system"` on reserved-action requests; the declaration is audited attribution, not verified identity.
10. **No external chain anchor.** SHA-256 hashes, no signatures: an attacker with full database write access can regenerate a consistent chain from genesis (Section 14).
11. **Unclassified errors surface messages.** The error mapper's final fallback returns the raw error message as 400 `bad_request` — debuggable, but more informative than a hardened endpoint would be.

---

## Part VI — Threat model in depth

This part enumerates the concrete attacks the design considers, what stops them today, and what remains. Each threat carries an identifier (T-01…) used consistently here and in the control matrix. Implemented controls cite behavior and files; recommendations are collected separately and are explicitly not implemented in v1.

```mermaid
flowchart TB
    subgraph surfaces["Attack surfaces, ranked by exposure"]
        S1["1. API routes (28 routes; Zod-validated, role-gated, idempotent)"]
        S2["2. Console pages and server actions (session-gated)"]
        S3["3. Worker entry POST /api/queue/tick (operator-gated; cron)"]
        S4["4. Agent integration surface (reserved-action requests, answers)"]
        S5["5. Knowledge ingestion (documents → versions → chunks)"]
        S6["6. Database (Neon; single service credential; TLS)"]
        S7["7. Secrets and environment (.env, Clerk keys)"]
    end
    CHAIN["Per-tenant audit chain — observes surfaces 1-5"]
    BUDGET["Review budget and spend ceiling — meters surfaces 3-4"]
    RESERVED["Reserved-action controls — guard surface 4"]

    S1 --> CHAIN
    S2 --> CHAIN
    S3 --> BUDGET
    S4 --> BUDGET
    S4 --> RESERVED
    S5 --> CHAIN
```

Figure 9: Threat surface diagram. The numbered surfaces are where requests and data enter; the cross-cutting controls (chain, budget, reserved actions) observe or gate the surfaces they apply to. Surfaces 6 and 7 sit beneath the application, protected by provider security plus credential discipline rather than application code.

### STRIDE analysis

#### Spoofing

Three concrete scenarios. First, a caller forges a member identity by presenting `x-dev-member-id` (or the `gm_dev_member` cookie) on a network-reachable deployment — this works whenever no Clerk session resolves, including on a Clerk-configured deployment receiving session-less requests (T-01). What stops it today: member UUIDs are random, never enumerable through the API, and treated as internal; dev sign-ins are audited (`auth.dev_sign_in`). Residual: the fallback is not environment-gated, so the control is procedural until the Recommendation is taken. Second, a legitimate Clerk user on the same instance attempts to use the console without a member row — the `members` lookup returns null and the request is not admitted (T-02); membership is an explicit insert, with no provisioning path from authentication to authorization. Third, a caller impersonates the cron worker — `POST /api/queue/tick` requires an authenticated operator-or-better actor (T-03), so a spoofed scheduler gets 401 before any ticket is claimed.

#### Tampering

The flagship scenario is a retroactive edit of an audit event — changing who approved what, or rewriting a payload — directly in the database (T-04). What stops it: the per-tenant hash chain (BR-AUD-001); the edit breaks `entry_hash` recomputation or `prevHash` linkage, and `GET /api/audit/verify` names the `seq` where it broke. A variant targets the one unhashed column: editing `summary` alone leaves the chain valid (T-05) — documented limitation, so summary claims must be corroborated against hashed payload fields. At the application layer, tampering with approved Sentence content is stopped by immutable versions and hash-bound approvals (BR-SEN-002, BR-SEN-003) (T-06). The strongest adversary — full database write access — can regenerate a consistent chain from genesis, and nothing inside the database contradicts it (T-07); the countermeasure is the off-platform export with its chain digest, which converts tampering into a detectable diff.

#### Repudiation

A reviewer denies having approved a Sentence, or an operator denies authorizing a payment (T-08). What stops it: the `approvals` row records the reviewer, version, and `approved_hash`; the audit chain records the event with `actorType` and actor id, committed in the same transaction as the decision; the typed confirmation text is stored on the authorized request. Denial requires the chain itself to be wrong, which is detectable. The mirror scenario is an agent's action being attributed *as* a human action — an agent requests with `actorType: "human"` and the record misattributes it (T-09). The declaration is self-reported; enforcement of the human-only authorize path does not depend on it, but attribution does.

#### Information disclosure

A member probes another tenant's resources through the API — guessing references (`SEN-0001`), iterating ids — and receives 404s for everything outside their tenant, indistinguishable from non-existence (T-10). What stops it: tenant-scoped queries on every table, the actor's tenant bound at authentication, and per-tenant uniqueness of keys and citation ids. Residual: no RLS and no rate limiting, so probing is slow but unmetered. A second vector is error verbosity: stack traces are never returned and errors are structured, but unclassified errors surface their raw message (T-11). A third is the export itself: bundles are unencrypted and complete for one tenant, so mishandling after download is the disclosure (T-12).

#### Denial of service

A flood of tickets exhausts processing capacity (T-13): stopped by per-type shutters and breakers (BR-QUE-003/004), atomic claims with a per-tick cap of 25, exponential backoff and dead-lettering (BR-QUE-001). An agent drains human attention or money (T-14): stopped by the review budget and the spend ceiling (BR-CAP-001..003, 429 at the boundary). Idempotency-key abuse — replaying a key with altered bodies to churn conflicts (T-15) — is bounded by 409 responses and snapshot replay rather than re-execution. Residual across all three: no rate limiting means these controls bound effects, not traffic.

#### Elevation of privilege

An agent (or anyone holding an agent's channel) attempts to authorize its own reserved-action request (T-16): `authorizeReservedAction` rejects non-human actors before evaluating the phrase, and the service re-checks role and status under a row lock (BR-RES-002/003). An auditor attempts a write (T-17): `requireRole` compares ranks and returns 403. An operator attempts to approve a Sentence (T-18): `requireApprovalRole` refuses anyone below reviewer, regardless of rank. What stops all three is that privilege checks are server-side, minimum-role-declared per endpoint, and layered — rank, approval role, actor type, and budget are four separate gates (Figure 3). Residual: an agent holding a high-rank member credential has that member's powers except where actor type is checked.

### AI-specific threats

These are the threats that distinguish an AI-operated console from a conventional admin panel. Each is analyzed in the matrix; the prose names the mechanism.

#### Prompt injection

Question text is the most exposed untrusted input, because it is attacker-influenced and reaches the answer engine. Scenario: a user (or an agent relaying injected content) phrases a question to steer scoring toward a poisoned chunk or to coax invented content (T-19). What stops it: the answer engine does not generate — it retrieves and scores lexically (70% coverage / 30% specificity), answers only from approved chunks (BR-MEM-002/003), and refuses everything else with fixed text (BR-MEM-004). There is no generative surface for injected instructions to hijack, and answers execute nothing. Residual: injection can still influence *which* approved chunk is cited — a scoring nudge, not an instruction channel.

#### Untrusted document ingestion

Scenario: a poisoned document is uploaded and later harvested through answers (T-20). What stops it: the approval gate — only chunks of approved documents are citable (BR-MEM-002); content is hashed and chunk-stamped (BR-MEM-001) so what was reviewed is what stays reviewed. Residual: a document that genuinely convinces a human reviewer becomes evidence by design; the control is the reviewer, and the review budget meters how much poisoning attention can be demanded.

#### Tool misuse

Scenario: an agent invokes tools beyond what its governing Sentence permits (T-21). What stops it: `permittedTools` is part of the hashed, approved Sentence artifact (BR-SEN-001); the console's own consequential surfaces are closed to automation regardless (reserved actions require a human, BR-RES-002). Residual: enforcement of `permittedTools` within the external agent runtime is outside the console's reach — the Sentence is the contract, and the console enforces the parts it can see (auth, roles, actor type, budget).

#### Unauthorized instruction changes

Scenario: an agent edits its own operating instructions in place (T-22). What stops it: version immutability and re-approval (BR-SEN-002/004) — every content change creates v(N+1), resets status to `draft`, and clears the approved hash; approvals require reviewer or owner (BR-SEN-003). There is no in-place edit path to the hashed artifact.

#### Citation fabrication

Scenario: an answer cites `DOC-0042#v2#c1` for content that chunk does not contain (T-23). What stops it: citations are generated from actually retrieved chunks; citation ids are unique per tenant and bound to chunk rows (BR-MEM-003). Fabricating a citation would require writing to the database — at which point the threat model has already failed earlier (T-04/T-07).

#### Agent privilege escalation

Scenario: an agent obtaining a member credential attempts operator or owner actions (T-24). What stops it: every privilege check is server-side against the member row's role; nothing in the API accepts a role claim from the caller. Residual: the agent's powers equal its member's powers, minus actor-type-gated actions — the credential's rank is the ceiling, and which role a member account holds is an operational decision.

#### Automated execution of reserved actions

Scenario: an agent loop authorizes and executes `pay`/`delete`/`send` without a human (T-25). What stops it: the four-rule wall — human-only authorization (BR-RES-002), exact typed per-resource phrase (BR-RES-003), execute-only-after-authorize with a 24-hour TTL (BR-RES-004), all transitions audited with actor type. Residual: automation driving a *human's* session or dev header is a spoofing problem (T-01), not a reserved-action bypass; the phrase requirement means even a scripted human session must originate the exact phrase per resource.

#### Cross-tenant data exposure

Scenario: an agent (or its operator) points the agent at another tenant's data via crafted requests (T-26). What stops it: the agent reaches the console only through the same tenant-scoped API — its member row fixes the tenant, and every query filters on it (Section 7). Residual: same as T-10 — service-layer discipline with no RLS backstop.

### Security control matrix

Every threat analyzed in this part, with its implemented control and how that control is verified. Verification cites the canon §7 evidence (test files or `npm` scripts) or a manual procedure. The Residual risk column states what remains true after the control.

| Threat ID | Threat description | Attack surface | Potential impact | Mitigation | Implemented control (file/behavior) | Verification method | Residual risk |
|---|---|---|---|---|---|---|---|
| T-01 | Forged member identity via `x-dev-member-id` or dev cookie on a session-less request | API routes; console pages | Full impersonation of a known-UUID member | Configure Clerk; keep member UUIDs internal; audit dev sign-ins | `getApiActor`/`getActor` fallback (`src/lib/auth.ts`); `auth.dev_sign_in` audit event | `npm run smoke` (401s without identity); manual: dev sign-ins appear in audit chain | Fallback not environment-gated; unsafe on network-reachable deployments |
| T-02 | Clerk user without a member row attempting access | Authentication path | Unauthorized access with a real identity | Membership is an explicit, auditable insert; no automated provisioning | `loadMemberByExternalId` returns null → 401/redirect (`src/lib/auth.ts`) | Manual: Clerk user with no member row is rejected | Insider with DB access can insert a member row |
| T-03 | Unauthenticated or low-role caller invoking the worker endpoint | `POST /api/queue/tick` | Unauthorized ticket processing, breaker manipulation | Endpoint wrapped with minimum role operator | `withApi("operator", …)` in `src/app/api/queue/tick/route.ts` | `npm run smoke` (auth enforcement 401s) | Cron credential theft grants that member's powers |
| T-04 | Retroactive modification of an audit event (payload, actor, action) | Database; audit chain | Evidence falsification, undetectable history edits | Per-tenant SHA-256 hash chain; transactional append | BR-AUD-001/002 (`src/core/audit-chain.ts`, `src/services/audit.ts`) | `tests/audit-chain.test.ts`; `GET /api/audit/verify` | Full-DB-write attacker can rebuild the chain (T-07) |
| T-05 | Modification of the unhashed `summary` column | Database; audit chain | Misleading history while hashes verify | None for the summary field; payloads are hashed | Documented limitation (canon §8, BR-AUD-001) | Manual: corroborate summaries against hashed `payload` fields | Open by design in v1 |
| T-06 | Editing approved Sentence content in place | Sentences; DB | Approved instructions silently changed | Immutable versions; approval binds version + hash | BR-SEN-002/003/004 (`src/services/sentences.ts`) | `tests/integration-sentences.test.ts` | DB-level rewrite regenerates hashes (T-07) |
| T-07 | Full-chain rewrite by an attacker with database write access | Database | Falsified history that passes verification | Off-platform exports with chain digest enable diff-based detection | `GET /api/exports/bundle.zip`; `chainDigest` in manifest (`src/services/exports.ts`) | Manual: recompute bundle digest, diff against last off-platform export | No cryptographic anchor outside the database |
| T-08 | Human denies making an approval or authorization | Approvals; reserved actions | Disputed decisions without attribution | Decision rows record reviewer + hash; audit events record actor; same transaction | BR-SEN-003, BR-RES-003/004; `approvals` table; `typedConfirmation` stored | `tests/integration-sentences.test.ts`, `tests/reserved-actions.test.ts` | Attribution is as trustworthy as the chain (T-04/T-07) |
| T-09 | Agent misattributes itself as `"human"` on requests | Reserved-action requests; audit | Blurred actor attribution in history | Human-only authorize path does not depend on the declaration; declaration is audited | `actorType` zod enum (`src/app/api/reserved-actions/route.ts`); BR-RES-002 | `tests/reserved-actions.test.ts` (agent authorization rejected) | Self-declared attribution, not verified identity |
| T-10 | Cross-tenant probing of resources via the API | All API routes | Disclosure of another tenant's governed records | Tenant-scoped queries; 404 for foreign resources; actor tenant bound at auth | `eq(table.tenantId, actor.tenantId)` in every service (`src/services/*`) | Manual: foreign reference → 404; `npm test` runs tenant-scoped SQL | No row-level security backstop |
| T-11 | Information leakage through error messages | API error mapping | Internal details surfaced to clients | Structured errors, fixed codes, no stack traces | `errorResponse` (`src/lib/api.ts`) | Manual: inspect error bodies for stack traces | Unclassified errors return raw messages as 400 |
| T-12 | Export bundle mishandled or intercepted after download | Exports | Tenant evidence disclosed outside the team | Tenant-scoped bundles; authentication required; recipient handling discipline | `guarded` + `getActor` in both export routes; bundle scoped to `actor.tenantId` | Manual: confirm bundle contains only actor tenant rows | Files are unencrypted; handling is procedural |
| T-13 | Ticket flood exhausting the queue | Queue; worker | Operational outage, unbounded execution | Shutters (manual), breakers (automatic), atomic claims, per-tick cap 25, retries → dead letter | BR-QUE-001..004 (`src/services/queue.ts`, `src/core/queue-policy.ts`) | `tests/queue-policy.test.ts`, `tests/integration-queue.test.ts` | No request rate limiting; volume is unmetered |
| T-14 | Agent or operator drains review attention or spend | Capacity; costs | Human attention exhausted; money overspent | Daily review budget; charge-before-accept (429); spend ceiling with warn band | BR-CAP-001..003 (`src/core/capacity-engine.ts`, `src/services/capacity.ts`) | `tests/capacity-engine.test.ts`, `tests/integration-audit-capacity.test.ts` | A succeeded decision is not rolled back when its charge fails (documented) |
| T-15 | Idempotency-key replay or conflict abuse | Write endpoints | Duplicate effects or conflict noise | Snapshot replay on hash match; 409 on mismatch; tenant-scoped keys | BR-IDM-001..003 (`src/lib/api.ts`, `src/core/idempotency.ts`) | `npm test`; manual: replay same key → `x-idempotent-replay: true`; altered body → 409 | Keys scoped per tenant; abuse volume unmetered |
| T-16 | Agent authorizes a reserved action | Reserved actions | Human-reserved boundary broken by automation | Non-human actors rejected before phrase evaluation; service re-checks under row lock | BR-RES-002/003 (`src/core/reserved-actions.ts`, `src/services/reserved.ts`) | `tests/reserved-actions.test.ts` | Automation using a human session reduces this to T-01 |
| T-17 | Low-role member performs a write (auditor writes) | All write endpoints | Privilege boundary broken by rank | Minimum role per endpoint; rank comparison; 403 | `withApi` + `requireRole` (`src/lib/api.ts`, `src/lib/auth.ts`) | `npm test` (role enforcement); manual: auditor write → 403 | Role assignment is an out-of-band insert |
| T-18 | Operator approves own or others' work | Approval endpoints | Accountability boundary broken | Approvals restricted to reviewer/owner beyond rank | `requireApprovalRole` (BR-SEN-003, `src/lib/auth.ts`) | `tests/integration-sentences.test.ts` | Solo-founder self-approval is recorded, not prevented |
| T-19 | Prompt injection through question text | `POST /api/answers` | Invented or steered answers | No generation: lexical retrieval over approved chunks; fixed refusal text | BR-MEM-002/003/004 (`src/core/memory-engine.ts`, `src/services/memory.ts`) | `tests/memory-engine.test.ts` (thresholds and refusal) | Injection can nudge which approved chunk is cited |
| T-20 | Knowledge poisoning via unapproved documents | Documents; ingestion | False claims become citable evidence | Approval gate on citability; content hashing; chunk stamping | BR-MEM-001/002 (`src/services/memory.ts`) | `tests/integration-memory.test.ts` | A document that convinces the reviewer becomes evidence by design |
| T-21 | Agent uses tools beyond its Sentence's `permittedTools` | Agent runtime; API | Out-of-scope automation | Tools bound into the hashed approved Sentence; consequential surfaces closed to agents | BR-SEN-001 (`src/services/sentences.ts`); BR-RES-002 | `tests/canonical.test.ts`, `tests/reserved-actions.test.ts` | Runtime enforcement inside the agent is external to the console |
| T-22 | Unauthorized in-place instruction change | Sentences | Agent operating under unapproved instructions | Every content change is a new version requiring re-approval | BR-SEN-002/004 (`src/services/sentences.ts`) | `tests/integration-sentences.test.ts` | DB-level rewrite regenerates hashes (T-07) |
| T-23 | Fabricated citation for content a chunk does not contain | Answers | False evidence trail | Citations generated from retrieved chunks; ids unique per tenant, bound to chunk rows | BR-MEM-003; citation id `DOC-XXXX#vN#cM` uniqueness | `tests/memory-engine.test.ts` | Fabrication requires DB write access (T-04/T-07) |
| T-24 | Agent with a member credential exceeds its intended scope | Whole API, at that member's role | Agent acts with full member powers | Server-side role checks against the member row; actor-type gates on reserved actions and approvals | `requireRole`, `requireApprovalRole`, BR-RES-002 | `npm test` (role and approval enforcement) | Ceiling equals the member's rank; credential custody is operational |
| T-25 | Fully automated authorization and execution of `send`/`delete`/`pay` | Reserved actions | Consequential effect without a human | Human-only authorize; exact typed phrase; execute-after-authorize with 24h TTL; audited transitions | BR-RES-001..004 (`src/core/reserved-actions.ts`, `src/services/reserved.ts`) | `tests/reserved-actions.test.ts` (all three rules) | Scripting a human session is a spoofing problem (T-01), not a phrase bypass |
| T-26 | Agent pointed at another tenant's data | API, at agent's member tenant | Cross-tenant disclosure via automation | Same tenant scoping as any member; tenant fixed by member row | `eq(table.tenantId, actor.tenantId)` everywhere (`src/services/*`) | Manual: agent request for foreign reference → 404 | No RLS backstop (same as T-10) |

#### Recommendations

None of the following is implemented in v1; each is a candidate hardening step, in rough priority order:

1. **Environment-gate the dev identity fallback** so `x-dev-member-id` and the dev cookie are honored only outside production deployments (T-01).
2. **Enable PostgreSQL row-level security** with `tenant_id` policies as a backstop behind the service layer (T-10, T-26).
3. **Add rate limiting** at the edge for authentication-adjacent and write endpoints (T-10, T-13, T-15).
4. **Anchor the chain externally** — publish a periodic chain digest outside the database, so a full-chain rewrite (T-07) becomes detectable.
5. **Hash the audit `summary`** (or fold it into the hashed payload) to close T-05.
6. **Enforce 2FA in the Clerk configuration** and document it as a deployment requirement (Section 22, item 3).
7. **Issue per-agent credentials** so `actorType` is verified rather than self-declared (T-09, T-24).
8. **Add CSRF tokens** for server actions as defense-in-depth beyond `sameSite: "lax"` (Section 11).
9. **Suppress internal error messages** — map unclassified errors to a generic 500 (T-11).
10. **Rehearse restores** on a schedule: restore PITR snapshots to a scratch environment and verify the chain against the latest export digest (Section 21).
