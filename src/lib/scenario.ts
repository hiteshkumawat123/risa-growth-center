/**
 * Cash-before-fest model (deck slide 1). Pure and deterministic; all values in ₹ lakh.
 *   S_pre  = c_A·V_A + c_B·fill·cap            pre-fest sponsor cash
 *   Signed = V_A + fill·cap
 *   Liquidity cap  X ≤ (S_pre + P) / (1 − vendor_credit)      (= 2(S_pre + P) at 50% credit)
 *   Solvency cap   X ≤ [Signed + P − b·(Signed − S_pre)] / (1 − D)
 *   Run size       = max(K, min(X, liquidity, solvency))
 */
export type Assumptions = Record<string, number>;
export type ScenarioName = "worst" | "base" | "best";

export type ScenarioInput = {
  X: number; K: number; vendor_credit: number; P_share: number; F_share: number;
  D: number; b: number; c_A: number; c_B: number; slot_cap: number; V_A: number; fill: number;
};

export type ScenarioOutput = ScenarioInput & {
  P: number; F: number; track_a_pre: number; track_b_signed: number; track_b_pre: number;
  S_pre: number; signed: number; liquidity_cap: number; solvency_cap: number; run_size: number;
  floor_coverage: number; floor_gap: number; binding: "plan" | "liquidity" | "solvency" | "floor_K";
};

const fin = (v: number, d = 0) => (Number.isFinite(v) ? v : d);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, fin(v, lo)));

export function inputFor(a: Assumptions, scenario: ScenarioName = "base", overrides: Partial<ScenarioInput> = {}): ScenarioInput {
  const pick = (base: string, worst: string, best: string) =>
    scenario === "worst" ? a[worst] : scenario === "best" ? a[best] : a[base];
  return {
    X: a.X ?? 70, K: a.K ?? 26, vendor_credit: a.vendor_credit ?? 0.5, P_share: a.P_share ?? 0.2,
    F_share: a.F_share ?? 0.3, D: a.D ?? 0.1, b: a.b ?? 0.1, c_A: a.c_A ?? 0.4, c_B: a.c_B ?? 0.9,
    slot_cap: a.slot_cap ?? 18.5,
    V_A: pick("V_A", "V_A_worst", "V_A_best") ?? 40,
    fill: pick("fill", "fill_worst", "fill_best") ?? 0.6,
    ...overrides,
  };
}

export function runScenario(raw: ScenarioInput): ScenarioOutput {
  // sanitize so every slider extreme stays finite and meaningful
  const i: ScenarioInput = {
    X: clamp(raw.X, 0, 1e4), K: clamp(raw.K, 0, 1e4), vendor_credit: clamp(raw.vendor_credit, 0, 0.95),
    P_share: clamp(raw.P_share, 0, 1), F_share: clamp(raw.F_share, 0, 1), D: clamp(raw.D, 0, 0.95),
    b: clamp(raw.b, 0, 1), c_A: clamp(raw.c_A, 0, 1), c_B: clamp(raw.c_B, 0, 1),
    slot_cap: clamp(raw.slot_cap, 0, 1e4), V_A: clamp(raw.V_A, 0, 1e4), fill: clamp(raw.fill, 0, 1),
  };
  const P = i.P_share * i.X;
  const F = i.F_share * i.X;
  const track_b_signed = i.fill * i.slot_cap;
  const track_a_pre = i.c_A * i.V_A;
  const track_b_pre = i.c_B * track_b_signed;
  const S_pre = track_a_pre + track_b_pre;
  const signed = i.V_A + track_b_signed;
  const liquidity_cap = (S_pre + P) / (1 - i.vendor_credit);
  const solvency_cap = (signed + P - i.b * Math.max(signed - S_pre, 0)) / (1 - i.D);
  const capped = Math.min(i.X, liquidity_cap, solvency_cap);
  const run_size = Math.max(i.K, capped);
  const binding = run_size === i.K && capped < i.K ? "floor_K"
    : capped === i.X ? "plan" : capped === liquidity_cap ? "liquidity" : "solvency";
  return {
    ...i, P, F, track_a_pre, track_b_signed, track_b_pre, S_pre, signed, liquidity_cap, solvency_cap, run_size,
    floor_coverage: F > 0 ? S_pre / F : 0, floor_gap: S_pre - F, binding,
  };
}

/** Step-down rule (slide 3): budget tier from cleared cash at T-30. */
export function stepDownTier(clearedLakh: number | null, a: Assumptions): { tier: number | null; label: string } {
  if (clearedLakh == null || !Number.isFinite(clearedLakh)) return { tier: null, label: "No cleared cash logged: rule cannot be evaluated" };
  const X = a.X ?? 70, t12 = a.T30_checkpoint ?? 12, t9 = a.tier_60_at ?? 9, t6 = a.tier_45_at ?? 6;
  if (clearedLakh >= t12) return { tier: X, label: `≥ ₹${t12}L cleared: full plan ₹${X}L` };
  if (clearedLakh >= t9) return { tier: 60, label: `₹${t9}-${t12}L cleared: step down to ₹60L` };
  if (clearedLakh >= t6) return { tier: 45, label: `₹${t6}-${t9}L cleared: step down to ₹45L` };
  return { tier: a.tier_core ?? 30.2, label: `< ₹${t6}L cleared: core fest ₹${a.tier_core ?? 30.2}L` };
}

export type TornadoBar = { key: string; low: number; high: number; lowValue: number; highValue: number };

/** Sensitivity of an output to each input moved to its min and max (others at base). */
export function tornado(
  base: ScenarioInput,
  ranges: Record<string, { min: number; max: number }>,
  output: keyof ScenarioOutput = "S_pre",
): TornadoBar[] {
  const ref = runScenario(base)[output] as number;
  const bars: TornadoBar[] = [];
  for (const [key, r] of Object.entries(ranges)) {
    if (!(key in base)) continue;
    const lo = runScenario({ ...base, [key]: r.min })[output] as number;
    const hi = runScenario({ ...base, [key]: r.max })[output] as number;
    bars.push({ key, low: lo - ref, high: hi - ref, lowValue: r.min, highValue: r.max });
  }
  return bars.sort((x, y) => Math.abs(y.high - y.low) - Math.abs(x.high - x.low));
}
