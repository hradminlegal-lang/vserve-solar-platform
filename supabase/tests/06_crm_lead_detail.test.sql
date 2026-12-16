-- Prompt 07 part 2: score computed on the server, tasks, timeline, bill-read limit.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000003', 'sales@a.test'),
  ('10000000-0000-0000-0000-000000000004', 'engineer@a.test'),
  ('20000000-0000-0000-0000-000000000001', 'owner@b.test');
insert into public.companies (id, type, legal_name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Alpha Solar Inc.', 'alpha'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'installer', 'Beta Solar Inc.', 'beta');
insert into public.company_members (company_id, profile_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000003', 'sales'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000004', 'engineer'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'owner');
insert into public.leads (id, company_id, full_name) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'R. Santos');

create function pg_temp.err_as(uid uuid, stmt text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute stmt; exception when others then m := sqlerrm; end;
  execute 'reset role';
  return m;
end $$;

-- ------------------------------------------------------------------ score
select is((select score from public.leads where id = '11111111-0000-0000-0000-000000000001'), 0::smallint, 'no checks met: 0');
update public.leads set monthly_bill_centavos = 900000 where id = '11111111-0000-0000-0000-000000000001';
select is((select score from public.leads where id = '11111111-0000-0000-0000-000000000001'), 20::smallint, 'bill data: 20');
update public.leads set occupancy = 'owner', timeline_months = 3 where id = '11111111-0000-0000-0000-000000000001';
select is((select score from public.leads where id = '11111111-0000-0000-0000-000000000001'), 60::smallint, 'owner + timeline 3 months: 60');
update public.leads set budget_centavos = 15000000, estimate_low_centavos = 18000000 where id = '11111111-0000-0000-0000-000000000001';
select is((select score from public.leads where id = '11111111-0000-0000-0000-000000000001'), 60::smallint, 'budget below the estimate does not count');
update public.leads set budget_centavos = 20000000, roof_suitable = true where id = '11111111-0000-0000-0000-000000000001';
select is((select score from public.leads where id = '11111111-0000-0000-0000-000000000001'), 100::smallint, 'all five checks: 100');
update public.leads set timeline_months = 4, occupancy = 'tenant' where id = '11111111-0000-0000-0000-000000000001';
select is((select score from public.leads where id = '11111111-0000-0000-0000-000000000001'), 60::smallint, 'tenant and a 4-month timeline drop it to 60');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003',
  $q$update public.leads set score = 100 where id = '11111111-0000-0000-0000-000000000001'$q$),
  'permission denied for table leads', 'nobody writes the score');
update public.settings set value = '10' where key = 'crm.score.pointsPerCheck';
update public.leads set city = 'Bacoor' where id = '11111111-0000-0000-0000-000000000001';
select is((select score from public.leads where id = '11111111-0000-0000-0000-000000000001'), 30::smallint, 'points per check come from settings');

-- ------------------------------------------------------------------ tasks
insert into public.tasks (id, company_id, lead_id, title, due_at) values
  ('33333333-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'Call back', '2026-12-20 09:00+08'),
  ('33333333-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'Send proposal', '2026-12-18 09:00+08');
select is((select next_task_at from public.leads where id = '11111111-0000-0000-0000-000000000001'), '2026-12-18 09:00+08'::timestamptz, 'next task is the earliest open one');
update public.tasks set done_at = now() where id = '33333333-0000-0000-0000-000000000002';
select is((select next_task_at from public.leads where id = '11111111-0000-0000-0000-000000000001'), '2026-12-20 09:00+08'::timestamptz, 'done tasks drop out');
select is((select count(*) from public.lead_events where kind = 'task' and body = 'Done: Send proposal'), 1::bigint, 'done task on the timeline');

-- ------------------------------------------------------------------ messages and files on the timeline
insert into public.messages (company_id, lead_id, channel, body, status, created_by) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'viber', 'Hi Rosa', 'copied', '10000000-0000-0000-0000-000000000003');
select is((select data->>'channel' from public.lead_events where kind = 'message'), 'viber', 'messages appear on the timeline');
insert into public.files (id, company_id, lead_id, kind, path, name, mime, size_bytes, uploaded_by) values
  ('44444444-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'bill', 'aaaaaaaa-0000-0000-0000-000000000000/b.jpg', 'bill.jpg', 'image/jpeg', 100, '10000000-0000-0000-0000-000000000003');
select is((select body from public.lead_events where kind = 'file'), 'bill.jpg', 'files appear on the timeline');

-- ------------------------------------------------------------------ bill reads: 3 a day, editors only
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004',
  $q$select public.record_bill_read('11111111-0000-0000-0000-000000000001', '44444444-0000-0000-0000-000000000001')$q$),
  'only owner, admin or sales can read bills', 'engineers cannot read bills');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001',
  $q$select public.record_bill_read('11111111-0000-0000-0000-000000000001', '44444444-0000-0000-0000-000000000001')$q$),
  'lead not found', 'other companies cannot read A''s bills');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', $q$
  select public.record_bill_read('11111111-0000-0000-0000-000000000001', '44444444-0000-0000-0000-000000000001');
  select public.record_bill_read('11111111-0000-0000-0000-000000000001', '44444444-0000-0000-0000-000000000001');
  select public.record_bill_read('11111111-0000-0000-0000-000000000001', '44444444-0000-0000-0000-000000000001')$q$),
  'ok', 'three reads are allowed');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003',
  $q$select public.record_bill_read('11111111-0000-0000-0000-000000000001', '44444444-0000-0000-0000-000000000001')$q$),
  'bill read limit reached for today', 'the fourth read in 24 hours is refused');

update public.leads set location = 'SRID=4326;POINT(121.07 14.27)' where id = '11111111-0000-0000-0000-000000000001';
select is((select round(public.lead_lat(l)::numeric, 2) || ',' || round(public.lead_lng(l)::numeric, 2) from public.leads l), '14.27,121.07', 'map pin as lat and lng');

select * from finish();
rollback;
