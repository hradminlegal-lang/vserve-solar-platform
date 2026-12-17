-- Prompt 08 part 4: ad lead connections, secrets and idempotent ingestion.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'owner@a.test'),
  ('10000000-0000-0000-0000-000000000003', 'sales@a.test'),
  ('20000000-0000-0000-0000-000000000001', 'owner@b.test');
insert into public.companies (id, type, legal_name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Alpha Solar Inc.', 'alpha'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'installer', 'Beta Solar Inc.', 'beta');
insert into public.company_members (company_id, profile_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000001', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000003', 'sales'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '20000000-0000-0000-0000-000000000001', 'owner');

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
create temp table k (key text);
grant all on k to authenticated, service_role;

-- Connections
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003',
  $q$select public.create_google_key('aaaaaaaa-0000-0000-0000-000000000000')$q$),
  'only the owner or an admin can connect ads', 'sales cannot connect ads');
insert into k select pg_temp.val_as('10000000-0000-0000-0000-000000000001',
  $q$select public.create_google_key('aaaaaaaa-0000-0000-0000-000000000000')$q$);
select ok((select length(key) = 48 from k), 'the owner gets a Google key once');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000001', 'select google_key_hash from public.ad_connections'),
  'permission denied for table ad_connections', 'nobody reads the key hash');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$insert into public.ad_connections (company_id, provider, meta_page_id) values ('aaaaaaaa-0000-0000-0000-000000000000', 'meta', '1234567890')$q$),
  'ok', 'the owner connects a Facebook Page');
select matches(pg_temp.err_as('20000000-0000-0000-0000-000000000001',
  $q$insert into public.ad_connections (company_id, provider, meta_page_id) values ('bbbbbbbb-0000-0000-0000-000000000000', 'meta', '1234567890')$q$),
  'duplicate key', 'a Page belongs to one company');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$select public.set_meta_page_token('aaaaaaaa-0000-0000-0000-000000000000', 'EAAB-page-token-0123456789')$q$), 'ok', 'the owner saves the Page token');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000001', 'select * from public.ad_connection_secrets'),
  'permission denied for table ad_connection_secrets', 'and cannot read it back');
select ok(pg_temp.val_as('10000000-0000-0000-0000-000000000003',
  $q$select public.meta_token_saved_at('aaaaaaaa-0000-0000-0000-000000000000')$q$) is not null, 'the team sees when the token was saved');
select ok(pg_temp.val_as('20000000-0000-0000-0000-000000000001',
  $q$select public.meta_token_saved_at('aaaaaaaa-0000-0000-0000-000000000000')$q$) is null, 'other companies do not');
select is(pg_temp.err_as('20000000-0000-0000-0000-000000000001',
  $q$select public.set_meta_page_token('aaaaaaaa-0000-0000-0000-000000000000', 'EAAB-page-token-0123456789')$q$),
  'only the owner or an admin can connect ads', 'other companies cannot replace it');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$select public.ingest_ad_lead(gen_random_uuid(), 'x', '{}')$q$),
  'permission denied for function ingest_ad_lead', 'only the server ingests leads');

-- Ingestion (service role)
set local role service_role;
select is((select page_token from public.ad_connection_for('meta', '1234567890')), 'EAAB-page-token-0123456789', 'the webhook finds the Meta connection by Page');
select is((select count(*) from public.ad_connection_for('google', (select key from k))), 1::bigint, 'and the Google connection by key');
select is((select count(*) from public.ad_connection_for('google', 'wrong-key')), 0::bigint, 'a wrong key finds nothing');
select is(public.ingest_ad_lead((select id from public.ad_connection_for('google', (select key from k))), 'gl-1',
  '{"full_name": "Ana Reyes", "phone_e164": "+639175551234", "email": "ANA@x.ph", "ad_ref": "creative-9", "note": "Roof: metal"}'), 'created', 'first delivery creates a lead');
select is(public.ingest_ad_lead((select id from public.ad_connection_for('google', (select key from k))), 'gl-1', '{"full_name": "Ana Reyes"}'),
  'duplicate', 'the same lead delivered again is ignored');
reset role;
select is((select count(*)::text || '|' || min(source::text) || '|' || min(email) || '|' || min(ad_ref) from public.leads),
  '1|google_ads|ana@x.ph|creative-9', 'one lead, from Google, with its ad');

select * from finish();
rollback;
