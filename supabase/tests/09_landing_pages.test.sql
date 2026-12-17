-- Prompt 08 part 2: landing pages and the public lead form.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'owner@a.test'),
  ('10000000-0000-0000-0000-000000000003', 'sales@a.test'),
  ('20000000-0000-0000-0000-000000000001', 'owner@b.test');
insert into public.companies (id, type, legal_name, trade_name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Alpha Solar Inc.', 'Alpha Solar', 'alpha'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'installer', 'Beta Solar Inc.', null, 'beta');
insert into public.company_members (company_id, profile_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000001', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000003', 'sales'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'owner');
insert into public.campaigns (company_id, name, channel, utm_campaign) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'Dec FB', 'meta', 'dec-fb');

create function pg_temp.err_as(uid uuid, stmt text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute stmt; exception when others then m := sqlerrm; end;
  execute 'reset role';
  return m;
end $$;
create function pg_temp.anon(stmt text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  execute 'set local role anon';
  begin execute stmt; exception when others then m := sqlerrm; end;
  execute 'reset role';
  return m;
end $$;

-- ------------------------------------------------------------------ editing
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003',
  $q$insert into public.landing_pages (company_id) values ('aaaaaaaa-0000-0000-0000-000000000000')$q$),
  'new row violates row-level security policy for table "landing_pages"', 'sales cannot edit the landing page');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001',
  $q$insert into public.landing_pages (company_id) values ('aaaaaaaa-0000-0000-0000-000000000000')$q$),
  'new row violates row-level security policy for table "landing_pages"', 'other companies cannot either');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$insert into public.landing_pages (company_id, content) values ('aaaaaaaa-0000-0000-0000-000000000000', '{"headline": "Solar for Bacoor homes"}')$q$),
  'ok', 'the owner makes the page');

-- ------------------------------------------------------------------ public view
select is((select count(*) from public.get_landing_page('alpha')), 0::bigint, 'a draft page is not public');
update public.landing_pages set published = true;
set local role anon;
select is((select company_name || '|' || (content ->> 'headline') from public.get_landing_page('alpha')),
  'Alpha Solar|Solar for Bacoor homes', 'anyone reads the published page');
select is((select count(*) from public.get_landing_page('beta')), 0::bigint, 'companies without a page show nothing');
reset role;
select is(pg_temp.anon('select count(*) from public.landing_pages'), 'permission denied for table landing_pages', 'visitors cannot read the table');
select is(pg_temp.anon('select count(*) from public.public_submissions'), 'permission denied for table public_submissions', 'nor the submission log');

-- ------------------------------------------------------------------ public form
select is(pg_temp.anon(format($q$select public.submit_public_lead('alpha', 'landing_page', %L, '{"full_name": "Ana Reyes", "phone_e164": "+639175551234"}')$q$, repeat('a', 64))),
  'consent required', 'consent is required');
select is(pg_temp.anon(format($q$select public.submit_public_lead('beta', 'landing_page', %L, '{"full_name": "Ana Reyes", "consent": true}')$q$, repeat('a', 64))),
  'company not found', 'no page, no landing-page leads');
select is(pg_temp.anon(format($q$select public.submit_public_lead('alpha', 'manual', %L, '{"full_name": "Ana Reyes", "consent": true}')$q$, repeat('a', 64))),
  'source not allowed', 'visitors cannot pick any source');
select is(pg_temp.anon(format($q$select public.submit_public_lead('alpha', 'landing_page', %L,
  '{"full_name": "Ana Reyes", "phone_e164": "+639175551234", "consent": true, "monthly_bill_centavos": "600000", "utm": {"utm_campaign": "dec-fb", "x": "y"}}')$q$, repeat('a', 64))),
  'ok', 'a visitor sends the form');
select is((select source::text || '|' || stage::text || '|' || (campaign_id is not null)::text || '|' || (consent_at is not null)::text || '|' || score
  from public.leads where full_name = 'Ana Reyes'), 'landing_page|new|true|true|20', 'the lead lands as New, with its campaign, consent and score');
select is(pg_temp.anon(format($q$select public.submit_public_lead('alpha', 'landing_page', %L,
  '{"full_name": "Ana R.", "phone_e164": "+639175551234", "consent": true}')$q$, repeat('a', 64))) || '|' ||
  (select count(*) from public.leads where phone_e164 = '+639175551234'), 'ok|1', 'the same number within a day does not make a second lead');
select is((select string_agg(pg_temp.anon(format($q$select public.submit_public_lead('alpha', 'landing_page', %L, '{"full_name": "Spam Bot", "consent": true}')$q$, repeat('a', 64))), ',')
  from generate_series(1, 4)), 'ok,ok,ok,too many submissions', 'five sends an hour from one address');

select * from finish();
rollback;
