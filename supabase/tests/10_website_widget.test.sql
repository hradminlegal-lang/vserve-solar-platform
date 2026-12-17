-- Prompt 08 part 3: website widget settings and widget leads.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-000000000001', 'owner@a.test'),
  ('10000000-0000-0000-0000-000000000003', 'sales@a.test');
insert into public.companies (id, type, legal_name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'installer', 'Alpha Solar Inc.', 'alpha');
insert into public.company_members (company_id, profile_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000001', 'owner'),
  ('aaaaaaaa-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000003', 'sales');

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

select is(pg_temp.err_as('10000000-0000-0000-0000-000000000003',
  $q$insert into public.widget_settings (company_id, enabled) values ('aaaaaaaa-0000-0000-0000-000000000000', true)$q$),
  'new row violates row-level security policy for table "widget_settings"', 'sales cannot change the widget');
select matches(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$insert into public.widget_settings (company_id, enabled, allowed_origins) values ('aaaaaaaa-0000-0000-0000-000000000000', true, '{https://alpha.ph/contact}')$q$),
  'widget_settings_allowed_origins_check', 'origins have no path');
select matches(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$insert into public.widget_settings (company_id, enabled, allowed_origins) values ('aaaaaaaa-0000-0000-0000-000000000000', true, '{*}')$q$),
  'widget_settings_allowed_origins_check', 'no wildcards');
select is(pg_temp.anon(format($q$select public.submit_public_lead('alpha', 'website_embed', %L, '{"full_name": "Ana Reyes", "consent": true}')$q$, repeat('b', 64))),
  'company not found', 'no widget, no widget leads');
select is(pg_temp.err_as('10000000-0000-0000-0000-000000000001',
  $q$insert into public.widget_settings (company_id, enabled, allowed_origins) values ('aaaaaaaa-0000-0000-0000-000000000000', true, '{https://www.alpha.ph,http://localhost:8080}')$q$),
  'ok', 'the owner switches it on for two sites');
set local role anon;
select is((select allowed_origins from public.get_widget('alpha')), '{https://www.alpha.ph,http://localhost:8080}'::text[], 'the widget page reads where it may be embedded');
reset role;
select is(pg_temp.anon(format($q$select public.submit_public_lead('alpha', 'website_embed', %L, '{"full_name": "Ana Reyes", "phone_e164": "+639175551234", "consent": true}')$q$, repeat('b', 64))),
  'ok', 'a widget lead');
select is((select source::text from public.leads where full_name = 'Ana Reyes'), 'website_embed', 'with the widget source');
select is(pg_temp.anon(format($q$select public.submit_public_lead('alpha', 'landing_page', %L, '{"full_name": "Ben Cruz", "consent": true}')$q$, repeat('b', 64))),
  'company not found', 'the widget does not open the landing-page form');

select * from finish();
rollback;
