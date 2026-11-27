/** Decision-rules engine: live metric vs scale / hold / stop thresholds -> SCALE | HOLD | CHANGE | STOP. */
export type Rule = {
  rule_id: string; scope_type: "campaign" | "strategy" | "budget"; scope_id: string; metric: string;
  metric_label: string; unit: string; min_n: number; scale_at: number | null; hold_at: number | null;
  stop_below: number | null; check_by: string; action_scale: string; action_hold: string;
  action_change: string; action_stop: string; data_origin: string;
};

export type Verdict = "SCALE" | "HOLD" | "CHANGE" | "STOP" | "INSUFFICIENT" | "NO DATA";

export type RuleResult = {
  rule_id: string; scope_type: string; scope_id: string; scope_name: string; metric: string; metric_label: string;
  value: number | null; n: number | null; verdict: Verdict; action: string; reason: string;
  thresholds: { scale_at: number | null; hold_at: number | null; stop_below: number | null; min_n: number };
  small_sample: boolean; threshold_origin: string;
};

const num = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export function fmtVal(v: number | null, unit: string): string {
  if (v == null) return "n/a";
  if (unit === "ratio") return `${(v * 100).toFixed(1)}%`;
  if (unit === "₹L") return `₹${v.toFixed(1)}L`;
  return String(Math.round(v * 100) / 100);
}

export function evaluate(rule: Rule, value: number | null, n: number | null, scopeName = rule.scope_id): RuleResult {
  const t = { scale_at: num(rule.scale_at), hold_at: num(rule.hold_at), stop_below: num(rule.stop_below), min_n: Number(rule.min_n ?? 0) };
  const base = {
    rule_id: rule.rule_id, scope_type: rule.scope_type, scope_id: rule.scope_id, scope_name: scopeName,
    metric: rule.metric, metric_label: rule.metric_label, value, n, thresholds: t,
    small_sample: n != null && n < 20, threshold_origin: rule.data_origin,
  };
  if (value == null) {
    return { ...base, verdict: "NO DATA", action: "Log the KPI to evaluate this rule",
      reason: `${rule.metric_label}: no value recorded yet (checkpoint: ${rule.check_by}).` };
  }
  if (n != null && n < t.min_n) {
    return { ...base, verdict: "INSUFFICIENT", action: "Collect more evidence before deciding",
      reason: `${rule.metric_label} = ${fmtVal(value, rule.unit)} but n = ${n} < minimum ${t.min_n}.` };
  }
  const v = value;
  const u = rule.unit;
  if (t.scale_at != null && v >= t.scale_at)
    return { ...base, verdict: "SCALE", action: rule.action_scale, reason: `${rule.metric_label} ${fmtVal(v, u)} ≥ scale threshold ${fmtVal(t.scale_at, u)}${n != null ? ` (n = ${n})` : ""}.` };
  if (t.hold_at != null && v >= t.hold_at)
    return { ...base, verdict: "HOLD", action: rule.action_hold, reason: `${rule.metric_label} ${fmtVal(v, u)} is within plan (≥ ${fmtVal(t.hold_at, u)}, < ${fmtVal(t.scale_at, u)})${n != null ? ` (n = ${n})` : ""}.` };
  if (t.stop_below != null && v < t.stop_below)
    return { ...base, verdict: "STOP", action: rule.action_stop, reason: `${rule.metric_label} ${fmtVal(v, u)} < stop threshold ${fmtVal(t.stop_below, u)}${n != null ? ` (n = ${n})` : ""}.` };
  return { ...base, verdict: "CHANGE", action: rule.action_change, reason: `${rule.metric_label} ${fmtVal(v, u)} is below plan (${fmtVal(t.hold_at, u)}) but above stop (${fmtVal(t.stop_below, u)})${n != null ? ` (n = ${n})` : ""}.` };
}
