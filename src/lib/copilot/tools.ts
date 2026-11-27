import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { rpc, sql } from "../db";
import { METRICS } from "../metrics";
import { getAssumptions, runMetric, scenario, evaluateRules } from "../server";
import { guardSql } from "../sqlguard";
import { calculate } from "./calc";
import { SCHEMA_DOC, NOT_IN_DATA } from "./prompt";

export type TraceItem = { tool: string; args: unknown; result: unknown; ms: number };
export type ProposalCard = { action_id: string; kind: string; title: string; items: Record<string, unknown>[]; payload: unknown };

const cap = <T>(rows: T[], n = 60) => (rows.length > n ? { rows: rows.slice(0, n), truncated: true, total_rows: rows.length } : { rows, truncated: false, total_rows: rows.length });

/** What the model sees: no SQL text, no null fields, at most 25 rows per list. The full result stays in the trace for the UI. */
function compact(v: unknown, depth = 0): unknown {
  if (Array.isArray(v)) {
    const arr = v.slice(0, 25).map((x) => compact(x, depth + 1));
    return v.length > 25 ? [...arr, { note: `${v.length - 25} more rows not shown; refine the query` }] : arr;
  }
  if (v && typeof v === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === "sql" || x == null || (k === "truncated" && x === false)) continue;
      o[k] = compact(x, depth + 1);
    }
    return o;
  }
  return v;
}

export function buildTools(ctx: { asOf: string; threadId: string | null; trace: TraceItem[]; cards: ProposalCard[] }) {
  const wrap = <A, R>(name: string, fn: (a: A) => Promise<R>) => async (args: A): Promise<R | { error: string }> => {
    const t0 = Date.now();
    let result: R | { error: string };
    try { result = await fn(args); } catch (e) { result = { error: (e as Error).message }; }
    ctx.trace.push({ tool: name, args, result, ms: Date.now() - t0 });
    return compact(result) as R | { error: string };
  };

  const propose = async (kind: string, title: string, items: Record<string, unknown>[], payload: unknown) => {
    const row = await rpc<{ action_id: string }>("gc_pending_action", { p_kind: kind, p_payload: payload, p_thread: ctx.threadId });
    const card: ProposalCard = { action_id: row.action_id, kind, title, items, payload };
    ctx.cards.push(card);
    return { status: "PENDING_USER_APPROVAL", action_id: row.action_id, note: "Nothing has been written yet. The user must click Approve on the card.", items };
  };

  return {
    describe_schema: tool({
      description: "Describe the queryable views, columns, data rules and what the dataset does NOT contain.",
      inputSchema: z.object({}),
      execute: wrap("describe_schema", async () => ({
        schema: SCHEMA_DOC, not_in_data: NOT_IN_DATA,
        metrics: METRICS.map((m) => ({ name: m.name, description: m.description, origin: m.origin })),
        rules: ["dedupe by stable ID", "latest full state per entity at or before as-of", "no future leakage", "cash and in_kind separate",
          "confirmed_value_inr is committed value, not cash", "activations are associations, not causal", "withdrawn after confirm is not a win"],
      })),
    }),
    get_metric: tool({
      description: `Run one or more pre-built semantic metrics at the current as-of date in ONE call (pass several names to save steps). Names: ${METRICS.map((m) => m.name).join(", ")}. Optional filters apply to all: campaign_id, channel_class (cold|warm|inbound|new), support_type (cash|in_kind).`,
      inputSchema: z.object({
        names: z.array(z.string()).min(1).max(8),
        campaign_id: z.string().optional(),
        channel_class: z.enum(["cold", "warm", "inbound", "new"]).optional(),
        support_type: z.enum(["cash", "in_kind"]).optional(),
      }),
      execute: wrap("get_metric", async ({ names, ...params }: { names: string[]; campaign_id?: string; channel_class?: "cold" | "warm" | "inbound" | "new"; support_type?: "cash" | "in_kind" }) => {
        const rs = await Promise.all(names.map((n) => runMetric(n, params, ctx.asOf).catch((e) => ({ name: n, error: (e as Error).message, sql: "", rows: [], origin: "mixed" as const }))));
        return Object.fromEntries(rs.map((r) => [r.name, r.error ? { error: r.error } : { data_origin: r.origin, sql: r.sql, ...cap(r.rows, 40) }]));
      }),
    }),
    run_readonly_sql: tool({
      description: "Run ONE read-only SELECT (or WITH ... SELECT) against the v_* views for questions the pre-built metrics don't cover. Max 500 rows, 3 s timeout. Raw tables are not accessible.",
      inputSchema: z.object({ sql: z.string().describe("A single Postgres SELECT over the v_* views") }),
      execute: wrap("run_readonly_sql", async ({ sql: q }: { sql: string }) => {
        const g = guardSql(q);
        if (!g.ok) return { error: `Rejected by SQL guard: ${g.error}` };
        const rows = await sql(g.sql, ctx.asOf);
        return { sql: g.sql, as_of: ctx.asOf, data_origin: "sourced unless a column says otherwise (budget_origin, data_origin, state_origin)", ...cap(rows, 100) };
      }),
    }),
    calculate: tool({
      description: "Deterministic math. Use for EVERY calculation. Pass several expressions in ONE call, e.g. expressions ['m / a * 100', '28 - 24'] with variables {m: 7, a: 224}.",
      inputSchema: z.object({ expressions: z.array(z.string()).min(1).max(12), variables: z.record(z.string(), z.number()).optional() }),
      execute: wrap("calculate", async ({ expressions, variables }: { expressions: string[]; variables?: Record<string, number> }) =>
        ({ results: expressions.map((ex) => { try { return calculate(ex, variables ?? {}); } catch (e) { return { expression: ex, error: (e as Error).message }; } }) })),
    }),
    run_scenario: tool({
      description: "Run the pre-fest cash model (S_pre, signed, liquidity and solvency caps, run size, floor coverage, T-30 step-down) for worst|base|best with optional overrides of any input (X, K, vendor_credit, P_share, F_share, D, b, c_A, c_B, slot_cap, V_A, fill). Values in ₹ lakh / shares.",
      inputSchema: z.object({
        scenario: z.enum(["worst", "base", "best"]).default("base"),
        overrides: z.record(z.string(), z.number()).optional(),
      }),
      execute: wrap("run_scenario", async ({ scenario: s, overrides }: { scenario: "worst" | "base" | "best"; overrides?: Record<string, number> }) =>
        scenario(s, overrides ?? {}, ctx.asOf)),
    }),
    evaluate_rules: tool({
      description: "Evaluate the decision rules (scale / hold / change / stop thresholds) against live metrics. Optional scope: a campaign_id (SC01..), a rule_id, or 'campaign' | 'strategy' | 'budget'.",
      inputSchema: z.object({ scope: z.string().optional() }),
      execute: wrap("evaluate_rules", async ({ scope }: { scope?: string }) => {
        const r = await evaluateRules(ctx.asOf, scope);
        return { results: r.results, thresholds_origin: "assumption (deck slide 3) unless user-edited" };
      }),
    }),
    list_tasks: tool({
      description: "List tasks with optional filters.",
      inputSchema: z.object({
        status: z.enum(["todo", "doing", "done", "blocked"]).optional(),
        owner_id: z.string().optional(),
        overdue: z.boolean().optional(),
        due_this_week: z.boolean().optional(),
        source: z.enum(["manual", "copilot", "seed"]).optional(),
      }),
      execute: wrap("list_tasks", async (f: { status?: string; owner_id?: string; overdue?: boolean; due_this_week?: boolean; source?: string }) => {
        const rows = (await runMetric("tasks", {}, ctx.asOf)).rows.filter((t) =>
          (!f.status || t.status === f.status) && (!f.owner_id || t.owner_id === f.owner_id) &&
          (f.overdue == null || t.overdue === f.overdue) && (f.due_this_week == null || t.due_this_week === f.due_this_week) &&
          (!f.source || t.source === f.source));
        return { data_origin: "user_entered / seed examples", ...cap(rows) };
      }),
    }),
    get_assumptions: tool({
      description: "Assumption register: every model input not in the dataset, with value, unit, basis and sensitivity.",
      inputSchema: z.object({}),
      execute: wrap("get_assumptions", async () => ({ data_origin: "assumption", rows: (await getAssumptions()).rows })),
    }),
    propose_task: tool({
      description: "Propose one or more tasks. Creates a confirmation card ONLY; nothing is written until the user approves. owner_id must be T01, T02, T03 or T05. due_date YYYY-MM-DD.",
      inputSchema: z.object({
        tasks: z.array(z.object({
          title: z.string().max(200), description: z.string().max(1000).optional(), owner_id: z.string(),
          due_date: z.string(), priority: z.enum(["low", "medium", "high"]).default("medium"),
          campaign_id: z.string().optional(), opportunity_id: z.string().optional(), brand_id: z.string().optional(),
        })).min(1).max(25),
        reason: z.string().optional(),
      }),
      execute: wrap("propose_task", async ({ tasks, reason }: { tasks: Record<string, unknown>[]; reason?: string }) =>
        propose("create_tasks", `Create ${tasks.length} task${tasks.length > 1 ? "s" : ""}${reason ? `: ${reason}` : ""}`, tasks, { tasks })),
    }),
    propose_stage_change: tool({
      description: "Propose moving one or more deals to a new stage (e.g. lost). Creates a confirmation card ONLY.",
      inputSchema: z.object({
        changes: z.array(z.object({
          opportunity_id: z.string(),
          stage: z.enum(["prospecting", "contacted", "proposal_sent", "negotiating", "partner_confirmed", "lost", "withdrawn"]),
          confirmed_value_inr: z.number().optional(), note: z.string().optional(),
        })).min(1).max(30),
        reason: z.string().optional(),
      }),
      execute: wrap("propose_stage_change", async ({ changes, reason }: { changes: Record<string, unknown>[]; reason?: string }) =>
        propose("stage_changes", `Change stage of ${changes.length} deal${changes.length > 1 ? "s" : ""}${reason ? `: ${reason}` : ""}`, changes, { changes })),
    }),
    propose_budget_change: tool({
      description: "Propose changing a campaign's budget and/or status (active|paused|stopped). Creates a confirmation card ONLY.",
      inputSchema: z.object({
        changes: z.array(z.object({
          campaign_id: z.string(), budget_inr: z.number().min(0).optional(),
          status: z.enum(["planned", "active", "paused", "stopped", "completed"]).optional(),
        })).min(1).max(10),
        reason: z.string().optional(),
      }),
      execute: wrap("propose_budget_change", async ({ changes, reason }: { changes: Record<string, unknown>[]; reason?: string }) =>
        propose("campaign_changes", `Update ${changes.length} campaign${changes.length > 1 ? "s" : ""}${reason ? `: ${reason}` : ""}`, changes, { changes })),
    }),
  };
}
