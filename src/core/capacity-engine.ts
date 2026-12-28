/**
 * Capacity & spend policy (BR-CAP-001..003) — "Release the Boy".
 *
 * Human attention is a finite budget measured in review units; AI spend is a
 * money budget measured in fixed-precision micros. Both have hard ceilings
 * and warning thresholds, and governance work MUST stop when a ceiling is
 * exhausted instead of silently borrowing from tomorrow.
 */

export interface CapacityStatusResult {
  status: "ok" | "warn" | "exceeded";
  usedRatio: number;
  message: string;
}

/** Status of review-unit consumption against a daily budget (BR-CAP-001). */
export function capacityStatus(
  budgetUnits: number,
  spentUnits: number,
  warnThreshold: number,
): CapacityStatusResult {
  const usedRatio =
    budgetUnits > 0
      ? Math.round((spentUnits / budgetUnits) * 1000) / 1000
      : spentUnits > 0
        ? 1
        : 0;
  if (spentUnits > budgetUnits) {
    return {
      status: "exceeded",
      usedRatio,
      message: `Review units ${spentUnits} exceed the daily budget of ${budgetUnits}. Governance work must pause.`,
    };
  }
  if (spentUnits >= warnThreshold) {
    return {
      status: "warn",
      usedRatio,
      message: `Review units ${spentUnits}/${budgetUnits} — warning threshold ${warnThreshold} reached.`,
    };
  }
  return {
    status: "ok",
    usedRatio,
    message: `Review units ${spentUnits}/${budgetUnits} available.`,
  };
}

/** Whether a governance action costing `units` may proceed (BR-CAP-002). */
export function canAffordUnits(
  budgetUnits: number,
  spentUnits: number,
  requestedUnits: number,
): { allowed: boolean; reason: string } {
  if (requestedUnits < 0) {
    return { allowed: false, reason: "Unit cost cannot be negative." };
  }
  if (spentUnits + requestedUnits > budgetUnits) {
    return {
      allowed: false,
      reason: `Action costs ${requestedUnits} units but only ${Math.max(0, budgetUnits - spentUnits)} remain today.`,
    };
  }
  return { allowed: true, reason: "Within daily budget." };
}

/** Fixed-precision money helpers — integer micros only, never floats (BR-CAP-004). */
export const MICROS_PER_UNIT = 1_000_000;

export function toMicros(amount: number): number {
  if (!Number.isFinite(amount)) {
    throw new Error("Cost amount must be a finite number.");
  }
  const micros = Math.round(amount * MICROS_PER_UNIT);
  return micros;
}

export function fromMicros(micros: number): number {
  return Math.round(micros) / MICROS_PER_UNIT;
}

export function formatMicros(micros: number, currency = "USD"): string {
  const sign = micros < 0 ? "-" : "";
  const abs = Math.abs(micros);
  const units = Math.floor(abs / MICROS_PER_UNIT);
  const frac = String(abs % MICROS_PER_UNIT).padStart(6, "0").slice(0, 2);
  return `${sign}${currency} ${units}.${frac}`;
}

export interface SpendStatusResult {
  status: "ok" | "warn" | "exceeded";
  usedRatio: number;
  message: string;
}

/** Spend ceiling status (BR-CAP-003). */
export function spendStatus(
  ceilingMicros: number,
  spentMicros: number,
  warnRatio = 0.8,
): SpendStatusResult {
  const usedRatio =
    ceilingMicros > 0 ? Math.round((spentMicros / ceilingMicros) * 1000) / 1000 : 0;
  if (spentMicros > ceilingMicros) {
    return {
      status: "exceeded",
      usedRatio,
      message: `Spend ${formatMicros(spentMicros)} exceeds the ceiling of ${formatMicros(ceilingMicros)}.`,
    };
  }
  if (spentMicros >= Math.floor(ceilingMicros * warnRatio)) {
    return {
      status: "warn",
      usedRatio,
      message: `Spend ${formatMicros(spentMicros)} entered the warning band (${Math.round(warnRatio * 100)}% of ceiling).`,
    };
  }
  return {
    status: "ok",
    usedRatio,
    message: `Spend ${formatMicros(spentMicros)} within budget.`,
  };
}

/** Simple linear burn forecast: given spend over elapsed days, project period end. */
export function forecastSpend(
  spentMicrosToDate: number,
  elapsedDays: number,
  totalDays: number,
): { projectedMicros: number; dailyBurnMicros: number } {
  if (elapsedDays <= 0) return { projectedMicros: 0, dailyBurnMicros: 0 };
  const dailyBurnMicros = Math.round(spentMicrosToDate / elapsedDays);
  return {
    projectedMicros: dailyBurnMicros * Math.max(totalDays, elapsedDays),
    dailyBurnMicros,
  };
}
