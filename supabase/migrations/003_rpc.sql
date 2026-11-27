-- RPC layer. The Next.js server calls these with a server-only key.
-- Reads: public.gc_sql runs ONE select, as role gc_reader (SELECT on clean views only),
--        inside a subquery wrapper (so no DML / multiple statements), 500-row cap, 3 s timeout.
-- Writes: specific functions only; each writes an audit_log row.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'gc_reader') then
    create role gc_reader nologin;
  end if;
end $$;
grant gc_reader to postgres;
grant usage on schema growth to gc_reader;
grant select on
  growth.v_interactions, growth.v_qualification_history, growth.v_opportunity_history,
  growth.v_brand_qualification, growth.v_targets, growth.v_opportunities, growth.v_stuck_deals,
  growth.v_attempts, growth.v_campaigns, growth.v_campaign_kpis, growth.v_funnel_by_campaign,
  growth.v_funnel, growth.v_targets_vs_actuals, growth.v_weekly_trend, growth.v_changes_7d,
  growth.v_payments, growth.v_tasks, growth.v_brands, growth.v_activations, growth.v_assumptions,
  growth.v_decision_rules, growth.v_audit_log, growth.v_settings, growth.v_event, growth.v_contacts, growth.v_team
to gc_reader;
grant select on growth.settings to gc_reader;
grant execute on function growth.asof(), growth.channel_class(text), growth.opp_state_asof(timestamptz),
  growth.brand_qual_asof(timestamptz), growth.targets_asof(timestamptz) to gc_reader;

-- executor (owned by gc_reader, so it can only see what gc_reader can see)
create or replace function public.gc_sql(q text, as_of timestamptz default null, max_rows int default 500)
returns jsonb
language plpgsql security definer
set search_path = growth, pg_temp
set statement_timeout = '3s'
as $$
declare
  cleaned text := btrim(q);
  out jsonb;
begin
  -- strip one trailing semicolon; anything else that looks like a second statement is refused
  cleaned := regexp_replace(cleaned, ';\s*$', '');
  if cleaned ~ ';' then raise exception 'Only a single statement is allowed'; end if;
  if cleaned !~* '^\s*(select|with)\s' then raise exception 'Only SELECT queries are allowed'; end if;
  if cleaned ~* '\m(insert|update|delete|merge|truncate|drop|alter|create|grant|revoke|copy|call|do|vacuum|set|reset|lock|listen|notify|prepare|execute|refresh|security|pg_sleep|pg_read|lo_import|dblink)\M'
    then raise exception 'Query contains a disallowed keyword'; end if;
  perform set_config('gc.as_of', coalesce(as_of, (select operating_at from growth.settings where id = 1))::text, true);
  execute format('select coalesce(jsonb_agg(t), ''[]''::jsonb) from (select * from (%s) as q limit %s) t',
                 cleaned, least(greatest(coalesce(max_rows, 500), 1), 500))
    into out;
  return out;
end $$;
alter function public.gc_sql(text, timestamptz, int) owner to gc_reader;
revoke all on function public.gc_sql(text, timestamptz, int) from public;
grant execute on function public.gc_sql(text, timestamptz, int) to anon, authenticated, service_role;

-- ---------------------------------------------------------------- helpers
create or replace function growth.audit(p_actor text, p_via text, p_entity text, p_id text, p_action text, p_before jsonb, p_after jsonb)
returns void language sql as $$
  insert into growth.audit_log(actor, via, entity, entity_id, action, before, after)
  values (coalesce(p_actor,'anonymous'), coalesce(p_via,'ui'), p_entity, p_id, p_action, p_before, p_after)
$$;

create or replace function growth.op_at() returns timestamptz language sql stable as $$
  select operating_at from growth.settings where id = 1
$$;

-- ---------------------------------------------------------------- writes

-- stage change = INSERT a new full-state history row (history is never mutated)
create or replace function public.gc_stage_change(p_opportunity_id text, p_stage text,
  p_proposed numeric default null, p_confirmed numeric default null,
  p_actor text default null, p_via text default 'ui', p_note text default null)
returns jsonb language plpgsql security definer set search_path = growth, pg_temp as $$
declare cur record; new_row growth.opportunity_history; o record; v_conf numeric;
begin
  if p_stage not in ('prospecting','contacted','proposal_sent','negotiating','partner_confirmed','lost','withdrawn') then
    raise exception 'Unknown stage %', p_stage; end if;
  select * into o from growth.partner_opportunities where opportunity_id = p_opportunity_id;
  if not found then raise exception 'Unknown opportunity %', p_opportunity_id; end if;
  select * into cur from growth.opp_state_asof('infinity') s where s.opportunity_id = p_opportunity_id;
  v_conf := case when p_stage = 'partner_confirmed'
                 then coalesce(p_confirmed, nullif(cur.confirmed_value_inr, 0), p_proposed, cur.proposed_value_inr, 0)
                 else 0 end;
  insert into growth.opportunity_history(opportunity_name, brand_name, stage, proposed_value_inr, confirmed_value_inr,
    owner_name, effective_at, history_id, opportunity_id, brand_id, owner_id, data_origin, created_by, via)
  values (o.opportunity_name, o.brand_name, p_stage, coalesce(p_proposed, cur.proposed_value_inr, 0), v_conf,
    cur.owner_name, greatest(growth.op_at(), coalesce(cur.effective_at, growth.op_at())),
    'UH' || to_char(clock_timestamp(), 'YYMMDDHH24MISSUS'), p_opportunity_id, o.brand_id, cur.owner_id,
    'user_entered', coalesce(p_actor, 'anonymous'), p_via)
  returning * into new_row;
  perform growth.audit(p_actor, p_via, 'opportunity', p_opportunity_id, 'stage_change',
    jsonb_build_object('stage', cur.stage, 'proposed_value_inr', cur.proposed_value_inr, 'confirmed_value_inr', cur.confirmed_value_inr),
    jsonb_build_object('stage', p_stage, 'proposed_value_inr', new_row.proposed_value_inr, 'confirmed_value_inr', v_conf, 'note', p_note));
  return to_jsonb(new_row);
end $$;

create or replace function public.gc_upsert_campaign(p jsonb, p_actor text default null, p_via text default 'ui')
returns jsonb language plpgsql security definer set search_path = growth, pg_temp as $$
declare before jsonb; r growth.campaigns_ext; v_id text := nullif(p->>'campaign_id','');
begin
  if v_id is null then
    select 'N' || lpad((coalesce(max(substring(campaign_id from 2)::int), 0) + 1)::text, 2, '0') into v_id
    from growth.campaigns_ext where campaign_id ~ '^N\d+$';
  end if;
  select to_jsonb(c) into before from growth.campaigns_ext c where campaign_id = v_id;
  insert into growth.campaigns_ext as c (campaign_id, campaign_name, channel, season, strategy_code, channel_class, track,
    status, owner_id, owner_name, budget_inr, spend_inr, target_meetings, target_deals, kpi_name, kpi_target, kpi_actual,
    start_date, end_date, notes, data_origin, created_by, updated_at)
  values (v_id, coalesce(p->>'campaign_name', before->>'campaign_name', 'Untitled campaign'),
    coalesce(p->>'channel', before->>'channel'), coalesce((p->>'season')::int, (before->>'season')::int, 2026),
    coalesce(p->>'strategy_code', before->>'strategy_code'), coalesce(p->>'channel_class', before->>'channel_class', 'new'),
    coalesce(p->>'track', before->>'track'), coalesce(p->>'status', before->>'status', 'planned'),
    coalesce(p->>'owner_id', before->>'owner_id'), coalesce(p->>'owner_name', before->>'owner_name'),
    coalesce((p->>'budget_inr')::numeric, (before->>'budget_inr')::numeric),
    coalesce((p->>'spend_inr')::numeric, (before->>'spend_inr')::numeric),
    coalesce((p->>'target_meetings')::int, (before->>'target_meetings')::int),
    coalesce((p->>'target_deals')::int, (before->>'target_deals')::int),
    coalesce(p->>'kpi_name', before->>'kpi_name'), coalesce((p->>'kpi_target')::numeric, (before->>'kpi_target')::numeric),
    case when p ? 'kpi_actual' then (p->>'kpi_actual')::numeric else (before->>'kpi_actual')::numeric end,
    coalesce((p->>'start_date')::date, (before->>'start_date')::date), coalesce((p->>'end_date')::date, (before->>'end_date')::date),
    coalesce(p->>'notes', before->>'notes'),
    case when before is null then 'user_entered' else 'user_entered' end, coalesce(p_actor,'anonymous'), now())
  on conflict (campaign_id) do update set campaign_name = excluded.campaign_name, channel = excluded.channel,
    season = excluded.season, strategy_code = excluded.strategy_code, channel_class = excluded.channel_class,
    track = excluded.track, status = excluded.status, owner_id = excluded.owner_id, owner_name = excluded.owner_name,
    budget_inr = excluded.budget_inr, spend_inr = excluded.spend_inr, target_meetings = excluded.target_meetings,
    target_deals = excluded.target_deals, kpi_name = excluded.kpi_name, kpi_target = excluded.kpi_target,
    kpi_actual = excluded.kpi_actual, start_date = excluded.start_date, end_date = excluded.end_date,
    notes = excluded.notes, data_origin = excluded.data_origin, created_by = excluded.created_by, updated_at = now()
  returning * into r;
  perform growth.audit(p_actor, p_via, 'campaign', v_id, case when before is null then 'create' else 'update' end, before, to_jsonb(r));
  return to_jsonb(r);
end $$;

create or replace function public.gc_upsert_task(p jsonb, p_actor text default null, p_via text default 'ui')
returns jsonb language plpgsql security definer set search_path = growth, pg_temp as $$
declare before jsonb; r growth.tasks; v_id bigint := nullif(p->>'task_id','')::bigint; v_owner_name text;
begin
  v_owner_name := coalesce(p->>'owner_name', (select owner_name from growth.team where owner_id = p->>'owner_id'));
  if v_id is not null then select to_jsonb(t) into before from growth.tasks t where task_id = v_id; end if;
  if before is null then
    insert into growth.tasks(title, description, campaign_id, opportunity_id, brand_id, owner_id, owner_name, due_date,
      status, priority, source, approved_by, data_origin, created_by)
    values (coalesce(p->>'title','Untitled task'), p->>'description', p->>'campaign_id', p->>'opportunity_id', p->>'brand_id',
      p->>'owner_id', v_owner_name, (p->>'due_date')::date, coalesce(p->>'status','todo'), coalesce(p->>'priority','medium'),
      coalesce(p->>'source','manual'), p->>'approved_by', 'user_entered', coalesce(p_actor,'anonymous'))
    returning * into r;
  else
    update growth.tasks set
      title = coalesce(p->>'title', title), description = coalesce(p->>'description', description),
      campaign_id = case when p ? 'campaign_id' then p->>'campaign_id' else campaign_id end,
      opportunity_id = case when p ? 'opportunity_id' then p->>'opportunity_id' else opportunity_id end,
      brand_id = case when p ? 'brand_id' then p->>'brand_id' else brand_id end,
      owner_id = coalesce(p->>'owner_id', owner_id), owner_name = coalesce(v_owner_name, owner_name),
      due_date = case when p ? 'due_date' then (p->>'due_date')::date else due_date end,
      status = coalesce(p->>'status', status), priority = coalesce(p->>'priority', priority), updated_at = now()
    where task_id = v_id returning * into r;
  end if;
  perform growth.audit(p_actor, p_via, 'task', r.task_id::text, case when before is null then 'create' else 'update' end, before, to_jsonb(r));
  return to_jsonb(r);
end $$;

create or replace function public.gc_delete_task(p_task_id bigint, p_actor text default null, p_via text default 'ui')
returns void language plpgsql security definer set search_path = growth, pg_temp as $$
declare before jsonb;
begin
  select to_jsonb(t) into before from growth.tasks t where task_id = p_task_id;
  delete from growth.tasks where task_id = p_task_id;
  perform growth.audit(p_actor, p_via, 'task', p_task_id::text, 'delete', before, null);
end $$;

create or replace function public.gc_log_payment(p jsonb, p_actor text default null, p_via text default 'ui')
returns jsonb language plpgsql security definer set search_path = growth, pg_temp as $$
declare before jsonb; r growth.payments; v_id bigint := nullif(p->>'payment_id','')::bigint;
begin
  if v_id is not null then select to_jsonb(x) into before from growth.payments x where payment_id = v_id; end if;
  if before is null then
    insert into growth.payments(opportunity_id, tranche, amount_due, due_date, amount_received, received_at, data_origin, note, created_by)
    values (p->>'opportunity_id', coalesce((p->>'tranche')::int, 1), coalesce((p->>'amount_due')::numeric, (p->>'amount_received')::numeric, 0),
      (p->>'due_date')::date, (p->>'amount_received')::numeric,
      case when p->>'amount_received' is not null then coalesce((p->>'received_at')::timestamptz, growth.op_at()) end,
      'user_entered', p->>'note', coalesce(p_actor,'anonymous'))
    returning * into r;
  else
    update growth.payments set amount_received = (p->>'amount_received')::numeric,
      received_at = case when p->>'amount_received' is null then null else coalesce((p->>'received_at')::timestamptz, growth.op_at()) end,
      note = coalesce(p->>'note', note), data_origin = 'user_entered', created_by = coalesce(p_actor,'anonymous'), updated_at = now()
    where payment_id = v_id returning * into r;
  end if;
  perform growth.audit(p_actor, p_via, 'payment', r.payment_id::text, case when before is null then 'create' else 'log_receipt' end, before, to_jsonb(r));
  return to_jsonb(r);
end $$;

create or replace function public.gc_set_assumption(p_key text, p_value numeric, p_actor text default null, p_via text default 'ui')
returns jsonb language plpgsql security definer set search_path = growth, pg_temp as $$
declare before jsonb; r growth.assumptions;
begin
  select to_jsonb(a) into before from growth.assumptions a where key = p_key;
  if before is null then raise exception 'Unknown assumption %', p_key; end if;
  update growth.assumptions set value = p_value, updated_by = coalesce(p_actor,'anonymous'), updated_at = now()
  where key = p_key returning * into r;
  perform growth.audit(p_actor, p_via, 'assumption', p_key, 'update', before, to_jsonb(r));
  return to_jsonb(r);
end $$;

create or replace function public.gc_set_rule(p jsonb, p_actor text default null, p_via text default 'ui')
returns jsonb language plpgsql security definer set search_path = growth, pg_temp as $$
declare before jsonb; r growth.decision_rules;
begin
  select to_jsonb(d) into before from growth.decision_rules d where rule_id = p->>'rule_id';
  if before is null then raise exception 'Unknown rule %', p->>'rule_id'; end if;
  update growth.decision_rules set
    scale_at = case when p ? 'scale_at' then (p->>'scale_at')::numeric else scale_at end,
    hold_at = case when p ? 'hold_at' then (p->>'hold_at')::numeric else hold_at end,
    stop_below = case when p ? 'stop_below' then (p->>'stop_below')::numeric else stop_below end,
    min_n = coalesce((p->>'min_n')::int, min_n),
    data_origin = 'user_entered', updated_by = coalesce(p_actor,'anonymous'), updated_at = now()
  where rule_id = p->>'rule_id' returning * into r;
  perform growth.audit(p_actor, p_via, 'decision_rule', r.rule_id, 'update', before, to_jsonb(r));
  return to_jsonb(r);
end $$;

-- new target version (targets are versioned, never edited in place)
create or replace function public.gc_set_target(p_qualified int, p_confirmed int, p_label text default null,
  p_actor text default null, p_via text default 'ui')
returns jsonb language plpgsql security definer set search_path = growth, pg_temp as $$
declare before jsonb; r growth.targets;
begin
  select to_jsonb(t) into before from growth.targets_asof('infinity') t;
  insert into growth.targets(effective_at, qualified_brands_goal, confirmed_partnerships_goal, target_version, data_origin, created_by)
  values (growth.op_at(), p_qualified, p_confirmed, coalesce(p_label, 'User revision'), 'user_entered', coalesce(p_actor,'anonymous'))
  returning * into r;
  perform growth.audit(p_actor, p_via, 'target', r.seq::text, 'new_version', before, to_jsonb(r));
  return to_jsonb(r);
end $$;

create or replace function public.gc_add_brand(p jsonb, p_actor text default null, p_via text default 'ui')
returns jsonb language plpgsql security definer set search_path = growth, pg_temp as $$
declare r growth.brands; v_id text;
begin
  select 'U' || lpad((count(*) + 1)::text, 3, '0') into v_id from growth.brands where brand_id like 'U%';
  insert into growth.brands(brand_name, industry, owner_name, created_at, brand_id, owner_id, data_origin, created_by)
  values (p->>'brand_name', p->>'industry', (select owner_name from growth.team where owner_id = p->>'owner_id'),
    growth.op_at(), v_id, p->>'owner_id', 'user_entered', coalesce(p_actor,'anonymous'))
  returning * into r;
  insert into growth.brand_qualification(brand_name, qualification_status, reason, source_campaign_name, effective_at, history_id, brand_id, sponsor_campaign_id, data_origin, created_by)
  values (r.brand_name, coalesce(p->>'qualification_status','unreviewed'), coalesce(p->>'reason','Added by user'),
    null, growth.op_at(), 'UQ' || to_char(clock_timestamp(), 'YYMMDDHH24MISSUS'), v_id, p->>'campaign_id', 'user_entered', coalesce(p_actor,'anonymous'));
  perform growth.audit(p_actor, p_via, 'brand', v_id, 'create', null, to_jsonb(r));
  return to_jsonb(r);
end $$;

-- new opportunity for a brand (used for 2026 deals)
create or replace function public.gc_add_opportunity(p jsonb, p_actor text default null, p_via text default 'ui')
returns jsonb language plpgsql security definer set search_path = growth, pg_temp as $$
declare v_id text; b record; r growth.partner_opportunities;
begin
  select * into b from growth.brands where brand_id = p->>'brand_id';
  if not found then raise exception 'Unknown brand %', p->>'brand_id'; end if;
  select 'UO' || lpad((count(*) + 1)::text, 3, '0') into v_id from growth.partner_opportunities where opportunity_id like 'UO%';
  insert into growth.partner_opportunities(opportunity_name, brand_name, primary_contact_name, originating_campaign_name,
    support_type, created_at, opportunity_id, brand_id, primary_contact_id, sponsor_campaign_id, data_origin, created_by)
  values (b.brand_name || ' ' || coalesce(p->>'label','festival partnership'), b.brand_name, null,
    (select campaign_name from growth.v_campaigns where campaign_id = p->>'campaign_id'),
    coalesce(p->>'support_type','cash'), growth.op_at(), v_id, b.brand_id, null, p->>'campaign_id', 'user_entered', coalesce(p_actor,'anonymous'))
  returning * into r;
  insert into growth.opportunity_history(opportunity_name, brand_name, stage, proposed_value_inr, confirmed_value_inr, owner_name,
    effective_at, history_id, opportunity_id, brand_id, owner_id, data_origin, created_by, via)
  values (r.opportunity_name, r.brand_name, 'prospecting', coalesce((p->>'proposed_value_inr')::numeric, 0), 0,
    (select owner_name from growth.team where owner_id = coalesce(p->>'owner_id', b.owner_id)), growth.op_at(),
    'UH' || to_char(clock_timestamp(), 'YYMMDDHH24MISSUS'), v_id, b.brand_id, coalesce(p->>'owner_id', b.owner_id),
    'user_entered', coalesce(p_actor,'anonymous'), p_via);
  perform growth.audit(p_actor, p_via, 'opportunity', v_id, 'create', null, to_jsonb(r));
  return to_jsonb(r);
end $$;

create or replace function public.gc_set_settings(p jsonb, p_actor text default null, p_via text default 'ui')
returns jsonb language plpgsql security definer set search_path = growth, pg_temp as $$
declare before jsonb; r growth.settings;
begin
  select to_jsonb(s) into before from growth.settings s where id = 1;
  update growth.settings set
    operating_at = coalesce((p->>'operating_at')::timestamptz, operating_at),
    stuck_idle_days = coalesce((p->>'stuck_idle_days')::int, stuck_idle_days)
  where id = 1 returning * into r;
  perform growth.audit(p_actor, p_via, 'settings', '1', 'update', before, to_jsonb(r));
  return to_jsonb(r);
end $$;

-- pending copilot actions (proposal is stored server-side; approval executes it)
create or replace function public.gc_pending_action(p_kind text, p_payload jsonb, p_thread uuid default null)
returns jsonb language sql security definer set search_path = growth, pg_temp as $$
  insert into growth.pending_actions(kind, payload, thread_id) values (p_kind, p_payload, p_thread) returning to_jsonb(pending_actions.*)
$$;
create or replace function public.gc_decide_action(p_action_id uuid, p_approve boolean, p_actor text default null)
returns jsonb language plpgsql security definer set search_path = growth, pg_temp as $$
declare a growth.pending_actions;
begin
  update growth.pending_actions set status = case when p_approve then 'approved' else 'rejected' end,
    decided_at = now(), decided_by = coalesce(p_actor,'anonymous')
  where action_id = p_action_id and status = 'pending' returning * into a;
  if not found then raise exception 'Action not found or already decided'; end if;
  return to_jsonb(a);
end $$;

-- chat persistence
create or replace function public.gc_chat_save(p_thread uuid, p_title text, p_messages jsonb, p_tool_calls jsonb default '[]')
returns uuid language plpgsql security definer set search_path = growth, pg_temp as $$
declare v uuid := p_thread; m jsonb; c jsonb;
begin
  if v is null then insert into growth.chat_threads(title) values (left(coalesce(p_title,'New thread'), 120)) returning thread_id into v;
  else update growth.chat_threads set updated_at = now() where thread_id = v;
       if not found then insert into growth.chat_threads(thread_id, title) values (v, left(coalesce(p_title,'New thread'), 120)); end if;
  end if;
  for m in select * from jsonb_array_elements(coalesce(p_messages,'[]')) loop
    insert into growth.chat_messages(thread_id, role, content) values (v, m->>'role', m->'content');
  end loop;
  for c in select * from jsonb_array_elements(coalesce(p_tool_calls,'[]')) loop
    insert into growth.chat_tool_calls(thread_id, tool, args, result, ms) values (v, c->>'tool', c->'args', c->'result', (c->>'ms')::int);
  end loop;
  return v;
end $$;
create or replace function public.gc_chat_load(p_thread uuid)
returns jsonb language sql security definer set search_path = growth, pg_temp as $$
  select jsonb_build_object(
    'thread', (select to_jsonb(t) from growth.chat_threads t where thread_id = p_thread),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('role', role, 'content', content, 'at', created_at) order by message_id)
                 from growth.chat_messages where thread_id = p_thread), '[]'),
    'tool_calls', coalesce((select jsonb_agg(jsonb_build_object('tool', tool, 'args', args, 'result', result, 'ms', ms, 'at', created_at) order by call_id)
                 from growth.chat_tool_calls where thread_id = p_thread), '[]'))
$$;
create or replace function public.gc_chat_threads()
returns jsonb language sql security definer set search_path = growth, pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by updated_at desc), '[]') from (select * from growth.chat_threads order by updated_at desc limit 30) t
$$;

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

-- card status lookup for persisted chat threads
create or replace view growth.v_pending_actions as select action_id, kind, status, decided_by, decided_at from growth.pending_actions;
grant select on growth.v_pending_actions to gc_reader;
-- Supabase's safeupdate extension rejects DELETE without WHERE for API roles; gc_import uses "where true".
