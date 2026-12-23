-- Prompt 06: roof checks, daily limits, 30-day deletion.
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);
create function pg_temp.run_as(p_uid uuid, p_sql text) returns text language plpgsql as $$
declare m text;
begin
  perform set_config('request.jwt.claims', case when p_uid is null then '{"role":"anon"}' else json_build_object('sub', p_uid, 'role', 'authenticated')::text end, true);
  execute 'set local role ' || case when p_uid is null then 'anon' else 'authenticated' end;
  begin execute p_sql into m; exception when others then m := 'ERR ' || sqlerrm; end;
  reset role;
  return m;
end $$;
create temp table t (k text primary key, v text);
insert into auth.users (id, email) values ('c1000000-0000-0000-0000-000000000001', 'rosa@c.test'), ('c2000000-0000-0000-0000-000000000001', 'ben@c.test');
\set rosa '''c1000000-0000-0000-0000-000000000001'''
\set ben '''c2000000-0000-0000-0000-000000000001'''

select is(pg_temp.run_as(null, 'select public.begin_roof_lookup()::text'), 'ERR permission denied for function begin_roof_lookup', 'visitors cannot spend lookups');
select is(pg_temp.run_as(:rosa, 'select public.begin_roof_lookup()::text'), '4', 'first of five');
select is((select string_agg(pg_temp.run_as(:rosa, 'select public.begin_roof_lookup()::text'), ',') from generate_series(1, 4)), '3,2,1,0', 'counts down');
select is(pg_temp.run_as(:rosa, 'select public.begin_roof_lookup()::text'), 'ERR daily limit', 'sixth is refused');
select is(pg_temp.run_as(:ben, 'select public.begin_roof_lookup()::text'), '4', 'the limit is per person');
update public.settings set value = '6' where key = 'roof.daily_total';
select is(pg_temp.run_as(:ben, 'select public.begin_roof_lookup()::text'), 'ERR site limit', 'whole-site limit protects the bill');
update public.roof_lookups set created_at = now() - interval '25 hours';
select is(pg_temp.run_as(:rosa, 'select public.begin_roof_lookup()::text'), '4', 'resets the next day');

select alike(pg_temp.run_as(:rosa, 'select count(*)::text from public.roof_cache'), 'ERR permission denied%', 'the cache is not readable');
select alike(pg_temp.run_as(:rosa, 'select count(*)::text from public.roof_lookups'), 'ERR permission denied%', 'nor the lookup log');
select alike(pg_temp.run_as(:rosa, $q$insert into public.roof_checks (owner_id, location, source) values (auth.uid(), 'SRID=4326;POINT(121 14)', 'solar_api') returning id::text$q$), 'ERR permission denied%', 'nobody can write a satellite result themselves');

insert into t select 'm', pg_temp.run_as(:rosa, $q$select public.save_manual_roof_check(14.27, 121.12, '[]', 8, 4.8, 7008)::text$q$);
select matches((select v from t where k = 'm'), '^[0-9a-f-]{36}$', 'manual estimate saved');
select is((select source::text from public.roof_checks where id = (select v::uuid from t where k = 'm')), 'manual', 'always labelled manual');
select is(pg_temp.run_as(:rosa, $q$select public.save_manual_roof_check(1.3, 103.8, '[]', 8, 4.8, 7008)::text$q$), 'ERR pin outside the Philippines', 'Philippines only');
select is(pg_temp.run_as(:rosa, $q$select public.save_manual_roof_check(14.27, 121.12, '[]', 8, 4.8, 99999)::text$q$), 'ERR roof size out of range', 'impossible energy refused');
select is(pg_temp.run_as(:rosa, $q$select public.save_manual_roof_check(14.27, 121.12, '[]', null, null, null)::text$q$), 'ERR roof size out of range', 'blanks refused');
select alike(pg_temp.run_as(null, $q$select public.save_manual_roof_check(14.27, 121.12, '[]', 8, 4.8, 7008)::text$q$), 'ERR permission denied%', 'not for visitors');

select is(pg_temp.run_as(:rosa, 'select count(*)::text from public.roof_checks'), '1', 'the owner reads her check before it is on a profile');
select is(pg_temp.run_as(:ben, 'select count(*)::text from public.roof_checks'), '0', 'others do not');
select is(pg_temp.run_as(:ben, format('select public.use_roof_check(%L)::text', (select v from t where k = 'm'))), 'ERR roof check not found', 'or use it');
insert into t select 'p', pg_temp.run_as(:rosa, format('select public.use_roof_check(%L)::text', (select v from t where k = 'm')));
select matches((select v from t where k = 'p'), '^[0-9a-f-]{36}$', 'creates the solar profile when there is none');
select is(pg_temp.run_as(:rosa, format('select (''roof check'' = any(public.profile_missing(%L)))::text', (select v from t where k = 'p'))), 'false', 'the profile now has a roof check');
select is(pg_temp.run_as(:rosa, format('select (''map pin'' = any(public.profile_missing(%L)))::text', (select v from t where k = 'p'))), 'false', 'and the pin');
insert into public.roof_checks (id, owner_id, location, source, imagery_quality, max_panels, est_kwp, est_annual_kwh)
values ('cc000000-0000-0000-0000-000000000001', :rosa, 'SRID=4326;POINT(121.13 14.28)', 'solar_api', 'BASE', 20, 8, 10000);
select is(pg_temp.run_as(:rosa, $q$select public.use_roof_check('cc000000-0000-0000-0000-000000000001')::text$q$), (select v from t where k = 'p'), 'a second check goes on the same profile');
select is((select count(*)::int from public.roof_checks where customer_profile_id is not null), 1, 'and replaces the first');
update public.customer_profiles set location = 'SRID=4326;POINT(121.20 14.28)' where owner_id = :rosa;
select is(pg_temp.run_as(:rosa, format('select (''roof check'' = any(public.profile_missing(%L)))::text', (select v from t where k = 'p'))), 'true', 'moving the pin to another house needs a new check');

insert into public.roof_cache (key, building, fetched_at) values ('old', '{}', now() - interval '30 days'), ('new', '{}', now());
update public.roof_checks set fetched_at = now() - interval '30 days';
select is(public.roof_cleanup(), 1, 'Google results are deleted before day 30');
select is((select string_agg(key, ',') from public.roof_cache), 'new', 'and the cached buildings');
select is((select string_agg(source::text, ',') from public.roof_checks), 'manual', 'the customer''s own measurements stay');
select * from finish();
rollback;
