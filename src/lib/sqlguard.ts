import { Parser } from "node-sql-parser";

/** Views and functions the copilot may query. Raw tables (with duplicate retry rows) are not exposed. */
export const ALLOWED_RELATIONS = new Set([
  "v_interactions", "v_qualification_history", "v_opportunity_history", "v_brand_qualification", "v_targets",
  "v_opportunities", "v_stuck_deals", "v_attempts", "v_campaigns", "v_campaign_kpis", "v_funnel_by_campaign",
  "v_funnel", "v_targets_vs_actuals", "v_weekly_trend", "v_changes_7d", "v_payments", "v_tasks", "v_brands",
  "v_activations", "v_assumptions", "v_decision_rules", "v_audit_log", "v_settings", "v_event", "v_contacts", "v_team", "v_pending_actions",
]);

const FORBIDDEN = /\b(insert|update|delete|merge|truncate|drop|alter|create|grant|revoke|copy|call|do|vacuum|set|reset|lock|listen|notify|prepare|execute|refresh|pg_sleep|pg_read\w*|lo_import|dblink|set_config)\b/i;

export type GuardResult = { ok: true; sql: string; relations: string[] } | { ok: false; error: string };

/**
 * Layer 1 of 3 (layer 2: the DB executor re-checks keywords and wraps the query in a subquery;
 * layer 3: it runs as role gc_reader, which can only SELECT the views above, with a 3 s timeout and 500-row cap).
 */
export function guardSql(input: string): GuardResult {
  const q = input.trim().replace(/;\s*$/, "");
  if (!q) return { ok: false, error: "Empty query" };
  if (q.includes(";")) return { ok: false, error: "Only a single statement is allowed" };
  if (!/^(select|with)\s/i.test(q)) return { ok: false, error: "Only SELECT queries are allowed" };
  const stripped = q.replace(/'(?:[^']|'')*'/g, "''"); // ignore keywords inside string literals
  if (FORBIDDEN.test(stripped)) return { ok: false, error: `Disallowed keyword: ${stripped.match(FORBIDDEN)?.[0]}` };
  const parser = new Parser();
  let relations: string[] = [];
  try {
    const ast = parser.astify(q, { database: "PostgresQL" });
    const list = Array.isArray(ast) ? ast : [ast];
    if (list.length !== 1 || (list[0] as { type?: string }).type !== "select") return { ok: false, error: "Only a single SELECT is allowed" };
    relations = parser.tableList(q, { database: "PostgresQL" }).map((t) => t.split("::").pop()!.toLowerCase());
  } catch {
    // The parser does not know every Postgres construct (e.g. FILTER, percentile_cont). Fall back to a regex scan of FROM/JOIN targets.
    relations = [...stripped.matchAll(/\b(?:from|join)\s+([a-z_][a-z0-9_.]*)/gi)].map((m) => m[1].toLowerCase());
  }
  const cteNames = new Set([...stripped.matchAll(/(?:with|,)\s*([a-z_][a-z0-9_]*)\s+as\s*\(/gi)].map((m) => m[1].toLowerCase()));
  const bad = relations
    .map((r) => r.replace(/^growth\./, ""))
    .filter((r) => !ALLOWED_RELATIONS.has(r) && !cteNames.has(r) && r !== "null" && !/^(lateral|unnest|generate_series)$/.test(r));
  if (bad.length) return { ok: false, error: `Not allowed: ${[...new Set(bad)].join(", ")}. Query only these views: ${[...ALLOWED_RELATIONS].join(", ")}` };
  return { ok: true, sql: q, relations };
}
