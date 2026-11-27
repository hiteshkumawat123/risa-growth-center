-- RISA Sponsorship Growth Center: schema
-- All app objects live in schema "growth". The web app talks to it only through
-- public.gc_* RPC functions (security definer), so nothing in "growth" is exposed via PostgREST.

create schema if not exists growth;

-- ---------------------------------------------------------------- raw tables (working copy)
-- Column names follow the workbook exactly. Raw tables keep the duplicate retry rows;
-- cleaning happens in views (dedupe by stable ID).

create table growth.event (
  event_name text, history_start date, history_end date,
  event_starts_at timestamptz, event_ends_at timestamptz,
  timezone text, currency text, fictional boolean
);

create table growth.targets (
  effective_at timestamptz not null, qualified_brands_goal int not null,
  confirmed_partnerships_goal int not null, target_version text not null,
  data_origin text not null default 'sourced', created_by text, seq bigserial
);

create table growth.brands (
  brand_name text, industry text, owner_name text, created_at timestamptz,
  brand_id text primary key, owner_id text,
  data_origin text not null default 'sourced', created_by text
);

create table growth.sponsor_contacts (
  contact_name text, job_title text, brand_name text, created_at timestamptz,
  contact_id text primary key, brand_id text, data_origin text not null default 'sourced'
);

create table growth.sponsor_campaigns (
  campaign_name text, channel text, objective text, audience text, owner_name text,
  planned_start_at timestamptz, planned_end_at timestamptz, created_at timestamptz,
  sponsor_campaign_id text primary key, owner_id text
);

create table growth.sponsor_interactions (
  brand_name text, contact_name text, campaign_name text, channel text, event_type text,
  outcome text, summary text, occurred_at timestamptz, interaction_id text not null,
  attempt_id text, origin_interaction_id text, brand_id text, contact_id text,
  sponsor_campaign_id text, owner_id text, row_no bigserial
);

create table growth.brand_qualification (
  brand_name text, qualification_status text, reason text, source_campaign_name text,
  effective_at timestamptz, history_id text not null, brand_id text, sponsor_campaign_id text,
  data_origin text not null default 'sourced', created_by text, seq bigserial
);

create table growth.partner_opportunities (
  opportunity_name text, brand_name text, primary_contact_name text,
  originating_campaign_name text, support_type text, created_at timestamptz,
  opportunity_id text primary key, brand_id text, primary_contact_id text,
  sponsor_campaign_id text, data_origin text not null default 'sourced', created_by text
);

create table growth.opportunity_history (
  opportunity_name text, brand_name text, stage text not null, proposed_value_inr numeric,
  confirmed_value_inr numeric, owner_name text, effective_at timestamptz not null,
  history_id text not null, opportunity_id text not null, brand_id text, owner_id text,
  data_origin text not null default 'sourced', created_by text, via text,
  recorded_at timestamptz not null default now(), seq bigserial
);
create index on growth.opportunity_history (opportunity_id, effective_at desc, seq desc);

create table growth.sponsor_activations (
  brand_name text, opportunity_name text, attendee_campaign_name text, activation_note text,
  linked_at timestamptz, activation_id text primary key, brand_id text, opportunity_id text,
  attendee_campaign_id text
);

-- ---------------------------------------------------------------- app tables

create table growth.settings (
  id int primary key default 1 check (id = 1),
  operating_at timestamptz not null default '2025-04-20 23:59:59+05:30',
  stuck_idle_days int not null default 7,
  fest_start_at timestamptz not null default '2025-04-12 10:00:00+05:30'
);

create table growth.team (
  owner_id text primary key, owner_name text not null, role text
);

create table growth.campaigns_ext (
  campaign_id text primary key,
  campaign_name text not null,
  channel text,
  season int not null,
  strategy_code text,
  channel_class text,           -- cold | warm | inbound | new
  track text,                   -- A (brand terms) | B (local slots) | n/a
  status text not null default 'active' check (status in ('planned','active','paused','stopped','completed')),
  owner_id text, owner_name text,
  budget_inr numeric, spend_inr numeric,
  target_meetings int, target_deals int,
  kpi_name text, kpi_target numeric, kpi_actual numeric,
  start_date date, end_date date, notes text,
  data_origin text not null default 'simulated',
  created_by text, updated_at timestamptz not null default now()
);

create table growth.tasks (
  task_id bigserial primary key,
  title text not null, description text,
  campaign_id text, opportunity_id text, brand_id text,
  owner_id text, owner_name text, due_date date,
  status text not null default 'todo' check (status in ('todo','doing','done','blocked')),
  priority text not null default 'medium' check (priority in ('low','medium','high')),
  source text not null default 'manual' check (source in ('manual','copilot','seed')),
  approved_by text, data_origin text not null default 'user_entered',
  created_by text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table growth.payments (
  payment_id bigserial primary key,
  opportunity_id text not null, tranche int not null default 1,
  amount_due numeric not null, due_date date,
  amount_received numeric, received_at timestamptz,
  data_origin text not null default 'simulated', note text,
  created_by text, updated_at timestamptz not null default now()
);

create table growth.assumptions (
  key text primary key, label text not null, value numeric not null, unit text,
  min_value numeric, max_value numeric, step numeric,
  basis text, sensitivity text, decisions_affected text,
  data_origin text not null default 'assumption', updated_by text, updated_at timestamptz not null default now()
);

create table growth.decision_rules (
  rule_id text primary key,
  scope_type text not null check (scope_type in ('campaign','strategy','budget')),
  scope_id text not null, metric text not null, metric_label text, unit text,
  min_n int not null default 0,
  scale_at numeric, hold_at numeric, stop_below numeric,
  check_by text, action_scale text, action_hold text, action_change text, action_stop text,
  data_origin text not null default 'assumption', updated_by text, updated_at timestamptz not null default now()
);

create table growth.audit_log (
  audit_id bigserial primary key, at timestamptz not null default now(),
  actor text, via text, entity text, entity_id text, action text,
  before jsonb, after jsonb
);

create table growth.chat_threads (
  thread_id uuid primary key default gen_random_uuid(),
  title text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table growth.chat_messages (
  message_id bigserial primary key, thread_id uuid references growth.chat_threads on delete cascade,
  role text not null, content jsonb not null, created_at timestamptz not null default now()
);
create table growth.chat_tool_calls (
  call_id bigserial primary key, thread_id uuid references growth.chat_threads on delete cascade,
  tool text not null, args jsonb, result jsonb, ms int, created_at timestamptz not null default now()
);

-- Proposed copilot actions waiting for a human click
create table growth.pending_actions (
  action_id uuid primary key default gen_random_uuid(),
  thread_id uuid, kind text not null, payload jsonb not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(), decided_at timestamptz, decided_by text
);

-- ---------------------------------------------------------------- immutable seed copies
create table growth.seed_event (like growth.event);
create table growth.seed_targets (like growth.targets);
create table growth.seed_brands (like growth.brands);
create table growth.seed_sponsor_contacts (like growth.sponsor_contacts);
create table growth.seed_sponsor_campaigns (like growth.sponsor_campaigns);
create table growth.seed_sponsor_interactions (like growth.sponsor_interactions);
create table growth.seed_brand_qualification (like growth.brand_qualification);
create table growth.seed_partner_opportunities (like growth.partner_opportunities);
create table growth.seed_opportunity_history (like growth.opportunity_history);
create table growth.seed_sponsor_activations (like growth.sponsor_activations);
create table growth.seed_campaigns_ext (like growth.campaigns_ext);
create table growth.seed_tasks (like growth.tasks);
create table growth.seed_payments (like growth.payments);
create table growth.seed_assumptions (like growth.assumptions);
create table growth.seed_decision_rules (like growth.decision_rules);
create table growth.seed_team (like growth.team);

-- lock the schema down: only the owner and the gc_* functions touch it
revoke all on schema growth from public, anon, authenticated;
alter default privileges in schema growth revoke all on tables from public, anon, authenticated;
