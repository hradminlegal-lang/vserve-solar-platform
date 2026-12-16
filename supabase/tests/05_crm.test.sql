-- Prompt 07: CRM tenancy (every new table), role rules, lost needs a reason, stage only by function.
begin;
create extension if not exists pgtap with schema extensions;
select plan(75);

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'owner@a.test'),
  ('10000000-0000-0000-0000-000000000003', 'sales@a.test'),
  ('10000000-0000-0000-0000-000000000004', 'engineer@a.test'),
  ('10000000-0000-0000-0000-000000000006', 'viewer@a.test'),
  ('20000000-0000-0000-0000-000000000001', 'owner@b.test'),
  ('90000000-0000-0000-0000-000000000001', 'staff@vserve.test');
update public.profiles set is_admin = true where id = '90000000-0000-0000-0000-000000000001';
insert into public.companies (id, type, legal_name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Alpha Solar Inc.', 'alpha'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'installer', 'Beta Solar Inc.', 'beta');
insert into public.company_members (company_id, profile_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000001', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000003', 'sales'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000004', 'engineer'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000006', 'viewer'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'owner');

-- One of everything in company A (as postgres).
insert into public.leads (id, company_id, full_name, value_centavos, assigned_to) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'R. Santos', 25000000, '10000000-0000-0000-0000-000000000003');
insert into public.leads (id, company_id, full_name) values
  ('22222222-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'B customer');
insert into public.campaigns (company_id, name, channel) values ('aaaaaaaa-0000-0000-0000-000000000000', 'December Meta', 'meta');
insert into public.tasks (company_id, lead_id, title, due_at) values ('aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'Call back', now());
insert into public.message_templates (company_id, name, channel, body) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Hello', 'sms', 'Hi {name}');
insert into public.messages (company_id, lead_id, channel, body, created_by) values ('aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'sms', 'Hi', '10000000-0000-0000-0000-000000000003');
insert into public.files (company_id, lead_id, kind, path, name, mime, size_bytes, uploaded_by) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'bill', 'aaaaaaaa-0000-0000-0000-000000000000/bill.jpg', 'bill.jpg', 'image/jpeg', 1000, '10000000-0000-0000-0000-000000000003');
insert into storage.objects (bucket_id, name) values ('company-files', 'aaaaaaaa-0000-0000-0000-000000000000/bill.jpg');

create function pg_temp.as_user(uid uuid, stmt text) returns int language plpgsql as $$
declare n int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  begin
    execute 'set local role authenticated';
    execute stmt;
    get diagnostics n = row_count;
    execute 'reset role';
  exception when insufficient_privilege then
    n := -1;
  end;
  execute 'reset role';
  return n;
end $$;
create function pg_temp.count_as(uid uuid, q text) returns bigint language plpgsql as $$
declare n bigint;
begin
  if uid is null then execute 'set local role anon';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
  execute q into n;
  execute 'reset role';
  return n;
end $$;
create function pg_temp.err_as(uid uuid, stmt text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute stmt; exception when others then m := sqlerrm; end;
  execute 'reset role';
  return m;
end $$;

-- ------------------------------------------------------------------ tenancy: every new table
create temp table crm_tables (t text);
insert into crm_tables values ('leads'), ('lead_events'), ('tasks'), ('messages'), ('message_templates'), ('files'), ('campaigns'), ('pipeline_settings');
grant select on crm_tables to authenticated, anon;

select ok((select rowsecurity from pg_tables where schemaname = 'public' and tablename = t), t || ' has RLS') from crm_tables order by t;
select cmp_ok(pg_temp.count_as('10000000-0000-0000-0000-000000000006', format('select count(*) from public.%I where company_id = %L', t, 'aaaaaaaa-0000-0000-0000-000000000000')),
  '>', 0::bigint, 'A viewer reads A ' || t) from crm_tables order by t;
select is(pg_temp.count_as('20000000-0000-0000-0000-000000000001', format('select count(*) from public.%I where company_id = %L', t, 'aaaaaaaa-0000-0000-0000-000000000000')),
  0::bigint, 'B cannot read A ' || t) from crm_tables order by t;
select is(pg_temp.count_as('90000000-0000-0000-0000-000000000001', format('select count(*) from public.%I where company_id = %L', t, 'aaaaaaaa-0000-0000-0000-000000000000')),
  0::bigint, 'VServe admin cannot read A ' || t || ' (customer data)') from crm_tables order by t;
select ok(not has_table_privilege('anon', 'public.' || t, 'select'), 'visitors cannot read ' || t) from crm_tables order by t;

-- ------------------------------------------------------------------ cross-tenant writes
select is(pg_temp.as_user('20000000-0000-0000-0000-000000000001', $q$update public.leads set full_name = 'x' where company_id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$),
  0, 'B cannot edit A leads');
select is(pg_temp.as_user('20000000-0000-0000-0000-000000000001', $q$insert into public.leads (company_id, full_name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'planted')$q$),
  -1, 'B cannot add leads to A');
select is(pg_temp.as_user('20000000-0000-0000-0000-000000000001', $q$insert into public.tasks (company_id, lead_id, title, due_at) values ('bbbbbbbb-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'steal', now())$q$),
  -1, 'B cannot attach a task to A''s lead');
select is(pg_temp.as_user('20000000-0000-0000-0000-000000000001', $q$insert into public.lead_events (company_id, lead_id, kind, body) values ('bbbbbbbb-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'note', 'x')$q$),
  -1, 'B cannot add events to A''s lead');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001', $q$select public.move_lead('11111111-0000-0000-0000-000000000001', 'contacted')$q$),
  'lead not found', 'B cannot move A''s lead');
select is(pg_temp.count_as('20000000-0000-0000-0000-000000000001', $q$select count(*) from storage.objects where bucket_id = 'company-files'$q$),
  0::bigint, 'B cannot read A''s lead files');
select is(pg_temp.as_user('20000000-0000-0000-0000-000000000001', $q$insert into storage.objects (bucket_id, name) values ('company-files', 'aaaaaaaa-0000-0000-0000-000000000000/x.jpg')$q$),
  -1, 'B cannot upload into A''s files');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000001', $q$update public.leads set assigned_to = '20000000-0000-0000-0000-000000000001' where id = '11111111-0000-0000-0000-000000000001'$q$),
  'assignee is not on this company team', 'leads can only be assigned within the team');

-- ------------------------------------------------------------------ roles (decisions 2026-12-16)
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000003', $q$insert into public.leads (company_id, full_name, source) values ('aaaaaaaa-0000-0000-0000-000000000000', 'Walk-in', 'walk_in')$q$),
  1, 'sales adds a lead');
select is((select count(*) from public.lead_events e join public.leads l on l.id = e.lead_id where l.full_name = 'Walk-in' and e.kind = 'created'),
  1::bigint, 'a new lead gets a "created" event');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000004', $q$insert into public.leads (company_id, full_name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'x')$q$),
  -1, 'engineer cannot add leads');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000004', $q$update public.leads set full_name = 'x' where id = '11111111-0000-0000-0000-000000000001'$q$),
  0, 'engineer cannot edit leads');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000004', $q$insert into public.lead_events (company_id, lead_id, kind, body) values ('aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'note', 'Roof is concrete')$q$),
  1, 'engineer adds a note');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000004', $q$insert into public.lead_events (company_id, lead_id, kind, body) values ('aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'call', 'x')$q$),
  -1, 'engineer cannot log calls');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000006', $q$insert into public.lead_events (company_id, lead_id, kind, body) values ('aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'note', 'x')$q$),
  -1, 'viewer cannot add notes');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000006', $q$select public.move_lead('11111111-0000-0000-0000-000000000001', 'contacted')$q$),
  'only owner, admin or sales can move leads', 'viewer cannot move leads');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004', $q$select public.move_lead('11111111-0000-0000-0000-000000000001', 'contacted')$q$),
  'only owner, admin or sales can move leads', 'engineer cannot move leads');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000003', $q$insert into public.lead_events (company_id, lead_id, kind, body) values ('aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'stage_changed', 'fake')$q$),
  -1, 'stage events come only from move_lead');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000003', $q$update public.message_templates set body = 'x'$q$),
  0, 'sales cannot change message templates');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000003', $q$update public.pipeline_settings set stage_sla_hours = '{}'$q$),
  0, 'sales cannot change SLAs');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000001', $q$update public.pipeline_settings set stage_sla_hours = '{"new": 1}' where company_id = 'aaaaaaaa-0000-0000-0000-000000000000'$q$),
  1, 'owner changes SLAs');

-- ------------------------------------------------------------------ stage rules
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000003', $q$update public.leads set stage = 'won' where id = '11111111-0000-0000-0000-000000000001'$q$),
  -1, 'stage cannot be written directly');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000003', $q$update public.leads set score = 100 where id = '11111111-0000-0000-0000-000000000001'$q$),
  -1, 'score cannot be written directly');
select is(pg_temp.as_user('10000000-0000-0000-0000-000000000003', $q$insert into public.leads (company_id, full_name, stage) values ('aaaaaaaa-0000-0000-0000-000000000000', 'x', 'won')$q$),
  -1, 'a new lead cannot start in a later stage');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', $q$select public.move_lead('11111111-0000-0000-0000-000000000001', 'lost')$q$),
  'a lost lead needs a reason', 'lost requires a reason');
select is((select stage::text from public.leads where id = '11111111-0000-0000-0000-000000000001'), 'new', 'stage unchanged after a refused move');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', $q$select public.move_lead('11111111-0000-0000-0000-000000000001', 'contacted', null, 'Called, interested')$q$),
  'ok', 'sales moves a lead');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', $q$select public.move_lead('11111111-0000-0000-0000-000000000001', 'lost', 'price', 'Too expensive')$q$),
  'ok', 'lost with a reason');
select is((select lost_reason::text from public.leads where id = '11111111-0000-0000-0000-000000000001'), 'price', 'reason stored');
select is((select count(*) from public.lead_events where lead_id = '11111111-0000-0000-0000-000000000001' and kind = 'stage_changed'),
  2::bigint, 'each move is on the timeline');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000001', $q$select public.move_lead('11111111-0000-0000-0000-000000000001', 'qualified')$q$),
  'ok', 'a lost lead can be reopened');
select is((select lost_reason from public.leads where id = '11111111-0000-0000-0000-000000000001'), null, 'reopening clears the lost reason');
select throws_ok($$update public.leads set lost_reason = 'price' where id = '11111111-0000-0000-0000-000000000001'$$,
  '23514', null, 'even the database owner cannot set a lost reason on an open lead');

select ok(exists (select 1 from public.pipeline_settings where company_id = 'aaaaaaaa-0000-0000-0000-000000000000' and stage_sla_hours ? 'new'),
  'companies get default pipeline settings');
select is((select value::text from public.settings where key = 'crm.score.hotMin'), '80', 'score thresholds are settings');

select * from finish();
rollback;
