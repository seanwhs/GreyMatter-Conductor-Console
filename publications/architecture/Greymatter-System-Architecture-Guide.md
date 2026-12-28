# Greymatter Conductor Console — System Architecture Guide

| Field | Value |
|---|---|
| **Title** | Greymatter Conductor Console — System Architecture Guide |
| **Version** | 1.0 |
| **Publication date** | 2026-12-28 |
| **Status** | Reviewed |
| **Intended audience** | Engineers implementing, extending or reviewing the console; technical operators evaluating the platform |
| **Scope** | System, application, frontend, backend, authentication, authorization, database-interaction, engine, queue, knowledge, audit, API and deployment architecture of the implemented v1 system, plus failure handling, scalability, trade-offs and future evolution |
| **Revision history** | See below |

| Version | Date       | Status   | Notes                     |
|---------|------------|----------|---------------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication       |

This guide describes the system as it is implemented. Every file path, index name, enum value, threshold and default quoted here is real and comes from the repository; where the canon (`publications/SYSTEM-REFERENCE.md`) and this guide could disagree, the canon wins. Capabilities listed as non-goals in the canon are labeled **Planned (not implemented in v1)** wherever they appear.

---

## 1. Executive architecture overview

The Greymatter Conductor Console is a human-controlled AI company governance and operations console. It gives a small team — down to a single founder — the machinery to govern AI agents: standing instructions (Sentences), deterministic release gates, a durable work queue with circuit breakers, an approved-knowledge repository that refuses to improvise, human-attention and spend budgets, handover readiness, and a tamper-evident audit chain. The architecture exists to serve one promise: every consequential decision is made by a named human, computed deterministically, and recorded irreversibly.

The implemented system is a **modular monolith** deployed as a single Next.js 16 application (App Router, React 19, TypeScript strict). One deployable unit contains the console UI, the API route handlers, the transactional service layer, and the pure decision engines. Data lives in one PostgreSQL database reached through Drizzle ORM — Neon in production, an embedded PGlite instance for tests and offline development. Identity comes from Clerk when it is configured, with a deterministic dev-identity fallback otherwise. There is no message broker, no microservice mesh, no separate worker tier: the worker is an HTTP endpoint (`POST /api/queue/tick`) that a cron scheduler calls.

Three architectural decisions shape everything else. First, **business rules are pure functions**: the engines in `src/core/` take evidence in and return decisions out, with no I/O, no clock and no randomness, which makes governance decisions reproducible and testable without a database. Second, **all persistence and side-effect ordering happens in transactional services** in `src/services/`, which own the eleven append-only or mutable tables and always append audit events inside the same transaction as the mutation they describe (BR-AUD-002). Third, **the system fails closed**: unknown gate check types fail, unsupported questions are refused rather than improvised, an exhausted review budget blocks governance work, and a failed gate verdict can never be overridden.

The result reads, top to bottom, as pages → server actions → services → engines → database, with an API surface that shares the same services and engines. Sections 4–10 walk that stack; sections 11–14 cover the four cross-cutting engines (governance, queue, knowledge, audit); sections 15–20 cover the API surface, deployment, failure behavior, honest scalability limits, trade-offs and evolution.

## 2. Architectural principles

Five principles govern every module. They are stated here once and cited throughout.

**Modular monolith.** One Next.js application is the entire backend. Modules communicate through function calls inside one process and one transaction domain. The module boundaries follow the Six Practices from the canon: Sentences, Gates, Queue, Memory, Capacity & Spend, Handover, plus the cross-cutting Audit & Evidence, Reserved Actions and Settings modules. Each practice maps to one service file (`src/services/sentences.ts`, `src/services/gates.ts`, …) and one pure engine (`src/core/gate-engine.ts`, …). This buys transactional simplicity — a sentence approval, its capacity charge visibility and its audit event can share one transaction — at the cost that modules must respect boundaries by convention (they do: services never import each other's internals except the shared `appendAuditEvent`, `chargeReviewUnits` and `nextSeqReference` helpers).

**Pure engines vs. transactional services.** Code is split by purity. `src/core/` contains nine modules — `canonical.ts`, `audit-chain.ts`, `gate-engine.ts`, `queue-policy.ts`, `memory-engine.ts`, `capacity-engine.ts`, `handover-readiness.ts`, `idempotency.ts`, `reserved-actions.ts` — that are pure: same inputs, same outputs, no database, no environment. They hold the actual policy: verdict aggregation (BR-GAT-001), backoff and breaker transitions (BR-QUE-001, BR-QUE-003), support thresholds (BR-MEM-003), budget arithmetic (BR-CAP-001..004), readiness criteria (BR-HND-001), hash computation (BR-SEN-001, BR-AUD-001). `src/services/` contains the transactional wrappers that load evidence, call engines, and persist results with audit events. The 70 pure-engine tests run without any database; the 52 integration tests run the real services against real SQL.

**Fail-closed defaults.** Wherever the system is uncertain, it blocks. Unknown gate check types produce a `fail` check, never a silent pass (`src/core/gate-engine.ts`, BR-GAT-001). Missing evidence marks a check `skipped`, and `skipped` counts toward a pass only because the check never ran — but a check type the engine cannot evaluate fails the run. Questions without sufficient approved evidence produce `refused_unsupported` with fixed refusal text (BR-MEM-004). An action that would exceed the daily review budget raises `CapacityExceededError` and is rejected (BR-CAP-002). Reserved actions (`send`, `delete`, `pay`) cannot execute until a human authorizes them with an exact typed confirmation (BR-RES-003).

**Audit everything.** Every mutation of governed state — and several reads and system actions — appends an event to the per-tenant audit chain inside the same database transaction as the mutation (BR-AUD-002). The chain is hash-linked: each `entry_hash` commits to the previous entry's hash over canonical JSON (BR-AUD-001). Agents, humans and the system itself are all recorded with `actor_type` (`human`, `agent`, `system`).

**Single-tenant-first.** Tenancy is a row attribute, not an infrastructure tier. Every business table carries `tenant_id` with a foreign key to `tenants`, and every service query filters on it. There is no multi-tenant UI switching in v1 (one member ⇄ one tenant), no row-level security, no per-tenant sharding. The design isolates tenants by construction — a query written without the `tenant_id` filter is visibly wrong in review — and scales to many tenants as rows, not as deployments.

## 3. System context

The console sits between three groups of actors and a small set of platform services. Human actors (owner, operator, reviewer, auditor) use the console UI and the API. AI agents interact only through the API: they may read what their role permits, create tickets, and *request* reserved actions, but they can never authorize one. The platform services are PostgreSQL (Neon in production, PGlite embedded for tests and offline), Clerk for identity when configured, a cron scheduler that drives the worker endpoint, and — as integration points only — the external executors that would actually send, delete or pay in a future release.

Figure 1 shows the system context: actors, the console boundary, and the platform services. Note that the executor box sits outside the boundary: the default executor is a no-op integration point, and no real provider integration ships in v1.

```mermaid
flowchart LR
    subgraph humans["Humans"]
        O["Owner (rank 4)"]
        OP["Operator (rank 3)"]
        RV["Reviewer (rank 2)"]
        AU["Auditor (rank 1)"]
    end
    AG["AI agents<br/>actor_type = agent"]
    CR["Cron scheduler"]

    subgraph gm["Greymatter Conductor Console"]
        UI["Console UI<br/>Next.js App Router"]
        API["API route handlers<br/>/api/*"]
    end

    DB[("PostgreSQL<br/>Neon prod · PGlite dev/test")]
    CL["Clerk identity<br/>(optional)"]
    EX["External executors<br/>integration point, not shipped"]

    O --> UI
    OP --> UI
    RV --> UI
    AU --> UI
    AG --> API
    CR --> API
    UI --> API
    API --> DB
    UI --> DB
    CL -.-> UI
    CL -.-> API
    API -.-> EX
```

Figure 1: System context. Humans reach the console through the UI and the API; agents reach it only through the API; the cron scheduler drives the worker endpoint; Neon/PGlite is the single datastore; Clerk is optional; executors are an integration point outside the v1 boundary.

What to notice in Figure 1 is the direction of trust. The database is reachable only from the application process; agents never touch it directly. Clerk is dashed because the entire system works without it (dev identity). The executor is dashed because executing a reserved action or a ticket's real effect is a documented integration point, not a shipped provider call.

## 4. Logical architecture

Logically the system has six layers, each with a strict dependency direction (higher depends on lower, never the reverse):

1. **UI layer** — `src/app/(console)/*` server components and `src/app/sign-in/page.tsx`, plus hand-vendored shadcn-style components in `src/components/ui/` built on Radix primitives. Server components call services directly for reads and server actions for writes.
2. **Server actions layer** — `src/app/actions/*` (`"use server"` modules) turn form posts into service calls via the shared `runAction` helper in `src/app/actions/action-utils.ts`, which resolves the actor, converts errors to flash messages, revalidates the path and redirects.
3. **API layer** — `src/app/api/**/route.ts` route handlers built on the `withApi` wrapper in `src/lib/api.ts` (auth → role → Zod → idempotency → handler).
4. **Service layer** — `src/services/*.ts`, transactional and tenant-scoped; the only place that writes to the database.
5. **Engine layer** — `src/core/*.ts`, pure decision and identity functions.
6. **Data layer** — `src/db/index.ts` (driver selection) and `src/db/schema.ts` (28 tables, 20 enums), reached through Drizzle ORM.

Two cross-cutting libraries serve all layers: `src/lib/auth.ts` (actor resolution, role ranks, `requireRole`, `requireApprovalRole`) and `src/lib/api.ts` (the `withApi` wrapper and error mapping). Middleware (`src/middleware.ts`) handles route protection with Clerk when configured.

Figure 2 is the container view: one deployable Next.js container, one database, and the external actors and services.

```mermaid
flowchart TB
    B["Browser<br/>(operator / reviewer / auditor / owner)"]
    M["Middleware<br/>src/middleware.ts (Clerk route protection)"]
    subgraph nxt["Next.js 16 container (single deployable)"]
        M
        P["Server Components<br/>src/app/(console)/*"]
        SA["Server Actions<br/>src/app/actions/*"]
        RH["Route Handlers<br/>src/app/api/**/route.ts"]
        SVC["Service layer<br/>src/services/* (transactional)"]
        ENG["Core engines<br/>src/core/* (pure)"]
        DBL["Data layer<br/>src/db (Drizzle ORM)"]
    end
    PG[("PostgreSQL — Neon<br/>(PGlite for dev/test)")]
    CK["Clerk"]
    WN["Vercel Cron →<br/>POST /api/queue/tick"]
    AX["Agent callers"]

    B --> M
    M --> P
    P --> SA
    P --> SVC
    SA --> SVC
    RH --> SVC
    WN --> RH
    AX --> RH
    SVC --> ENG
    SVC --> DBL
    DBL --> PG
    nxt -.-> CK
```

Figure 2: Container view. All request paths (browser, server actions, agents, cron) converge on the service layer; engines are called only from services; the database is reached only through `src/db`.

The dependency direction in Figure 2 is the load-bearing constraint. Because engines never import services or the database, policy can be tested exhaustively without fixtures; because only services write, every write path is auditable in one place; because pages call services directly, there is no duplicated read logic between UI and API.

## 5. Application architecture

The application follows the Next.js 16 App Router with a strict call chain: **pages → server actions → services → engines → db**.

**Pages** are React Server Components under the `(console)` route group: `audit`, `capacity`, `gates`, `handover`, `memory` (plus `memory/[id]`), `sentences` (plus `sentences/[id]`), `queue`, `reserved`, `settings`, and the overview `page.tsx`. The group's `layout.tsx` calls `requireActor()` (redirecting anonymous users to `/sign-in`) and renders the sidebar navigation with the actor's name, role and tenant. Reads go straight to service query functions (`listSentences`, `listDocuments`, `capacitySnapshot`, `overviewSnapshot`, …). There are no client-side data fetches for governance data — the HTML arrives with the data rendered.

**Server actions** (`src/app/actions/sentences.ts`, `gates.ts`, `memory.ts`, `operations.ts`, `queue.ts`, `settings.ts`, `session.ts`) are `"use server"` functions that accept `FormData`. Every action delegates to `runAction(path, fn)` in `src/app/actions/action-utils.ts`: it resolves the actor with `getActor()`, runs the service call, catches `AuthorizationError` and `CapacityExceededError` (plus generic errors) into a flash message, calls `revalidatePath(path)`, and redirects back with `?msg=…`. This gives every console mutation identical error surfacing without per-page handling. Dev sign-in/sign-out (`session.ts`) also writes an `auth.dev_sign_in` audit event.

**Services** (section 4's layer 4) are the only writers. Each service function that mutates state opens `db.transaction(...)` and appends its audit events inside that transaction; row locks (`SELECT … FOR UPDATE`) guard read-modify-write lifecycles such as sentence approval, dead-letter recovery and breaker updates.

**Engines** are called from services with evidence already gathered; they never gather it themselves. The one nuance is gate evidence: `collectEvidence(tenantId)` in `src/services/gates.ts` pulls live audit verification, capacity, spend and knowledge staleness from the system, while `tests_pass` and `build_succeeds` evidence is caller-supplied (CI or the operator's run report) and stored with the run — the server cannot fabricate it (BR-GAT-003).

**Database access** goes through the cached Drizzle instance from `src/db/index.ts`. Services pass an optional `Tx` (transaction handle) down to helpers so audit appends join the caller's transaction; the type `DbOrTx = GreymatterDb | Tx` expresses "connection or transaction" everywhere.

Figure 3 shows the application component decomposition with the real files.

```mermaid
flowchart TB
    subgraph ui["UI — src/app/(console)"]
        PG1["page.tsx (overview)"]
        PGS["sentences · gates · queue · memory<br/>capacity · handover · reserved · audit · settings"]
        LAY["layout.tsx → requireActor()"]
    end
    subgraph act["Server actions — src/app/actions"]
        AU2["action-utils.ts runAction()"]
        AS["sentences · gates · memory · operations<br/>queue · settings · session"]
    end
    subgraph api2["API — src/app/api"]
        WA["lib/api.ts withApi()<br/>auth → zod → idempotency → handler"]
        RT["29 route files"]
    end
    subgraph svc["Services — src/services"]
        S1["sentences · gates · queue · memory<br/>capacity · handover · reserved"]
        S2["audit · exports · settings · overview"]
    end
    subgraph core["Core engines — src/core (pure)"]
        C1["canonical · audit-chain · gate-engine<br/>queue-policy · memory-engine"]
        C2["capacity-engine · handover-readiness<br/>idempotency · reserved-actions"]
    end
    subgraph dbx["Data — src/db"]
        SCH["schema.ts (28 tables, 20 enums)"]
        IDX["index.ts getDb() · isPglite()"]
    end
    AUTH["lib/auth.ts — Actor · ROLE_RANK<br/>requireRole · requireApprovalRole"]

    PGS --> AU2
    PG1 --> S2
    LAY --> AUTH
    AU2 --> AS
    AS --> S1
    AS --> S2
    RT --> WA
    WA --> S1
    WA --> S2
    S1 --> C1
    S1 --> C2
    S2 --> C1
    S1 --> IDX
    S2 --> IDX
    IDX --> SCH
    WA --> AUTH
```

Figure 3: Application component view. Every path from the UI or API lands in the service layer; engines are consumed only there; `lib/auth.ts` is shared by actions, API and the console layout.

## 6. Frontend architecture

The console is deliberately server-rendered. Each page is a server component that resolves the actor once via `requireActor()` (the layout does it for the whole group) and renders governance state as plain tables, badges and forms. There is no client state manager, no data-fetching library and no client cache to invalidate: after a mutation, the server action revalidates the module path and the next render reflects committed database state.

**Console pages.** The ten navigation entries map to the six practices plus cross-cutting views: Overview (`/`), Sentences, Gates, Queue, Memory, Capacity, Handover, Reserved, Audit, Settings. Detail pages exist where records have children: `sentences/[id]` shows versions and approvals; `memory/[id]` shows document versions and chunks. The `(console)` route group exists so `/sign-in` renders without the shell.

**Server components and actions.** Forms post to server actions (`<form action={createSentenceAction}>`), which keeps interactivity working with JavaScript failures and makes every write go through the same authorization and audit path as the API. The shared `runAction` helper turns every outcome — success, authorization failure, capacity refusal, domain error — into a redirect with a `msg` flash parameter the page renders.

**Design tokens.** The visual system is defined in `src/app/globals.css` as shadcn-compatible CSS custom properties in OKLCH: `--background`, `--foreground`, `--card`, `--primary`, `--secondary`, `--muted`, `--accent`, `--destructive`, `--success`, `--warning`, `--border`, `--input`, `--ring`, and `--radius: 0.5rem`, each with a `.dark` variant, mapped into Tailwind v4 through `@theme inline` (`--color-*`, `--radius-sm/md/lg`). Verdict colors are semantic: `--success` for pass, `--warning` for warn, `--destructive` for fail — the same three words the gate engine uses.

**Components.** `src/components/ui/` hand-vendors the needed shadcn primitives (badge, button, card, input, label, select, separator, table, tabs, textarea) on Radix primitives rather than pulling the full registry; `src/components/console.tsx` assembles page furniture. Icons come from lucide-react. The result is a small, auditable UI surface consistent with the product's governance posture: nothing renders that the database does not vouch for.

## 7. Backend architecture

Every API route handler is built with the `withApi` wrapper from `src/lib/api.ts`. A route declares its minimum role, an optional Zod schema and an optional idempotency endpoint name; `withApi` composes the rest:

```ts
export const POST = withApi(
  "operator",
  async ({ actor, body }) => { /* call a service, return jsonOk(...) */ },
  { parse: createSchema, idempotent: "POST /api/sentences" },
);
```

The pipeline, in order: (1) for POST/PUT/PATCH the raw body is read and JSON-parsed; (2) if a `parse` schema is given, `body = schema.parse(body)` — a `ZodError` becomes HTTP 400 `validation_failed` with the Zod issues attached; (3) `getApiActor(req)` resolves the actor from the Clerk session or the `x-dev-member-id` header — no actor means HTTP 401 `unauthenticated`; (4) `requireRole(actor, minRole)` enforces the role floor — failure raises `AuthorizationError`, mapped to HTTP 403; (5) if `opts.idempotent` is set and the request carries an `Idempotency-Key` header, `executeIdempotent` looks up `(tenant_id, key)` in `idempotency_keys`: a key bound to a different endpoint or a different canonical request hash returns HTTP 409 `idempotency_conflict` (BR-IDM-002, BR-IDM-003), a hash match replays the stored response snapshot with header `x-idempotent-replay: true`, and a first execution stores the snapshot after a successful response; (6) the handler runs the service call and returns `jsonOk(...)` or `jsonError(...)`.

Error mapping is centralized in `errorResponse`: `AuthorizationError` → 403, `CapacityExceededError` → 429 `capacity_exceeded`, `ZodError` → 400, messages matching the tenant-scoped "not found in this tenant" family → 404, everything else → 400 `bad_request`. The JSON error envelope is uniform: `{"error": {"code", "message", …}}`.

`GET /api/health` is the only public endpoint (declared `withApi("public", …)`); everything else requires an actor and a role floor — reads at `auditor`+, writes at `operator`+, handover completion and settings owner-actions at `owner`.

Figure 4 traces one idempotent write (`POST /api/sentences` with an `Idempotency-Key`) through the whole stack: middleware → wrapper → Zod → actor/role → idempotency → service → engine → database transaction with its audit append.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client (browser / agent)
    participant MW as middleware.ts
    participant WA as withApi (lib/api.ts)
    participant Z as Zod schema
    participant SV as Service (services/sentences.ts)
    participant EN as Engine (core/canonical.ts)
    participant DB as PostgreSQL (Drizzle tx)
    participant AD as appendAuditEvent (services/audit.ts)

    C->>MW: POST /api/sentences + Idempotency-Key
    MW->>WA: route(request) — Clerk pass-through/protect, API auth is withApi's job
    WA->>WA: req.text() → JSON.parse
    WA->>Z: parse(body)
    Z-->>WA: typed body (ZodError → 400 validation_failed)
    WA->>WA: getApiActor(req) — none → 401 unauthenticated
    WA->>WA: requireRole(actor, "operator") — below → 403
    WA->>WA: executeIdempotent — replay snapshot (x-idempotent-replay) or 409 idempotency_conflict
    WA->>SV: createSentence(actor, input)
    SV->>EN: sentenceContentHash — canonicalJson({statement, scope, permittedTools sorted}) → SHA-256
    SV->>DB: db.transaction: nextSeqReference → INSERT sentences, INSERT sentence_versions
    DB->>AD: appendAuditEvent(input, tx)
    AD->>DB: pg_advisory_xact_lock + read last entry_hash + INSERT audit_events
    DB-->>SV: commit — sentence row
    SV-->>WA: sentence
    WA-->>C: 201 {sentence} — response snapshot stored for the key
```

Figure 4: Request lifecycle for an idempotent write. Validation, authentication, authorization and idempotency all resolve before the service runs; the service's transaction carries both the domain rows and the audit event; only a successful response is snapshotted for replay.

## 8. Authentication architecture

Authentication has two implementations behind one interface. `src/lib/auth.ts` exposes `getActor()` (for server components and server actions, reading cookies) and `getApiActor(req)` (for route handlers, reading headers). Both return the same `Actor` shape: `memberId`, `externalId`, `email`, `displayName`, `role`, `tenantId`, `tenantName`.

**Clerk path.** When `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` are both set, `isClerkConfigured()` returns true. `getApiActor` dynamically imports `@clerk/nextjs/server`, calls `auth()`, and loads the member row whose `external_id` equals the Clerk user id, joining `members` to `tenants` for the tenant name. A Clerk user only becomes an actor if an explicit `members` row exists — membership is an explicit, auditable insert, not automated provisioning (a documented v1 non-goal). `src/middleware.ts` wraps requests in `clerkMiddleware` and applies `auth.protect()` to the route matcher covering `/`, `/sentences(.*)`, `/gates(.*)`, `/queue(.*)`, `/memory(.*)`, `/capacity(.*)`, `/handover(.*)`, `/audit(.*)`, `/reserved(.*)` and `/settings(.*)`. If Clerk raises (misconfiguration), the code falls through to the dev path rather than crashing.

**Dev fallback path.** Without Clerk keys, identity is deterministic and local. In the UI, the `/sign-in` page lists seeded members and `devSignInAction` sets the `gm_dev_member` cookie (httpOnly, sameSite lax, 30-day max age) to the member's id and appends an `auth.dev_sign_in` audit event. In tests and scripts, the `x-dev-member-id` request header names the member directly. Both paths resolve through the same `members` → `tenants` join, so role and tenant semantics are identical to the Clerk path.

Authentication is therefore unauthenticated-redirect at the page level (`requireActor` → `/sign-in`), 401 at the API level, and actor-shaped everywhere below. Figure 5 shows both paths.

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant MW as middleware.ts
    participant H as Route handler / Server component
    participant AUTH as lib/auth.ts
    participant CK as Clerk
    participant DB as PostgreSQL (members ⋈ tenants)

    B->>MW: request
    alt Clerk configured
        MW->>CK: clerkMiddleware + auth.protect() on protected routes
        CK-->>MW: session ok (or redirect to sign-in)
        MW->>H: next(request)
        H->>AUTH: getActor() / getApiActor(req)
        AUTH->>CK: auth() → userId
        AUTH->>DB: select member where external_id = userId
        DB-->>AUTH: member row + tenant
        AUTH-->>H: Actor (role, tenantId) | null
    else Dev fallback (no Clerk keys)
        MW->>H: pass-through
        H->>AUTH: getActor() reads cookie gm_dev_member<br/>getApiActor() reads x-dev-member-id
        AUTH->>DB: select member where id = memberId
        DB-->>AUTH: member row + tenant
        AUTH-->>H: Actor | null
    end
    alt no Actor
        H-->>B: redirect /sign-in (page) or 401 unauthenticated (API)
    else Actor resolved
        H-->>B: render page / continue withApi pipeline (requireRole)
    end
```

Figure 5: Authentication sequence. Clerk session claims and the dev cookie/header both resolve to the same `Actor` loaded from `members ⋈ tenants`; a missing member row means no actor, whatever the identity provider says.

## 9. Authorization architecture

Authorization is role-based inside the tenant and evaluated after authentication. `src/lib/auth.ts` defines the ranks:

```ts
export const ROLE_RANK: Record<MemberRole, number> = {
  auditor: 1, reviewer: 2, operator: 3, owner: 4,
};
```

`hasRole(actor, min)` compares ranks; `requireRole(actor, min)` throws `AuthorizationError` when the actor's rank is below the minimum. Endpoints declare their floor in `withApi`: reads need `auditor`+, ordinary writes need `operator`+, handover completion (`completeHandover`) and settings owner-actions require `owner` outright. Service functions re-assert their own floor (`requireRole(actor, "operator")` at the top of `createTicket`, `engageShutter`, `recoverDeadLetter`, …), so console actions and API handlers get the same enforcement even if a future caller forgets the wrapper.

Approvals are a separate accountability boundary: `requireApprovalRole(actor)` accepts only `reviewer` or `owner`. An operator outranks a reviewer for daily operations but cannot approve or reject sentences or documents — this implements BR-SEN-003's separation between doing and deciding. Self-approval (the owner approving their own sentence) is permitted and recorded as such via `payload.selfApproval` in the audit event — a documented residual risk of the single-operator company (section 19).

Cross-tenant access is structurally impossible: every service query filters on `tenant_id`, and records are looked up with both the id and the tenant, yielding the 404 "not found in this tenant" family rather than a cross-tenant leak.

Figure 6 shows the decision flow `withApi` and the services apply.

```mermaid
flowchart TB
    REQ["Incoming request"] --> AUTHN{"Actor resolved?<br/>(Clerk session or dev header)"}
    AUTHN -- no --> R401["401 unauthenticated"]
    AUTHN -- yes --> ROLE{"ROLE_RANK actor.role >=<br/>ROLE_RANK endpoint minimum?"}
    ROLE -- no --> R403["403 forbidden (AuthorizationError)"]
    ROLE -- yes --> APPROVAL{"Approval operation?<br/>(approve/reject sentence or document)"}
    APPROVAL -- yes --> APR{"role is reviewer or owner?<br/>requireApprovalRole"}
    APR -- no --> R403
    APR -- yes --> OWNER{"Owner-only operation?<br/>(handover completion, settings owner actions)"}
    OWNER -- yes --> OW{"role == owner?"}
    OW -- no --> R403
    OW -- yes --> CAP{"Charge review units?<br/>canAffordUnits (BR-CAP-002)"}
    OWNER -- no --> CAP
    CAP -- exceeds budget --> R429["429 capacity_exceeded"]
    CAP -- within budget --> TEN["Tenant-scoped query: WHERE tenant_id = actor.tenantId"]
    TEN --> FOUND{"Record in this tenant?"}
    FOUND -- no --> R404["404 not_found"]
    FOUND -- yes --> OK["200 / 201 — mutation + audit event"]
```

Figure 6: Authorization decision flow. Rank comparison is the main gate; `requireApprovalRole` and owner-only checks are narrow second gates; capacity is enforced as a budget decision; tenant scoping turns foreign ids into 404s rather than leaks.

## 10. Database interaction architecture

All database access flows through `src/db/index.ts`, which returns a cached Drizzle instance of type `GreymatterDb` (`PostgresJsDatabase<typeof schema>`). Two drivers are supported behind the same interface:

**postgres-js on real PostgreSQL (production).** When `GM_DB_DRIVER` is not `pglite`, `getDb()` builds `postgres(connectionString, { prepare: false })` and wraps it with `drizzle-orm/postgres-js`. `prepare: false` keeps the driver compatible with pooled serverless Postgres (Neon), where prepared statements cannot survive across pool connections. This is the path production Vercel deployments take against Neon.

**PGlite embedded (tests and offline development).** `isPglite()` returns true when `GM_DB_DRIVER=pglite` or `DATABASE_URL` starts with `pglite:`. The driver is `drizzle-orm/pglite` over an in-memory `PGlite` instance. Tests go further: `tests/helpers.ts` sets `GM_DB_DRIVER=pglite` per file, applies the real SQL migrations via the Drizzle PGlite migrator, and seeds two tenants and five members — every test runs against real SQL with real constraints, no mocking layer.

Transactions use Drizzle's `db.transaction(async (tx) => …)`. The `Tx` and `DbOrTx` types let services thread a transaction into helpers (`appendAuditEvent(input, tx)`, `chargeReviewUnits(…, tx)`, `nextSeqReference(…, exec)`) so the mutation, its capacity ledger row and its audit event commit or roll back together.

**The transaction-isolation constraint.** A transaction callback must never run queries on the outer `getDb()` connection — every query inside the transaction must use the `tx` handle. The reason is driver-dependent: on PGlite there is exactly one connection, so a nested query on the outer connection interleaves with the open transaction on the same session and deadlocks the pipeline. The codebase documents and honors this in `completeHandover` (`src/services/handover.ts`): readiness evidence is deliberately computed *before* `db.transaction` opens, with the comment "Readiness queries run on the outer connection — never inside the transaction (single-connection drivers would deadlock; see guide)." The same rule is why `appendAuditEvent` serializes standalone appends through an in-process mutex on PGlite (section 14) and why `claimDueTickets` re-reads nothing from the outer connection once its transaction is open.

Row locking is explicit where lifecycles race: `loadSentenceForUpdate` uses `.for("update")` before status transitions, `recordAttempt` re-locks the ticket row because the caller's object may be stale, `recoverDeadLetter` locks both the dead-letter row and the ticket, and breaker updates lock the breaker row. The claim path uses `FOR UPDATE SKIP LOCKED` so concurrent workers never double-claim (section 12).

## 11. Governance engine

The governance rules of the product live in `src/core/` as nine pure modules. Services gather evidence, call an engine, and persist the decision; the engines themselves know nothing about the database. This section walks each engine and the two lifecycle sequences that show them in action.

**Canonical identity** (`src/core/canonical.ts`). Every hash in the system is `SHA-256` over canonical JSON: object keys sorted lexicographically at every depth, arrays keep their order, no insignificant whitespace, `undefined` dropped and `null` preserved, and non-JSON values (bigint, symbol, function) rejected loudly via `CanonicalizationError`. `-0` normalizes to `0`. The exports are `canonicalJson`, `sha256Hex`, `canonicalHash` and `hashEquals` (a constant-time-style compare). This module underwrites BR-SEN-001, BR-AUD-001 and the idempotency request hash.

**Gate engine** (`src/core/gate-engine.ts`). `evaluateGate(checks, evidence)` evaluates each `GateCheckDefinition` against typed `GateEvidence` and aggregates: any check `fail` ⇒ verdict `fail`; else any `warn` ⇒ `warn`; else `pass` (with `skipped` treated as absent). Missing evidence yields `skipped`; an unknown check type yields `fail` — fail closed (BR-GAT-001). The six standard types are `tests_pass`, `build_succeeds`, `audit_chain_intact`, `budget_within_ceiling`, `review_capacity_available`, `knowledge_current`. The result carries `overridable: verdict === "warn"` — the engine marks overridability, the service enforces it (BR-GAT-002).

**Queue policy** (`src/core/queue-policy.ts`). `DEFAULT_RETRY_POLICY` is `{ maxRetries: 3, baseDelayMs: 60_000, maxDelayMs: 1_800_000 }`. `attemptOutcomeRule(attemptNumber, maxRetries, failedAt)` dead-letters when the attempt number reaches `1 + maxRetries` (attempt numbers are 1-based), otherwise schedules the retry at `baseDelayMs × 2^(n−1)` capped at 30 minutes (BR-QUE-001). Breaker transitions over the `closed` → `open` → `half_open` states: `breakerOnFailure` counts consecutive failures, opens at threshold 5, and reopens immediately if a half-open probe fails; `breakerOnSuccess` closes and resets; `breakerClaimDecision` blocks claims while open, allows exactly one probe after the 5-minute cooldown, and prevents a second concurrent probe while one is in flight (BR-QUE-003). `shutterClaimDecision` blocks all claims for a type with an engaged shutter (BR-QUE-004).

**Memory engine** (`src/core/memory-engine.ts`). `chunkContent` packs paragraphs into ~800-character chunks (`TARGET_CHUNK_CHARS`) with no mid-sentence cuts; `buildChunks` stamps each chunk with a citation id `DOC-0001#v1#c3` (1-based chunk index) and a canonical content hash. `tokenize` lowercases, strips non-word characters and removes a stopword list so questions score on content words. `scoreChunks` blends 70% question-token coverage plus 30% specificity, rounded to three decimals. `decideSupport` requires the best chunk to score ≥ `SUPPORT_THRESHOLD` (0.34) *and* cover ≥ `COVERAGE_THRESHOLD` (0.5) of the question's tokens (BR-MEM-003); supported answers cite up to 5 chunks above threshold. `composeAnswer` joins cited chunk text with `Sources:` citation ids or returns the fixed `refused_unsupported` refusal (BR-MEM-004).

**Capacity engine** (`src/core/capacity-engine.ts`). `capacityStatus` and `spendStatus` return `ok | warn | exceeded` against budget and ceiling with warning bands (default warn threshold 80 units of a 100-unit budget; spend warn ratio 0.8). `canAffordUnits` is the charge-before-accept check (BR-CAP-002). Money is integer micros: `MICROS_PER_UNIT = 1_000_000`, `toMicros` rounds float inputs at the boundary, `fromMicros`/`formatMicros` convert back, and non-integer micros are rejected by the service (BR-CAP-004). `forecastSpend` gives a linear burn projection.

**Handover readiness** (`src/core/handover-readiness.ts`). `computeHandoverReadiness(evidence)` evaluates seven criteria — keys `runbooks_published`, `runbooks_rehearsed` (a published runbook rehearsed within 30 days), `rehearsal_evidence`, `sentences_approved`, `no_open_dead_letters`, `settings_documented`, `audit_chain_verified` — and reports `ready` only when all seven pass, with per-criterion detail naming exactly what is missing (BR-HND-001).

**Idempotency** (`src/core/idempotency.ts`). `requestHash(endpoint, body)` hashes canonical JSON of `{endpoint, body}` so key-order-equivalent payloads replay instead of conflicting; `requestHashMatches` compares stored and computed hashes; `IDEMPOTENCY_REPLAY_HEADER` names the `x-idempotent-replay` header.

**Reserved actions** (`src/core/reserved-actions.ts`). `requiredConfirmationPhrase` builds the typed confirmation `VERB RESOURCE_TYPE RESOURCE_ID` (e.g. `PAY INVOICE INV-2026-001`) so a stale or misdirected phrase cannot match (BR-RES-003). `canRequestReservedAction` allows any actor; `authorizeReservedAction` requires `actorType === "human"` plus the exact typed phrase; `canExecuteReservedAction` requires status `authorized` within the 24-hour TTL (`RESERVED_ACTION_TTL_MS`) (BR-RES-002, BR-RES-004).

Figure 7 shows the sentence approval lifecycle — the deepest governance sequence, spanning roles, versions, hashes and capacity.

```mermaid
sequenceDiagram
    autonumber
    participant OP as Operator (rank 3)
    participant SV as sentences service
    participant DB as PostgreSQL (tx)
    participant RV as Reviewer / Owner
    participant CAP as capacity service
    participant AD as Audit chain

    OP->>SV: createSentence / reviseSentence
    SV->>DB: INSERT sentence_versions (content_hash) — status draft
    OP->>SV: submitForApproval
    SV->>DB: status = pending_approval
    RV->>SV: decideApproval(approved | rejected) — requireApprovalRole
    SV->>DB: SELECT … FOR UPDATE; status must be pending_approval
    SV->>DB: INSERT approvals (decision, reviewer, rationale)
    SV->>DB: status = approved, approved_version = current, approved_hash = version.contentHash
    SV->>AD: sentence.approved (payload.selfApproval recorded when reviewer = owner)
    SV->>CAP: chargeReviewUnits("sentence_approval", 5 units) — AFTER the decision transaction
    CAP-->>SV: charged | CapacityExceededError → decision stands, chargedUnits = -1
    SV-->>RV: ApprovalResult { sentence, chargedUnits }
```

Figure 7: Sentence approval sequence. The decision (including its approval row, hash binding and audit event) commits first; the capacity charge runs after and never rolls the decision back — an exhausted budget surfaces as `chargedUnits = -1` and on the Capacity page (BR-CAP-002's documented behavior). Rejection follows the same shape with `sentence.rejected` and 2 units.

Figure 8 shows a gate run from evidence collection to verdict and optional override.

```mermaid
sequenceDiagram
    autonumber
    participant OP as Operator
    participant SV as gates service
    participant EV as collectEvidence
    participant EN as gate engine (pure)
    participant DB as PostgreSQL (tx)

    OP->>SV: runGate(gateId, externalEvidence)
    SV->>EV: collectEvidence(tenantId)
    EV->>EV: verifyTenantAuditChain → audit.verified
    EV->>EV: capacitySnapshot → reviewCapacity
    EV->>EV: spendSummary → spend vs ceiling
    EV->>EV: knowledgeStaleness → approved/stale documents
    Note over EV: tests_pass + build_succeeds evidence is caller-supplied (BR-GAT-003)
    SV->>EN: evaluateGate(gate.checks, evidence)
    EN-->>SV: verdict pass | warn | fail, per-check status, overridable = (verdict == warn)
    SV->>DB: transaction: INSERT gate_runs (status passed|warned|failed, evidence JSONB),<br/>INSERT gate_checks (pass|warn|fail|skipped), append gate.run_evaluated
    OP->>SV: overrideRun(runId, rationale) — only verdict warn, operator+
    SV->>DB: FOR UPDATE: status = overridden, override_rationale, audit gate.run_overridden; charge gate_override (3 units)
```

Figure 8: Gate evaluation sequence. Live evidence (audit, capacity, spend, knowledge) is collected from the running system; tests/build evidence arrives from the caller; the pure engine decides; the run, its per-check rows and the audit event commit together. A `fail` verdict can never be overridden.

## 12. Queue processing architecture

The queue is a PostgreSQL-backed durable work queue with an HTTP-driven worker. There is no broker and no long-running worker process; the unit of work scheduling is the `POST /api/queue/tick` endpoint, which a production cron scheduler calls on an interval.

**Claiming (BR-QUE-002).** `claimDueTickets(workerId, tenantId, limit = 5)` runs in three steps. First, on the outer connection, it loads the tenant's `queue_shutters` and `queue_breakers` and computes two sets with the pure policy functions: `blockedTypes` (engaged shutters; open breakers still inside cooldown) and `probeTypes` (breakers whose cooldown elapsed — each allowed exactly one probe ticket). Second, inside one transaction it selects due tickets — `status in ("pending", "failed")`, `next_attempt_at <= now`, ordered by `priority` asc (1 is highest) then `next_attempt_at` asc — with `.for("update", { skipLocked: true })`, so a second concurrent worker skips rows the first has locked instead of blocking. Probe types take one ticket each before the general fill. Third, claimed rows flip to `status = "in_progress"` with `claimed_by = workerId` and `claimed_at = now`. A `queue.claimed` audit event (actorType `system`) is appended after the claim transaction commits.

**Execution.** `processDueTickets(actor, execute, opts)` loops over claimed tickets and calls the injected `ExecuteTicketFn`, which returns `{ ok, error?, costMicros?, costProvider? }`. The function is the **executor integration point**: the shipped default is a no-op that returns `{ ok: true, costMicros: 0, costProvider: "none" }` — real provider dispatch is a documented v1 non-goal. The tick endpoint supports `?simulate=fail` to force executor failure for breaker and dead-letter drills, `?limit=` (capped at 25) and `?worker=` to name the worker in audit events.

**Recording outcomes.** `recordAttempt` opens its own transaction and re-reads the ticket `FOR UPDATE` (the caller's object may be stale after retries). It inserts a `ticket_attempts` row with `attempt_number = retry_count + 1`. On success the ticket becomes `succeeded` with `completed_at`, the breaker closes via `breakerOnSuccess`, and `ticket.succeeded` is audited. On failure the pure `attemptOutcomeRule` decides: if `attemptNumber >= 1 + maxRetries` the ticket becomes `dead_letter` and a `dead_letters` row is created (`BR-QUE-001`); otherwise the ticket becomes `failed` with `retry_count = attemptNumber` and `next_attempt_at = failedAt + backoff`. The breaker takes `breakerOnFailure` either way, and `ticket.failed` or `ticket.dead_letter` is audited. A cost entry is recorded after commit when the executor attributed spend.

**Recovery and controls.** `recoverDeadLetter` (operator+) requeues the original ticket — `status = pending`, `retry_count = 0`, `next_attempt_at = now` — stamps the dead-letter row with `recovered_at` and `resolved_by_member_id`, and audits `queue.dead_letter_recovered`; a dead letter can be recovered once. `engageShutter` and `resetBreaker` are operator+ and audited with the member id (BR-QUE-004, BR-QUE-003).

Figure 9 shows the full tick.

```mermaid
sequenceDiagram
    autonumber
    participant CR as Cron scheduler
    participant API as POST /api/queue/tick
    participant Q as queue service
    participant DB as PostgreSQL
    participant EX as Executor (integration point)
    participant AD as Audit chain

    CR->>API: tick (worker id, limit)
    API->>Q: processDueTickets(tenantId, execute)
    Q->>DB: read queue_shutters + queue_breakers (outer connection)
    Note over Q: blockedTypes = shutters engaged + open breakers in cooldown;<br/>probeTypes = cooldown elapsed → exactly one probe ticket
    Q->>DB: transaction: SELECT … WHERE status in (pending, failed) AND next_attempt_at <= now<br/>ORDER BY priority, next_attempt_at FOR UPDATE SKIP LOCKED
    Q->>DB: UPDATE claimed → status in_progress, claimed_by, claimed_at
    Q->>AD: queue.claimed (system actor)
    loop each claimed ticket
        Q->>EX: execute(ticket)
        EX-->>Q: { ok, error?, costMicros?, costProvider? }
        Q->>DB: recordAttempt tx: INSERT ticket_attempts (attempt_number = retry_count + 1)
        alt ok
            Q->>DB: ticket → succeeded; breaker → closed (breakerOnSuccess); audit ticket.succeeded
        else failed and attempt >= 1 + max_retries
            Q->>DB: ticket → dead_letter; INSERT dead_letters; audit ticket.dead_letter
        else failed, retries remain
            Q->>DB: ticket → failed, next_attempt_at = +backoff (60 s × 2^(n−1), cap 30 min); audit ticket.failed
        end
    end
    API-->>CR: { claimed, succeeded, failed }
```

Figure 9: Ticket processing sequence. Shutter and breaker policy is computed before the claim transaction; the claim itself is `FOR UPDATE SKIP LOCKED` so concurrent ticks never double-claim; outcome recording applies retry, dead-letter and breaker policy from the pure queue-policy engine, all inside one transaction with its audit events.

## 13. Knowledge architecture

The memory module ("Cage the Memory") turns approved documents into citable evidence and refuses everything else. The pipeline is: register a document → add a version (hash + chunk) → review → approve → answer.

**Chunking.** `addDocumentVersion` hashes the content canonically (`{reference, version, content}`) and calls the pure `buildChunks(reference, version, content)`. Chunking splits on blank lines and packs paragraphs up to ~800 characters (`TARGET_CHUNK_CHARS`); an oversized paragraph becomes its own chunk rather than being cut mid-sentence. Each chunk is stamped with a citation id `DOC-0001#v1#c3` — document reference, `v` + version number, `c` + 1-based chunk index — and its own content hash over `{reference, version, index, content}`. Chunks are inserted in the same transaction that inserts the version row, and the document moves to `under_review`.

**Citation ids as identity.** The tenant-wide unique index `document_chunks_citation_uq` on `(tenant_id, citation_id)` makes a citation id a stable, tenant-unique address for a piece of approved prose. Answers store citations as an array of these ids in `answers.citations` JSONB, so any answer can be traced back to exact text without resolving a vector or an external store.

**Approval gates evidence (BR-MEM-002).** `answerQuestion` resolves the tenant's `approved` documents, then the *latest version* of each (last row wins per document), then loads only those versions' chunks. Archiving a document removes it from the candidate set immediately — no approval, no evidence; archived, no evidence again. Rejected or `under_review` content is invisible to the answer path.

**Lexical evidence scoring (BR-MEM-003).** Matching is deliberately transparent: tokenize question and chunks (lowercase, stopwords removed), score each chunk as `0.7 × coverage + 0.3 × specificity` where coverage is the fraction of question tokens present in the chunk and specificity the fraction of chunk tokens hit by the question. An answer is supported when the best chunk scores ≥ 0.34 and covers ≥ 0.5 of the question's tokens; up to 5 chunks above 0.34 are cited.

**Refusal over improvisation (BR-MEM-004).** Unsupported questions produce status `refused_unsupported` with the fixed refusal text ("I cannot answer this from approved knowledge. …") — the engine never generates prose. Every answer, supported or refused, is stored in `answers` with an audit event (`memory.answer_recorded`, actorType `system`, action `answer` or `refuse`).

**Planned (not implemented in v1):** embedding-based retrieval. The lexical scorer is the documented design choice — see section 19 for the trade-off.

## 14. Audit architecture

The audit chain is the system's memory of *who did what, when, and on what evidence*, and it is the reason most service functions look the way they do. `audit_events` is append-only: no update or delete path exists anywhere in the codebase.

**Hash chaining (BR-AUD-001).** For each event, `computeEntryHash` computes `entry_hash = SHA-256(canonicalJson({seq, tenantId, eventType, actorType, actorId, resourceType, resourceId, action, payload, prevHash, createdAt}))`. The first event of a tenant's chain uses `GENESIS_PREV_HASH` — 64 zeros. Because each entry commits to its predecessor's hash, any retroactive edit or deletion of a hashed field breaks verification. `summary` is deliberately *not* hashed (documented limitation); `payload` and all identity fields are. `seq` is a global bigserial; a tenant's chain is the events filtered by `tenant_id` ordered by `seq`.

**Transactional append (BR-AUD-002).** `appendAuditEvent(input, tx?)` from `src/services/audit.ts` is the only writer. When the caller passes a transaction handle, the append joins that transaction — the mutation and its audit record commit atomically. When called without one (lazy expiry, exports, dev sign-in), it opens its own transaction.

**Concurrency.** Two simultaneous appends could read the same "last" entry and fork the chain, so appends serialize per tenant. On pooled Postgres the append takes a transaction-scoped advisory lock: `pg_advisory_xact_lock(key)` where `key = FNV-1a(tenantId) mod 710_000_000` (`AUDIT_LOCK_SPACE`), released automatically at commit. On PGlite — a single connection — a transaction containing an advisory lock wedges the query pipeline, so the lock is skipped and an in-process mutex (`serializeIfPglite`, a promise-chain) serializes standalone appends instead; inside a caller's transaction on the single connection, serialization is already guaranteed by the driver. This is the second half of the documented transaction-isolation constraint from section 10.

**Verification.** `verifyAuditChain(events)` walks the chain in ascending seq, checks each `prevHash` linkage and recomputes each `entryHash`, returning `{valid, events, brokenAtSeq, reason}`. `GET /api/audit/verify` exposes it; the handover readiness engine consumes it as the `audit_chain_verified` criterion; gate evidence consumes it as `audit_chain_intact`. Exports embed the chain and its digest so a recipient can re-verify offline (Data Architecture Guide, section 15).

```mermaid
sequenceDiagram
    autonumber
    participant SV as Mutating service (e.g. sentences)
    participant AU as appendAuditEvent (services/audit.ts)
    participant DB as PostgreSQL (tx)
    participant CH as core/audit-chain.ts (pure)

    SV->>AU: appendAuditEvent(input, tx) — inside the mutation transaction
    alt pooled Postgres (Neon)
        AU->>DB: SELECT pg_advisory_xact_lock(FNV-1a(tenantId) mod 710_000_000)
        Note over DB: lock held until commit — per-tenant append serialization
    else PGlite (dev/test)
        AU->>AU: serializeIfPglite mutex (advisory lock skipped — would wedge the pipeline)
    end
    AU->>DB: SELECT seq, entry_hash FROM audit_events WHERE tenant_id = …<br/>ORDER BY seq DESC LIMIT 1
    AU->>CH: computeEntryHash({seq = last + 1, …, prevHash = last.entryHash ?? GENESIS (64 zeros), createdAt})
    CH-->>AU: entry_hash (SHA-256 over canonical JSON)
    AU->>DB: INSERT audit_events (prev_hash, entry_hash)
    DB-->>SV: commit — mutation + audit event atomically
    Note over SV,DB: verifyAuditChain later recomputes every entry_hash<br/>and checks prev_hash linkage (GET /api/audit/verify)
```

Figure 10: Audit append sequence. The advisory lock (pooled Postgres) or the in-process mutex (PGlite) prevents chain forks; `prev_hash` links the new entry to the previous one; `entry_hash` commits to the full record content; everything commits in the caller's transaction.

## 15. API architecture

The API is a JSON-over-HTTP surface of 29 route files under `src/app/api/`, listed in full in the canon. It follows resource conventions with action subroutes:

- **Resources:** `sentences`, `documents`, `gates`, `tickets`, `runbooks`, `handovers`, `reserved-actions`, `costs` — each with `GET` (list; `auditor`+) and `POST` (create; `operator`+).
- **Lifecycle actions:** `POST /api/sentences/[id]/transition`, `/api/documents/[id]/transition`, `/api/runbooks/[id]/transition`, `/api/reserved-actions/[id]/transition` (status machines), `POST /api/gates/[id]/run`, `POST /api/gate-runs/[id]/override`, `POST /api/dead-letters/[id]/recover`, `GET+POST /api/handovers/[id]`.
- **Control planes:** `GET/POST /api/queue/breakers`, `GET/POST /api/queue/shutters`, `POST /api/queue/tick` (worker entry).
- **Cross-cutting reads:** `GET /api/overview` (dashboard snapshot), `GET /api/capacity`, `GET /api/audit/events` + `GET /api/audit/verify`, `GET /api/dead-letters`, `GET/POST /api/answers` (memory Q&A), `GET/PUT /api/settings` (owner).
- **Exports:** `GET /api/exports/audit` (JSON bundle; `?download=true` for a file) and `GET /api/exports/bundle.zip` (ZIP: manifest, evidence JSON, operational markdown, README with chain digest).
- **Health:** `GET /api/health` — public, no auth.

Every route declares `export const dynamic = "force-dynamic"` — governance data is never cached at the route level. Write endpoints on tickets, documents, gates, sentences, costs and reserved-actions accept `Idempotency-Key` (BR-IDM-003) via the `withApi` `idempotent` option, whose endpoint name (e.g. `"POST /api/sentences"`) is part of the conflict identity. All responses use the `{error: {code, message, …}}` envelope on failure; success bodies are resource-shaped (`{sentence}`, `{tickets: [...]}`, `{claimed, succeeded, failed}` for a tick).

Agents are first-class API citizens with the same role semantics as humans: with `operator`-grade membership they can create tickets and request reserved actions; they can never pass `requireApprovalRole` by role alone (approvals need a `reviewer`/`owner` member) and `authorizeReservedAction` additionally rejects non-human actor types at the policy layer.

## 16. Deployment architecture

The reference deployment is **Vercel (application) + Neon (PostgreSQL) + Clerk (identity) + a cron scheduler (worker driver)**, with PGlite carrying tests and offline development.

- **Application tier.** The Next.js 16 app deploys as serverless functions. `next.config.ts` sets `serverExternalPackages: ["@electric-sql/pglite", "postgres"]` so both DB drivers load natively instead of being bundled — PGlite's wasm/URL handling breaks under webpack, and postgres.js must stay external for the same tracing reasons. `outputFileTracingExcludes` keeps `publications/**` and `docs/**` out of the build graph.
- **Data tier.** Neon PostgreSQL is the single datastore; `DATABASE_URL` carries the pooled connection string, and the postgres-js driver runs with `prepare: false` for pool compatibility. Schema changes ship as versioned SQL migrations in `db/migrations/` applied by `db/migrate.ts` (`npm run db:migrate`); `drizzle-kit generate` produces them from `src/db/schema.ts`.
- **Identity.** Clerk when `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` + `CLERK_SECRET_KEY` are present; otherwise the dev-identity path (section 8) works end to end for local runs.
- **Worker scheduling.** A cron job (Vercel Cron or any scheduler) POSTs `/api/queue/tick` on an interval; the endpoint is stateless, so frequency is the throughput knob. The canon documents that no horizontal worker scaling guarantee exists on PGlite — that driver exists for tests/offline only.
- **Tests and CI.** Vitest runs with the forks pool; each test file gets a fresh in-memory PGlite, real migrations and a seeded two-tenant environment (122 tests: 70 pure-engine + 52 integration). `npm run smoke` boots the built server on PGlite and verifies health, 401 enforcement, the sign-in page and redirects. GitHub Actions (`.github/workflows/ci.yml`) runs the suite.

```mermaid
flowchart TB
    subgraph vercel["Vercel"]
        EDGE["Edge middleware<br/>(Clerk route protection)"]
        FN1["Serverless functions<br/>console pages + server actions"]
        FN2["Serverless functions<br/>/api/* route handlers"]
        CRON["Vercel Cron<br/>POST /api/queue/tick (interval)"]
    end
    subgraph neon["Neon"]
        PG[("PostgreSQL<br/>28 tables · branch/PITR backups")]
    end
    CL["Clerk<br/>sessions + user identities"]
    DEV["Developer machine<br/>PGlite in-process · Vitest · smoke"]
    AG["Agent callers<br/>API + x-dev-member-id or Clerk"]
    EX["Executor integration points<br/>(send / delete / pay)"]

    EDGE --> FN1
    FN1 --> FN2
    CRON --> FN2
    FN1 --> PG
    FN2 --> PG
    FN1 -.-> CL
    EDGE -.-> CL
    AG --> FN2
    FN2 -.-> EX
    DEV --> PG
```

Figure 11: Deployment topology. One Vercel deployment serves pages and API; cron drives the worker endpoint; Neon holds all state; Clerk is optional; PGlite keeps the entire stack runnable on a developer machine with no external services.

## 17. Failure handling

Failure handling in Greymatter is policy, not improvisation. Each failure mode has a coded rule, a pure engine decision, and an audit trail.

**Ticket retries and dead letters (BR-QUE-001).** An attempt failure schedules a retry with exponential backoff — base delay 60 seconds, doubling per consecutive failure (`60 s × 2^(n−1)`), capped at 30 minutes — recorded as `next_attempt_at`. When the attempt number reaches `1 + max_retries` (default `max_retries = 3`, so the 4th failure), the ticket moves to `dead_letter` and a `dead_letters` row records the reason. Recovery (BR-QUE-005) requeues with a fresh attempt budget and is possible exactly once.

**Circuit breakers (BR-QUE-003).** Failures are counted per ticket type. Five consecutive failures open the breaker; claims of that type are blocked while open. After the 5-minute cooldown a single half-open probe is allowed — one ticket, enforced by the claim query taking one row per probe type. Probe success closes the breaker and resets the count; probe failure reopens immediately. A manual reset (operator+) is audited.

**Shutters (BR-QUE-004).** The human override above all automation: an engaged shutter blocks *all* claims of a type regardless of breaker state, with the reason recorded on the row and the engage/release audited with the member id. Shutters exist so a person can stop a misbehaving category of work in one action while diagnostics happen.

**Capacity enforcement (BR-CAP-002).** Governance actions charge review units before acceptance (`sentence_approval` 5, `sentence_rejection` 2, `document_review` 4, `dead_letter_review` 8, `gate_override` 3, `handover_rehearsal` 10, `reserved_action_authorization` 5 by default). An action that would exceed the daily budget is rejected with `CapacityExceededError` → HTTP 429. One documented asymmetry: a decision that already committed is not rolled back when its charge fails — `decideApproval` keeps the approval and reports `chargedUnits = -1`; best-effort charges (document review, gate override, rehearsal, reserved execution) swallow the failure with `.catch(() => undefined)`. The overspend is visible on the Capacity page either way.

**Spend ceiling (BR-CAP-003).** The daily ceiling (default 50,000,000 micros = $50.00) with an 80% warn band is advisory in v1 — it feeds the `budget_within_ceiling` gate check and the dashboard, and thus blocks releases through gate verdicts rather than by rejecting cost entries directly.

**Drills.** `POST /api/queue/tick?simulate=fail` forces executor failure so breakers, backoff and dead-letter flows can be exercised deliberately, with every simulated failure audited like a real one.

**Fail-closed elsewhere.** Unknown gate check types fail; unsupported questions refuse; expired reserved-action authorizations cannot execute; handover completion is blocked unless all seven readiness criteria are satisfied; verification failures surface through `GET /api/audit/verify` and the `audit_chain_intact` check.

## 18. Scalability considerations

This section is deliberately honest about limits; the canon's non-goals bind it.

**PGlite is a single connection.** The embedded driver has exactly one connection: concurrent `db.transaction` calls would interleave on one session. The code mitigates what it must (the append mutex, computing readiness outside transactions) and does not pretend to more. PGlite exists for tests and offline development; no horizontal worker scaling guarantee is claimed on it (canon non-goal). A test suite can run many files in parallel only because Vitest's forks pool gives each file its own process and its own PGlite.

**Pooled Postgres scaling characteristics.** On Neon, request concurrency scales with the serverless pool. The two serialization points are per-tenant and bounded: audit appends serialize on the tenant advisory lock (chain integrity requires it — append throughput is bounded per tenant, and the lock is held only for a read of the last entry plus one insert), and ticket claims rely on `FOR UPDATE SKIP LOCKED`, which scales horizontally across concurrent workers by skipping locked rows instead of queuing behind them.

**Index usage.** The hot paths are indexed for their exact predicates: `tickets_due_idx (tenant_id, status, next_attempt_at)` serves the claim query's filter and ordering; `audit_events_tenant_seq_idx (tenant_id, seq)` serves chain loads and verification scans in seq order; `sentences_tenant_status_idx` serves lazy expiry and dashboard counts; `document_chunks_citation_uq` makes citation resolution a point lookup. Full-chain verification is O(events) hashing work by design — integrity checking is not a query optimization problem.

**Reference allocation.** `nextSeqReference` counts existing rows per tenant (`count(*)`) inside the creating transaction. It is O(table size) per create and, under two concurrent creates in one tenant, both may compute the same reference — the unique index (`sentences_tenant_reference_uq` etc.) then rejects the second insert, which surfaces as an error rather than corruption. Section 19 treats this as a trade-off with a planned replacement.

**Compute.** The app is stateless — every byte of state is in Postgres — so adding serverless capacity is a platform concern, not an application one. The per-tick claim limit (default 5, max 25) bounds a single tick's work; throughput is tuned by cron frequency and the limit parameter.

## 19. Architecture trade-offs

Four decisions deserve explicit trade-off statements, because each buys something valuable at a stated cost.

**Lexical matching vs. embeddings.** The memory engine matches tokens, not meanings. The cost is recall: a question phrased with different words than the document will score poorly and be refused. The benefit is exactly the product's promise: every accept/reject is explainable by looking at the words involved, thresholds (0.34, 0.5) are stable and testable, there is no vector database dependency, and no embedding provider can silently change what counts as evidence. Refusal over improvisation turns the recall cost into a safe failure. **Planned (not implemented in v1):** embedding retrieval layered behind the same evidence interface, with lexical scoring retained as the explainable fallback.

**Count-based references.** Human-readable references (`SEN-0001`, `TIK-0001`) are derived from `count(*) + 1` inside the creating transaction. They are pleasant, zero-infrastructure, and gap-free in single-user usage; under concurrent creation they can collide, and the unique indexes convert the collision into a failed insert. A sequence-per-tenant or a random-suffix scheme would trade readability for lock-free allocation. v1 keeps readability, accepts the collision, and relies on the unique constraint.

**JSONB evidence snapshots.** `gate_runs.evidence` stores the full evidence object as JSONB alongside the normalized `gate_checks` rows (with `observed` per check). This duplicates data on purpose: a run is a point-in-time decision, and the snapshot makes the run reproducible and auditable even after the live system moves on (budgets change, documents expire). The cost is storage and a denormalization rule — the snapshot must never be treated as current state.

**Self-approval residual risk.** In a one-person company the owner can approve their own sentences. The system cannot prevent it, so it does the next best thing: `requireApprovalRole` still excludes operators from approvals, the audit event records `payload.selfApproval: true` when the approver equals the owner, and the approval is hash-chained. The residual risk is documented rather than hidden; a second member with `reviewer` role closes it entirely.

Two smaller ones worth naming: audit `summary` is not covered by the entry hash (display text only — `payload` carries the verifiable content), and there is no row-level security in v1 — isolation is query-level by convention (Data Architecture Guide, section 4).

## 20. Future evolution

The architecture leaves deliberate seams for growth, each mapped to an existing integration point.

1. **Real executors.** `ExecuteTicketFn` and the reserved-action `effect` callback are the only places real provider calls would land. Wiring an email or payments provider means implementing those callbacks with cost attribution — the surrounding claim/retry/breaker/audit machinery is unchanged.
2. **Embedding retrieval.** Add an embedding index beside `document_chunks`; `answerQuestion` gains a candidate-recall step before `decideSupport`. The refusal contract and thresholds stay as the final arbiter.
3. **Queue evolution.** If ticket volume outgrows cron-driven ticks, the claim/record split (`claimDueTickets` / `recordAttempt`) maps directly onto real worker processes against Neon; the `FOR UPDATE SKIP LOCKED` claim already supports concurrent workers. A broker is an option of last resort, not a prerequisite.
4. **Authorization depth.** Row-level security (Postgres RLS) can be added per table with `current_setting('gm.tenant_id')` once sessions carry tenant context; v1's query-level scoping is the fallback and the test oracle.
5. **Membership provisioning.** A Clerk webhook → `members` insert (audited) removes the manual membership step without changing `getActor`.
6. **Chain anchoring.** Periodic chain-digest export (the bundle's `chainDigest` is already SHA-256 over the entry-hash sequence) can be anchored externally (timestamping service, public log) to make retroactive rewrites of the *whole* chain detectable, complementing per-entry detection.
7. **Multi-role teams.** The role model needs no schema change for larger teams; `members` rows are per-tenant and the audit chain already attributes every human action.

Each of these is an additive change: the engine/service split means policy changes stay in `src/core/` with pure tests, while infrastructure changes stay in `src/db/` behind `getDb()`. That seam — pure policy, transactional application, swappable driver — is the architecture's durable core.
