-- Paste into Supabase dashboard > project xamio > SQL Editor > Run.
-- Only touches the 'growth' schema and gc_* functions.

create or replace function public.gc_delete_task(p_task_id bigint, p_actor text default null, p_via text default 'ui')
returns void language plpgsql security definer set search_path = growth, pg_temp as $$
declare before jsonb;
begin
  select to_jsonb(t) into before from growth.tasks t where task_id = p_task_id;
  delete from growth.tasks where task_id = p_task_id;
  perform growth.audit(p_actor, p_via, 'task', p_task_id::text, 'delete', before, null);
end $$;


-- reset: working tables := seed copies
create or replace function public.gc_reset(p_actor text default null)
returns jsonb language plpgsql security definer set search_path = growth, pg_temp as $$
begin
  truncate growth.event, growth.targets, growth.brands, growth.sponsor_contacts, growth.sponsor_campaigns,
    growth.sponsor_interactions, growth.brand_qualification, growth.partner_opportunities, growth.opportunity_history,
    growth.sponsor_activations, growth.campaigns_ext, growth.tasks, growth.payments, growth.assumptions,
    growth.decision_rules, growth.team, growth.pending_actions;
  insert into growth.event select * from growth.seed_event;
  insert into growth.targets select * from growth.seed_targets;
  insert into growth.brands select * from growth.seed_brands;
  insert into growth.sponsor_contacts select * from growth.seed_sponsor_contacts;
  insert into growth.sponsor_campaigns select * from growth.seed_sponsor_campaigns;
  insert into growth.sponsor_interactions select * from growth.seed_sponsor_interactions;
  insert into growth.brand_qualification select * from growth.seed_brand_qualification;
  insert into growth.partner_opportunities select * from growth.seed_partner_opportunities;
  insert into growth.opportunity_history select * from growth.seed_opportunity_history;
  insert into growth.sponsor_activations select * from growth.seed_sponsor_activations;
  insert into growth.campaigns_ext select * from growth.seed_campaigns_ext;
  insert into growth.tasks select * from growth.seed_tasks;
  insert into growth.payments select * from growth.seed_payments;
  insert into growth.assumptions select * from growth.seed_assumptions;
  insert into growth.decision_rules select * from growth.seed_decision_rules;
  insert into growth.team select * from growth.seed_team;
  update growth.settings set operating_at = '2025-04-20 23:59:59+05:30', stuck_idle_days = 7 where id = 1;
  perform setval(pg_get_serial_sequence('growth.opportunity_history','seq'), (select max(seq) from growth.opportunity_history));
  perform setval(pg_get_serial_sequence('growth.tasks','task_id'), greatest((select max(task_id) from growth.tasks), 1));
  perform setval(pg_get_serial_sequence('growth.payments','payment_id'), greatest((select max(payment_id) from growth.payments), 1));
  perform setval(pg_get_serial_sequence('growth.targets','seq'), (select max(seq) from growth.targets));
  perform setval(pg_get_serial_sequence('growth.brand_qualification','seq'), (select max(seq) from growth.brand_qualification));
  perform growth.audit(p_actor, 'ui', 'dataset', 'all', 'reset_to_seed', null, null);
  return jsonb_build_object('ok', true);
end $$;

-- import: replace raw working tables with an uploaded workbook (already parsed to JSON by the browser).
-- Keys are workbook sheet names lower-cased with spaces -> underscores. Cleaning views re-apply automatically.
create or replace function public.gc_import(p jsonb, p_actor text default null)
returns jsonb language plpgsql security definer set search_path = growth, pg_temp as $$
declare counts jsonb := '{}';
begin
  if p ? 'event' then
    truncate growth.event;
    insert into growth.event select * from jsonb_to_recordset(p->'event') as x(event_name text, history_start date, history_end date,
      event_starts_at timestamptz, event_ends_at timestamptz, timezone text, currency text, fictional boolean);
  end if;
  if p ? 'sponsor_interactions' then
    truncate growth.sponsor_interactions;
    insert into growth.sponsor_interactions(brand_name, contact_name, campaign_name, channel, event_type, outcome, summary, occurred_at,
      interaction_id, attempt_id, origin_interaction_id, brand_id, contact_id, sponsor_campaign_id, owner_id)
    select * from jsonb_to_recordset(p->'sponsor_interactions') as x(brand_name text, contact_name text, campaign_name text, channel text,
      event_type text, outcome text, summary text, occurred_at timestamptz, interaction_id text, attempt_id text, origin_interaction_id text,
      brand_id text, contact_id text, sponsor_campaign_id text, owner_id text);
    counts := counts || jsonb_build_object('sponsor_interactions', jsonb_array_length(p->'sponsor_interactions'));
  end if;
  if p ? 'opportunity_history' then
    truncate growth.opportunity_history;
    insert into growth.opportunity_history(opportunity_name, brand_name, stage, proposed_value_inr, confirmed_value_inr, owner_name,
      effective_at, history_id, opportunity_id, brand_id, owner_id, data_origin, via)
    select x.*, 'sourced', 'import' from jsonb_to_recordset(p->'opportunity_history') as x(opportunity_name text, brand_name text, stage text,
      proposed_value_inr numeric, confirmed_value_inr numeric, owner_name text, effective_at timestamptz, history_id text,
      opportunity_id text, brand_id text, owner_id text)
    order by x.effective_at, x.history_id;
    counts := counts || jsonb_build_object('opportunity_history', jsonb_array_length(p->'opportunity_history'));
  end if;
  if p ? 'partner_opportunities' then
    delete from growth.partner_opportunities where true;
    insert into growth.partner_opportunities(opportunity_name, brand_name, primary_contact_name, originating_campaign_name, support_type,
      created_at, opportunity_id, brand_id, primary_contact_id, sponsor_campaign_id)
    select distinct on (x.opportunity_id) x.* from jsonb_to_recordset(p->'partner_opportunities') as x(opportunity_name text, brand_name text,
      primary_contact_name text, originating_campaign_name text, support_type text, created_at timestamptz, opportunity_id text,
      brand_id text, primary_contact_id text, sponsor_campaign_id text);
    counts := counts || jsonb_build_object('partner_opportunities', jsonb_array_length(p->'partner_opportunities'));
  end if;
  if p ? 'brand_qualification' then
    truncate growth.brand_qualification;
    insert into growth.brand_qualification(brand_name, qualification_status, reason, source_campaign_name, effective_at, history_id, brand_id, sponsor_campaign_id)
    select x.* from jsonb_to_recordset(p->'brand_qualification') as x(brand_name text, qualification_status text, reason text,
      source_campaign_name text, effective_at timestamptz, history_id text, brand_id text, sponsor_campaign_id text)
    order by x.effective_at, x.history_id;
    counts := counts || jsonb_build_object('brand_qualification', jsonb_array_length(p->'brand_qualification'));
  end if;
  if p ? 'brands' then
    delete from growth.brands where true;
    insert into growth.brands(brand_name, industry, owner_name, created_at, brand_id, owner_id)
    select distinct on (x.brand_id) x.* from jsonb_to_recordset(p->'brands') as x(brand_name text, industry text, owner_name text,
      created_at timestamptz, brand_id text, owner_id text);
    counts := counts || jsonb_build_object('brands', jsonb_array_length(p->'brands'));
  end if;
  if p ? 'sponsor_contacts' then
    delete from growth.sponsor_contacts where true;
    insert into growth.sponsor_contacts(contact_name, job_title, brand_name, created_at, contact_id, brand_id)
    select distinct on (x.contact_id) x.* from jsonb_to_recordset(p->'sponsor_contacts') as x(contact_name text, job_title text,
      brand_name text, created_at timestamptz, contact_id text, brand_id text);
    counts := counts || jsonb_build_object('sponsor_contacts', jsonb_array_length(p->'sponsor_contacts'));
  end if;
  if p ? 'sponsor_campaigns' then
    delete from growth.sponsor_campaigns where true;
    insert into growth.sponsor_campaigns(campaign_name, channel, objective, audience, owner_name, planned_start_at, planned_end_at,
      created_at, sponsor_campaign_id, owner_id)
    select distinct on (x.sponsor_campaign_id) x.* from jsonb_to_recordset(p->'sponsor_campaigns') as x(campaign_name text, channel text,
      objective text, audience text, owner_name text, planned_start_at timestamptz, planned_end_at timestamptz, created_at timestamptz,
      sponsor_campaign_id text, owner_id text);
    counts := counts || jsonb_build_object('sponsor_campaigns', jsonb_array_length(p->'sponsor_campaigns'));
  end if;
  if p ? 'targets' then
    truncate growth.targets;
    insert into growth.targets(effective_at, qualified_brands_goal, confirmed_partnerships_goal, target_version)
    select * from jsonb_to_recordset(p->'targets') as x(effective_at timestamptz, qualified_brands_goal int, confirmed_partnerships_goal int, target_version text)
    order by 1;
    counts := counts || jsonb_build_object('targets', jsonb_array_length(p->'targets'));
  end if;
  if p ? 'sponsor_activations' then
    delete from growth.sponsor_activations where true;
    insert into growth.sponsor_activations(brand_name, opportunity_name, attendee_campaign_name, activation_note, linked_at, activation_id,
      brand_id, opportunity_id, attendee_campaign_id)
    select distinct on (x.activation_id) x.* from jsonb_to_recordset(p->'sponsor_activations') as x(brand_name text, opportunity_name text,
      attendee_campaign_name text, activation_note text, linked_at timestamptz, activation_id text, brand_id text, opportunity_id text,
      attendee_campaign_id text);
    counts := counts || jsonb_build_object('sponsor_activations', jsonb_array_length(p->'sponsor_activations'));
  end if;
  perform growth.audit(p_actor, 'ui', 'dataset', 'all', 'import_workbook', null, counts);
  return counts;
end $$;

-- lock down: every gc_* write is callable only by the API roles
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'gc\_%' loop
    execute format('revoke all on function %s from public', f.sig);
    execute format('grant execute on function %s to anon, authenticated, service_role', f.sig);
  end loop;
end $$;

-- snapshot current working tables as the immutable "original dataset" (run once after the first import)
create or replace function public.gc_snapshot_seed(p_token text)
returns jsonb language plpgsql security definer set search_path = growth, pg_temp as $$
begin
  if exists (select 1 from growth.seed_opportunity_history) then raise exception 'Seed already captured'; end if;
  if p_token is distinct from (select value from growth.app_secrets where key = 'seed_token') then raise exception 'Bad token'; end if;
  insert into growth.seed_event select * from growth.event;
  insert into growth.seed_targets select * from growth.targets;
  insert into growth.seed_brands select * from growth.brands;
  insert into growth.seed_sponsor_contacts select * from growth.sponsor_contacts;
  insert into growth.seed_sponsor_campaigns select * from growth.sponsor_campaigns;
  insert into growth.seed_sponsor_interactions select * from growth.sponsor_interactions;
  insert into growth.seed_brand_qualification select * from growth.brand_qualification;
  insert into growth.seed_partner_opportunities select * from growth.partner_opportunities;
  insert into growth.seed_opportunity_history select * from growth.opportunity_history;
  insert into growth.seed_sponsor_activations select * from growth.sponsor_activations;
  return jsonb_build_object('ok', true,
    'interactions', (select count(*) from growth.seed_sponsor_interactions),
    'opportunity_history', (select count(*) from growth.seed_opportunity_history));
end $$;
revoke all on function public.gc_snapshot_seed(text) from public;
grant execute on function public.gc_snapshot_seed(text) to anon, authenticated, service_role;
