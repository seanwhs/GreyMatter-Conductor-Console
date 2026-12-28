/**
 * Evidence export service — portable, verifiable evidence bundles.
 *
 * JSON bundles: manifest + audit chain + domain records, all tenant-scoped.
 * ZIP bundles: JSON bundle + markdown operational pack + manifest with counts
 * and chain digest so a recipient can validate what they received.
 */
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  answers,
  auditEvents,
  costEntries,
  deadLetters,
  documentVersions,
  documents,
  gates,
  gateRuns,
  handovers,
  reviewLedger,
  runbooks,
  sentenceVersions,
  sentences,
  tickets,
} from "@/db/schema";
import { canonicalJson, sha256Hex } from "@/core/canonical";
import { verifyAuditChain, type StoredAuditChainEvent } from "@/core/audit-chain";
import type { Actor } from "@/lib/auth";

export interface ExportManifest {
  format: string;
  generatedAt: string;
  tenantId: string;
  tenantName: string;
  chainDigest: string;
  chainValid: boolean;
  chainEvents: number;
  counts: Record<string, number>;
  generator: string;
}

export interface JsonBundle {
  manifest: ExportManifest;
  sentences: unknown[];
  sentence_versions: unknown[];
  gates: unknown[];
  gate_runs: unknown[];
  tickets: unknown[];
  dead_letters: unknown[];
  documents: unknown[];
  document_versions: unknown[];
  answers: unknown[];
  review_ledger: unknown[];
  cost_entries: unknown[];
  runbooks: unknown[];
  handovers: unknown[];
  audit_events: StoredAuditChainEvent[];
}

export async function buildJsonBundle(tenantId: string, tenantName: string): Promise<JsonBundle> {
  const db = getDb();
  const sentenceRows = await db.select().from(sentences).where(eq(sentences.tenantId, tenantId));
  const versionRows = await db
    .select()
    .from(sentenceVersions)
    .where(eq(sentenceVersions.tenantId, tenantId));
  const gateRows = await db.select().from(gates).where(eq(gates.tenantId, tenantId));
  const runRows = await db.select().from(gateRuns).where(eq(gateRuns.tenantId, tenantId));
  const ticketRows = await db.select().from(tickets).where(eq(tickets.tenantId, tenantId));
  const deadRows = await db.select().from(deadLetters).where(eq(deadLetters.tenantId, tenantId));
  const docRows = await db.select().from(documents).where(eq(documents.tenantId, tenantId));
  const docVersionRows = await db
    .select()
    .from(documentVersions)
    .where(eq(documentVersions.tenantId, tenantId));
  const answerRows = await db.select().from(answers).where(eq(answers.tenantId, tenantId));
  const ledgerRows = await db.select().from(reviewLedger).where(eq(reviewLedger.tenantId, tenantId));
  const costRows = await db.select().from(costEntries).where(eq(costEntries.tenantId, tenantId));
  const runbookRows = await db.select().from(runbooks).where(eq(runbooks.tenantId, tenantId));
  const handoverRows = await db.select().from(handovers).where(eq(handovers.tenantId, tenantId));
  const auditRows = await db
    .select()
    .from(auditEvents)
    .where(eq(auditEvents.tenantId, tenantId));

  const chain: StoredAuditChainEvent[] = auditRows.map((r) => ({
    seq: r.seq,
    tenantId: r.tenantId,
    eventType: r.eventType,
    actorType: r.actorType,
    actorId: r.actorId,
    resourceType: r.resourceType,
    resourceId: r.resourceId,
    action: r.action,
    payload: r.payload,
    prevHash: r.prevHash,
    entryHash: r.entryHash,
    createdAt: r.createdAt.toISOString(),
  }));
  const verification = await verifyAuditChain(chain);
  const chainDigest = await sha256Hex(canonicalJson(chain.map((c) => c.entryHash)));

  const counts = {
    sentences: sentenceRows.length,
    sentence_versions: versionRows.length,
    gates: gateRows.length,
    gate_runs: runRows.length,
    tickets: ticketRows.length,
    dead_letters: deadRows.length,
    documents: docRows.length,
    document_versions: docVersionRows.length,
    answers: answerRows.length,
    review_ledger: ledgerRows.length,
    cost_entries: costRows.length,
    runbooks: runbookRows.length,
    handovers: handoverRows.length,
    audit_events: chain.length,
  };

  return {
    manifest: {
      format: "greymatter-evidence-bundle/1.0",
      generatedAt: new Date().toISOString(),
      tenantId,
      tenantName,
      chainDigest,
      chainValid: verification.valid,
      chainEvents: verification.events,
      counts,
      generator: "Greymatter Conductor Console v1.0",
    },
    sentences: sentenceRows,
    sentence_versions: versionRows,
    gates: gateRows,
    gate_runs: runRows,
    tickets: ticketRows,
    dead_letters: deadRows,
    documents: docRows,
    document_versions: docVersionRows,
    answers: answerRows,
    review_ledger: ledgerRows,
    cost_entries: costRows,
    runbooks: runbookRows,
    handovers: handoverRows,
    audit_events: chain,
  };
}

/** Markdown operational pack: runbooks + handover records as readable docs. */
export async function buildOperationalMarkdown(tenantId: string): Promise<string> {
  const db = getDb();
  const runbookRows = await db
    .select()
    .from(runbooks)
    .where(and(eq(runbooks.tenantId, tenantId)))
    .orderBy(runbooks.reference);
  const handoverRows = await db
    .select()
    .from(handovers)
    .where(eq(handovers.tenantId, tenantId));

  const parts: string[] = [
    "# Greymatter Operational Pack",
    "",
    `Generated ${new Date().toISOString()}`,
    "",
    "## Runbooks",
    "",
  ];
  for (const rb of runbookRows) {
    parts.push(`### ${rb.reference} — ${rb.title} (${rb.status})`, "");
    parts.push(rb.contentMd, "");
  }
  parts.push("## Handover records", "");
  for (const h of handoverRows) {
    parts.push(
      `- ${h.reference}: recipient ${h.recipientName}, status ${h.status}, created ${h.createdAt.toISOString()}`,
    );
  }
  return parts.join("\n");
}

export async function buildZipBundle(actor: Actor): Promise<Uint8Array> {
  const JSZip = (await import("jszip")).default;
  const bundle = await buildJsonBundle(actor.tenantId, actor.tenantName);
  const operational = await buildOperationalMarkdown(actor.tenantId);

  const zip = new JSZip();
  zip.file("manifest.json", canonicalJson(bundle.manifest));
  zip.file("evidence-bundle.json", JSON.stringify(bundle, null, 2));
  zip.file("operational-pack.md", operational);
  zip.file(
    "README.txt",
    [
      "Greymatter evidence bundle.",
      "",
      `Tenant: ${bundle.manifest.tenantName}`,
      `Generated: ${bundle.manifest.generatedAt}`,
      `Audit chain: ${bundle.manifest.chainEvents} events, valid=${bundle.manifest.chainValid}`,
      `Chain digest (SHA-256 of entry-hash sequence): ${bundle.manifest.chainDigest}`,
      "",
      "Verify integrity by recomputing each audit event hash per BR-AUD-001",
      "and confirming the entry-hash sequence matches chainDigest.",
    ].join("\n"),
  );
  const buffer = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  await appendExportAudit(actor, bundle.manifest.counts, bundle.manifest.chainDigest);
  return buffer;
}

async function appendExportAudit(actor: Actor, counts: Record<string, number>, digest: string) {
  const { appendAuditEvent } = await import("./audit");
  await appendAuditEvent({
    tenantId: actor.tenantId,
    eventType: "export.bundle_created",
    actorType: "human",
    actorId: actor.memberId,
    resourceType: "export",
    resourceId: digest.slice(0, 16),
    action: "export",
    summary: "Evidence bundle exported.",
    payload: { counts, chainDigest: digest },
  });
}

/** JSON bundle + export audit, for the /api/exports/audit endpoint. */
export async function exportJsonBundle(actor: Actor): Promise<JsonBundle> {
  const bundle = await buildJsonBundle(actor.tenantId, actor.tenantName);
  await appendExportAudit(actor, bundle.manifest.counts, bundle.manifest.chainDigest);
  return bundle;
}

/** Recompute bundle integrity from a previously exported bundle (validation). */
export async function validateBundleIntegrity(
  bundle: JsonBundle,
): Promise<{ valid: boolean; reason: string | null }> {
  const verification = await verifyAuditChain(bundle.audit_events);
  return {
    valid: verification.valid,
    reason: verification.valid
      ? `Bundle chain intact (${verification.events} events).`
      : verification.reason,
  };
}
