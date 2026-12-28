/**
 * Deterministic gate engine (BR-GAT-001) — "Conduct the Vibe".
 *
 * A gate run evaluates typed evidence against the gate's six standard checks.
 * The engine is a pure function: same evidence + same thresholds ⇒ same
 * verdict. No I/O, no clock, no randomness — which is what makes release
 * decisions reproducible and auditable.
 *
 * Verdict aggregation:
 *   - any check FAIL          ⇒ verdict fail
 *   - no fail, any WARN       ⇒ verdict warn
 *   - all pass (or skipped)   ⇒ verdict pass
 *
 * Overrides (BR-GAT-002): a warn verdict may be overridden by an authorized
 * human with a rationale. A fail verdict may never be overridden — the run
 * stays failed and the release is blocked. This rule lives in the service
 * layer; the engine only marks which checks failed.
 */
import type { GateCheckDefinition } from "@/db/schema";

export type GateCheckType = GateCheckDefinition["type"];

export type GateCheckStatus = "pass" | "warn" | "fail" | "skipped";

export type GateVerdict = "pass" | "warn" | "fail";

export interface GateEvidence {
  /** Automated test run: counts. */
  tests?: { total: number; passed: number; failed: number; skipped?: number };
  /** Production build attempt. */
  build?: { succeeded: boolean; startedAt?: string; durationMs?: number };
  /** Audit-chain verification outcome. */
  audit?: { verified: boolean; events: number; brokenAtSeq?: number | null };
  /** Spend in the evaluation period, in micros, against the ceiling. */
  spend?: { costMicros: number; ceilingMicros: number; warnRatio?: number };
  /** Review units spent today against budget. */
  reviewCapacity?: {
    budgetUnits: number;
    spentUnits: number;
    warnThreshold: number;
  };
  /** Approved-knowledge staleness. */
  knowledge?: {
    approvedDocuments: number;
    staleDocuments: number;
    expiredDocuments: number;
    maxStaleAllowed: number;
  };
}

export interface EvaluatedCheck {
  checkType: GateCheckType;
  status: GateCheckStatus;
  message: string;
  observed: Record<string, unknown>;
}

export interface GateEvaluation {
  verdict: GateVerdict;
  checks: EvaluatedCheck[];
  summary: string;
  overridable: boolean;
}

function ratio(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 1000;
}

function evaluateCheck(def: GateCheckDefinition, ev: GateEvidence): EvaluatedCheck {
  switch (def.type) {
    case "tests_pass": {
      if (!ev.tests) {
        return {
          checkType: def.type,
          status: "skipped",
          message: "No test evidence provided.",
          observed: {},
        };
      }
      const { total, passed, failed } = ev.tests;
      const allPassed = total > 0 && failed === 0 && passed === total;
      const warnRatio = (def.warnThreshold as number | undefined) ?? 1;
      const passRatio = ratio(passed, total);
      const status: GateCheckStatus = allPassed
        ? "pass"
        : failed > 0
          ? "fail"
          : passRatio >= warnRatio
            ? "warn"
            : "fail";
      return {
        checkType: def.type,
        status,
        message:
          status === "pass"
            ? `All ${total} tests passed.`
            : `${passed}/${total} tests passed, ${failed} failed.`,
        observed: { total, passed, failed, passRatio },
      };
    }

    case "build_succeeds": {
      if (!ev.build) {
        return {
          checkType: def.type,
          status: "skipped",
          message: "No build evidence provided.",
          observed: {},
        };
      }
      const ok = ev.build.succeeded === true;
      return {
        checkType: def.type,
        status: ok ? "pass" : "fail",
        message: ok ? "Production build succeeded." : "Production build failed.",
        observed: { succeeded: ev.build.succeeded, durationMs: ev.build.durationMs ?? null },
      };
    }

    case "audit_chain_intact": {
      if (!ev.audit) {
        return {
          checkType: def.type,
          status: "skipped",
          message: "No audit verification evidence provided.",
          observed: {},
        };
      }
      const ok = ev.audit.verified === true;
      return {
        checkType: def.type,
        status: ok ? "pass" : "fail",
        message: ok
          ? `Audit chain intact across ${ev.audit.events} events.`
          : `Audit chain broken at seq ${ev.audit.brokenAtSeq ?? "?"}.`,
        observed: { verified: ev.audit.verified, events: ev.audit.events },
      };
    }

    case "budget_within_ceiling": {
      if (!ev.spend) {
        return {
          checkType: def.type,
          status: "skipped",
          message: "No spend evidence provided.",
          observed: {},
        };
      }
      const { costMicros, ceilingMicros } = ev.spend;
      const warnRatio = (def.warnThreshold as number | undefined) ?? 0.8;
      if (costMicros > ceilingMicros) {
        return {
          checkType: def.type,
          status: "fail",
          message: `Spend ${(costMicros / 1e6).toFixed(2)} exceeds ceiling ${(ceilingMicros / 1e6).toFixed(2)}.`,
          observed: { costMicros, ceilingMicros, usedRatio: ratio(costMicros, ceilingMicros) },
        };
      }
      const warnAt = Math.floor(ceilingMicros * warnRatio);
      const status: GateCheckStatus = costMicros >= warnAt ? "warn" : "pass";
      return {
        checkType: def.type,
        status,
        message:
          status === "warn"
            ? "Spend is inside the warning band of the ceiling."
            : "Spend is within budget.",
        observed: { costMicros, ceilingMicros, usedRatio: ratio(costMicros, ceilingMicros) },
      };
    }

    case "review_capacity_available": {
      if (!ev.reviewCapacity) {
        return {
          checkType: def.type,
          status: "skipped",
          message: "No review-capacity evidence provided.",
          observed: {},
        };
      }
      const { budgetUnits, spentUnits, warnThreshold } = ev.reviewCapacity;
      if (spentUnits > budgetUnits) {
        return {
          checkType: def.type,
          status: "fail",
          message: `Review units ${spentUnits} exceed daily budget ${budgetUnits}.`,
          observed: { budgetUnits, spentUnits, usedRatio: ratio(spentUnits, budgetUnits) },
        };
      }
      const status: GateCheckStatus = spentUnits >= warnThreshold ? "warn" : "pass";
      return {
        checkType: def.type,
        status,
        message:
          status === "warn"
            ? "Human review capacity is entering the warning band."
            : "Human review capacity available.",
        observed: { budgetUnits, spentUnits, warnThreshold, usedRatio: ratio(spentUnits, budgetUnits) },
      };
    }

    case "knowledge_current": {
      if (!ev.knowledge) {
        return {
          checkType: def.type,
          status: "skipped",
          message: "No knowledge evidence provided.",
          observed: {},
        };
      }
      const { staleDocuments, expiredDocuments, maxStaleAllowed } = ev.knowledge;
      const stale = staleDocuments + expiredDocuments;
      if (stale > maxStaleAllowed) {
        return {
          checkType: def.type,
          status: "fail",
          message: `${stale} approved documents are stale/expired (allowed ${maxStaleAllowed}).`,
          observed: { staleDocuments, expiredDocuments, maxStaleAllowed },
        };
      }
      const status: GateCheckStatus = stale === 0 ? "pass" : "warn";
      return {
        checkType: def.type,
        status,
        message:
          status === "pass"
            ? "Approved knowledge is current."
            : `${stale} approved documents are stale; review recommended.`,
        observed: { staleDocuments, expiredDocuments, maxStaleAllowed },
      };
    }

    default: {
      // Unknown check types fail closed: a gate the engine cannot evaluate
      // must never silently pass.
      return {
        checkType: def.type as GateCheckType,
        status: "fail",
        message: "Unknown check type — engine cannot evaluate it.",
        observed: {},
      };
    }
  }
}

/** Evaluate all checks and aggregate the verdict. Pure, deterministic. */
export function evaluateGate(
  checks: GateCheckDefinition[],
  evidence: GateEvidence,
): GateEvaluation {
  const evaluated = checks.map((def) => evaluateCheck(def, evidence));

  const hasFail = evaluated.some((c) => c.status === "fail");
  const hasWarn = evaluated.some((c) => c.status === "warn");
  const verdict: GateVerdict = hasFail ? "fail" : hasWarn ? "warn" : "pass";

  const summary =
    verdict === "pass"
      ? `All ${evaluated.length} checks passed.`
      : verdict === "warn"
        ? `${evaluated.filter((c) => c.status === "warn").length} warning(s), no failures.`
        : `${evaluated.filter((c) => c.status === "fail").length} failure(s). Release blocked.`;

  return {
    verdict,
    checks: evaluated,
    summary,
    // Only warn verdicts are overridable (BR-GAT-002).
    overridable: verdict === "warn",
  };
}

/** The six standard check types, in canonical order. */
export const STANDARD_CHECK_TYPES: GateCheckType[] = [
  "tests_pass",
  "build_succeeds",
  "audit_chain_intact",
  "budget_within_ceiling",
  "review_capacity_available",
  "knowledge_current",
];
