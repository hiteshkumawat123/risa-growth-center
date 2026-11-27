/**
 * Semantic metric registry. Every number in the UI and every get_metric call in the copilot
 * comes from one of these SQL statements, run live against the clean as-of views.
 * The exact SQL is returned with each result ("View SQL").
 */
export type Origin = "sourced" | "simulated" | "user_entered" | "assumption" | "mixed";

export type MetricParams = {
  campaign_id?: string;
  channel_class?: "cold" | "warm" | "inbound" | "new";
  support_type?: "cash" | "in_kind";
};

export type MetricDef = {
  name: string;
  label: string;
  description: string;
  origin: Origin;
  sql: (p: MetricParams) => string;
};

const ID = /^[A-Za-z0-9_]{1,12}$/;
const CLASSES = new Set(["cold", "warm", "inbound", "new"]);
const SUPPORT = new Set(["cash", "in_kind"]);

/** Builds a safe WHERE fragment from whitelisted params only (no free text reaches SQL). */
export function where(p: MetricParams, cols: { campaign?: string; cls?: string; support?: string } = {}): string {
  const parts: string[] = [];
  if (p.campaign_id && ID.test(p.campaign_id) && cols.campaign) parts.push(`${cols.campaign} = '${p.campaign_id}'`);
  if (p.channel_class && CLASSES.has(p.channel_class) && cols.cls) parts.push(`${cols.cls} = '${p.channel_class}'`);
  if (p.support_type && SUPPORT.has(p.support_type) && cols.support) parts.push(`${cols.support} = '${p.support_type}'`);
  return parts.length ? parts.join(" and ") : "true";
}

const OPP_COLS = { campaign: "campaign_id", cls: "channel_class", support: "support_type" };

export const METRICS: MetricDef[] = [
  {
    name: "funnel",
    label: "Sponsor funnel",
    description: "prospects (brands touched) -> conversations (brands that replied / met / were introduced / came inbound) -> qualified brands -> proposals (opps that reached proposal_sent or later) -> signed (latest stage partner_confirmed, cash and in-kind split) -> cash collected (logged receipts only).",
    origin: "mixed",
    sql: () => `select * from v_funnel`,
  },
  {
    name: "funnel_by_campaign",
    label: "Funnel by campaign",
    description: "Funnel stages per 2025 acquisition campaign. Opportunities are attributed to their originating campaign.",
    origin: "sourced",
    sql: (p) => `select * from v_funnel_by_campaign where ${where(p, { campaign: "campaign_id", cls: "channel_class" })} order by campaign_id`,
  },
  {
    name: "targets_vs_actuals",
    label: "Targets vs actuals",
    description: "Latest target version effective at the as-of date vs live actuals (qualified brands, final confirmed partnerships).",
    origin: "sourced",
    sql: () => `select * from v_targets_vs_actuals`,
  },
  {
    name: "campaign_kpis",
    label: "Campaign KPIs",
    description: "Per campaign: attempts, meetings held per attempt, opps, proposals, final confirmed (cash / in-kind), lost, withdrawn, open, win rate, budget, spend, cost per meeting, cost per cash deal. 2025 budget/spend are SIMULATED.",
    origin: "mixed",
    sql: (p) => `select * from v_campaign_kpis where ${where(p, { campaign: "campaign_id", cls: "channel_class" })} order by season, campaign_id`,
  },
  {
    name: "channel_summary",
    label: "Cold vs warm vs inbound",
    description: "Events, attempts and their share, meetings, opps and outcomes by channel class (cold = SC01 email, SC03 LinkedIn, SC06 revival; warm = SC02, SC05 introductions; inbound = SC04 form).",
    origin: "sourced",
    sql: () => `with e as (select channel_class, count(*) as events, count(distinct attempt_id) as attempts from v_interactions group by 1),
a as (select channel_class, count(*) filter (where meeting_held) as meetings_held from v_attempts group by 1),
o as (select channel_class, count(*) as opps, count(*) filter (where is_final_confirmed) as confirmed,
  count(*) filter (where stage = 'withdrawn') as withdrawn, count(*) filter (where stage = 'lost') as lost,
  count(*) filter (where is_open) as open, coalesce(sum(confirmed_value_inr) filter (where is_final_confirmed and support_type = 'cash'),0) as confirmed_cash_inr
  from v_opportunities group by 1)
select e.channel_class, e.events, round(e.events::numeric / sum(e.events) over (), 4) as share_of_events,
  e.attempts, round(e.attempts::numeric / sum(e.attempts) over (), 4) as share_of_attempts,
  a.meetings_held, round(a.meetings_held::numeric / nullif(e.attempts,0), 4) as meetings_per_attempt,
  coalesce(o.opps,0) as opps, coalesce(o.confirmed,0) as confirmed, coalesce(o.withdrawn,0) as withdrawn,
  coalesce(o.lost,0) as lost, coalesce(o.open,0) as open, coalesce(o.confirmed_cash_inr,0) as confirmed_cash_inr
from e left join a using (channel_class) left join o using (channel_class) order by e.attempts desc`,
  },
  {
    name: "stuck_deals",
    label: "Stuck deals",
    description: "Open late-stage deals (proposal_sent / negotiating) idle longer than the stuck threshold (settings.stuck_idle_days, default 7) at the as-of date.",
    origin: "sourced",
    sql: (p) => `select opportunity_id, brand_name, campaign_id, channel_class, stage, owner_id, owner_name, proposed_value_inr, idle_days, last_change_at, idle_threshold_days, state_origin
from v_stuck_deals where ${where(p, OPP_COLS)} order by idle_days desc`,
  },
  {
    name: "open_deals",
    label: "Open deals",
    description: "All opportunities whose latest stage is prospecting, contacted, proposal_sent or negotiating.",
    origin: "sourced",
    sql: (p) => `select opportunity_id, brand_name, campaign_id, channel_class, stage, owner_id, owner_name, proposed_value_inr, idle_days, support_type
from v_opportunities where is_open and ${where(p, OPP_COLS)} order by idle_days desc`,
  },
  {
    name: "opportunities",
    label: "All opportunities (latest state)",
    description: "Every opportunity with its latest full state at the as-of date.",
    origin: "sourced",
    sql: (p) => `select * from v_opportunities where ${where(p, OPP_COLS)} order by opportunity_id`,
  },
  {
    name: "weekly_trend",
    label: "Weekly trend",
    description: "Weekly new outreach attempts, meetings held and first confirmations (IST weeks).",
    origin: "sourced",
    sql: () => `select * from v_weekly_trend`,
  },
  {
    name: "lag",
    label: "Open-to-confirm lag",
    description: "Days from opportunity creation to first partner_confirmed, for every opportunity that ever confirmed (includes later-withdrawn).",
    origin: "sourced",
    sql: () => `select count(*) as confirmations, round(avg(days_to_confirm),1) as avg_days,
  percentile_cont(0.5) within group (order by days_to_confirm) as median_days,
  count(*) filter (where days_to_confirm between 9 and 11) as within_9_to_11_days,
  min(days_to_confirm) as min_days, max(days_to_confirm) as max_days
from v_opportunities where ever_confirmed`,
  },
  {
    name: "changes_7d",
    label: "What changed in the last 7 days",
    description: "Opportunities whose stage differs between as-of minus 7 days and as-of.",
    origin: "mixed",
    sql: () => `select * from v_changes_7d order by changed_at desc`,
  },
  {
    name: "pre_fest_window",
    label: "Confirmations in the 30 days before the fest",
    description: "Cash and in-kind confirmations whose first confirmation fell within 30 days before the fest start.",
    origin: "sourced",
    sql: () => `select support_type, count(*) as deals, sum(confirmed_value_inr) as value_inr
from v_opportunities o, v_settings s
where o.is_final_confirmed and o.first_confirmed_at >= s.fest_start_at - interval '30 days' and o.first_confirmed_at < s.fest_start_at
group by support_type`,
  },
  {
    name: "cash_collected",
    label: "Cash collected (logged receipts)",
    description: "Sum of logged payment receipts up to the as-of date. The source dataset has NO receipts; only user-entered receipts count.",
    origin: "user_entered",
    sql: () => `select count(*) filter (where amount_received is not null and received_at <= (select as_of from v_settings)) as receipts_logged,
  coalesce(sum(amount_received) filter (where received_at <= (select as_of from v_settings)), 0) as cash_received_inr,
  sum(amount_due) as scheduled_due_inr, count(*) as payment_rows
from v_payments`,
  },
  {
    name: "qualification",
    label: "Brand qualification (latest)",
    description: "Count of brands by latest qualification status at the as-of date.",
    origin: "sourced",
    sql: () => `select qualification_status, count(*) as brands from v_brand_qualification group by 1 order by 2 desc`,
  },
  {
    name: "industry_confirmed",
    label: "Confirmed by industry",
    description: "Final confirmed partnerships by brand industry.",
    origin: "sourced",
    sql: (p) => `select industry, count(*) as deals, sum(confirmed_value_inr) as value_inr from v_opportunities
where is_final_confirmed and ${where(p, OPP_COLS)} group by 1 order by 3 desc`,
  },
  {
    name: "owner_pipeline",
    label: "Pipeline by owner",
    description: "Open deals, stuck deals and confirmed value by owner.",
    origin: "sourced",
    sql: () => `select owner_name, count(*) filter (where is_open) as open_deals,
  count(*) filter (where stage in ('proposal_sent','negotiating') and idle_days > (select stuck_idle_days from v_settings)) as stuck_deals,
  coalesce(sum(proposed_value_inr) filter (where is_open),0) as open_value_inr,
  count(*) filter (where is_final_confirmed) as confirmed, coalesce(sum(confirmed_value_inr) filter (where is_final_confirmed),0) as confirmed_value_inr
from v_opportunities group by 1 order by 2 desc`,
  },
  {
    name: "tasks",
    label: "Tasks",
    description: "All tasks with overdue / due-this-week flags relative to the as-of date.",
    origin: "user_entered",
    sql: () => `select * from v_tasks order by status = 'done', due_date nulls last, task_id`,
  },
  {
    name: "payments",
    label: "Payments",
    description: "Payment schedule rows (simulated tranches) and any logged receipts (user-entered).",
    origin: "mixed",
    sql: () => `select * from v_payments order by due_date, payment_id`,
  },
  {
    name: "campaigns",
    label: "Campaigns",
    description: "2025 campaigns (sourced; budget/spend simulated) and 2026 strategies (assumption / user-entered).",
    origin: "mixed",
    sql: () => `select * from v_campaigns order by season, campaign_id`,
  },
  {
    name: "audit_log",
    label: "Audit log",
    description: "Every write: who, what, before / after, via UI or copilot. Newest first.",
    origin: "user_entered",
    sql: () => `select audit_id, at, actor, via, entity, entity_id, action, before, after from v_audit_log order by audit_id desc limit 200`,
  },
  {
    name: "brands",
    label: "Brands",
    description: "Brands with industry, owner and latest qualification status.",
    origin: "sourced",
    sql: () => `select brand_id, brand_name, industry, owner_name, qualification_status, data_origin from v_brands order by brand_name`,
  },
  {
    name: "settings",
    label: "Settings",
    description: "Operating date, stuck threshold and fest start.",
    origin: "assumption",
    sql: () => `select * from v_settings`,
  },
];

export const METRIC_MAP = new Map(METRICS.map((m) => [m.name, m]));
