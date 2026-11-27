import { describe, expect, it } from "vitest";
import { inputFor, runScenario, stepDownTier, tornado } from "@/lib/scenario";

const A = { X: 70, K: 26, vendor_credit: 0.5, P_share: 0.2, F_share: 0.3, D: 0.1, b: 0.1, c_A: 0.4, c_B: 0.9, slot_cap: 18.5,
  V_A: 40, V_A_worst: 8.2, V_A_best: 62, fill: 0.6, fill_worst: 0.3, fill_best: 0.9, T30_checkpoint: 12, tier_60_at: 9, tier_45_at: 6, tier_core: 30.2 };
const r1 = (v: number) => Math.round(v * 10) / 10;

describe("cash model matches the deck (slide 1)", () => {
  it("base: S_pre 26.0, signed 51.1, liquidity 80.0, solvency 69.5, run 69.5", () => {
    const o = runScenario(inputFor(A, "base"));
    expect([r1(o.S_pre), r1(o.signed), r1(o.liquidity_cap), r1(o.solvency_cap), r1(o.run_size)]).toEqual([26.0, 51.1, 80.0, 69.5, 69.5]);
    expect(r1(o.F)).toBe(21.0);
    expect(o.binding).toBe("solvency");
  });
  it("worst: S_pre 8.3, signed 13.8, liquidity 44.6, run 30.2", () => {
    const o = runScenario(inputFor(A, "worst"));
    expect([r1(o.S_pre), r1(o.signed), r1(o.liquidity_cap), r1(o.run_size)]).toEqual([8.3, 13.8, 44.6, 30.2]);
  });
  it("best: S_pre 39.8, signed 78.7, liquidity 107.6, solvency 98.6, run 70.0", () => {
    const o = runScenario(inputFor(A, "best"));
    expect([r1(o.S_pre), r1(o.signed), r1(o.liquidity_cap), r1(o.solvency_cap), r1(o.run_size)]).toEqual([39.8, 78.7, 107.6, 98.6, 70.0]);
  });
  it("every slider at min / max gives finite, non-NaN outputs and run size >= K", () => {
    const extremes = { X: [0, 1e4], K: [0, 1e4], vendor_credit: [0, 1], P_share: [0, 1], F_share: [0, 1], D: [0, 1], b: [0, 1],
      c_A: [0, 1], c_B: [0, 1], slot_cap: [0, 1e4], V_A: [0, 1e4], fill: [0, 1] } as Record<string, number[]>;
    for (const [k, vals] of Object.entries(extremes)) for (const v of [...vals, NaN, -5, Infinity]) {
      const o = runScenario({ ...inputFor(A, "base"), [k]: v });
      for (const [name, val] of Object.entries(o)) if (typeof val === "number") expect(Number.isFinite(val), `${k}=${v} -> ${name}`).toBe(true);
      expect(o.run_size).toBeGreaterThanOrEqual(o.K);
    }
  });
  it("T-30 step-down tiers", () => {
    expect(stepDownTier(12, A).tier).toBe(70);
    expect(stepDownTier(10, A).tier).toBe(60);
    expect(stepDownTier(7, A).tier).toBe(45);
    expect(stepDownTier(2, A).tier).toBe(30.2);
    expect(stepDownTier(null, A).tier).toBeNull();
  });
  it("tornado ranks c_A / V_A above D for S_pre", () => {
    const bars = tornado(inputFor(A, "base"), { D: { min: 0, max: 0.3 }, c_A: { min: 0.1, max: 1 }, V_A: { min: 0, max: 100 } });
    expect(bars[bars.length - 1].key).toBe("D");
  });
});
