create table growth.app_secrets (key text primary key, value text not null);
insert into growth.settings(id) values (1) on conflict do nothing;

-- Cleaning + as-of layer. Every view is "as of" growth.asof(), which reads the
-- transaction-local setting gc.as_of (set by public.gc_sql) and falls back to the
-- app's operating date. History tables: latest full-state version <= as-of, never summed.

create or replace function growth.asof() returns timestamptz
language sql stable security definer set search_path = growth, pg_temp as $$
  select coalesce(nullif(current_setting('gc.as_of', true), '')::timestamptz,
                  (select operating_at from growth.settings where id = 1),
                  '2025-04-20 23:59:59+05:30'::timestamptz)
$$;

-- channel class for the 2025 campaigns (cold = unsolicited outbound)
create or replace function growth.channel_class(p_campaign text) returns text
language sql stable security definer set search_path = growth, pg_temp as $$
  select coalesce((select channel_class from growth.campaigns_ext where campaign_id = p_campaign),
    case when p_campaign in ('SC01','SC03','SC06') then 'cold'
         when p_campaign in ('SC02','SC05') then 'warm'
         when p_campaign = 'SC04' then 'inbound' else 'other' end)
$$;

-- 1) dedupe + no future leakage
create or replace view growth.v_interactions as
select distinct on (i.interaction_id)
  i.interaction_id, i.attempt_id, i.origin_interaction_id, i.occurred_at,
  i.event_type, i.outcome, i.channel, i.sponsor_campaign_id as campaign_id, i.campaign_name,
  growth.channel_class(i.sponsor_campaign_id) as channel_class,
  i.brand_id, i.brand_name, i.contact_id, i.contact_name, i.owner_id, i.summary
from growth.sponsor_interactions i
where i.occurred_at <= growth.asof()
order by i.interaction_id, i.row_no;

create or replace view growth.v_qualification_history as
select distinct on (q.history_id) q.history_id, q.brand_id, q.brand_name, q.qualification_status,
  q.reason, q.sponsor_campaign_id as campaign_id, q.source_campaign_name, q.effective_at, q.seq, q.data_origin
from growth.brand_qualification q
where q.effective_at <= growth.asof()
order by q.history_id, q.seq;

create or replace view growth.v_opportunity_history as
select distinct on (h.history_id) h.history_id, h.opportunity_id, h.brand_id, h.brand_name,
  h.stage, h.proposed_value_inr, h.confirmed_value_inr, h.owner_id, h.owner_name,
  h.effective_at, h.seq, h.data_origin, h.via, h.created_by
from growth.opportunity_history h
where h.effective_at <= growth.asof()
order by h.history_id, h.seq;

-- 2) latest full state per entity at an explicit timestamp (used for diffs)
create or replace function growth.opp_state_asof(ts timestamptz)
returns table (opportunity_id text, stage text, proposed_value_inr numeric, confirmed_value_inr numeric,
               owner_id text, owner_name text, effective_at timestamptz, data_origin text)
language sql stable security definer set search_path = growth, pg_temp as $$
  select distinct on (h.opportunity_id) h.opportunity_id, h.stage, h.proposed_value_inr,
    h.confirmed_value_inr, h.owner_id, h.owner_name, h.effective_at, h.data_origin
  from growth.opportunity_history h
  where h.effective_at <= ts
  order by h.opportunity_id, h.effective_at desc, h.seq desc
$$;

create or replace function growth.brand_qual_asof(ts timestamptz)
returns table (brand_id text, qualification_status text, reason text, campaign_id text, effective_at timestamptz)
language sql stable security definer set search_path = growth, pg_temp as $$
  select distinct on (q.brand_id) q.brand_id, q.qualification_status, q.reason, q.sponsor_campaign_id, q.effective_at
  from growth.brand_qualification q
  where q.effective_at <= ts
  order by q.brand_id, q.effective_at desc, q.seq desc
$$;

create or replace function growth.targets_asof(ts timestamptz)
returns table (target_version text, qualified_brands_goal int, confirmed_partnerships_goal int, effective_at timestamptz, data_origin text)
language sql stable security definer set search_path = growth, pg_temp as $$
  select t.target_version, t.qualified_brands_goal, t.confirmed_partnerships_goal, t.effective_at, t.data_origin
  from growth.targets t where t.effective_at <= ts
  order by t.effective_at desc, t.seq desc limit 1
$$;

-- 3) clean, as-of entity views
create or replace view growth.v_brand_qualification as
select b.brand_id, b.brand_name, b.industry, q.qualification_status, q.reason, q.campaign_id, q.effective_at
from growth.brand_qual_asof(growth.asof()) q join growth.brands b using (brand_id);

create or replace view growth.v_targets as
select * from growth.targets_asof(growth.asof());

create or replace view growth.v_opportunities as
with s as (select * from growth.opp_state_asof(growth.asof())),
h as (select * from growth.v_opportunity_history),
agg as (
  select opportunity_id,
    min(effective_at) filter (where stage = 'partner_confirmed') as first_confirmed_at,
    bool_or(stage in ('proposal_sent','negotiating','partner_confirmed')) as reached_proposal,
    bool_or(stage = 'partner_confirmed') as ever_confirmed
  from h group by opportunity_id
)
select o.opportunity_id, o.opportunity_name, o.brand_id, o.brand_name, b.industry,
  o.support_type, o.sponsor_campaign_id as campaign_id, o.originating_campaign_name as campaign_name,
  growth.channel_class(o.sponsor_campaign_id) as channel_class,
  o.primary_contact_name, o.created_at,
  s.stage, s.proposed_value_inr, s.confirmed_value_inr, s.owner_id, s.owner_name,
  s.effective_at as last_change_at,
  round(extract(epoch from (growth.asof() - s.effective_at)) / 86400.0, 1) as idle_days,
  s.stage in ('prospecting','contacted','proposal_sent','negotiating') as is_open,
  s.stage = 'partner_confirmed' as is_final_confirmed,
  coalesce(a.reached_proposal, false) as reached_proposal,
  coalesce(a.ever_confirmed, false) as ever_confirmed,
  a.first_confirmed_at,
  case when a.first_confirmed_at is not null
       then round(extract(epoch from (a.first_confirmed_at - o.created_at)) / 86400.0, 1) end as days_to_confirm,
  s.data_origin as state_origin
from growth.partner_opportunities o
join s using (opportunity_id)
left join agg a using (opportunity_id)
left join growth.brands b on b.brand_id = o.brand_id
where o.created_at <= growth.asof();

-- stuck = open late-stage deal (proposal_sent / negotiating) idle longer than settings.stuck_idle_days
create or replace view growth.v_stuck_deals as
select o.*, (select stuck_idle_days from growth.settings where id = 1) as idle_threshold_days
from growth.v_opportunities o
where o.stage in ('proposal_sent','negotiating')
  and o.idle_days > (select stuck_idle_days from growth.settings where id = 1);

-- attempts: one row per outreach attempt with its furthest outcome
create or replace view growth.v_attempts as
select attempt_id,
  min(campaign_id) as campaign_id, min(channel) as channel, min(channel_class) as channel_class,
  min(brand_id) as brand_id, min(contact_id) as contact_id, min(occurred_at) as started_at,
  bool_or(event_type = 'replied') as replied,
  bool_or(event_type = 'replied' and outcome = 'positive') as replied_positive,
  bool_or(event_type = 'meeting_booked') as meeting_booked,
  bool_or(event_type = 'meeting_held') as meeting_held,
  bool_or(event_type = 'opt_out') as opted_out,
  count(*) as events
from growth.v_interactions group by attempt_id;

create or replace view growth.v_campaigns as
select coalesce(c.sponsor_campaign_id, e.campaign_id) as campaign_id,
  coalesce(e.campaign_name, c.campaign_name) as campaign_name,
  coalesce(e.channel, c.channel) as channel, coalesce(e.season, 2025) as season,
  e.strategy_code, coalesce(e.channel_class, growth.channel_class(c.sponsor_campaign_id)) as channel_class,
  e.track, coalesce(e.status, 'completed') as status,
  coalesce(e.owner_name, c.owner_name) as owner_name, coalesce(e.owner_id, c.owner_id) as owner_id,
  e.budget_inr, e.spend_inr, e.target_meetings, e.target_deals, e.kpi_name, e.kpi_target, e.kpi_actual,
  coalesce(e.start_date, c.planned_start_at::date) as start_date, coalesce(e.end_date, c.planned_end_at::date) as end_date,
  c.objective, c.audience, e.notes, coalesce(e.data_origin, 'sourced') as budget_origin
from growth.sponsor_campaigns c
full join growth.campaigns_ext e on e.campaign_id = c.sponsor_campaign_id;

-- campaign KPIs (2025 campaigns have activity; 2026 ones show plan values)
create or replace view growth.v_campaign_kpis as
with a as (
  select campaign_id, count(*) as attempts, sum(events) as events,
    count(*) filter (where replied) as replied_attempts,
    count(*) filter (where replied_positive) as positive_replies,
    count(*) filter (where meeting_held) as meetings_held,
    count(*) filter (where opted_out) as opt_outs,
    count(distinct brand_id) as brands_touched
  from growth.v_attempts group by campaign_id),
o as (
  select campaign_id, count(*) as opps,
    count(*) filter (where reached_proposal) as proposals,
    count(*) filter (where is_final_confirmed) as confirmed,
    count(*) filter (where is_final_confirmed and support_type = 'cash') as confirmed_cash,
    coalesce(sum(confirmed_value_inr) filter (where is_final_confirmed and support_type = 'cash'), 0) as confirmed_cash_inr,
    coalesce(sum(confirmed_value_inr) filter (where is_final_confirmed and support_type = 'in_kind'), 0) as confirmed_in_kind_inr,
    count(*) filter (where stage = 'lost') as lost,
    count(*) filter (where stage = 'withdrawn') as withdrawn,
    count(*) filter (where is_open) as open,
    coalesce(sum(proposed_value_inr) filter (where is_open), 0) as open_pipeline_inr
  from growth.v_opportunities group by campaign_id)
select c.campaign_id, c.campaign_name, c.channel, c.channel_class, c.season, c.status, c.owner_name,
  coalesce(a.attempts, 0) as attempts, coalesce(a.events, 0) as events,
  coalesce(a.brands_touched, 0) as brands_touched,
  coalesce(a.replied_attempts, 0) as replied_attempts, coalesce(a.positive_replies, 0) as positive_replies,
  coalesce(a.meetings_held, 0) as meetings_held, coalesce(a.opt_outs, 0) as opt_outs,
  round(a.meetings_held::numeric / nullif(a.attempts, 0), 4) as meetings_per_attempt,
  coalesce(o.opps, 0) as opps, coalesce(o.proposals, 0) as proposals,
  coalesce(o.confirmed, 0) as confirmed, coalesce(o.confirmed_cash, 0) as confirmed_cash,
  coalesce(o.confirmed_cash_inr, 0) as confirmed_cash_inr, coalesce(o.confirmed_in_kind_inr, 0) as confirmed_in_kind_inr,
  coalesce(o.lost, 0) as lost, coalesce(o.withdrawn, 0) as withdrawn, coalesce(o.open, 0) as open,
  coalesce(o.open_pipeline_inr, 0) as open_pipeline_inr,
  round(o.confirmed::numeric / nullif(o.opps, 0), 4) as win_rate,
  round(o.confirmed::numeric / nullif(o.confirmed + o.lost + o.withdrawn, 0), 4) as closed_win_rate,
  c.budget_inr, c.spend_inr, c.budget_origin,
  round(c.spend_inr / nullif(a.meetings_held, 0)) as cost_per_meeting_inr,
  round(c.spend_inr / nullif(o.confirmed_cash, 0)) as cost_per_cash_deal_inr,
  c.target_meetings, c.target_deals, c.kpi_name, c.kpi_target, c.kpi_actual, c.strategy_code
from growth.v_campaigns c
left join a on a.campaign_id = c.campaign_id
left join o on o.campaign_id = c.campaign_id;

-- funnel per campaign. prospects / conversations are brands; proposals / signed are opportunities
create or replace view growth.v_funnel_by_campaign as
with conv as (
  select campaign_id, count(distinct brand_id) filter (where event_type in
    ('replied','meeting_held','introduction_received','web_inbound')) as conversations,
    count(distinct brand_id) as prospects
  from growth.v_interactions group by campaign_id),
paid as (
  select o.campaign_id, sum(p.amount_received) as cash_received
  from growth.payments p join growth.v_opportunities o using (opportunity_id)
  where p.amount_received is not null and p.received_at <= growth.asof()
  group by o.campaign_id)
select k.campaign_id, k.campaign_name, k.channel_class,
  coalesce(conv.prospects, 0) as prospects, coalesce(conv.conversations, 0) as conversations,
  k.opps, k.proposals, k.confirmed as signed, k.confirmed_cash, k.confirmed_cash_inr, k.confirmed_in_kind_inr,
  paid.cash_received
from growth.v_campaign_kpis k
left join conv using (campaign_id)
left join paid using (campaign_id)
where k.season = 2025 or k.attempts > 0 or k.opps > 0;

create or replace view growth.v_funnel as
select
  (select count(distinct brand_id) from growth.v_interactions) as prospects,
  (select count(distinct brand_id) from growth.v_interactions
     where event_type in ('replied','meeting_held','introduction_received','web_inbound')) as conversations,
  (select count(*) from growth.v_brand_qualification where qualification_status = 'qualified') as qualified_brands,
  (select count(*) from growth.v_opportunities) as opportunities,
  (select count(*) from growth.v_opportunities where reached_proposal) as proposals,
  (select count(*) from growth.v_opportunities where is_final_confirmed) as signed,
  (select count(*) from growth.v_opportunities where is_final_confirmed and support_type = 'cash') as signed_cash,
  (select count(*) from growth.v_opportunities where is_final_confirmed and support_type = 'in_kind') as signed_in_kind,
  (select coalesce(sum(confirmed_value_inr), 0) from growth.v_opportunities where is_final_confirmed and support_type = 'cash') as signed_cash_inr,
  (select coalesce(sum(confirmed_value_inr), 0) from growth.v_opportunities where is_final_confirmed and support_type = 'in_kind') as signed_in_kind_inr,
  (select sum(amount_received) from growth.payments where amount_received is not null and received_at <= growth.asof()) as cash_collected_inr,
  (select count(*) from growth.payments where amount_received is not null and received_at <= growth.asof()) as receipts_logged;

create or replace view growth.v_targets_vs_actuals as
select t.target_version, t.effective_at as target_effective_at, t.data_origin as target_origin,
  t.qualified_brands_goal, f.qualified_brands as qualified_actual,
  t.confirmed_partnerships_goal, f.signed as confirmed_actual,
  f.qualified_brands - t.qualified_brands_goal as qualified_gap,
  f.signed - t.confirmed_partnerships_goal as confirmed_gap
from growth.v_targets t cross join growth.v_funnel f;

-- weekly trend (ISO weeks, IST)
create or replace view growth.v_weekly_trend as
with w as (
  select date_trunc('week', occurred_at at time zone 'Asia/Kolkata')::date as week_start,
    count(distinct attempt_id) filter (where origin_interaction_id is null) as attempts,
    count(*) filter (where event_type = 'meeting_held') as meetings_held
  from growth.v_interactions group by 1),
c as (
  select date_trunc('week', first_confirmed_at at time zone 'Asia/Kolkata')::date as week_start,
    count(*) as confirmations
  from growth.v_opportunities where first_confirmed_at is not null group by 1)
select coalesce(w.week_start, c.week_start) as week_start,
  coalesce(w.attempts, 0) as attempts, coalesce(w.meetings_held, 0) as meetings_held,
  coalesce(c.confirmations, 0) as confirmations
from w full join c using (week_start) order by 1;

-- changes in the last 7 days before as-of
create or replace view growth.v_changes_7d as
select n.opportunity_id, o.brand_name, o.sponsor_campaign_id as campaign_id, p.stage as stage_7d_ago, n.stage as stage_now,
  n.owner_name, n.effective_at as changed_at, n.proposed_value_inr, n.confirmed_value_inr
from growth.opp_state_asof(growth.asof()) n
join growth.partner_opportunities o using (opportunity_id)
left join growth.opp_state_asof(growth.asof() - interval '7 days') p using (opportunity_id)
where p.stage is distinct from n.stage;

-- payments joined with deal context
create or replace view growth.v_payments as
select p.*, o.brand_name, o.support_type, o.stage, o.campaign_id
from growth.payments p left join growth.v_opportunities o using (opportunity_id);

create or replace view growth.v_tasks as
select t.*, case when t.status <> 'done' and t.due_date < (growth.asof() at time zone 'Asia/Kolkata')::date then true else false end as overdue,
  case when t.status <> 'done' and t.due_date between (growth.asof() at time zone 'Asia/Kolkata')::date
       and (growth.asof() at time zone 'Asia/Kolkata')::date + 7 then true else false end as due_this_week
from growth.tasks t;

create or replace view growth.v_brands as
select b.*, q.qualification_status from growth.brands b
left join growth.brand_qual_asof(growth.asof()) q using (brand_id)
where b.created_at <= growth.asof();

create or replace view growth.v_activations as
select a.*, 'association, not causal uplift'::text as caveat from growth.sponsor_activations a
where a.linked_at <= growth.asof();

create or replace view growth.v_assumptions as select * from growth.assumptions;
create or replace view growth.v_decision_rules as select * from growth.decision_rules;
create or replace view growth.v_audit_log as select * from growth.audit_log;
create or replace view growth.v_settings as select *, growth.asof() as as_of from growth.settings;
create or replace view growth.v_event as select * from growth.event;
create or replace view growth.v_contacts as select * from growth.sponsor_contacts where created_at <= growth.asof();
create or replace view growth.v_team as select * from growth.team;
