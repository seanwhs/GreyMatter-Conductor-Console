import { describe, expect, it } from "vitest";
import {
  attemptOutcomeRule,
  backoffDelayMs,
  breakerClaimDecision,
  breakerOnFailure,
  breakerOnSuccess,
  shutterClaimDecision,
  DEFAULT_BREAKER_CONFIG,
  DEFAULT_RETRY_POLICY,
} from "@/core/queue-policy";

describe("queue policy (BR-QUE-001..004)", () => {
  it("backoff grows exponentially and caps at maxDelay", () => {
    expect(backoffDelayMs(0, DEFAULT_RETRY_POLICY)).toBe(60_000);
    expect(backoffDelayMs(1, DEFAULT_RETRY_POLICY)).toBe(120_000);
    expect(backoffDelayMs(5, DEFAULT_RETRY_POLICY)).toBe(30 * 60_000); // capped
  });
  it("BR-QUE-001: retries before max, dead-letters at max", () => {
    const failedAt = new Date("2026-01-01T00:00:00Z");
    const r1 = attemptOutcomeRule(1, 3, failedAt);
    expect(r1.willRetry).toBe(true);
    expect(r1.deadLetter).toBe(false);
    expect(r1.nextAttemptAt).toBe("2026-01-01T00:01:00.000Z");
    const r3 = attemptOutcomeRule(3, 3, failedAt);
    expect(r3.willRetry).toBe(true);
    const r4 = attemptOutcomeRule(4, 3, failedAt);
    expect(r4.willRetry).toBe(false);
    expect(r4.deadLetter).toBe(true);
    expect(r4.nextAttemptAt).toBeNull();
  });
  it("zero-retry tickets dead-letter on first failure", () => {
    const r = attemptOutcomeRule(1, 0, new Date());
    expect(r.deadLetter).toBe(true);
  });
  it("breaker trips open at threshold", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    let state: { state: "closed" | "open" | "half_open"; failureCount: number } = {
      state: "closed",
      failureCount: 0,
    };
    for (let i = 0; i < DEFAULT_BREAKER_CONFIG.threshold; i++) {
      state = breakerOnFailure(state, DEFAULT_BREAKER_CONFIG, now);
    }
    expect(state.state).toBe("open");
    expect(state.failureCount).toBe(DEFAULT_BREAKER_CONFIG.threshold);
  });
  it("probe failure reopens the breaker immediately", () => {
    const now = new Date();
    const transition = breakerOnFailure({ state: "half_open", failureCount: 0 }, DEFAULT_BREAKER_CONFIG, now);
    expect(transition.state).toBe("open");
    expect(transition.reason).toContain("reopened");
  });
  it("success closes the breaker and resets count", () => {
    const transition = breakerOnSuccess({ state: "open", failureCount: 3 });
    expect(transition.state).toBe("closed");
    expect(transition.failureCount).toBe(0);
  });
  it("open breaker blocks claims until cooldown, then allows one probe", () => {
    const openedAt = new Date("2026-01-01T00:00:00Z");
    const before = new Date("2026-01-01T00:02:00Z");
    const after = new Date("2026-01-01T00:06:00Z");
    const blocked = breakerClaimDecision({ state: "open", halfOpenUntil: null, openedAt }, DEFAULT_BREAKER_CONFIG, before);
    expect(blocked.allowed).toBe(false);
    const probe = breakerClaimDecision({ state: "open", halfOpenUntil: null, openedAt }, DEFAULT_BREAKER_CONFIG, after);
    expect(probe.allowed).toBe(true);
    expect(probe.probe).toBe(true);
  });
  it("half-open with probe in flight blocks concurrent claims", () => {
    const now = new Date("2026-01-01T00:06:00Z");
    const decision = breakerClaimDecision(
      { state: "half_open", halfOpenUntil: new Date("2026-01-01T00:07:00Z"), openedAt: null },
      DEFAULT_BREAKER_CONFIG,
      now,
    );
    expect(decision.allowed).toBe(false);
  });
  it("BR-QUE-004: engaged shutter blocks all claims for its type", () => {
    expect(shutterClaimDecision(null).allowed).toBe(true);
    expect(shutterClaimDecision({ active: false, reason: "" }).allowed).toBe(true);
    const blocked = shutterClaimDecision({ active: true, reason: "provider outage" });
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toContain("provider outage");
  });
});
