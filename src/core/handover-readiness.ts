/**
 * Handover readiness (BR-HND-001) — "Teach One Person".
 *
 * A founder handover is READY only when operational continuity can be
 * demonstrated, not assumed. Readiness is computed from verifiable facts:
 * published runbooks, recent rehearsals, reserved-action knowledge, and
 * documented settings. Each criterion lists what is missing so the founder
 * knows exactly what to fix.
 */

export interface HandoverEvidence {
  runbooks: {
    reference: string;
    title: string;
    status: "draft" | "published" | "retired";
    lastRehearsedAt: string | null;
  }[];
  rehearsalCountRecent: number; // rehearsals in the last 30 days
  sentenceCountApproved: number;
  deadLetterCountOpen: number;
  settingsDocumented: boolean;
  auditChainVerified: boolean;
}

export interface ReadinessCriterion {
  key: string;
  label: string;
  satisfied: boolean;
  detail: string;
}

export interface HandoverReadiness {
  ready: boolean;
  criteria: ReadinessCriterion[];
  satisfiedCount: number;
  totalCount: number;
}

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

/** Compute handover readiness from real system evidence. Pure. */
export function computeHandoverReadiness(
  evidence: HandoverEvidence,
  now: Date = new Date(),
): HandoverReadiness {
  const published = evidence.runbooks.filter((r) => r.status === "published");
  const recentlyRehearsed = published.filter(
    (r) =>
      r.lastRehearsedAt &&
      now.getTime() - new Date(r.lastRehearsedAt).getTime() <= THIRTY_DAYS_MS,
  );

  const criteria: ReadinessCriterion[] = [
    {
      key: "runbooks_published",
      label: "At least one published runbook",
      satisfied: published.length > 0,
      detail:
        published.length > 0
          ? `${published.length} published runbook(s): ${published.map((r) => r.reference).join(", ")}.`
          : "No published runbooks. Publish at least one operating procedure.",
    },
    {
      key: "runbooks_rehearsed",
      label: "A published runbook rehearsed within 30 days",
      satisfied: recentlyRehearsed.length > 0,
      detail:
        recentlyRehearsed.length > 0
          ? `${recentlyRehearsed.length} runbook(s) rehearsed recently.`
          : "No published runbook has a rehearsal recorded in the last 30 days.",
    },
    {
      key: "rehearsal_evidence",
      label: "Rehearsal evidence collected (≥1 rehearsal in last 30 days)",
      satisfied: evidence.rehearsalCountRecent > 0,
      detail:
        evidence.rehearsalCountRecent > 0
          ? `${evidence.rehearsalCountRecent} rehearsal(s) recorded recently.`
          : "Record a rehearsal with its checklist evidence.",
    },
    {
      key: "sentences_approved",
      label: "Standing instructions approved and current",
      satisfied: evidence.sentenceCountApproved > 0,
      detail: `${evidence.sentenceCountApproved} approved sentence(s) govern the company's agents.`,
    },
    {
      key: "no_open_dead_letters",
      label: "No unresolved dead-letter tickets",
      satisfied: evidence.deadLetterCountOpen === 0,
      detail:
        evidence.deadLetterCountOpen === 0
          ? "Dead letter is empty."
          : `${evidence.deadLetterCountOpen} dead-letter ticket(s) await recovery — a successor should not inherit unknown failures.`,
    },
    {
      key: "settings_documented",
      label: "Operating settings documented",
      satisfied: evidence.settingsDocumented,
      detail: evidence.settingsDocumented
        ? "Settings snapshot recorded for handover."
        : "Mark settings as documented once budgets, gates and shutters are explained in the handover pack.",
    },
    {
      key: "audit_chain_verified",
      label: "Audit chain verifies intact",
      satisfied: evidence.auditChainVerified,
      detail: evidence.auditChainVerified
        ? "Chain verified — the successor inherits an intact evidence trail."
        : "Audit chain verification failed or has not been run. Resolve before handover.",
    },
  ];

  const satisfiedCount = criteria.filter((c) => c.satisfied).length;
  return {
    ready: satisfiedCount === criteria.length,
    criteria,
    satisfiedCount,
    totalCount: criteria.length,
  };
}
