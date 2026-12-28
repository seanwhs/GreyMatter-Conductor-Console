/**
 * Greymatter Conductor Console — PostgreSQL schema (Drizzle ORM).
 *
 * Conventions:
 *  - Every business table carries `tenant_id` (row-level tenant ownership).
 *  - Cryptographic identities (hashes) are hex SHA-256 over canonical JSON.
 *  - Monetary values are stored as integer micros (1 micro = 1e-6 currency
 *    unit) so no floating-point arithmetic ever touches money.
 *  - Append-only tables (sentence_versions, audit_events, ticket_attempts,
 *    document_versions, document_chunks, review_ledger, cost_entries) are
 *    mutated only by their owning service; nothing updates them in place.
 */
import {
  bigserial,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  bigint,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

/* ─────────────────────────── enums ─────────────────────────── */

export const memberRoleEnum = pgEnum("member_role", [
  "owner",
  "operator",
  "reviewer",
  "auditor",
]);

export const sentenceStatusEnum = pgEnum("sentence_status", [
  "draft",
  "pending_approval",
  "approved",
  "rejected",
  "revoked",
  "expired",
  "superseded",
]);

export const approvalDecisionEnum = pgEnum("approval_decision", [
  "approved",
  "rejected",
]);

export const gateRunStatusEnum = pgEnum("gate_run_status", [
  "in_progress",
  "passed",
  "warned",
  "failed",
  "overridden",
]);

export const gateCheckTypeEnum = pgEnum("gate_check_type", [
  "tests_pass",
  "build_succeeds",
  "audit_chain_intact",
  "budget_within_ceiling",
  "review_capacity_available",
  "knowledge_current",
]);

export const gateCheckStatusEnum = pgEnum("gate_check_status", [
  "pass",
  "warn",
  "fail",
  "skipped",
]);

export const ticketTypeEnum = pgEnum("ticket_type", [
  "customer_request",
  "fulfillment",
  "refund",
  "escalation",
  "content_delivery",
  "custom",
]);

export const ticketStatusEnum = pgEnum("ticket_status", [
  "pending",
  "in_progress",
  "succeeded",
  "failed",
  "dead_letter",
  "cancelled",
]);

export const attemptOutcomeEnum = pgEnum("attempt_outcome", [
  "succeeded",
  "failed",
]);

export const breakerStateEnum = pgEnum("breaker_state", [
  "closed",
  "open",
  "half_open",
]);

export const documentStatusEnum = pgEnum("document_status", [
  "registered",
  "under_review",
  "approved",
  "rejected",
  "archived",
]);

export const documentSourceEnum = pgEnum("document_source", [
  "manual",
  "file",
  "url",
  "provider",
]);

export const answerStatusEnum = pgEnum("answer_status", [
  "supported",
  "refused_unsupported",
]);

export const capacityStatusEnum = pgEnum("capacity_status", [
  "ok",
  "warn",
  "exceeded",
]);

export const runbookStatusEnum = pgEnum("runbook_status", [
  "draft",
  "published",
  "retired",
]);

export const rehearsalOutcomeEnum = pgEnum("rehearsal_outcome", [
  "pass",
  "issues_found",
]);

export const handoverStatusEnum = pgEnum("handover_status", [
  "preparing",
  "ready",
  "completed",
]);

export const actorTypeEnum = pgEnum("actor_type", ["human", "agent", "system"]);

export const reservedActionEnum = pgEnum("reserved_action", ["send", "delete", "pay"]);

export const reservedActionStatusEnum = pgEnum("reserved_action_status", [
  "pending",
  "authorized",
  "executed",
  "denied",
  "expired",
  "cancelled",
]);

/* ─────────────────────────── tenancy & identity ─────────────────────────── */

export const tenants = pgTable(
  "tenants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("tenants_slug_uq").on(t.slug)],
);

export const members = pgTable(
  "members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(), // Clerk user id (or dev id)
    email: text("email").notNull(),
    displayName: text("display_name").notNull(),
    role: memberRoleEnum("role").notNull().default("operator"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("members_tenant_external_uq").on(t.tenantId, t.externalId),
    index("members_tenant_idx").on(t.tenantId),
  ],
);

/** Registry of AI agents operating against the console (agent inventory). */
export const agents = pgTable(
  "agents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    provider: text("provider").notNull().default(""),
    model: text("model").notNull().default(""),
    sentenceIds: jsonb("sentence_ids").$type<string[]>().notNull().default([]),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("agents_tenant_idx").on(t.tenantId)],
);

/* ─────────────────────────── sentences (Own the Sentence) ─────────────────────────── */

export const sentences = pgTable(
  "sentences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    reference: text("reference").notNull(), // SEN-0001
    title: text("title").notNull(),
    statement: text("statement").notNull(),
    scope: jsonb("scope").$type<{ domains: string[]; environment: string }>().notNull(),
    permittedTools: jsonb("permitted_tools").$type<string[]>().notNull().default([]),
    ownerMemberId: uuid("owner_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    status: sentenceStatusEnum("status").notNull().default("draft"),
    currentVersion: integer("current_version").notNull().default(1),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedByMemberId: uuid("approved_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    approvedVersion: integer("approved_version"),
    approvedHash: text("approved_hash"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    rejectionReason: text("rejection_reason"),
    createdByMemberId: uuid("created_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("sentences_tenant_reference_uq").on(t.tenantId, t.reference),
    index("sentences_tenant_status_idx").on(t.tenantId, t.status),
  ],
);

export const sentenceVersions = pgTable(
  "sentence_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    sentenceId: uuid("sentence_id")
      .notNull()
      .references(() => sentences.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    statement: text("statement").notNull(),
    scope: jsonb("scope").$type<{ domains: string[]; environment: string }>().notNull(),
    permittedTools: jsonb("permitted_tools").$type<string[]>().notNull().default([]),
    contentHash: text("content_hash").notNull(), // BR-SEN-001
    changeNote: text("change_note").notNull().default(""),
    createdByMemberId: uuid("created_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("sentence_versions_sentence_version_uq").on(t.sentenceId, t.version),
    index("sentence_versions_tenant_idx").on(t.tenantId),
  ],
);

export const approvals = pgTable(
  "approvals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    sentenceId: uuid("sentence_id")
      .notNull()
      .references(() => sentences.id, { onDelete: "cascade" }),
    sentenceVersionId: uuid("sentence_version_id")
      .notNull()
      .references(() => sentenceVersions.id, { onDelete: "cascade" }),
    decision: approvalDecisionEnum("decision").notNull(),
    reviewerMemberId: uuid("reviewer_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    rationale: text("rationale").notNull().default(""),
    decidedAt: timestamp("decided_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("approvals_tenant_sentence_idx").on(t.tenantId, t.sentenceId)],
);

/* ─────────────────────────── gates (Conduct the Vibe) ─────────────────────────── */

export interface GateCheckDefinition {
  type:
    | "tests_pass"
    | "build_succeeds"
    | "audit_chain_intact"
    | "budget_within_ceiling"
    | "review_capacity_available"
    | "knowledge_current";
  warnThreshold?: string | number | boolean | null;
  failThreshold?: string | number | boolean | null;
}

export const gates = pgTable(
  "gates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    reference: text("reference").notNull(), // GAT-0001
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    checks: jsonb("checks").$type<GateCheckDefinition[]>().notNull(),
    active: boolean("active").notNull().default(true),
    createdByMemberId: uuid("created_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("gates_tenant_reference_uq").on(t.tenantId, t.reference)],
);

export const gateRuns = pgTable(
  "gate_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    gateId: uuid("gate_id")
      .notNull()
      .references(() => gates.id, { onDelete: "cascade" }),
    reference: text("reference").notNull(), // RUN-0001
    trigger: text("trigger").notNull().default("manual"),
    status: gateRunStatusEnum("status").notNull().default("in_progress"),
    verdict: text("verdict").notNull().default("pending"), // pass | warn | fail | pending
    evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull().default({}),
    summary: text("summary").notNull().default(""),
    overrideMemberId: uuid("override_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    overrideRationale: text("override_rationale"),
    overriddenAt: timestamp("overridden_at", { withTimezone: true }),
    createdByMemberId: uuid("created_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("gate_runs_tenant_reference_uq").on(t.tenantId, t.reference),
    index("gate_runs_tenant_gate_idx").on(t.tenantId, t.gateId),
  ],
);

export const gateChecks = pgTable(
  "gate_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    gateRunId: uuid("gate_run_id")
      .notNull()
      .references(() => gateRuns.id, { onDelete: "cascade" }),
    checkType: gateCheckTypeEnum("check_type").notNull(),
    status: gateCheckStatusEnum("status").notNull(),
    observed: jsonb("observed").$type<Record<string, unknown>>().notNull().default({}),
    message: text("message").notNull().default(""),
  },
  (t) => [index("gate_checks_run_idx").on(t.gateRunId)],
);

/* ─────────────────────────── queue (Remember the Queue) ─────────────────────────── */

export const tickets = pgTable(
  "tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    reference: text("reference").notNull(), // TIK-0001
    type: ticketTypeEnum("type").notNull().default("customer_request"),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    priority: integer("priority").notNull().default(5), // 1 = highest
    status: ticketStatusEnum("status").notNull().default("pending"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    idempotencyKey: text("idempotency_key"),
    maxRetries: integer("max_retries").notNull().default(3),
    retryCount: integer("retry_count").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    claimedBy: text("claimed_by"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdByMemberId: uuid("created_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("tickets_tenant_reference_uq").on(t.tenantId, t.reference),
    index("tickets_due_idx").on(t.tenantId, t.status, t.nextAttemptAt),
    index("tickets_tenant_type_idx").on(t.tenantId, t.type),
    uniqueIndex("tickets_idempotency_uq")
      .on(t.tenantId, t.idempotencyKey)
      .where(sql`idempotency_key is not null`),
  ],
);

export const ticketAttempts = pgTable(
  "ticket_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    attemptNumber: integer("attempt_number").notNull(),
    outcome: attemptOutcomeEnum("outcome").notNull(),
    errorMessage: text("error_message"),
    durationMs: integer("duration_ms"),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("ticket_attempts_ticket_number_uq").on(t.ticketId, t.attemptNumber),
    index("ticket_attempts_tenant_idx").on(t.tenantId),
  ],
);

export const deadLetters = pgTable(
  "dead_letters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    failedAt: timestamp("failed_at", { withTimezone: true }).notNull().defaultNow(),
    recoveredAt: timestamp("recovered_at", { withTimezone: true }),
    recoveredTicketId: uuid("recovered_ticket_id"),
    resolvedByMemberId: uuid("resolved_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
  },
  (t) => [uniqueIndex("dead_letters_ticket_uq").on(t.ticketId)],
);

export const queueBreakers = pgTable(
  "queue_breakers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    ticketType: ticketTypeEnum("ticket_type").notNull(),
    state: breakerStateEnum("state").notNull().default("closed"),
    threshold: integer("threshold").notNull().default(5),
    failureCount: integer("failure_count").notNull().default(0),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    halfOpenUntil: timestamp("half_open_until", { withTimezone: true }),
    lastError: text("last_error"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("queue_breakers_tenant_type_uq").on(t.tenantId, t.ticketType)],
);

export const queueShutters = pgTable(
  "queue_shutters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    ticketType: ticketTypeEnum("ticket_type").notNull(),
    active: boolean("active").notNull().default(false),
    reason: text("reason").notNull().default(""),
    engagedByMemberId: uuid("engaged_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    engagedAt: timestamp("engaged_at", { withTimezone: true }),
    disengagedAt: timestamp("disengaged_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("queue_shutters_tenant_type_uq").on(t.tenantId, t.ticketType)],
);

/* ─────────────────────────── memory (Cage the Memory) ─────────────────────────── */

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    reference: text("reference").notNull(), // DOC-0001
    title: text("title").notNull(),
    sourceType: documentSourceEnum("source_type").notNull().default("manual"),
    sourceUri: text("source_uri").notNull().default(""),
    status: documentStatusEnum("status").notNull().default("registered"),
    currentVersion: integer("current_version").notNull().default(0),
    approvedByMemberId: uuid("approved_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdByMemberId: uuid("created_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("documents_tenant_reference_uq").on(t.tenantId, t.reference),
    index("documents_tenant_status_idx").on(t.tenantId, t.status),
  ],
);

export const documentVersions = pgTable(
  "document_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    contentHash: text("content_hash").notNull(),
    content: text("content").notNull(),
    chunkCount: integer("chunk_count").notNull().default(0),
    createdByMemberId: uuid("created_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("document_versions_doc_version_uq").on(t.documentId, t.version),
    index("document_versions_tenant_idx").on(t.tenantId),
  ],
);

export const documentChunks = pgTable(
  "document_chunks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    documentVersionId: uuid("document_version_id")
      .notNull()
      .references(() => documentVersions.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    citationId: text("citation_id").notNull(), // DOC-0001#v1#c3
    content: text("content").notNull(),
    contentHash: text("content_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("document_chunks_citation_uq").on(t.tenantId, t.citationId),
    index("document_chunks_version_idx").on(t.documentVersionId),
  ],
);

export const answers = pgTable(
  "answers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    answerText: text("answer_text").notNull(),
    status: answerStatusEnum("status").notNull(),
    citations: jsonb("citations").$type<string[]>().notNull().default([]),
    producedBy: text("produced_by").notNull().default("engine"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("answers_tenant_idx").on(t.tenantId)],
);

/* ─────────────────────── capacity & spend (Release the Boy) ─────────────────────── */

export const reviewCapacity = pgTable(
  "review_capacity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    budgetUnits: integer("budget_units").notNull().default(100),
    warnThreshold: integer("warn_threshold").notNull().default(80),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("review_capacity_tenant_day_uq").on(t.tenantId, t.day)],
);

export const reviewLedger = pgTable(
  "review_ledger",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    activityType: text("activity_type").notNull(), // sentence_approval | ...
    units: integer("units").notNull(),
    referenceType: text("reference_type").notNull().default(""),
    referenceId: text("reference_id").notNull().default(""),
    note: text("note").notNull().default(""),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("review_ledger_tenant_day_idx").on(t.tenantId, t.day)],
);

/** Monetary cost entries in fixed-precision micros (1 unit = 1_000_000 micros). */
export const costEntries = pgTable(
  "cost_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    provider: text("provider").notNull(), // e.g. openai, anthropic
    model: text("model").notNull().default(""),
    operation: text("operation").notNull().default("inference"),
    inputUnits: integer("input_units").notNull().default(0),
    outputUnits: integer("output_units").notNull().default(0),
    costMicros: bigint("cost_micros", { mode: "number" }).notNull().default(0),
    currency: text("currency").notNull().default("USD"),
    ticketId: uuid("ticket_id").references(() => tickets.id, { onDelete: "set null" }),
    note: text("note").notNull().default(""),
  },
  (t) => [index("cost_entries_tenant_time_idx").on(t.tenantId, t.occurredAt)],
);

/* ─────────────────────── continuity (Teach One Person) ─────────────────────── */

export const runbooks = pgTable(
  "runbooks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    reference: text("reference").notNull(), // RB-0001
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    contentMd: text("content_md").notNull(),
    status: runbookStatusEnum("status").notNull().default("draft"),
    lastRehearsedAt: timestamp("last_rehearsed_at", { withTimezone: true }),
    createdByMemberId: uuid("created_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("runbooks_tenant_reference_uq").on(t.tenantId, t.reference)],
);

export const rehearsals = pgTable(
  "rehearsals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    runbookId: uuid("runbook_id")
      .notNull()
      .references(() => runbooks.id, { onDelete: "cascade" }),
    outcome: rehearsalOutcomeEnum("outcome").notNull(),
    performedByMemberId: uuid("performed_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    checklistResults: jsonb("checklist_results")
      .$type<{ item: string; done: boolean; note?: string }[]>()
      .notNull()
      .default([]),
    evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull().default({}),
    notes: text("notes").notNull().default(""),
    performedAt: timestamp("performed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("rehearsals_tenant_runbook_idx").on(t.tenantId, t.runbookId)],
);

export const handovers = pgTable(
  "handovers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    reference: text("reference").notNull(), // HND-0001
    recipientName: text("recipient_name").notNull(),
    recipientContact: text("recipient_contact").notNull().default(""),
    status: handoverStatusEnum("status").notNull().default("preparing"),
    readiness: jsonb("readiness").$type<Record<string, unknown>>().notNull().default({}),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedByMemberId: uuid("completed_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    createdByMemberId: uuid("created_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("handovers_tenant_reference_uq").on(t.tenantId, t.reference)],
);

/* ─────────────────────────── audit (cross-cutting) ─────────────────────────── */

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seq: bigserial("seq", { mode: "number" }).notNull(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(), // e.g. sentence.approved
    actorType: actorTypeEnum("actor_type").notNull(),
    actorId: text("actor_id").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id").notNull(),
    action: text("action").notNull(),
    summary: text("summary").notNull().default(""),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    prevHash: text("prev_hash").notNull(), // GENESIS for the first tenant event
    entryHash: text("entry_hash").notNull(), // BR-AUD-001
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("audit_events_tenant_seq_idx").on(t.tenantId, t.seq),
    index("audit_events_tenant_type_idx").on(t.tenantId, t.eventType),
  ],
);

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    endpoint: text("endpoint").notNull(),
    requestHash: text("request_hash").notNull(),
    responseSnapshot: jsonb("response_snapshot")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    statusCode: integer("status_code").notNull().default(200),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("idempotency_keys_tenant_key_uq").on(t.tenantId, t.key)],
);

/* ─────────────────────────── reserved actions ─────────────────────────── */

export const reservedActionRequests = pgTable(
  "reserved_action_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    action: reservedActionEnum("action").notNull(), // send | delete | pay
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    requiredConfirmation: text("required_confirmation").notNull(),
    typedConfirmation: text("typed_confirmation"),
    status: reservedActionStatusEnum("status").notNull().default("pending"),
    requestedBy: text("requested_by").notNull(), // actor id (may be an agent)
    requestedByType: actorTypeEnum("requested_by_type").notNull().default("human"),
    authorizedByMemberId: uuid("authorized_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    authorizedAt: timestamp("authorized_at", { withTimezone: true }),
    executedAt: timestamp("executed_at", { withTimezone: true }),
    denialReason: text("denial_reason"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("reserved_actions_tenant_status_idx").on(t.tenantId, t.status)],
);

/* ─────────────────────────── settings ─────────────────────────── */

export const settings = pgTable(
  "settings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: jsonb("value").$type<unknown>().notNull(),
    updatedByMemberId: uuid("updated_by_member_id").references(() => members.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("settings_tenant_key_uq").on(t.tenantId, t.key)],
);

/* ─────────────────────────── relations ─────────────────────────── */

export const tenantRelations = relations(tenants, ({ many }) => ({
  members: many(members),
  sentences: many(sentences),
}));

export const sentenceRelations = relations(sentences, ({ one, many }) => ({
  owner: one(members, {
    fields: [sentences.ownerMemberId],
    references: [members.id],
  }),
  versions: many(sentenceVersions),
  approvals: many(approvals),
}));

export const sentenceVersionRelations = relations(sentenceVersions, ({ one }) => ({
  sentence: one(sentences, {
    fields: [sentenceVersions.sentenceId],
    references: [sentences.id],
  }),
}));

export const gateRelations = relations(gates, ({ many }) => ({
  runs: many(gateRuns),
}));

export const gateRunRelations = relations(gateRuns, ({ one, many }) => ({
  gate: one(gates, { fields: [gateRuns.gateId], references: [gates.id] }),
  checks: many(gateChecks),
}));

export const ticketRelations = relations(tickets, ({ many }) => ({
  attempts: many(ticketAttempts),
}));

export const documentRelations = relations(documents, ({ many }) => ({
  versions: many(documentVersions),
}));

export const runbookRelations = relations(runbooks, ({ many }) => ({
  rehearsals: many(rehearsals),
}));
