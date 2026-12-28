/**
 * Queue policy (BR-QUE-001..004) — "Remember the Queue".
 *
 * Pure rules used by the queue service:
 *  - Exponential backoff with jitter-free determinism (tests must be stable).
 *  - Max-retry / dead-letter rule.
 *  - Circuit-breaker state transitions (per ticket type).
 *  - Shutter checks (manual per-type kill switch).
 */

export interface RetryPolicy {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxRetries: 3,
  baseDelayMs: 60_000,
  maxDelayMs: 30 * 60_000,
};

/** Backoff before attempt N+1 after N failures. Deterministic, exponential, capped. */
export function backoffDelayMs(attemptFailures: number, policy: RetryPolicy): number {
  const n = Math.max(0, attemptFailures);
  const delay = policy.baseDelayMs * 2 ** n;
  return Math.min(delay, policy.maxDelayMs);
}

export interface AttemptRuleResult {
  willRetry: boolean;
  deadLetter: boolean;
  nextAttemptAt: string | null; // ISO
  reason: string;
}

/**
 * BR-QUE-001 — a ticket that has exhausted max_retries goes to the dead
 * letter instead of being retried again. Attempt numbers are 1-based; the
 * first retry waits the base delay (2^(n-1) scaling per attempt).
 */
export function attemptOutcomeRule(
  attemptNumber: number,
  maxRetries: number,
  failedAt: Date,
  policy: RetryPolicy = DEFAULT_RETRY_POLICY,
): AttemptRuleResult {
  const exhausted = attemptNumber >= 1 + maxRetries;
  if (exhausted) {
    return {
      willRetry: false,
      deadLetter: true,
      nextAttemptAt: null,
      reason: `Attempt ${attemptNumber} failed and max_retries (${maxRetries}) is exhausted — ticket moves to the dead letter.`,
    };
  }
  const delay = backoffDelayMs(attemptNumber - 1, policy);
  return {
    willRetry: true,
    deadLetter: false,
    nextAttemptAt: new Date(failedAt.getTime() + delay).toISOString(),
    reason: `Attempt ${attemptNumber} failed — retry scheduled in ${delay}ms.`,
  };
}

export type BreakerState = "closed" | "open" | "half_open";

export interface BreakerConfig {
  /** Consecutive failures that trip the breaker. */
  threshold: number;
  /** How long the breaker stays open before allowing a probe (half-open). */
  cooldownMs: number;
}

export const DEFAULT_BREAKER_CONFIG: BreakerConfig = {
  threshold: 5,
  cooldownMs: 5 * 60_000,
};

export interface BreakerTransition {
  state: BreakerState;
  failureCount: number;
  halfOpenUntil: string | null;
  reason: string;
}

/** Pure transition for the per-type circuit breaker on a recorded failure. */
export function breakerOnFailure(
  current: { state: BreakerState; failureCount: number },
  config: BreakerConfig,
  now: Date,
): BreakerTransition {
  const failureCount = current.failureCount + 1;
  if (current.state === "half_open") {
    // A failure during a probe reopens the breaker immediately.
    return {
      state: "open",
      failureCount,
      halfOpenUntil: null,
      reason: "Probe attempt failed — breaker reopened.",
    };
  }
  if (failureCount >= config.threshold) {
    return {
      state: "open",
      failureCount,
      halfOpenUntil: null,
      reason: `${failureCount} consecutive failures — breaker opened for ${config.cooldownMs}ms.`,
    };
  }
  return {
    state: current.state === "open" ? "open" : "closed",
    failureCount,
    halfOpenUntil: null,
    reason: `Failure ${failureCount}/${config.threshold} recorded.`,
  };
}

/** Pure transition for the breaker on a success. */
export function breakerOnSuccess(
  current: { state: BreakerState; failureCount: number },
): BreakerTransition {
  return {
    state: "closed",
    failureCount: 0,
    halfOpenUntil: null,
    reason: "Success recorded — breaker closed.",
  };
}

export interface BreakerClaimDecision {
  allowed: boolean;
  reason: string;
  probe: boolean;
}

/**
 * Whether a claim may proceed given the breaker state (BR-QUE-003).
 * Open breakers block all claims until cooldown elapses, then allow ONE
 * probe claim (half-open behaviour).
 */
export function breakerClaimDecision(
  breaker: {
    state: BreakerState;
    halfOpenUntil: Date | null;
    openedAt: Date | null;
  },
  config: BreakerConfig,
  now: Date,
): BreakerClaimDecision {
  if (breaker.state === "closed") {
    return { allowed: true, reason: "Breaker closed.", probe: false };
  }
  if (breaker.state === "half_open") {
    if (breaker.halfOpenUntil && breaker.halfOpenUntil > now) {
      return {
        allowed: false,
        reason: "Half-open probe already in flight.",
        probe: true,
      };
    }
    return {
      allowed: true,
      reason: "Half-open probe allowed.",
      probe: true,
    };
  }
  // open
  const openedAt = breaker.openedAt ?? new Date(0);
  const elapsed = now.getTime() - openedAt.getTime();
  if (elapsed >= config.cooldownMs) {
    return {
      allowed: true,
      reason: "Cooldown elapsed — half-open probe allowed.",
      probe: true,
    };
  }
  return {
    allowed: false,
    reason: `Breaker open — cooldown ends in ${Math.max(0, config.cooldownMs - elapsed)}ms.`,
    probe: false,
  };
}

/** Shutter rule (BR-QUE-004): an engaged shutter blocks ALL claims for its type. */
export function shutterClaimDecision(
  shutter: { active: boolean; reason: string } | null,
): BreakerClaimDecision {
  if (shutter && shutter.active) {
    return {
      allowed: false,
      reason: `Type shutter engaged${shutter.reason ? `: ${shutter.reason}` : "."}`,
      probe: false,
    };
  }
  return { allowed: true, reason: "No shutter engaged.", probe: false };
}
