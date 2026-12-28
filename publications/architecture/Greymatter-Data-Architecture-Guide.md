# Greymatter Conductor Console — Data Architecture Guide

| Field | Value |
|---|---|
| **Title** | Greymatter Conductor Console — Data Architecture Guide |
| **Version** | 1.0 |
| **Publication date** | 2026-12-28 |
| **Status** | Reviewed |
| **Intended audience** | Engineers working on the schema, migrations, services or exports; reviewers assessing data integrity and isolation |
| **Scope** | The complete PostgreSQL data architecture of the implemented v1 system: modelling strategy, the 28 tables with their real columns, keys, constraints and indexes, transaction boundaries, immutability, versioning, lifecycle, retention, backup, export and migration practices |
| **Revision history** | See below |

| Version | Date       | Status   | Notes                     |
|---------|------------|----------|---------------------------|
| 1.0     | 2026-12-28 | Reviewed | Initial publication       |

The authoritative schema is `src/db/schema.ts` (Drizzle ORM, PostgreSQL dialect); the applied SQL is `db/migrations/0000_jazzy_zzzax.sql`. Every table name, column name, index name, enum value and default quoted here is taken from that schema. This guide follows `publications/SYSTEM-REFERENCE.md` (the canon); where prose and schema could disagree, the schema wins.

---

## 1. Data architecture principles

Four principles explain almost every shape decision in the schema.

**Tenant ownership on every row.** Every business table carries `tenant_id uuid NOT NULL` with a foreign key to `tenants` (`onDelete: "cascade"`). Tenancy is a property of the data, not of the connection or the deployment: one database serves many tenants, and every service query filters `WHERE tenant_id = …`. The only table without a tenant column is `tenants` itself. This makes isolation reviewable at the query level (a missing filter is visible) and makes cross-tenant id lookups return 404 rather than data.

**Append-only records.** Seven tables are append-only by design and by code convention (the header of `src/db/schema.ts` names them): `sentence_versions`, `audit_events`, `ticket_attempts`, `document_versions`, `document_chunks`, `review_ledger`, `cost_entries`. Nothing in the codebase updates or deletes them; history is preserved as rows, not as overwritten columns. Mutable state (a sentence's current status, a ticket's retry counter) lives in separate mutable tables that point at the immutable ones.

**Fixed-precision money.** All monetary amounts are integer micros — `cost_micros bigint` where 1 currency unit = 1,000,000 micros (`MICROS_PER_UNIT`). No float ever stores money; float inputs are rounded at the boundary (`toMicros`), and non-integer micros are rejected by `recordCostEntry`. This implements BR-CAP-004 and keeps sums exact under aggregation.

**Canonical hashing.** Every cryptographic identity is SHA-256 over canonical JSON (`src/core/canonical.ts`): keys sorted at every depth, arrays ordered, no insignificant whitespace, `undefined` dropped, `null` preserved. The same logical value hashes to the same bytes on every machine. Stored hashes — `sentence_versions.content_hash`, `documents/document_versions/document_chunks.content_hash`, `audit_events.prev_hash`/`entry_hash`, `idempotency_keys.request_hash` — are therefore reproducible, which is what makes the audit chain verifiable after export or restore (BR-SEN-001, BR-AUD-001).

## 2. Relational modelling strategy

The model is a conventional PostgreSQL relational schema with three deliberate modern choices.

**UUID primary keys, human-readable references.** Every table's primary key is `id uuid` with `gen_random_uuid()` as default. Human-facing identity is a separate `reference` column per tenant (`SEN-0001`, `GAT-0001`, `RUN-0001`, `TIK-0001`, `DOC-0001`, `RB-0001`, `HND-0001`), allocated by `nextSeqReference` as `count(*) + 1` zero-padded to four digits and made safe by a per-table unique index on `(tenant_id, reference)`. Internally nothing joins on references; externally nothing exposes UUIDs in the console's narrative.

**Postgres enums for closed state sets.** Twenty `pgEnum` types encode every lifecycle (`sentence_status`, `ticket_status`, `breaker_state`, …). The database rejects invalid states; TypeScript gets literal unions from the same definition. Section 8 lists every enum and its values.

**JSONB for typed snapshots, columns for queryable facts.** JSONB is used where a record must freeze a point-in-time structure or carry a flexible payload: `gates.checks` (check definitions), `gate_runs.evidence` (the full evidence object of a run), `gate_checks.observed`, `tickets.payload`, `handovers.readiness` (the computed 7-criterion readiness), `rehearsals.checklist_results`, `answers.citations` (citation-id strings), `agents.sentence_ids`, `settings.value`, `idempotency_keys.response_snapshot`, `audit_events.payload`. Everything that is filtered, summed or joined — statuses, references, retry counters, days, units, micros — is a typed column with an index where it is queried.

Supporting conventions: timestamps are `timestamptz` (`timestamp with time zone`) with `defaultNow()`; `review_capacity` and `review_ledger` key on `day date`; `audit_events.seq` is a global `bigserial`; per-tenant uniqueness is always expressed as a composite unique index led by `tenant_id`.

## 3. Entity ownership

Each table has exactly one owning module that writes it; everything else reads. This is the data-side mirror of the service architecture.

| Table(s) | Owning module | Mutation pattern |
|---|---|---|
| `tenants`, `members`, `agents` | `db/seed.ts` / explicit inserts | Provisioned, never updated by services; read via `lib/auth.ts` and `services/overview.ts` |
| `settings` | `services/settings.ts` | Upsert of the single `operating` key (owner) |
| `sentences`, `sentence_versions`, `approvals` | `services/sentences.ts` | Mutable head row + append-only versions/decisions |
| `gates`, `gate_runs`, `gate_checks` | `services/gates.ts` | Mutable gate definitions; append-only runs and checks |
| `tickets`, `ticket_attempts`, `dead_letters`, `queue_breakers`, `queue_shutters` | `services/queue.ts` | Mutable ticket/breaker/shutter state; append-only attempts; dead letters recoverable once |
| `documents`, `document_versions`, `document_chunks`, `answers` | `services/memory.ts` | Mutable document head; append-only versions and chunks; append-only answers |
| `review_capacity`, `review_ledger`, `cost_entries` | `services/capacity.ts` | Capacity row upserted per day; ledger and costs append-only |
| `runbooks`, `rehearsals`, `handovers` | `services/handover.ts` | Mutable runbooks/handovers; append-only rehearsals |
| `audit_events` | `services/audit.ts` (`appendAuditEvent`) | Append-only hash chain |
| `idempotency_keys` | `lib/api.ts` (`executeIdempotent`) | Insert-only with `onConflictDoNothing` |

`nextSeqReference` (in `services/sentences.ts`) is the shared reference allocator that the other services call with their transaction handle. No service writes another service's tables; the only cross-module writes are the deliberate helpers `appendAuditEvent` (audit rows from every module) and `chargeReviewUnits` (ledger rows from every governance activity).

## 4. Tenant isolation

Isolation is enforced at the query layer, structured by the schema. Every business table's `tenant_id` FK makes a foreign tenant row unreachable by construction in a correctly written query, and every service function takes `tenantId` (or an `Actor` carrying it) as its first parameter and filters on it. Entity lookups use both predicates — `WHERE tenant_id = … AND id = …` — so a valid UUID belonging to another tenant resolves to "not found in this tenant" (HTTP 404) rather than to the row. The membership row (`members`) binds each actor to exactly one tenant; the `Actor` object resolved by `lib/auth.ts` carries `tenantId` from that join, and there is no code path that queries a tenant other than the actor's.

**No row-level security in v1 — documented.** Isolation is query-level by convention, enforced by code review and by the integration tests: `tests/helpers.ts` seeds two tenants, and the integration suites assert that tenant B's data is invisible to tenant A's operations (for example, a dead letter or sentence from tenant B 404s). **Planned (not implemented in v1):** Postgres RLS policies keyed on a session tenant setting as a second belt over the same braces.

```mermaid
flowchart TB
    subgraph db["PostgreSQL — one database, many tenants"]
        T["tenants"]
        subgraph ta["Tenant A rows — every row carries tenant_id = A"]
            MA["members (A)"]
            SA["sentences / versions / approvals (A)"]
            TKA["tickets / attempts / dead_letters (A)"]
            AA["audit_events (A) — chain filtered by tenant_id"]
        end
        subgraph tb["Tenant B rows — every row carries tenant_id = B"]
            MB["members (B)"]
            SB["sentences / versions / approvals (B)"]
            TKB["tickets / attempts / dead_letters (B)"]
            AB["audit_events (B) — separate chain"]
        end
    end
    Q["Service query: WHERE tenant_id = actor.tenantId AND id = :id"]
    A1["Actor A (member of tenant A)"]

    T --> ta
    T --> tb
    A1 --> Q
    Q --> ta
    Q -.->|"foreign id → 0 rows → 404"| tb
    AA -.->|"per-tenant hash chain"| AB
```

Figure 1: Tenant data isolation. Rows are partitioned by the `tenant_id` column; every service query carries the actor's tenant, so cross-tenant ids resolve to nothing; audit chains are per-tenant sequences over the shared global `seq`.

The audit chain deserves a note: `audit_events.seq` is a single global bigserial, so sequences interleave between tenants. A tenant's chain is defined by filtering `tenant_id` and ordering by `seq` — the per-tenant prev/entry hash linkage is what makes each filtered sequence a self-contained, verifiable chain.

## 5. Entity relationships

The schema has 28 tables. Figure 2 shows the full entity-relationship diagram with key columns; Figures 3–6 zoom into the four relationship clusters that carry governance meaning.

```mermaid
erDiagram
    tenants ||--o{ members : tenant_id
    tenants ||--o{ agents : tenant_id
    tenants ||--o{ sentences : tenant_id
    tenants ||--o{ sentence_versions : tenant_id
    tenants ||--o{ approvals : tenant_id
    tenants ||--o{ gates : tenant_id
    tenants ||--o{ gate_runs : tenant_id
    tenants ||--o{ gate_checks : tenant_id
    tenants ||--o{ tickets : tenant_id
    tenants ||--o{ ticket_attempts : tenant_id
    tenants ||--o{ dead_letters : tenant_id
    tenants ||--o{ queue_breakers : tenant_id
    tenants ||--o{ queue_shutters : tenant_id
    tenants ||--o{ documents : tenant_id
    tenants ||--o{ document_versions : tenant_id
    tenants ||--o{ document_chunks : tenant_id
    tenants ||--o{ answers : tenant_id
    tenants ||--o{ review_capacity : tenant_id
    tenants ||--o{ review_ledger : tenant_id
    tenants ||--o{ cost_entries : tenant_id
    tenants ||--o{ runbooks : tenant_id
    tenants ||--o{ rehearsals : tenant_id
    tenants ||--o{ handovers : tenant_id
    tenants ||--o{ audit_events : tenant_id
    tenants ||--o{ idempotency_keys : tenant_id
    tenants ||--o{ reserved_action_requests : tenant_id
    tenants ||--o{ settings : tenant_id
    members |o--o{ sentences : "owner_member_id"
    sentences ||--o{ sentence_versions : "version history"
    sentences ||--o{ approvals : "decisions"
    sentence_versions ||--o{ approvals : "approved_version"
    gates ||--o{ gate_runs : "executions"
    gate_runs ||--o{ gate_checks : "per-check results"
    tickets ||--o{ ticket_attempts : "attempt log"
    tickets ||--o| dead_letters : "exhausted"
    tickets ||--o{ cost_entries : "ticket_id"
    documents ||--o{ document_versions : "versions"
    documents ||--o{ document_chunks : "document_id"
    document_versions ||--o{ document_chunks : "chunking"
    runbooks ||--o{ rehearsals : "drills"

    tenants {
        uuid id PK
        text name
        text slug UK
        timestamptz created_at
    }
    members {
        uuid id PK
        uuid tenant_id FK
        text external_id UK "unique per tenant"
        text email
        member_role role
    }
    agents {
        uuid id PK
        uuid tenant_id FK
        text name
        jsonb sentence_ids
        boolean active
    }
    sentences {
        uuid id PK
        uuid tenant_id FK
        text reference UK "SEN-0001"
        sentence_status status
        integer current_version
        integer approved_version
        text approved_hash
        timestamptz expires_at
    }
    sentence_versions {
        uuid id PK
        uuid tenant_id FK
        uuid sentence_id FK
        integer version UK "unique per sentence"
        text content_hash
        text change_note
    }
    approvals {
        uuid id PK
        uuid tenant_id FK
        uuid sentence_id FK
        uuid sentence_version_id FK
        approval_decision decision
        text rationale
    }
    gates {
        uuid id PK
        uuid tenant_id FK
        text reference UK "GAT-0001"
        jsonb checks
        boolean active
    }
    gate_runs {
        uuid id PK
        uuid tenant_id FK
        uuid gate_id FK
        text reference UK "RUN-0001"
        gate_run_status status
        text verdict
        jsonb evidence
    }
    gate_checks {
        uuid id PK
        uuid tenant_id FK
        uuid gate_run_id FK
        gate_check_type check_type
        gate_check_status status
        jsonb observed
    }
    tickets {
        uuid id PK
        uuid tenant_id FK
        text reference UK "TIK-0001"
        ticket_type type
        ticket_status status
        text idempotency_key UK "partial: not null"
        integer max_retries
        integer retry_count
        timestamptz next_attempt_at
    }
    ticket_attempts {
        uuid id PK
        uuid tenant_id FK
        uuid ticket_id FK
        integer attempt_number UK "unique per ticket"
        attempt_outcome outcome
        integer duration_ms
    }
    dead_letters {
        uuid id PK
        uuid tenant_id FK
        uuid ticket_id FK,UK
        text reason
        timestamptz recovered_at
        uuid recovered_ticket_id
    }
    queue_breakers {
        uuid id PK
        uuid tenant_id FK
        ticket_type ticket_type UK "unique per tenant"
        breaker_state state
        integer failure_count
        integer threshold
    }
    queue_shutters {
        uuid id PK
        uuid tenant_id FK
        ticket_type ticket_type UK "unique per tenant"
        boolean active
        text reason
    }
    documents {
        uuid id PK
        uuid tenant_id FK
        text reference UK "DOC-0001"
        document_status status
        document_source source_type
        integer current_version
    }
    document_versions {
        uuid id PK
        uuid tenant_id FK
        uuid document_id FK
        integer version UK "unique per document"
        text content_hash
        text content
        integer chunk_count
    }
    document_chunks {
        uuid id PK
        uuid tenant_id FK
        uuid document_version_id FK
        uuid document_id FK
        integer chunk_index
        text citation_id UK "DOC-0001#v1#c3"
        text content_hash
    }
    answers {
        uuid id PK
        uuid tenant_id FK
        text question
        answer_status status
        jsonb citations
        text produced_by
    }
    review_capacity {
        uuid id PK
        uuid tenant_id FK
        date day UK "unique per tenant"
        integer budget_units
        integer warn_threshold
    }
    review_ledger {
        uuid id PK
        uuid tenant_id FK
        date day
        text activity_type
        integer units
        text reference_type
        text reference_id
    }
    cost_entries {
        uuid id PK
        uuid tenant_id FK
        text provider
        text model
        bigint cost_micros
        uuid ticket_id FK
    }
    runbooks {
        uuid id PK
        uuid tenant_id FK
        text reference UK "RB-0001"
        runbook_status status
        timestamptz last_rehearsed_at
    }
    rehearsals {
        uuid id PK
        uuid tenant_id FK
        uuid runbook_id FK
        rehearsal_outcome outcome
        jsonb checklist_results
    }
    handovers {
        uuid id PK
        uuid tenant_id FK
        text reference UK "HND-0001"
        handover_status status
        jsonb readiness
    }
    audit_events {
        uuid id PK
        bigserial seq
        uuid tenant_id FK
        text event_type
        actor_type actor_type
        text resource_type
        text resource_id
        text prev_hash
        text entry_hash
    }
    idempotency_keys {
        uuid id PK
        uuid tenant_id FK
        text key UK "unique per tenant"
        text endpoint
        text request_hash
        jsonb response_snapshot
        integer status_code
    }
    reserved_action_requests {
        uuid id PK
        uuid tenant_id FK
        reserved_action action
        reserved_action_status status
        text required_confirmation
        text typed_confirmation
        uuid authorized_by_member_id FK
        timestamptz expires_at
    }
    settings {
        uuid id PK
        uuid tenant_id FK
        text key UK "unique per tenant"
        jsonb value
    }
```

Figure 2: Full entity-relationship diagram of the 28 tables. The `tenants` table is the root of every edge; domain relationships (version history, approvals, run checks, attempts, chunking) hang off their parent aggregates. Member references (`owner_member_id`, `approved_by_member_id`, `*_by_member_id`) are `set null` FKs and are elided for legibility except where load-bearing.

Figure 3 zooms into the approval cluster. The invariant it encodes is BR-SEN-003: an approval binds one decision, one reviewer, one specific version and that version's hash — the sentence's `approved_hash` column is a denormalized copy of the approved version's `content_hash` so gate checks and exports can compare hashes without a join.

```mermaid
erDiagram
    sentences ||--o{ sentence_versions : "1:N history"
    sentences ||--o{ approvals : "1:N decisions"
    sentence_versions ||--o{ approvals : "binds version"
    sentences {
        uuid id PK
        integer current_version "pointer to latest version"
        integer approved_version "version the approval binds"
        text approved_hash "copy of approved content_hash"
        sentence_status status
    }
    sentence_versions {
        uuid id PK
        uuid sentence_id FK
        integer version "1, 2, 3 … immutable"
        text content_hash "SHA-256 canonical {statement, scope, permittedTools}"
        text statement
    }
    approvals {
        uuid id PK
        uuid sentence_id FK
        uuid sentence_version_id FK "the reviewed version"
        approval_decision decision "approved | rejected"
        uuid reviewer_member_id FK
        text rationale
        timestamptz decided_at
    }
```

Figure 3: Sentence / version / approval relationship. A revision creates version N+1 and resets the sentence to `draft` with a null `approved_hash` (BR-SEN-004); the approvals table preserves every historical decision, including rejections with rationale.

Figure 4 zooms into the gate cluster. A run freezes the evidence it was decided on (`gate_runs.evidence` JSONB) and records each check's outcome in `gate_checks`, so a verdict can be re-derived and audited years later.

```mermaid
erDiagram
    gates ||--o{ gate_runs : "1:N runs"
    gate_runs ||--o{ gate_checks : "1:N checks"
    gates {
        uuid id PK
        text reference UK "GAT-0001"
        jsonb checks "GateCheckDefinition[] (type + thresholds)"
        boolean active
    }
    gate_runs {
        uuid id PK
        uuid gate_id FK
        text reference UK "RUN-0001"
        gate_run_status status "in_progress | passed | warned | failed | overridden"
        text verdict "pass | warn | fail (pending until set)"
        jsonb evidence "frozen evidence snapshot"
        text override_rationale "warn-only override"
        uuid override_member_id FK
    }
    gate_checks {
        uuid id PK
        uuid gate_run_id FK
        gate_check_type check_type
        gate_check_status status "pass | warn | fail | skipped"
        jsonb observed "measured values"
        text message
    }
```

Figure 4: Gate / run / check relationship. The definition lives on `gates`, the frozen decision on `gate_runs`, and the per-check outcomes on `gate_checks`; the aggregation rule (any fail ⇒ fail, else any warn ⇒ warn, else pass) is re-derivable from the check rows.

Figure 5 zooms into the queue cluster. Attempts are append-only evidence of every execution; the dead letter is a 1-to-0..1 satellite of the ticket that records recovery in-row rather than as a second row.

```mermaid
erDiagram
    tickets ||--o{ ticket_attempts : "1:N attempts"
    tickets ||--o| dead_letters : "0..1 dead letter"
    tickets {
        uuid id PK
        text reference UK "TIK-0001"
        ticket_status status "pending | in_progress | succeeded | failed | dead_letter | cancelled"
        text idempotency_key "nullable, unique when present"
        integer max_retries
        integer retry_count
        timestamptz next_attempt_at "backoff scheduling"
        text claimed_by
        text last_error
    }
    ticket_attempts {
        uuid id PK
        uuid ticket_id FK
        integer attempt_number "1-based, unique per ticket"
        attempt_outcome outcome "succeeded | failed"
        text error_message
        integer duration_ms
        timestamptz started_at
        timestamptz finished_at
    }
    dead_letters {
        uuid id PK
        uuid ticket_id FK,UK "one per ticket"
        text reason
        timestamptz failed_at
        timestamptz recovered_at "null until recovered once"
        uuid resolved_by_member_id FK
    }
```

Figure 5: Ticket / attempt / dead-letter relationship. Recovery resets the *ticket* (status `pending`, `retry_count` 0) and stamps the *dead letter* row — the row is the once-only recovery record (BR-QUE-005).

Figure 6 zooms into the knowledge cluster. Chunks belong to a version (and are denormalized to the document for listing); the citation id is unique per tenant and carries document, version and chunk position in one string.

```mermaid
erDiagram
    documents ||--o{ document_versions : "1:N versions"
    document_versions ||--o{ document_chunks : "1:N chunks"
    documents ||--o{ document_chunks : "denormalized document_id"
    documents {
        uuid id PK
        text reference UK "DOC-0001"
        document_status status "registered | under_review | approved | rejected | archived"
        integer current_version
        timestamptz approved_at
    }
    document_versions {
        uuid id PK
        uuid document_id FK
        integer version "1, 2, 3 … immutable"
        text content_hash "SHA-256 canonical {reference, version, content}"
        text content
        integer chunk_count
    }
    document_chunks {
        uuid id PK
        uuid document_version_id FK
        uuid document_id FK
        integer chunk_index "0-based storage index"
        text citation_id UK "DOC-0001#v1#c3 (1-based chunk)"
        text content "approx 800 chars, no mid-sentence cuts"
        text content_hash
    }
    answers {
        uuid id PK
        uuid tenant_id FK
        answer_status status "supported | refused_unsupported"
        jsonb citations "array of citation_id strings"
    }
    answers }o--|| documents : "evidence from approved docs"
```

Figure 6: Document / version / chunk / citation relationship. Only chunks of the latest version of an `approved` document are citable evidence (BR-MEM-002); an answer cites by citation id, so any answer resolves to exact stored text.

## 6. Primary and foreign keys

**Primary keys.** All 28 tables use `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`. No natural primary keys are used; instead, composite unique indexes enforce natural identities (section 7). The one non-uuid identity is `audit_events.seq bigserial` — a global, database-assigned sequence number that is unique across all tenants by construction (it is not a primary key; `id` remains the PK).

**Foreign keys.** Two delete behaviors are used, both deliberate:

- **`onDelete: "cascade"`** for aggregate ownership: `members.tenant_id`, all 27 business tables' `tenant_id`, `sentence_versions.sentence_id`, `approvals.sentence_id` and `approvals.sentence_version_id`, `gate_runs.gate_id`, `gate_checks.gate_run_id`, `ticket_attempts.ticket_id`, `dead_letters.ticket_id`, `document_versions.document_id`, `document_chunks.document_version_id` and `document_chunks.document_id`, `rehearsals.runbook_id`, `cost_entries.tenant_id` (via tenant), `idempotency_keys.tenant_id`, `reserved_action_requests.tenant_id`, `settings.tenant_id`. Deleting a parent deletes its history with it — a capability the console never exercises in v1 (no service deletes tenants or parents), but which keeps the graph consistent under explicit administration.
- **`onDelete: "set null"`** for human attribution: `sentences.owner_member_id`, `sentences.approved_by_member_id`, `sentences.created_by_member_id`, `sentence_versions.created_by_member_id`, `approvals.reviewer_member_id`, `gates.created_by_member_id`, `gate_runs.override_member_id` and `created_by_member_id`, `tickets.created_by_member_id`, `documents.approved_by_member_id` and `created_by_member_id`, `document_versions.created_by_member_id`, `dead_letters.resolved_by_member_id`, `queue_shutters.engaged_by_member_id`, `runbooks.created_by_member_id`, `rehearsals.performed_by_member_id`, `handovers.completed_by_member_id` and `created_by_member_id`, `settings.updated_by_member_id`, `reserved_action_requests.authorized_by_member_id`, and `cost_entries.ticket_id` (ticket attribution). Deleting a member or ticket must not destroy the historical record that names them; the FK nulls while the audit chain's `resource_id`/`actor_id` text columns preserve the identity string.

## 7. Index strategy

Every index in the schema is listed below with its real name. The strategy has three shapes: **identity** (`*_tenant_reference_uq`, `*_tenant_*_uq` composite uniques that make references and natural keys per-tenant unique), **scope-and-order** (`*_tenant_*_idx` indexes that serve the ubiquitous `WHERE tenant_id = …` filters, composed with the second column the query sorts or filters on), and **policy-critical** (the three indexes the queue and audit paths depend on).

| Table | Index | Definition | Kind |
|---|---|---|---|
| `tenants` | `tenants_slug_uq` | `(slug)` | unique |
| `members` | `members_tenant_external_uq` | `(tenant_id, external_id)` | unique |
| `members` | `members_tenant_idx` | `(tenant_id)` | index |
| `agents` | `agents_tenant_idx` | `(tenant_id)` | index |
| `sentences` | `sentences_tenant_reference_uq` | `(tenant_id, reference)` | unique |
| `sentences` | `sentences_tenant_status_idx` | `(tenant_id, status)` | index |
| `sentence_versions` | `sentence_versions_sentence_version_uq` | `(sentence_id, version)` | unique |
| `sentence_versions` | `sentence_versions_tenant_idx` | `(tenant_id)` | index |
| `approvals` | `approvals_tenant_sentence_idx` | `(tenant_id, sentence_id)` | index |
| `gates` | `gates_tenant_reference_uq` | `(tenant_id, reference)` | unique |
| `gate_runs` | `gate_runs_tenant_reference_uq` | `(tenant_id, reference)` | unique |
| `gate_runs` | `gate_runs_tenant_gate_idx` | `(tenant_id, gate_id)` | index |
| `gate_checks` | `gate_checks_run_idx` | `(gate_run_id)` | index |
| `tickets` | `tickets_tenant_reference_uq` | `(tenant_id, reference)` | unique |
| `tickets` | `tickets_due_idx` | `(tenant_id, status, next_attempt_at)` | index |
| `tickets` | `tickets_tenant_type_idx` | `(tenant_id, type)` | index |
| `tickets` | `tickets_idempotency_uq` | `(tenant_id, idempotency_key) WHERE idempotency_key is not null` | unique, partial |
| `ticket_attempts` | `ticket_attempts_ticket_number_uq` | `(ticket_id, attempt_number)` | unique |
| `ticket_attempts` | `ticket_attempts_tenant_idx` | `(tenant_id)` | index |
| `dead_letters` | `dead_letters_ticket_uq` | `(ticket_id)` | unique |
| `queue_breakers` | `queue_breakers_tenant_type_uq` | `(tenant_id, ticket_type)` | unique |
| `queue_shutters` | `queue_shutters_tenant_type_uq` | `(tenant_id, ticket_type)` | unique |
| `documents` | `documents_tenant_reference_uq` | `(tenant_id, reference)` | unique |
| `documents` | `documents_tenant_status_idx` | `(tenant_id, status)` | index |
| `document_versions` | `document_versions_doc_version_uq` | `(document_id, version)` | unique |
| `document_versions` | `document_versions_tenant_idx` | `(tenant_id)` | index |
| `document_chunks` | `document_chunks_citation_uq` | `(tenant_id, citation_id)` | unique |
| `document_chunks` | `document_chunks_version_idx` | `(document_version_id)` | index |
| `answers` | `answers_tenant_idx` | `(tenant_id)` | index |
| `review_capacity` | `review_capacity_tenant_day_uq` | `(tenant_id, day)` | unique |
| `review_ledger` | `review_ledger_tenant_day_idx` | `(tenant_id, day)` | index |
| `cost_entries` | `cost_entries_tenant_time_idx` | `(tenant_id, occurred_at)` | index |
| `runbooks` | `runbooks_tenant_reference_uq` | `(tenant_id, reference)` | unique |
| `rehearsals` | `rehearsals_tenant_runbook_idx` | `(tenant_id, runbook_id)` | index |
| `handovers` | `handovers_tenant_reference_uq` | `(tenant_id, reference)` | unique |
| `audit_events` | `audit_events_tenant_seq_idx` | `(tenant_id, seq)` | index |
| `audit_events` | `audit_events_tenant_type_idx` | `(tenant_id, event_type)` | index |
| `idempotency_keys` | `idempotency_keys_tenant_key_uq` | `(tenant_id, key)` | unique |
| `reserved_action_requests` | `reserved_actions_tenant_status_idx` | `(tenant_id, status)` | index |
| `settings` | `settings_tenant_key_uq` | `(tenant_id, key)` | unique |

Three indexes are load-bearing for runtime policy. `tickets_due_idx (tenant_id, status, next_attempt_at)` matches the claim predicate exactly — `status in (pending, failed) AND next_attempt_at <= now` for one tenant — so due-ticket selection is an index range scan. `tickets_idempotency_uq` is the only **partial unique index** in the schema: it enforces BR-IDM-001's "same tenant + same key = one ticket" while allowing unlimited NULL keys, and it is also the conflict target for `createTicket`'s replay semantics. `audit_events_tenant_seq_idx` serves every chain read — appends read the latest `(seq, entry_hash)`, verification loads the full chain in `seq` order, and the audit page paginates the same way.

## 8. Data constraints

The schema's constraints are its policy in miniature. Twenty PostgreSQL enums define the closed state sets:

| Enum | Values |
|---|---|
| `member_role` | `owner`, `operator`, `reviewer`, `auditor` |
| `sentence_status` | `draft`, `pending_approval`, `approved`, `rejected`, `revoked`, `expired`, `superseded` |
| `approval_decision` | `approved`, `rejected` |
| `gate_run_status` | `in_progress`, `passed`, `warned`, `failed`, `overridden` |
| `gate_check_type` | `tests_pass`, `build_succeeds`, `audit_chain_intact`, `budget_within_ceiling`, `review_capacity_available`, `knowledge_current` |
| `gate_check_status` | `pass`, `warn`, `fail`, `skipped` |
| `ticket_type` | `customer_request`, `fulfillment`, `refund`, `escalation`, `content_delivery`, `custom` |
| `ticket_status` | `pending`, `in_progress`, `succeeded`, `failed`, `dead_letter`, `cancelled` |
| `attempt_outcome` | `succeeded`, `failed` |
| `breaker_state` | `closed`, `open`, `half_open` |
| `document_status` | `registered`, `under_review`, `approved`, `rejected`, `archived` |
| `document_source` | `manual`, `file`, `url`, `provider` |
| `answer_status` | `supported`, `refused_unsupported` |
| `capacity_status` | `ok`, `warn`, `exceeded` |
| `runbook_status` | `draft`, `published`, `retired` |
| `rehearsal_outcome` | `pass`, `issues_found` |
| `handover_status` | `preparing`, `ready`, `completed` |
| `actor_type` | `human`, `agent`, `system` |
| `reserved_action` | `send`, `delete`, `pay` |
| `reserved_action_status` | `pending`, `authorized`, `executed`, `denied`, `expired`, `cancelled` |

(Not every enum is bound to a column — `capacity_status` is produced by the pure engine rather than stored; the schema keeps it in the type system for consistency.)

**Uniqueness constraints** beyond the reference indexes: `tenants_slug_uq`; `members_tenant_external_uq`; `sentence_versions_sentence_version_uq` (one row per sentence per version number); `ticket_attempts_ticket_number_uq` (one attempt per number per ticket); `dead_letters_ticket_uq` (a ticket has at most one dead letter); `queue_breakers_tenant_type_uq` and `queue_shutters_tenant_type_uq` (one breaker and one shutter row per ticket type per tenant); `document_versions_doc_version_uq`; `document_chunks_citation_uq` (citation ids are tenant-unique); `review_capacity_tenant_day_uq` (one budget row per tenant per day); `idempotency_keys_tenant_key_uq`; `settings_tenant_key_uq`; and the partial `tickets_idempotency_uq`.

**NOT NULL and defaults.** Every `tenant_id` is NOT NULL. Business states carry defaults matching the earliest lifecycle state: `sentences.status` → `draft`, `tickets.status` → `pending`, `queue_breakers.state` → `closed`, `queue_shutters.active` → `false`, `documents.status` → `registered` with `current_version` → 0, `documents.source_type` → `manual`, `runbooks.status` → `draft`, `handovers.status` → `preparing`, `reserved_action_requests.status` → `pending` with `requested_by_type` → `human`, `sentences.current_version` → 1, `tickets.max_retries` → 3, `tickets.priority` → 5, `review_capacity.budget_units` → 100 and `warn_threshold` → 80, `cost_entries.cost_micros` → 0 with `currency` → `USD` and `operation` → `inference`, `members.role` → `operator`, `agents.active` → `true`, `gate_runs.status` → `in_progress` with `verdict` → `pending`, `answers.produced_by` → `engine`, `idempotency_keys.status_code` → 200. Nullable columns are precisely the "not yet" facts: approval binding (`approved_at`, `approved_version`, `approved_hash`, `expires_at`, `revoked_at`, `rejection_reason`), ticket completion and error fields, breaker open/half-open timestamps, dead-letter recovery fields, document approval/archival stamps, runbook `last_rehearsed_at`, handover `completed_at`, reserved-action `typed_confirmation`/`authorized_*`/`executed_at`/`denial_reason`, and the `ticket_id` attribution on `cost_entries`.

## 9. Transaction boundaries

Mutations follow one rule: **the domain change, its capacity ledger row where applicable, and its audit events commit atomically or not at all.** The boundary is always `db.transaction(async (tx) => …)` inside the owning service, with `SELECT … FOR UPDATE` on the row whose lifecycle could race.

**Transactional operations.** Sentence create / revise / submit / approve-or-reject / revoke / renew each run as one transaction (versions + head-row update + audit event). Gate creation and gate runs (run row + check rows + audit) are transactional, with evidence collection deliberately *outside* the transaction so the frozen snapshot is gathered before the commit window opens. Document registration, version addition (version row + chunk rows + head update + audit), review decision, and archiving are transactional. Ticket creation, the atomic claim (`FOR UPDATE SKIP LOCKED` + status flip), attempt recording (attempt row + ticket update + breaker update + audit), dead-letter recovery (dead letter + ticket + audit), shutter engage/release, breaker reset, runbook create/publish/update, rehearsal recording (rehearsal row + runbook `last_rehearsed_at` + audit), handover start/complete, reserved-action request/authorize/deny/execute, settings upsert, and cost-entry recording are all single transactions. Read-only paths (listings, dashboards, chain verification, exports) run outside transactions.

**Why the capacity charge runs outside the decision transaction.** `decideApproval` commits the decision first and charges afterwards: if the charge fails (budget exceeded), the decision that a human already made stands, the caller receives `chargedUnits = -1`, and the overspend is visible on the Capacity page. Rolling the approval back because a budget ledger write failed would let an accounting rule veto a governance decision — the product chose the opposite order deliberately (BR-CAP-002's documented behavior). Best-effort charges (document review, gate override, rehearsal, reserved execution) use `.catch(() => undefined)` for the same reason: the charge must never undo the work it prices. Note the direction: charges are *never* inside the decision transaction; they are separate transactions or outside-transaction writes. `chargeReviewUnits` accepts an optional `DbOrTx` for the rare caller that wants the charge joined to its own write (it is used with the outer connection in v1 flows).

**Why the reference count takes an exec handle.** `nextSeqReference(tenantId, prefix, table, exec?)` runs `count(*)` against the same table the insert targets. It is always called with the caller's transaction handle (`tx`), so the count and the insert share one snapshot and one row lock window — a concurrent creator either serializes on the lock or loses the unique-index race, which surfaces as an error rather than a duplicate reference. The count query is cheap per tenant but scans; see section 17.

**Why readiness is computed before the handover transaction.** `completeHandover` computes the seven readiness criteria (which read runbooks, rehearsals, sentences, dead letters, settings and run full chain verification) *before* opening its transaction, with the code comment "Readiness queries run on the outer connection — never inside the transaction (single-connection drivers would deadlock; see guide)." This is the documented transaction-isolation constraint: on PGlite there is exactly one connection, so a query on the outer `getDb()` connection while a transaction is open on that same connection interleaves sessions and wedges the pipeline. The readiness snapshot is then passed into the transaction, which locks the handover row, re-checks `status != "completed"`, verifies `readiness.ready`, and writes the frozen readiness JSONB with its audit event.

```mermaid
flowchart LR
    subgraph before["Before the transaction (outer connection)"]
        RD["computeReadiness — 7 criteria<br/>incl. chain verification"]
        EV["collectEvidence — live gate evidence"]
        SB["shutter + breaker state reads"]
    end
    subgraph tx["Inside db.transaction(tx)"]
        LOCK["SELECT … FOR UPDATE on the lifecycle row"]
        DOM["domain writes: head row + child rows"]
        CH["audit append (advisory lock / mutex)"]
    end
    subgraph after["After commit"]
        CAP["chargeReviewUnits — separate write,<br/>never rolls the decision back"]
        CE["recordCostEntry — own transaction"]
        AE["appendAuditEvent without tx — own transaction"]
    end
    before --> tx --> after
```

Figure 7: Transaction boundary pattern. Expensive or cross-aggregate reads happen before the transaction opens; the transaction itself is short, lock-first, and self-contained (domain rows + audit); capacity charges and standalone audit events deliberately follow the commit.

(Figure 7 previews the audit append inside the transaction; section 10 details the chain linkage itself.)

## 10. Immutable records

Seven tables are append-only: rows are inserted, never updated or deleted. The schema header states the list, and every owning service honors it: `sentence_versions`, `audit_events`, `ticket_attempts`, `document_versions`, `document_chunks`, `review_ledger`, `cost_entries`.

The pattern behind the list: any fact that must remain trustworthy as history gets its own row at the moment it becomes true. A sentence revision inserts a new `sentence_versions` row and mutates only the head row; a failed attempt inserts `ticket_attempts` and mutates the ticket's retry fields; a charged activity inserts `review_ledger`; recorded spend inserts `cost_entries`. Nothing reconstructs history by overwriting. The practical consequences: the audit chain's inputs cannot be quietly altered; capacity and spend are computed by summing ledger rows (`SUM(units)`, `SUM(cost_micros)`) rather than reading a counter that could drift; and a restore-from-backup is verifiable because the hashed records themselves are intact (section 14).

Two near-members deserve honesty. `dead_letters` is insert-once with exactly one permitted in-row update — the recovery stamp (`recovered_at`, `resolved_by_member_id`) — which makes the row both the failure record and the once-only recovery record (BR-QUE-005). `gate_runs` is inserted by `runGate` and then updated once, and only ever once, by `overrideRun` for a `warn` verdict (status → `overridden` with `override_member_id`, `override_rationale`, `overridden_at`); the update is itself audited and can never apply to a `fail` verdict (BR-GAT-002). Both are single-transition, audited, and monotone — mutable heads of immutable decisions rather than free-form edits.

`audit_events` is the flagship append-only table, and its rows link into a per-tenant hash chain: each row stores `prev_hash` (the previous row's `entry_hash`, or `GENESIS` — 64 zeros — for the first event of the tenant) and `entry_hash` = SHA-256 over the canonical JSON of `{seq, tenantId, eventType, actorType, actorId, resourceType, resourceId, action, payload, prevHash, createdAt}`. `summary` is deliberately not hashed (documented limitation; `payload` carries the verifiable content).

```mermaid
flowchart LR
    subgraph E1["audit_events seq 41"]
        P1["prev_hash = GENESIS<br/>payload {reference, hash}<br/>event_type sentence.created"]
        H1["entry_hash 3f9a…c21b"]
    end
    subgraph E2["audit_events seq 42"]
        P2["prev_hash = 3f9a…c21b<br/>event_type sentence.submitted"]
        H2["entry_hash 88b0…d447"]
    end
    subgraph E3["audit_events seq 43"]
        P3["prev_hash = 88b0…d447<br/>event_type sentence.approved<br/>payload.selfApproval = false"]
        H3["entry_hash 5c27…e902"]
    end
    G["GENESIS<br/>prev_hash = 64 zeros"] --> E1
    E1 --> E2 --> E3
    V["GET /api/audit/verify — verifyAuditChain:<br/>recompute each entry_hash over canonical JSON,<br/>check prev_hash linkage, report brokenAtSeq"]
    E3 --> V
```

Figure 8: Audit-chain linkage. Each row commits to its predecessor's `entry_hash` through its own `prev_hash`; verification recomputes every hash and walks the linkage, so editing or deleting any middle row (or any hashed field in it) breaks the chain at a named `seq`. Hashes are shown truncated per the style guide.

## 11. Versioning strategy

Two version families exist, one per knowledge type, and both follow the same shape: an immutable child table holding each version's content and hash, with a mutable pointer on the parent.

**Sentence versions.** `sentence_versions` is keyed by `(sentence_id, version)` (`sentence_versions_sentence_version_uq`); `version` starts at 1 and increments on every `reviseSentence`. Each row stores the full content triplet (`statement`, `scope`, `permitted_tools`), the `content_hash` over canonical `{statement, scope, permittedTools}` with `permittedTools` sorted (BR-SEN-001), and a `change_note`. The parent `sentences` row carries `current_version` (the pointer) and the approval binding (`approved_version`, `approved_hash`) that is cleared on revision — approval always refers to a specific version row through `approvals.sentence_version_id`, so a decision made on v2 survives v3's creation untouched. There is no deletion, no editing of old versions, and no merging; superseded content is reachable through history, which is why the `superseded` enum value exists in `sentence_status` even though v1's transitions do not yet set it.

**Document versions.** `document_versions` is keyed by `(document_id, version)`; each row holds the full `content`, its `content_hash` over canonical `{reference, version, content}`, and the `chunk_count` produced by the chunker. `document_chunks` rows hang off the version and carry the tenant-unique `citation_id` (`DOC-0001#v1#c3`) — so a citation always identifies an exact version's exact text, even after v2 exists. The parent `documents.current_version` advances on every `addDocumentVersion` (which also flips status to `under_review`), and answering resolves the *latest version* of each approved document as the citable set (BR-MEM-002). Approval is recorded on the document head (`approved_at`, `approved_by_member_id`) rather than as a separate decision table — the document's decision granularity is the document, and the version granularity lives in the immutable version rows.

**Why this shape.** Versioning is what makes every other guarantee cheap: approvals bind hashes (so "what was approved" is a byte-identical question), citations are stable identifiers (so answers cannot rot into paraphrase), and re-approval cycles fall out naturally — a new version invalidates the old approval without destroying its record.

## 12. Data lifecycle

Every governed record follows a declared lifecycle whose states are the enum values, driven only by the owning service. Figure 9 shows the three primary lifecycles.

```mermaid
flowchart TB
    subgraph sentence["Sentence lifecycle (sentence_status)"]
        SD["draft"] --> SP["pending_approval"]
        SP --> SAP["approved"]
        SP --> SRE["rejected"]
        SRE -- "edit → new version" --> SD
        SAP -- "revise → v(N+1), clears approved_hash" --> SD
        SAP -- "expires_at passed (lazy expireDueSentences)" --> SEX["expired"]
        SAP -- "revokeSentence" --> SRV["revoked"]
        SAP -- "renewal extends expires_at" --> SAP
    end
    subgraph ticket["Ticket lifecycle (ticket_status)"]
        TP["pending"] --> TIP["in_progress — claimDueTickets FOR UPDATE SKIP LOCKED"]
        TIP --> TS["succeeded — completed_at"]
        TIP --> TF["failed — next_attempt_at = backoff 60 s × 2^(n−1), cap 30 min"]
        TF -- "retry while attempt < 1 + max_retries" --> TP
        TF -- "attempt ≥ 1 + max_retries" --> TDL["dead_letter"]
        TDL -- "recoverDeadLetter (once) — retry_count = 0" --> TP
    end
    subgraph document["Document lifecycle (document_status)"]
        DR["registered"] --> DUR["under_review — version added"]
        DUR --> DAP["approved — chunks citable"]
        DUR --> DJ["rejected"]
        DAP -- "new version added" --> DUR
        DAP -- "archiveDocument — evidence removed immediately" --> DAR["archived"]
    end
```

Figure 9: The three primary data lifecycles. Sentence states are permission-gated (approvals require `requireApprovalRole`); ticket retries are budget-limited and dead letters recoverable exactly once; document approval binds the current version's chunks as evidence and archiving unbinds them immediately.

The remaining lifecycles are shorter and follow the same service-driven pattern. `reserved_action_status`: `pending` → `authorized` (human + typed confirmation) → `executed`; side exits `denied`, `expired` (TTL 24 h enforced at authorize-time and execute-time), `cancelled`. `runbook_status`: `draft` → `published` → `retired`, with rehearsals attachable only to `published`. `handover_status`: `preparing` → (`ready` is derived, not persisted) → `completed`, blocked until all seven readiness criteria hold. `breaker_state`: `closed` → `open` (5 consecutive failures) → `half_open` (cooldown elapsed, one probe) → `closed` on probe success or `open` again on probe failure. Capacity data has a daily lifecycle instead: a `review_capacity` row is materialized per (tenant, day) on demand, its budget compared against the day's `review_ledger` sum, and the pair is retained as the historical record of that day's human attention.

## 13. Retention guidance

The schema retains by default: no service deletes rows, and no purge job ships in v1. That is a deliberate bias — this is an evidence-keeping system, and cheap storage costs less than lost history. Practical guidance, all **Planned (not implemented in v1)** as automated policy:

- **Keep forever (regulatory spine):** `audit_events` (the hash chain is only as strong as its full length), `sentence_versions`, `approvals`, `document_versions`, `document_chunks`, `ticket_attempts`, `review_ledger`, `cost_entries`, `dead_letters`, `handovers` (readiness JSON is the handover evidence).
- **Keep long, archive to exports:** `tickets`, `answers`, `gate_runs`/`gate_checks` (evidence snapshots are the largest JSONB payloads), `rehearsals`. The evidence bundle (section 15) is the archival vehicle; the ZIP's manifest counts and chain digest let a recipient verify an archive decades later.
- **Mutable rows are naturally bounded:** `review_capacity` grows one row per tenant-day; a housekeeping job could move closed days to an archive table without touching sums already recorded in the ledger. `idempotency_keys` grow one row per used key per endpoint; a TTL sweep (e.g. 90 days) is safe because replays only matter for recent operations.
- **Deletion semantics if ever needed:** tenant deletion cascades everything (section 6); member and ticket deletion is null-attribution only. Deleting audit rows is never safe — it breaks the chain, visibly, which is the intended property.
- **Backup window alignment:** retention must be at least as long as the restore horizon you intend to support (see section 14).

## 14. Backup and recovery

Three layers back up the data, each with a different recovery promise.

**Neon physical backup / PITR.** Neon retains point-in-time restore windows for the Postgres cluster; restoring to a moment T reproduces every table exactly, including the audit chain, the bigserial `seq` state and the idempotency snapshots. Operational recovery from data corruption or bad deployment is: restore to T, then run `npm run db:migrate` against the restored branch if the schema has advanced past T, then verify.

**Evidence exports as logical backups.** `GET /api/exports/audit` (JSON) and `GET /api/exports/bundle.zip` snapshot the tenant's governed records plus the full audit chain with a chain digest (section 15). These are tenant-portable and human-readable, and they deliberately include enough to rebuild governance context (sentences with versions and approvals, documents with versions, runbooks, handover records) though not every internal table.

**Chain verification after restore.** The critical post-restore step is re-verification: run `GET /api/audit/verify` (or `verifyTenantAuditChain` in code, or `validateBundleIntegrity` on an exported bundle) and require `valid: true` before trusting the restored system. Because every `entry_hash` is recomputed from row content (BR-AUD-001), a successful verification proves the restore reproduced the data faithfully — the chain is the checksum. A failure names the `brokenAtSeq` and the reason (`previous-hash mismatch` or `entry-hash mismatch at seq N`), which localizes whatever was lost or altered. The handover readiness engine enforces the same discipline continuously: `audit_chain_verified` is one of its seven criteria, so a tenant cannot complete a handover while its chain fails verification.

Recovery drills worth institutionalizing: restore last night's backup into a scratch database, run the migrator, run verification, and compare the bundle `counts` and `chainDigest` against the most recent export.

## 15. Export and portability

Exports make the evidence movable and independently verifiable. Two endpoints produce two artifact types over the same core: `buildJsonBundle(tenantId, tenantName)` in `src/services/exports.ts`.

**JSON bundle** (`GET /api/exports/audit`; `?download=true` for a file download): the manifest plus 14 collections — `sentences`, `sentence_versions`, `gates`, `gate_runs`, `tickets`, `dead_letters`, `documents`, `document_versions`, `answers`, `review_ledger`, `cost_entries`, `runbooks`, `handovers`, and the full `audit_events` chain mapped to its chain-event shape. Every collection is tenant-scoped by the caller's actor.

**ZIP bundle** (`GET /api/exports/bundle.zip`, via jszip): four files — `manifest.json` (canonical JSON), `evidence-bundle.json` (the full JSON bundle, pretty-printed), `operational-pack.md` (runbook markdown and handover records rendered as a readable document), and `README.txt` (tenant, generation time, chain event count with `valid=` flag, and the chain digest with verification instructions).

**The manifest.** `format` is `greymatter-evidence-bundle/1.0`; it carries `generatedAt`, `tenantId`, `tenantName`, `chainValid`, `chainEvents`, `counts` (per-collection row counts) and `chainDigest`.

**Chain digest = SHA-256 of the entry-hash sequence.** Concretely: `chainDigest = sha256Hex(canonicalJson(chain.map(c => c.entryHash)))` — the canonical JSON serialization of the array of `entry_hash` values in chain order, hashed once more. The digest is compact (one hex string), covers the whole chain's order and content (any reordering, deletion or alteration of a hashed entry changes it), and can be checked by a recipient with nothing but the bundle and a SHA-256 implementation. Per-entry verification remains `verifyAuditChain` (recompute each `entry_hash` over canonical JSON and check `prev_hash` linkage); the digest is the fast whole-chain fingerprint. Exporting is itself audited: `export.bundle_created` is appended with the counts and digest in its payload.

Portability note: the bundle contains references and hashes but not tenant UUID-based joins' full closure (members/agents/settings are excluded by design) — it is a governance evidence pack, not a full database dump; the full-dump role belongs to Neon backups.

## 16. Migration strategy

Schema changes move through one pipeline: edit `src/db/schema.ts` → `npm run db:generate` (drizzle-kit generate, configured by `drizzle.config.ts` with `dialect: "postgresql"`) → a new versioned SQL file appears in `db/migrations/` alongside its `meta/` snapshot and the append-only `_journal.json` → `npm run db:migrate` (`db/migrate.ts`) applies pending migrations through Drizzle's migrator, which works identically on postgres-js and PGlite.

The rules that keep this safe:

1. **Never edit an applied migration.** The journal records what ran; editing history breaks every existing database, including every developer's PGlite test instance. Corrections are new migrations.
2. **One migration per logical change**, generated from the schema — hand-written SQL is reserved for things drizzle-kit cannot express (and none exist in v1; the single migration `0000_jazzy_zzzax.sql` is fully generated, including the 20 enum types).
3. **Migrations run in tests.** `tests/helpers.ts` applies the real migrations to each per-file PGlite instance, so the suite fails if the schema and the code drift apart — there is no schema mocking anywhere.
4. **Migrations run before smoke and before production start** (`db/migrate.ts` is idempotent — applied migrations are skipped).
5. **Enum additions are append-only in practice.** PostgreSQL cannot remove values from an enum type; adding a state (e.g. a new ticket type) is a new migration plus a code change, and removing one is a deprecation cycle.

Because both drivers share the migration path, a feature branch can prove its schema change end-to-end on PGlite, and production applies the identical SQL files against Neon.

## 17. Performance considerations

The workload is small-scale governance (a human team, not a firehose), so the performance choices favor correctness and simplicity, then index the hot paths.

**Due-queue queries.** The claim query filters `(tenant_id, status in (pending, failed), next_attempt_at <= now)` and sorts by `(priority, next_attempt_at)`. `tickets_due_idx (tenant_id, status, next_attempt_at)` makes the filter an index range scan; the sort is over a bounded candidate set (due tickets only). Claim volume is bounded per tick (`limit` default 5, max 25), so lock contention under `FOR UPDATE SKIP LOCKED` stays short.

**Seq-ordered audit scans.** Every audit read — the append's latest-entry lookup, full-chain verification, the audit page, exports — filters `tenant_id` and orders by `seq`. `audit_events_tenant_seq_idx (tenant_id, seq)` serves all of them as a covering-order index scan. Verification is O(events) SHA-256 work by design (integrity, not speed); exports read the same ordered scan. The secondary `audit_events_tenant_type_idx (tenant_id, event_type)` serves filtered views (e.g. all `sentence.approved` events).

**Capacity and spend aggregation.** `capacitySnapshot` sums the day's ledger (`review_ledger_tenant_day_idx`), and `spendSummary` sums by day/month and groups by provider/model (`cost_entries_tenant_time_idx`). Sums are recomputed per request from append-only rows — exact, and cheap at governance scale; the alternative (a mutable counter) was rejected because it would break the append-only principle and drift.

**Test isolation with per-file PGlite.** Each Vitest file runs in its own forked process with its own in-memory PGlite, real migrations, and a seeded tenant pair. That trades suite wall-time (migration per file) for total isolation and real-SQL fidelity — 122 tests with zero shared state and no mocking layer, which is the right trade for a correctness-first product.

**Known costs, accepted and documented.** `nextSeqReference`'s `count(*)` scans the tenant's rows of the target table inside the creating transaction (fine at hundreds of rows per tenant; a per-tenant counter table or sequence is the growth path). `answerQuestion` loads all approved-latest-version chunks into memory for lexical scoring (bounded by the approved corpus; the embedding evolution path in the System Architecture Guide §20 addresses scale). JSONB snapshots (`gate_runs.evidence`, `handovers.readiness`) duplicate live data on purpose — storage buys auditability. And chain verification is O(n) hashing, which is why it runs on demand (`GET /api/audit/verify`), not on every request.

---

# Appendix A: Complete table reference (28 tables)

Each block documents one table exactly as declared in `src/db/schema.ts`. Column names are the SQL names; TypeScript property names differ only in casing (`tenant_id` ↔ `tenantId`). "NN" = NOT NULL; timestamps are `timestamp with time zone` unless noted.

### A.1 `tenants`

**Purpose:** the tenancy root: one row per governed company; every other table points here.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| name | text | no | — |
| slug | text | no | — |
| created_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** none beyond NN. **Foreign keys:** none (root). **Indexes:** `tenants_slug_uq` UNIQUE `(slug)`. **Tenant ownership:** the root itself. **Lifecycle:** created at provisioning (`db/seed.ts`); never mutated or deleted by services. **Mutation policy:** explicit inserts only; read everywhere.

### A.2 `members`

**Purpose:** the humans (and the dev identities) attached to a tenant, with their role.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| external_id | text | no | — (Clerk user id or dev id) |
| email | text | no | — |
| display_name | text | no | — |
| role | member_role | no | `operator` |
| created_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** role restricted to `member_role`. **Foreign keys:** `tenant_id` → `tenants.id` ON DELETE CASCADE. **Indexes:** `members_tenant_external_uq` UNIQUE `(tenant_id, external_id)`; `members_tenant_idx` `(tenant_id)`. **Tenant ownership:** row-owned by its tenant. **Lifecycle:** explicit auditable insert at membership; read on every request by `lib/auth.ts`. **Mutation policy:** insert-only in v1; role changes via explicit administration (no service path) — membership is not auto-provisioned from Clerk (documented non-goal).

### A.3 `agents`

**Purpose:** registry of AI agents operating against the console (inventory + their bound sentences).

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| name | text | no | — |
| description | text | no | `''` |
| provider | text | no | `''` |
| model | text | no | `''` |
| sentence_ids | jsonb (`string[]`) | no | `[]` |
| active | boolean | no | `true` |
| created_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** none beyond NN. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE. **Indexes:** `agents_tenant_idx` `(tenant_id)`. **Tenant ownership:** row-owned. **Lifecycle:** registered at provisioning; `active` flags inventory state. **Mutation policy:** explicit inserts; read by `services/overview.ts`; `sentence_ids` references Sentence ids by convention (no FK).

### A.4 `sentences`

**Purpose:** the mutable head of a governed standing instruction: identity, current content, lifecycle state and approval binding.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| reference | text | no | — (`SEN-0001`) |
| title | text | no | — |
| statement | text | no | — |
| scope | jsonb (`{domains[], environment}`) | no | — |
| permitted_tools | jsonb (`string[]`) | no | `[]` |
| owner_member_id | uuid | yes | — |
| status | sentence_status | no | `draft` |
| current_version | integer | no | `1` |
| approved_at | timestamp (tz) | yes | — |
| approved_by_member_id | uuid | yes | — |
| approved_version | integer | yes | — |
| approved_hash | text | yes | — |
| expires_at | timestamp (tz) | yes | — |
| revoked_at | timestamp (tz) | yes | — |
| rejection_reason | text | yes | — |
| created_by_member_id | uuid | yes | — |
| created_at | timestamp (tz) | no | `now()` |
| updated_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** NN as listed; status in `sentence_status`. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `owner_member_id`, `approved_by_member_id`, `created_by_member_id` → `members.id` SET NULL. **Indexes:** `sentences_tenant_reference_uq` UNIQUE `(tenant_id, reference)`; `sentences_tenant_status_idx` `(tenant_id, status)`. **Tenant ownership:** row-owned. **Lifecycle:** `draft → pending_approval → approved → (revoked | expired)` with `rejected → draft` loop (Figure 9). **Mutation policy:** mutable via `services/sentences.ts` only (create, revise, submit, approve/reject, revoke, renew, lazy expire); `revoked` is terminal and immutable (BR-SEN-004).

### A.5 `sentence_versions`

**Purpose:** immutable version history of a sentence; the hash-identified content an approval binds to.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| sentence_id | uuid | no | — |
| version | integer | no | — (1-based) |
| statement | text | no | — |
| scope | jsonb | no | — |
| permitted_tools | jsonb (`string[]`) | no | `[]` |
| content_hash | text | no | — (BR-SEN-001) |
| change_note | text | no | `''` |
| created_by_member_id | uuid | yes | — |
| created_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** NN as listed. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `sentence_id` → `sentences.id` CASCADE; `created_by_member_id` → `members.id` SET NULL. **Indexes:** `sentence_versions_sentence_version_uq` UNIQUE `(sentence_id, version)`; `sentence_versions_tenant_idx` `(tenant_id)`. **Tenant ownership:** row-owned. **Lifecycle:** created by create/revise; never changed thereafter. **Mutation policy:** append-only via `services/sentences.ts`.

### A.6 `approvals`

**Purpose:** immutable decision records binding reviewer, rationale and version — the accountability trail of BR-SEN-003.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| sentence_id | uuid | no | — |
| sentence_version_id | uuid | no | — |
| decision | approval_decision | no | — (`approved` \| `rejected`) |
| reviewer_member_id | uuid | yes | — |
| rationale | text | no | `''` |
| decided_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** decision restricted to `approval_decision`. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `sentence_id` → `sentences.id` CASCADE; `sentence_version_id` → `sentence_versions.id` CASCADE; `reviewer_member_id` → `members.id` SET NULL. **Indexes:** `approvals_tenant_sentence_idx` `(tenant_id, sentence_id)`. **Tenant ownership:** row-owned. **Lifecycle:** one row per decision; kept for all history including rejections. **Mutation policy:** append-only via `services/sentences.ts decideApproval` (requires `requireApprovalRole`).

### A.7 `gates`

**Purpose:** release-gate definitions: named sets of typed checks with thresholds.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| reference | text | no | — (`GAT-0001`) |
| name | text | no | — |
| description | text | no | `''` |
| checks | jsonb (`GateCheckDefinition[]`) | no | — |
| active | boolean | no | `true` |
| created_by_member_id | uuid | yes | — |
| created_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** `checks` must contain at least one known `gate_check_type` (validated by the service). **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `created_by_member_id` → `members.id` SET NULL. **Indexes:** `gates_tenant_reference_uq` UNIQUE `(tenant_id, reference)`. **Tenant ownership:** row-owned. **Lifecycle:** defined once; `active` flags usage. **Mutation policy:** mutable via `services/gates.ts` (create; no update path in v1).

### A.8 `gate_runs`

**Purpose:** one frozen evaluation of a gate: verdict, evidence snapshot and override record.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| gate_id | uuid | no | — |
| reference | text | no | — (`RUN-0001`) |
| trigger | text | no | `manual` |
| status | gate_run_status | no | `in_progress` |
| verdict | text | no | `pending` (`pass` \| `warn` \| `fail`) |
| evidence | jsonb | no | `{}` |
| summary | text | no | `''` |
| override_member_id | uuid | yes | — |
| override_rationale | text | yes | — |
| overridden_at | timestamp (tz) | yes | — |
| created_by_member_id | uuid | yes | — |
| created_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** status in `gate_run_status`; override only from `warn` (service-enforced, BR-GAT-002). **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `gate_id` → `gates.id` CASCADE; `override_member_id`, `created_by_member_id` → `members.id` SET NULL. **Indexes:** `gate_runs_tenant_reference_uq` UNIQUE `(tenant_id, reference)`; `gate_runs_tenant_gate_idx` `(tenant_id, gate_id)`. **Tenant ownership:** row-owned. **Lifecycle:** inserted by `runGate`, at most one transition (`overridden`). **Mutation policy:** insert via `services/gates.ts runGate`; single audited override update.

### A.9 `gate_checks`

**Purpose:** per-check results of a run — the rows from which the verdict is re-derivable.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| gate_run_id | uuid | no | — |
| check_type | gate_check_type | no | — |
| status | gate_check_status | no | — (`pass` \| `warn` \| `fail` \| `skipped`) |
| observed | jsonb | no | `{}` |
| message | text | no | `''` |

**Primary key:** `id`. **Constraints:** enums as listed. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `gate_run_id` → `gate_runs.id` CASCADE. **Indexes:** `gate_checks_run_idx` `(gate_run_id)`. **Tenant ownership:** row-owned. **Lifecycle:** created with the run; immutable. **Mutation policy:** append-only via `services/gates.ts runGate`.

### A.10 `tickets`

**Purpose:** durable work commitments: the queue's mutable head rows.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| reference | text | no | — (`TIK-0001`) |
| type | ticket_type | no | `customer_request` |
| title | text | no | — |
| description | text | no | `''` |
| priority | integer | no | `5` (1 = highest) |
| status | ticket_status | no | `pending` |
| payload | jsonb | no | `{}` |
| idempotency_key | text | yes | — |
| max_retries | integer | no | `3` |
| retry_count | integer | no | `0` |
| next_attempt_at | timestamp (tz) | no | `now()` |
| claimed_by | text | yes | — |
| claimed_at | timestamp (tz) | yes | — |
| completed_at | timestamp (tz) | yes | — |
| last_error | text | yes | — |
| created_by_member_id | uuid | yes | — |
| created_at | timestamp (tz) | no | `now()` |
| updated_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** partial unique `tickets_idempotency_uq` enforces one ticket per `(tenant_id, idempotency_key)` where the key is not null (BR-IDM-001). **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `created_by_member_id` → `members.id` SET NULL. **Indexes:** `tickets_tenant_reference_uq` UNIQUE `(tenant_id, reference)`; `tickets_due_idx` `(tenant_id, status, next_attempt_at)`; `tickets_tenant_type_idx` `(tenant_id, type)`; `tickets_idempotency_uq` UNIQUE `(tenant_id, idempotency_key) WHERE idempotency_key is not null`. **Tenant ownership:** row-owned. **Lifecycle:** `pending → in_progress → (succeeded | failed → retry | dead_letter)`; recovery resets to `pending` (Figure 9). **Mutation policy:** mutable via `services/queue.ts` only (create, claim, recordAttempt, recover).

### A.11 `ticket_attempts`

**Purpose:** immutable log of every execution attempt with duration and outcome.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| ticket_id | uuid | no | — |
| attempt_number | integer | no | — (1-based) |
| outcome | attempt_outcome | no | — (`succeeded` \| `failed`) |
| error_message | text | yes | — |
| duration_ms | integer | yes | — |
| started_at | timestamp (tz) | no | `now()` |
| finished_at | timestamp (tz) | yes | — |

**Primary key:** `id`. **Constraints:** `ticket_attempts_ticket_number_uq` makes attempt numbers unique per ticket. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `ticket_id` → `tickets.id` CASCADE. **Indexes:** `ticket_attempts_ticket_number_uq` UNIQUE `(ticket_id, attempt_number)`; `ticket_attempts_tenant_idx` `(tenant_id)`. **Tenant ownership:** row-owned. **Lifecycle:** inserted by `recordAttempt`; immutable. **Mutation policy:** append-only via `services/queue.ts`.

### A.12 `dead_letters`

**Purpose:** the record that a ticket exhausted its retries — and, in-row, its single recovery.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| ticket_id | uuid | no | — |
| reason | text | no | — |
| failed_at | timestamp (tz) | no | `now()` |
| recovered_at | timestamp (tz) | yes | — |
| recovered_ticket_id | uuid | yes | — |
| resolved_by_member_id | uuid | yes | — |

**Primary key:** `id`. **Constraints:** `dead_letters_ticket_uq` UNIQUE `(ticket_id)` — one dead letter per ticket. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `ticket_id` → `tickets.id` CASCADE; `resolved_by_member_id` → `members.id` SET NULL; `recovered_ticket_id` is a plain uuid (no FK). **Indexes:** `dead_letters_ticket_uq` UNIQUE `(ticket_id)`. **Tenant ownership:** row-owned. **Lifecycle:** inserted at dead-lettering; one recovery stamp (`recovered_at`, `resolved_by_member_id`) permitted ever (BR-QUE-005). **Mutation policy:** insert + single audited recovery update via `services/queue.ts`.

### A.13 `queue_breakers`

**Purpose:** per-type circuit breaker state (BR-QUE-003), one row per ticket type per tenant.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| ticket_type | ticket_type | no | — |
| state | breaker_state | no | `closed` |
| threshold | integer | no | `5` |
| failure_count | integer | no | `0` |
| opened_at | timestamp (tz) | yes | — |
| half_open_until | timestamp (tz) | yes | — |
| last_error | text | yes | — |
| updated_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** one row per `(tenant_id, ticket_type)`. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE. **Indexes:** `queue_breakers_tenant_type_uq` UNIQUE `(tenant_id, ticket_type)`. **Tenant ownership:** row-owned. **Lifecycle:** materialized on first failure/success (`onConflictDoNothing`); transitions closed → open → half_open driven by the pure policy. **Mutation policy:** mutable via `services/queue.ts` (transitions inside `recordAttempt`'s transaction, manual `resetBreaker`).

### A.14 `queue_shutters`

**Purpose:** manual per-type kill switch state (BR-QUE-004).

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| ticket_type | ticket_type | no | — |
| active | boolean | no | `false` |
| reason | text | no | `''` |
| engaged_by_member_id | uuid | yes | — |
| engaged_at | timestamp (tz) | yes | — |
| disengaged_at | timestamp (tz) | yes | — |

**Primary key:** `id`. **Constraints:** one row per `(tenant_id, ticket_type)`. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `engaged_by_member_id` → `members.id` SET NULL. **Indexes:** `queue_shutters_tenant_type_uq` UNIQUE `(tenant_id, ticket_type)`. **Tenant ownership:** row-owned. **Lifecycle:** materialized on first use; toggled by humans. **Mutation policy:** mutable via `services/queue.ts engageShutter` (operator+, audited with member id).

### A.15 `documents`

**Purpose:** the mutable head of a governed knowledge document.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| reference | text | no | — (`DOC-0001`) |
| title | text | no | — |
| source_type | document_source | no | `manual` |
| source_uri | text | no | `''` |
| status | document_status | no | `registered` |
| current_version | integer | no | `0` |
| approved_by_member_id | uuid | yes | — |
| approved_at | timestamp (tz) | yes | — |
| archived_at | timestamp (tz) | yes | — |
| created_by_member_id | uuid | yes | — |
| created_at | timestamp (tz) | no | `now()` |
| updated_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** NN as listed. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `approved_by_member_id`, `created_by_member_id` → `members.id` SET NULL. **Indexes:** `documents_tenant_reference_uq` UNIQUE `(tenant_id, reference)`; `documents_tenant_status_idx` `(tenant_id, status)`. **Tenant ownership:** row-owned. **Lifecycle:** `registered → under_review → approved → archived` with `rejected` exit (Figure 9). **Mutation policy:** mutable via `services/memory.ts` (register, add version, decide, archive); archived is terminal and immutable.

### A.16 `document_versions`

**Purpose:** immutable full-content versions of a document, hashed and chunk-counted.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| document_id | uuid | no | — |
| version | integer | no | — (1-based) |
| content_hash | text | no | — |
| content | text | no | — |
| chunk_count | integer | no | `0` |
| created_by_member_id | uuid | yes | — |
| created_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** NN as listed. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `document_id` → `documents.id` CASCADE; `created_by_member_id` → `members.id` SET NULL. **Indexes:** `document_versions_doc_version_uq` UNIQUE `(document_id, version)`; `document_versions_tenant_idx` `(tenant_id)`. **Tenant ownership:** row-owned. **Lifecycle:** created by `addDocumentVersion`; immutable. **Mutation policy:** append-only via `services/memory.ts`.

### A.17 `document_chunks`

**Purpose:** the citable evidence units: chunked text stamped with tenant-unique citation ids.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| document_version_id | uuid | no | — |
| document_id | uuid | no | — (denormalized) |
| chunk_index | integer | no | — (0-based) |
| citation_id | text | no | — (`DOC-0001#v1#c3`) |
| content | text | no | — (~800 chars, no mid-sentence cuts) |
| content_hash | text | no | — |
| created_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** `document_chunks_citation_uq` makes citation ids tenant-unique. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `document_version_id` → `document_versions.id` CASCADE; `document_id` → `documents.id` CASCADE. **Indexes:** `document_chunks_citation_uq` UNIQUE `(tenant_id, citation_id)`; `document_chunks_version_idx` `(document_version_id)`. **Tenant ownership:** row-owned. **Lifecycle:** created with their version; immutable; citable only while the parent document is `approved` (BR-MEM-002). **Mutation policy:** append-only via `services/memory.ts`.

### A.18 `answers`

**Purpose:** every produced answer or refusal, with its citations — the trace of the memory engine's decisions.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| question | text | no | — |
| answer_text | text | no | — |
| status | answer_status | no | — (`supported` \| `refused_unsupported`) |
| citations | jsonb (`string[]`) | no | `[]` |
| produced_by | text | no | `engine` |
| created_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** NN as listed. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE. **Indexes:** `answers_tenant_idx` `(tenant_id)`. **Tenant ownership:** row-owned. **Lifecycle:** inserted per question; immutable. **Mutation policy:** append-only via `services/memory.ts answerQuestion` (audited as `memory.answer_recorded`).

### A.19 `review_capacity`

**Purpose:** the per-tenant daily review budget row, materialized on demand.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| day | date | no | — |
| budget_units | integer | no | `100` |
| warn_threshold | integer | no | `80` |
| updated_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** one row per `(tenant_id, day)`. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE. **Indexes:** `review_capacity_tenant_day_uq` UNIQUE `(tenant_id, day)`. **Tenant ownership:** row-owned. **Lifecycle:** one row per tenant-day, created on first touch from settings; retained as the budget record. **Mutation policy:** mutable via `services/capacity.ts capacitySnapshot` (`onConflictDoNothing` materialization) and settings updates; spent units live in `review_ledger`, never here.

### A.20 `review_ledger`

**Purpose:** append-only record of every charged governance activity — the sum is the day's consumption.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| day | date | no | — |
| activity_type | text | no | — (e.g. `sentence_approval`) |
| units | integer | no | — |
| reference_type | text | no | `''` |
| reference_id | text | no | `''` |
| note | text | no | `''` |
| occurred_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** NN as listed. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE. **Indexes:** `review_ledger_tenant_day_idx` `(tenant_id, day)`. **Tenant ownership:** row-owned. **Lifecycle:** inserted at charge time; immutable. **Mutation policy:** append-only via `services/capacity.ts chargeReviewUnits` (BR-CAP-002).

### A.21 `cost_entries`

**Purpose:** append-only AI-spend records in fixed-precision micros with provider/model attribution.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| occurred_at | timestamp (tz) | no | `now()` |
| provider | text | no | — |
| model | text | no | `''` |
| operation | text | no | `inference` |
| input_units | integer | no | `0` |
| output_units | integer | no | `0` |
| cost_micros | bigint (mode: number) | no | `0` |
| currency | text | no | `USD` |
| ticket_id | uuid | yes | — |
| note | text | no | `''` |

**Primary key:** `id`. **Constraints:** `cost_micros` must be a non-negative integer (service-enforced, BR-CAP-004). **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `ticket_id` → `tickets.id` SET NULL. **Indexes:** `cost_entries_tenant_time_idx` `(tenant_id, occurred_at)`. **Tenant ownership:** row-owned. **Lifecycle:** inserted at recording; immutable. **Mutation policy:** append-only via `services/capacity.ts recordCostEntry` (own transaction with its `cost.recorded` audit event).

### A.22 `runbooks`

**Purpose:** markdown operating procedures with embedded `- [ ]` checklists; the continuity artifact.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| reference | text | no | — (`RB-0001`) |
| title | text | no | — |
| description | text | no | `''` |
| content_md | text | no | — |
| status | runbook_status | no | `draft` |
| last_rehearsed_at | timestamp (tz) | yes | — |
| created_by_member_id | uuid | yes | — |
| created_at | timestamp (tz) | no | `now()` |
| updated_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** NN as listed. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `created_by_member_id` → `members.id` SET NULL. **Indexes:** `runbooks_tenant_reference_uq` UNIQUE `(tenant_id, reference)`. **Tenant ownership:** row-owned. **Lifecycle:** `draft → published → retired`; rehearsals attach only to `published`. **Mutation policy:** mutable via `services/handover.ts` (create, publish, update).

### A.23 `rehearsals`

**Purpose:** immutable evidence of runbook drills: checklist results, outcome, performer.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| runbook_id | uuid | no | — |
| outcome | rehearsal_outcome | no | — (`pass` \| `issues_found`) |
| performed_by_member_id | uuid | yes | — |
| checklist_results | jsonb (`{item, done, note?}[]`) | no | `[]` |
| evidence | jsonb | no | `{}` |
| notes | text | no | `''` |
| performed_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** NN as listed; outcome derived from checklist completeness (service-enforced). **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `runbook_id` → `runbooks.id` CASCADE; `performed_by_member_id` → `members.id` SET NULL. **Indexes:** `rehearsals_tenant_runbook_idx` `(tenant_id, runbook_id)`. **Tenant ownership:** row-owned. **Lifecycle:** inserted by `recordRehearsal`; immutable; feeds the 30-day rehearsal criteria of BR-HND-001. **Mutation policy:** append-only via `services/handover.ts` (also stamps `runbooks.last_rehearsed_at`).

### A.24 `handovers`

**Purpose:** founder handover records with their computed readiness snapshot.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| reference | text | no | — (`HND-0001`) |
| recipient_name | text | no | — |
| recipient_contact | text | no | `''` |
| status | handover_status | no | `preparing` |
| readiness | jsonb | no | `{}` |
| completed_at | timestamp (tz) | yes | — |
| completed_by_member_id | uuid | yes | — |
| created_by_member_id | uuid | yes | — |
| created_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** NN as listed; completion blocked unless the seven readiness criteria are satisfied (service-enforced, BR-HND-001). **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `completed_by_member_id`, `created_by_member_id` → `members.id` SET NULL. **Indexes:** `handovers_tenant_reference_uq` UNIQUE `(tenant_id, reference)`. **Tenant ownership:** row-owned. **Lifecycle:** `preparing → completed`; the `ready` state is derived, not persisted. **Mutation policy:** mutable via `services/handover.ts` (start owner-only; complete owner-only with frozen readiness JSONB).

### A.25 `audit_events`

**Purpose:** the append-only per-tenant hash chain of everything that happened.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| seq | bigserial (mode: number) | no | global sequence |
| tenant_id | uuid | no | — |
| event_type | text | no | — (e.g. `sentence.approved`) |
| actor_type | actor_type | no | — (`human` \| `agent` \| `system`) |
| actor_id | text | no | — |
| resource_type | text | no | — |
| resource_id | text | no | — |
| action | text | no | — |
| summary | text | no | `''` (not hashed) |
| payload | jsonb | no | `{}` (hashed) |
| prev_hash | text | no | — (`GENESIS` = 64 zeros for the first tenant event) |
| entry_hash | text | no | — (BR-AUD-001) |
| created_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** NN as listed; `seq` unique by bigserial construction. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE. **Indexes:** `audit_events_tenant_seq_idx` `(tenant_id, seq)`; `audit_events_tenant_type_idx` `(tenant_id, event_type)`. **Tenant ownership:** row-owned; the chain is the tenant-filtered, seq-ordered sequence. **Lifecycle:** inserted once under the appending transaction; verification recomputes hashes forever. **Mutation policy:** append-only via `services/audit.ts appendAuditEvent` — the only writer, transaction-joined when a `tx` is passed (BR-AUD-002).

### A.26 `idempotency_keys`

**Purpose:** stored request/response snapshots making write endpoints replayable (BR-IDM-003).

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| key | text | no | — |
| endpoint | text | no | — (e.g. `POST /api/sentences`) |
| request_hash | text | no | — (canonical JSON of `{endpoint, body}`) |
| response_snapshot | jsonb | no | `{}` |
| status_code | integer | no | `200` |
| created_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** `idempotency_keys_tenant_key_uq` UNIQUE `(tenant_id, key)` — one logical operation per key per tenant. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE. **Indexes:** `idempotency_keys_tenant_key_uq`. **Tenant ownership:** row-owned. **Lifecycle:** created on first successful keyed response; replays read it; **Planned (not implemented in v1):** TTL sweep for old keys. **Mutation policy:** insert-only via `lib/api.ts executeIdempotent` (`onConflictDoNothing`).

### A.27 `reserved_action_requests`

**Purpose:** the request → authorize → execute lifecycle for human-reserved `send` / `delete` / `pay`.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| action | reserved_action | no | — |
| resource_type | text | no | — |
| resource_id | text | no | — |
| payload | jsonb | no | `{}` |
| required_confirmation | text | no | — (e.g. `PAY INVOICE INV-2026-001`) |
| typed_confirmation | text | yes | — |
| status | reserved_action_status | no | `pending` |
| requested_by | text | no | — (actor id, may be an agent) |
| requested_by_type | actor_type | no | `human` |
| authorized_by_member_id | uuid | yes | — |
| authorized_at | timestamp (tz) | yes | — |
| executed_at | timestamp (tz) | yes | — |
| denial_reason | text | yes | — |
| expires_at | timestamp (tz) | no | — (request + 24 h TTL) |
| created_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** NN as listed; transitions restricted to the `reserved_action_status` machine (service-enforced, BR-RES-002..004). **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `authorized_by_member_id` → `members.id` SET NULL. **Indexes:** `reserved_actions_tenant_status_idx` `(tenant_id, status)`. **Tenant ownership:** row-owned. **Lifecycle:** `pending → authorized → executed`; exits `denied`, `expired`, `cancelled` (Figure 9 context; System Architecture Guide §17). **Mutation policy:** mutable via `services/reserved.ts` only (request by any actor; authorize/deny/execute by operator+ humans with typed confirmation and `FOR UPDATE` locking).

### A.28 `settings`

**Purpose:** typed per-tenant configuration; the single `operating` key carries budgets, thresholds, unit costs and handover documentation state.

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` |
| tenant_id | uuid | no | — |
| key | text | no | — (`operating` in v1) |
| value | jsonb (`unknown`) | no | — (`OperatingSettings` shape) |
| updated_by_member_id | uuid | yes | — |
| updated_at | timestamp (tz) | no | `now()` |

**Primary key:** `id`. **Constraints:** `settings_tenant_key_uq` UNIQUE `(tenant_id, key)`. **Foreign keys:** `tenant_id` → `tenants.id` CASCADE; `updated_by_member_id` → `members.id` SET NULL. **Indexes:** `settings_tenant_key_uq`. **Tenant ownership:** row-owned. **Lifecycle:** upserted on first owner update; defaults in code (`DEFAULT_SETTINGS`: budget 100 units, warn 80, ceiling `50_000_000` micros = $50.00, warn ratio 0.8, the seven review-unit costs, `handoverSettingsDocumented: false`). **Mutation policy:** mutable via `services/settings.ts updateSettings` (owner; audited as `settings.updated`).
