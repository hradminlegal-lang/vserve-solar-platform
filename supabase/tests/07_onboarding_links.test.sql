-- Prompt 07 part 3a: onboarding links, customer profiles shared with the company, customer bills.
begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000003', 'sales@a.test'),
  ('10000000-0000-0000-0000-000000000004', 'engineer@a.test'),
  ('20000000-0000-0000-0000-000000000001', 'owner@b.test'),
  ('30000000-0000-0000-0000-000000000001', 'rosa@customer.test'),
  ('30000000-0000-0000-0000-000000000002', 'other@customer.test');
insert into public.companies (id, type, legal_name, trade_name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Alpha Solar Inc.', 'Alpha Solar', 'alpha'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'installer', 'Beta Solar Inc.', null, 'beta');
insert into public.company_members (company_id, profile_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000003', 'sales'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000004', 'engineer'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'owner');
insert into public.leads (id, company_id, full_name, city, phone_e164) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'R. Santos', 'Bacoor', '+639175551234');

create function pg_temp.as_uid(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.err_as(uid uuid, stmt text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  perform pg_temp.as_uid(uid);
  begin execute stmt; exception when others then m := sqlerrm; end;
  execute 'reset role';
  return m;
end $$;
create function pg_temp.val_as(uid uuid, q text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_uid(uid);
  execute q into v;
  execute 'reset role';
  return v;
end $$;
create temp table t (token text, token2 text, profile uuid);
grant all on t to authenticated, anon;

-- ------------------------------------------------------------------ creating links
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000004',
  $q$select public.create_onboarding_link('11111111-0000-0000-0000-000000000001')$q$),
  'only owner, admin or sales can send onboarding links', 'engineers cannot send links');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001',
  $q$select public.create_onboarding_link('11111111-0000-0000-0000-000000000001')$q$),
  'lead not found', 'other companies cannot send links for A''s leads');
insert into t (token) select pg_temp.val_as('10000000-0000-0000-0000-000000000003',
  $q$select public.create_onboarding_link('11111111-0000-0000-0000-000000000001')$q$);
select ok((select length(token) = 48 from t), 'sales gets a one-time token');
select is((select count(*) from public.onboarding_links where token_hash = (select token from t)), 0::bigint, 'the token itself is not stored');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003', 'select token_hash from public.onboarding_links'),
  'permission denied for table onboarding_links', 'nobody reads token hashes');
select is(pg_temp.val_as('20000000-0000-0000-0000-000000000001', 'select count(*) from public.onboarding_links'), '0',
  'other companies do not see A''s links');

-- ------------------------------------------------------------------ before sign-in
set local role anon;
select is((select company_name || ':' || status from public.onboarding_link_info((select token from t))), 'Alpha Solar:open',
  'the link shows the company name before sign-in');
select is((select count(*) from public.onboarding_link_info('nope')), 0::bigint, 'unknown tokens show nothing');
select throws_ok($q$select public.complete_onboarding('x', '{}')$q$, '42501', null, 'signed-out visitors cannot complete');
reset role;

-- ------------------------------------------------------------------ completing
select is(pg_temp.err_as('30000000-0000-0000-0000-000000000001',
  format($q$select public.complete_onboarding(%L, '{"full_name":"Rosa Santos"}')$q$, (select token from t))),
  'consent required', 'consent is required');
update t set profile = (pg_temp.val_as('30000000-0000-0000-0000-000000000001', format($q$select public.complete_onboarding(%L,
  '{"consent":true,"financing_share_consent":true,"full_name":"Rosa Santos","occupancy":"owner","monthly_kwh":"412","monthly_bill_centavos":"620450","timeline_months":"2","goal":"both","city":""}')$q$,
  (select token from t)))::jsonb ->> 'profile_id')::uuid;
select is((select full_name || '|' || city || '|' || occupancy || '|' || monthly_kwh::int || '|' || score from public.leads),
  'Rosa Santos|Bacoor|owner|412|60', 'the lead is filled in (blanks keep the old value) and rescored');
select ok((select consent_at is not null and financing_share_consent and email = 'rosa@customer.test' from public.leads), 'consent and email recorded');
select is((select company_id from public.profile_shares where customer_profile_id = (select profile from t)),
  'aaaaaaaa-0000-0000-0000-000000000000'::uuid, 'the profile is shared with the company');
select is((select owner_id from public.customer_profiles where id = (select profile from t)),
  '30000000-0000-0000-0000-000000000001'::uuid, 'the customer owns the profile');
select is(pg_temp.err_as('30000000-0000-0000-0000-000000000001',
  format($q$select public.complete_onboarding(%L, '{"consent":true}')$q$, (select token from t))),
  'link not valid', 'a link works once');
select is(pg_temp.val_as('10000000-0000-0000-0000-000000000003',
  format('select count(*) from public.customer_profiles where id = %L', (select profile from t))), '1',
  'the company reads the shared profile');
select is(pg_temp.val_as('20000000-0000-0000-0000-000000000001',
  format('select count(*) from public.customer_profiles where id = %L', (select profile from t))), '0',
  'other companies do not');

-- A new link stops the old one.
update t set token2 = pg_temp.val_as('10000000-0000-0000-0000-000000000003',
  $q$select public.create_onboarding_link('11111111-0000-0000-0000-000000000001')$q$);
update t set token = pg_temp.val_as('10000000-0000-0000-0000-000000000003',
  $q$select public.create_onboarding_link('11111111-0000-0000-0000-000000000001')$q$);
select is((select status from public.onboarding_link_info((select token2 from t))), 'revoked', 'a new link revokes the earlier one');

-- ------------------------------------------------------------------ bills sent with the form
create temp table l2 as select id from public.onboarding_links where used_at is not null;
grant select on l2 to authenticated, anon;
select is(pg_temp.val_as('30000000-0000-0000-0000-000000000001', format(
  $q$select public.onboarding_upload_ok('aaaaaaaa-0000-0000-0000-000000000000/onboarding/%s/oct.jpg')::text$q$, (select id from l2))), 'true',
  'the customer may upload into the link''s folder');
select is(pg_temp.val_as('30000000-0000-0000-0000-000000000002', format(
  $q$select public.onboarding_upload_ok('aaaaaaaa-0000-0000-0000-000000000000/onboarding/%s/oct.jpg')::text$q$, (select id from l2))), 'false',
  'another person may not');
select is(pg_temp.val_as('30000000-0000-0000-0000-000000000001',
  $q$select public.onboarding_upload_ok('aaaaaaaa-0000-0000-0000-000000000000/leads/x/oct.jpg')::text$q$), 'false',
  'nor anywhere else in the company folder');
select is(pg_temp.err_as('30000000-0000-0000-0000-000000000001', format(
  $q$select public.add_onboarding_bill('aaaaaaaa-0000-0000-0000-000000000000/onboarding/%s/oct.jpg', 'oct.jpg', 'image/jpeg', 2048)$q$, (select id from l2))), 'ok',
  'the bill is recorded on the lead');
select is((select kind || '|' || name from public.files where lead_id = '11111111-0000-0000-0000-000000000001'), 'bill|oct.jpg',
  'as a bill the team can read');
select * from finish();
rollback;
