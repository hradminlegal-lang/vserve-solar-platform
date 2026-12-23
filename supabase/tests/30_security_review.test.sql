-- Security review 2026-12-23: what signed-in people and visitors may write, table by table.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);
create function pg_temp.err_as(p_uid uuid, p_sql text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  perform set_config('request.jwt.claims', case when p_uid is null then '{"role":"anon"}' else json_build_object('sub', p_uid, 'role', 'authenticated')::text end, true);
  execute 'set local role ' || case when p_uid is null then 'anon' else 'authenticated' end;
  begin execute p_sql; exception when others then m := sqlerrm; end;
  reset role;
  return m;
end $$;

-- Rules for every table and view, so a new one that is left open fails here.
select is((select string_agg(distinct table_name, ',') from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'anon' and privilege_type <> 'SELECT'), null, 'visitors cannot write to any table or view');
select is((select string_agg(c.relname, ',') from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('v', 'm') and (has_table_privilege('authenticated', c.oid, 'insert, update, delete, truncate'))), null, 'views are read-only');
select is((select string_agg(c.relname, ',') from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), null, 'every table has row-level security');
select is((select string_agg(distinct table_name, ',') from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'authenticated' and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')), null, 'nobody can empty a table');
create table public.tmp_new (id int);
create view public.tmp_view as select 1 as x;
select is(has_table_privilege('anon', 'public.tmp_new', 'select, insert, update, delete') or has_table_privilege('authenticated', 'public.tmp_view', 'select, insert, update, delete'), false, 'new tables and views start closed');

insert into auth.users (id, email) values ('a1000000-0000-0000-0000-000000000001', 'owner@a.test'), ('a2000000-0000-0000-0000-000000000001', 'owner@b.test'), ('c0000000-0000-0000-0000-000000000001', 'rosa@customer.test');
insert into public.companies (id, type, legal_name, slug, verification_level) values
  ('a1000000-0000-0000-0000-000000000000', 'installer', 'A Solar', 'a-solar', 'basic'), ('a2000000-0000-0000-0000-000000000000', 'installer', 'B Solar', 'b-solar', 'basic');
insert into public.company_members (id, company_id, profile_id, role) values
  ('ae000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000001', 'owner'),
  ('ae000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000001', 'owner');
insert into public.leads (id, company_id, full_name) values ('11000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 'Rosa');

select is(pg_temp.err_as(null, $q$update public.companies_public set verification_level = 'pro'$q$), 'permission denied for view companies_public', 'a visitor cannot change a company');
select is(pg_temp.err_as(null, 'delete from public.companies_public'), 'permission denied for view companies_public', 'or delete one');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$update public.companies_public set verification_level = 'pro'$q$), 'permission denied for view companies_public', 'nor can an owner raise its level');
select is(pg_temp.err_as(null, 'select * from public.companies_public'), 'ok', 'everyone can still read the list');

select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$update public.leads set customer_profile_id = null$q$), 'permission denied for table leads', 'a company cannot choose the customer of a lead');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$update public.leads set consent_at = now()$q$), 'permission denied for table leads', 'or write their consent');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$update public.leads set financing_share_consent = true$q$), 'permission denied for table leads', 'or consent to share with lenders');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$update public.leads set full_name = 'Rosa Santos', city = 'Cabuyao'$q$), 'ok', 'normal edits work');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$update public.contracts set proposal_id = gen_random_uuid()$q$), 'permission denied for table contracts', 'a contract keeps its proposal');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$update public.contracts set status = 'signed'$q$), 'ok', 'marking it signed works');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$update public.company_members set profile_id = 'c0000000-0000-0000-0000-000000000001'$q$), 'permission denied for table company_members', 'nobody is added to a team without an invite');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$update public.quotes set lead_id = gen_random_uuid()$q$), 'permission denied for table quotes', 'a quote stays with its lead');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', $q$update public.profiles set email = 'someone@else.test'$q$), 'permission denied for table profiles', 'notices cannot be sent to another address');

select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$insert into public.files (company_id, lead_id, kind, name, path, mime, size_bytes, uploaded_by) values ('a1000000-0000-0000-0000-000000000000', null, 'other', 'x.pdf', 'a2000000-0000-0000-0000-000000000000/leads/secret.pdf', 'application/pdf', 10, 'a1000000-0000-0000-0000-000000000001')$q$),
  'new row violates row-level security policy for table "files"', 'a file row cannot point at another company''s file');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$insert into public.files (company_id, lead_id, kind, name, path, mime, size_bytes, uploaded_by) values ('a1000000-0000-0000-0000-000000000000', null, 'other', 'x.pdf', 'a1000000-0000-0000-0000-000000000000/leads/x.pdf', 'application/pdf', 10, 'a1000000-0000-0000-0000-000000000001')$q$), 'ok', 'its own is fine');

-- The proposal must match the quote.
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$insert into public.quotes (id, company_id, lead_id, valid_until, margin_pct, vat, milestones) values ('dd000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', '11000000-0000-0000-0000-000000000001', current_date + 14, 25, true, '[]')$q$), 'ok', 'a quote');
insert into public.quote_options (quote_id, company_id, position, name, system_type, total_centavos) values ('dd000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000000', 1, 'Grid-tied', 'grid_tied', 1000);
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$select public.send_quote('dd000000-0000-0000-0000-000000000001', '{"options":[{"position":1,"totalCentavos":999}]}', null)$q$), 'the proposal does not match the quote', 'a different total is refused');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$select public.send_quote('dd000000-0000-0000-0000-000000000001', '{"options":[{"position":1,"totalCentavos":1000,"milestones":[{"amountCentavos":600},{"amountCentavos":500}]}]}', null)$q$), 'the proposal does not match the quote', 'stages must add up to the total');
select is(pg_temp.err_as('a1000000-0000-0000-0000-000000000001', $q$select public.send_quote('dd000000-0000-0000-0000-000000000001', '{"options":[{"position":1,"totalCentavos":1000,"milestones":[{"amountCentavos":600},{"amountCentavos":400}]}]}', null)$q$), 'ok', 'a matching one is sent');
select * from finish();
rollback;
