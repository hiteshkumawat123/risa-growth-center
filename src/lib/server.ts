import "server-only";
import { sql, type Row } from "./db";
import { METRIC_MAP, type MetricParams, type Origin } from "./metrics";
import { evaluate, type Rule, type RuleResult } from "./rules";
import { inputFor, runScenario, stepDownTier, type ScenarioInput, type ScenarioName } from "./scenario";

export type MetricResult = { name: string; label: string; origin: Origin; sql: string; rows: Row[]; as_of: string | null; error?: string };

export async function runMetric(name: string, params: MetricParams = {}, asOf?: string | null): Promise<MetricResult> {
  const def = METRIC_MAP.get(name);
  if (!def) throw new Error(`Unknown metric "${name}". Known: ${[...METRIC_MAP.keys()].join(", ")}`);
  const q = def.sql(params);
  try {
    const rows = await sql(q, asOf);
    return { name, label: def.label, origin: def.origin, sql: q, rows, as_of: asOf ?? null };
  } catch (e) {
    return { name, label: def.label, origin: def.origin, sql: q, rows: [], as_of: asOf ?? null, error: (e as Error).message };
  }
}

export async function getAssumptions(): Promise<{ rows: Row[]; map: Record<string, number> }> {
  const rows = await sql("select * from v_assumptions order by key");
  const map: Record<string, number> = {};
  for (const r of rows) map[String(r.key)] = Number(r.value);
  return { rows, map };
}

export async function scenario(name: ScenarioName = "base", overrides: Partial<ScenarioInput> = {}, asOf?: string | null) {
  const { map } = await getAssumptions();
  const out = runScenario(inputFor(map, name, overrides));
  const cash = await runMetric("cash_collected", {}, asOf);
  const received = Number(cash.rows[0]?.cash_received_inr ?? 0);
  const receipts = Number(cash.rows[0]?.receipts_logged ?? 0);
  const cleared = receipts > 0 ? received / 1e5 : null;
  return {
    scenario: name, overrides, result: out, assumptions: map,
    checkpoint: { T30_target_lakh: map.T30_checkpoint, cleared_cash_lakh: cleared, receipts_logged: receipts, ...stepDownTier(cleared, map) },
    formula: {
      S_pre: "c_A·V_A + c_B·fill·slot_cap",
      signed: "V_A + fill·slot_cap",
      liquidity_cap: "(S_pre + P) / (1 − vendor_credit)",
      solvency_cap: "[signed + P − b·(signed − S_pre)] / (1 − D)",
      run_size: "max(K, min(X, liquidity_cap, solvency_cap))",
      P: "P_share·X", F: "F_share·X",
    },
    origin: "assumption" as Origin,
  };
}

export async function evaluateRules(asOf?: string | null, scope?: string): Promise<{ results: RuleResult[]; sql: string[] }> {
  const rulesRows = (await sql("select * from v_decision_rules order by rule_id")) as unknown as Rule[];
  const kpis = await runMetric("campaign_kpis", {}, asOf);
  const cash = await runMetric("cash_collected", {}, asOf);
  const byId = new Map(kpis.rows.map((r) => [String(r.campaign_id), r]));
  const receipts = Number(cash.rows[0]?.receipts_logged ?? 0);
  const results: RuleResult[] = [];
  for (const rule of rulesRows) {
    if (scope && rule.scope_id !== scope && rule.scope_type !== scope && rule.rule_id !== scope) continue;
    const k = byId.get(rule.scope_id);
    let value: number | null = null;
    let n: number | null = null;
    if (rule.scope_type === "campaign" && k) {
      if (rule.metric === "meetings_per_attempt") { value = k.meetings_per_attempt == null ? null : Number(k.meetings_per_attempt); n = Number(k.attempts); }
      if (rule.metric === "win_rate") { value = k.win_rate == null ? null : Number(k.win_rate); n = Number(k.opps); }
    } else if (rule.scope_type === "strategy" && k) {
      value = k.kpi_actual == null ? null : Number(k.kpi_actual);
    } else if (rule.scope_type === "budget") {
      value = receipts > 0 ? Number(cash.rows[0].cash_received_inr) / 1e5 : null;
    }
    results.push(evaluate(rule, value, n, k ? String(k.campaign_name) : rule.scope_id));
  }
  return { results, sql: [kpis.sql, cash.sql, "select * from v_decision_rules"] };
}
