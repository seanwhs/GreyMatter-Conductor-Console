import { describe, expect, it } from "vitest";
import {
  capacityStatus,
  canAffordUnits,
  toMicros,
  fromMicros,
  formatMicros,
  spendStatus,
  forecastSpend,
} from "@/core/capacity-engine";

describe("capacity & spend engine (BR-CAP-001..004)", () => {
  it("capacityStatus: ok, warn, exceeded", () => {
    expect(capacityStatus(100, 50, 80).status).toBe("ok");
    expect(capacityStatus(100, 80, 80).status).toBe("warn");
    expect(capacityStatus(100, 101, 80).status).toBe("exceeded");
    expect(capacityStatus(100, 101, 80).message).toContain("pause");
  });
  it("canAffordUnits blocks actions that would exceed the budget (BR-CAP-002)", () => {
    expect(canAffordUnits(100, 95, 5).allowed).toBe(true);
    expect(canAffordUnits(100, 96, 5).allowed).toBe(false);
    expect(canAffordUnits(100, 96, 5).reason).toContain("only 4 remain");
    expect(canAffordUnits(100, 10, -1).allowed).toBe(false);
  });
  it("money is fixed-precision integer micros, never floats (BR-CAP-004)", () => {
    expect(toMicros(1.25)).toBe(1_250_000);
    expect(toMicros(0.1 + 0.2)).toBe(300_000); // float noise eliminated by rounding
    expect(fromMicros(1_250_000)).toBe(1.25);
    expect(Number.isInteger(toMicros(0.000001))).toBe(true);
    expect(() => toMicros(Number.NaN)).toThrow();
  });
  it("formatMicros renders human-readable money", () => {
    expect(formatMicros(1_250_000)).toBe("USD 1.25");
    expect(formatMicros(-1_000)).toBe("-USD 0.00");
    expect(formatMicros(51_000_000_000)).toBe("USD 51000.00");
  });
  it("spendStatus: ok, warn band, exceeded (BR-CAP-003)", () => {
    expect(spendStatus(50_000_000, 10_000_000).status).toBe("ok");
    expect(spendStatus(50_000_000, 45_000_000).status).toBe("warn");
    expect(spendStatus(50_000_000, 51_000_000).status).toBe("exceeded");
  });
  it("forecastSpend projects linear burn", () => {
    const f = forecastSpend(30_000_000, 3, 30);
    expect(f.dailyBurnMicros).toBe(10_000_000);
    expect(f.projectedMicros).toBe(300_000_000);
    expect(forecastSpend(0, 0, 30).projectedMicros).toBe(0);
  });
});
