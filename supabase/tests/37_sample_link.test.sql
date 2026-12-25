-- The private link to the sample accounts, and the wall between sample and real people.
begin;
create extension if not exists pgtap with schema extensions;
select plan(35);
create function pg_temp.run_as(p_uid uuid, p_sql text) returns text language plpgsql as $$
declare m text;
begin
  perform set_config('request.jwt.claims', case when p_uid is null then '{"role":"anon"}' else json_build_object('sub', p_uid, 'role', 'authenticated')::text end, true);
  execute 'set local role ' || case when p_uid is null then 'anon' else 'authenticated' end;
  begin
    if p_sql ~* '^\s*select' then execute p_sql into m; else execute p_sql; m := 'ok'; end if;
  exception when others then m := 'ERR ' || sqlerrm; end;
  reset role;
  return m;
end $$;
\set rosa '''c1000000-0000-0000-0000-000000000001'''
\set tony '''a1000000-0000-0000-0000-000000000001'''
\set staff '''ad000000-0000-0000-0000-000000000001'''
\set demo_c '''de000000-0000-4000-8000-000000000001'''
\set demo_t '''de000000-0000-4000-8000-000000000002'''
\set demo_o '''de000000-0000-4000-8000-000000000005'''
insert into auth.users (id, email) values (:rosa, 'rosa@c.test'), (:tony, 'tony@t.test'), (:staff, 'staff@v.test'),
  (:demo_c, 'box+customer@x.test'), (:demo_t, 'box+technician@x.test'), (:demo_o, 'box+company@x.test');
update public.profiles set is_admin = true where id = :staff;

-- The link
select ok((select relrowsecurity from pg_class where oid = 'public.sample_links'::regclass) and not has_table_privilege('anon', 'public.sample_links', 'select') and not has_table_privilege('authenticated', 'public.sample_links', 'select, insert, update, delete'), 'nobody reads or makes links');
select ok(not has_function_privilege('anon', 'public.sample_sign_in_email(text, text)', 'execute') and not has_function_privilege('authenticated', 'public.sample_sign_in_email(text, text)', 'execute'), 'visitors and members never get an address');
select ok(has_function_privilege('service_role', 'public.sample_sign_in_email(text, text)', 'execute'), 'the Edge Function does');
insert into public.sample_links (token_hash, expires_at) values (public.hash_invite_token('good-link'), now() + interval '30 days');
insert into public.sample_links (token_hash, expires_at, created_at) values (public.hash_invite_token('old-link'), now() - interval '1 minute', now() - interval '10 days');
select throws_ok($$insert into public.sample_links (token_hash, expires_at) values (repeat('a', 64), now() + interval '60 days')$$, '23514', null, 'a link lasts 31 days at most');
select throws_ok($$insert into public.sample_links (token_hash, expires_at) values ('good-link', now() + interval '1 day')$$, '23514', null, 'only a fingerprint is kept, never the link');
select is(pg_temp.run_as(null, $q$select public.sample_link_open('good-link')::text$q$), 'true', 'a visitor learns that the link works');
select is(pg_temp.run_as(null, $q$select public.sample_link_open('old-link')::text$q$), 'false', 'an old one has ended');
select is(pg_temp.run_as(null, $q$select public.sample_link_open('guess')::text$q$), 'false', 'a guess does not work');
select is(pg_temp.run_as(null, $q$select public.sample_link_open(null)::text$q$), 'false', 'nor does nothing');
select is(public.sample_sign_in_email('good-link', 'customer'), 'box+customer@x.test', 'the sample customer');
select is(public.sample_sign_in_email('good-link', 'technician'), 'box+technician@x.test', 'the sample technician');
select is(public.sample_sign_in_email('good-link', 'company'), 'box+company@x.test', 'the sample company owner');
select is(public.sample_sign_in_email('good-link', 'admin'), null, 'nobody else');
select is(public.sample_sign_in_email('good-link', null), null, 'nobody at all');
select is(public.sample_sign_in_email('old-link', 'customer'), null, 'nothing from an old link');
select is(public.sample_sign_in_email('guess', 'customer'), null, 'nothing from a guess');
update public.profiles set is_admin = true where id = :demo_o;
select is(public.sample_sign_in_email('good-link', 'company'), null, 'never staff, even by mistake');
update public.profiles set is_admin = false where id = :demo_o;
delete from public.sample_links where token_hash = public.hash_invite_token('good-link');
select is(public.sample_sign_in_email('good-link', 'customer'), null, 'and nothing once the link is taken away');

-- Technicians and jobs
insert into public.technicians (id, kind, profile_id, display_name, phone_e164, licence_type, licence_expiry, base_location, base_city, status, listed, work)
  select v.id::uuid, 'individual', v.owner::uuid, v.name, '+639171234567', 'TESDA', current_date + 300, 'SRID=4326;POINT(121.125 14.2716)', 'Cabuyao', 'approved', true, '{cleaning,repair,diagnostics,inspection}'
  from (values ('71000000-0000-0000-0000-000000000000', :tony, 'Tony'), ('72000000-0000-0000-0000-000000000000', :demo_t, 'Tony (Demo)')) v(id, owner, name);
insert into public.service_bookings (id, customer_id, service, status, declared_kwp, address, city, location, visit_date, visit_window, contact_phone, price_centavos, tech_centavos, broadcast_at, radius_km)
  select v.id::uuid, v.who::uuid, 'cleaning', 'broadcasted', 3, 'Address', v.city, 'SRID=4326;POINT(121.125 14.2716)', current_date + 5, 'morning', '+639171234567', 150000, 142500, now(), 20
  from (values ('81000000-0000-0000-0000-000000000000', :rosa, 'Real'), ('82000000-0000-0000-0000-000000000000', :demo_c, 'Sample')) v(id, who, city);
select is(pg_temp.run_as(:demo_t, $q$select string_agg(city, ',') from public.open_jobs()$q$), 'Sample', 'a sample technician sees sample jobs only');
select is(pg_temp.run_as(:tony, $q$select string_agg(city, ',') from public.open_jobs()$q$), 'Real', 'a real technician sees real jobs only');
select is(pg_temp.run_as(:demo_t, $q$select public.transition_booking('81000000-0000-0000-0000-000000000000', 'accepted')$q$), 'ERR this is a sample', 'and cannot take a real one, even with its number');
select is(pg_temp.run_as(:tony, $q$select public.transition_booking('82000000-0000-0000-0000-000000000000', 'accepted')$q$), 'ERR this is a sample', 'nor the other way round');
select is(pg_temp.run_as(:demo_t, $q$select address from public.service_bookings where id = '81000000-0000-0000-0000-000000000000'$q$), null, 'the real address stays hidden');
select is(pg_temp.run_as(:tony, $q$select public.transition_booking('81000000-0000-0000-0000-000000000000', 'accepted')$q$), 'accepted', 'a real technician takes the real job');
select is(pg_temp.run_as(:demo_t, $q$select public.transition_booking('82000000-0000-0000-0000-000000000000', 'accepted')$q$), 'accepted', 'a sample one the sample job');
prepare pick as insert into public.service_bookings (customer_id, service, status, declared_kwp, address, city, location, visit_date, visit_window, contact_phone, requested_technician_id, requested_at)
  values ($1, 'inspection', 'requested', 3, 'Address', 'Cabuyao', 'SRID=4326;POINT(121.125 14.2716)', current_date + 5, 'morning', '+639171234567', $2, now());
select throws_ok(format('execute pick(%L, %L)', :rosa, '72000000-0000-0000-0000-000000000000'), '55000', 'this is a sample', 'a real customer cannot pick a sample technician');
select throws_ok(format('execute pick(%L, %L)', :demo_c, '71000000-0000-0000-0000-000000000000'), '55000', 'this is a sample', 'a sample customer cannot pick a real one');
select lives_ok(format('execute pick(%L, %L)', :rosa, '71000000-0000-0000-0000-000000000000'), 'real with real is fine');
select lives_ok(format('execute pick(%L, %L)', :demo_c, '72000000-0000-0000-0000-000000000000'), 'sample with sample too');
select lives_ok(format('execute pick(%L, %L)', :staff, '72000000-0000-0000-0000-000000000000'), 'staff may try a sample technician');

-- Public contact forms
insert into public.companies (id, type, legal_name, slug, cities) values
  ('de000000-0000-4000-9000-0000000000aa', 'installer', 'Demo Solar', 'demo-solar', '{Cabuyao}'), ('b1000000-0000-0000-0000-000000000000', 'installer', 'Araw Solar', 'araw', '{Cabuyao}');
insert into public.company_members (company_id, profile_id, role) values ('de000000-0000-4000-9000-0000000000aa', :demo_o, 'owner'), ('b1000000-0000-0000-0000-000000000000', :rosa, 'owner');
select is(pg_temp.run_as(:demo_o, $q$insert into public.landing_pages (company_id, published) values ('de000000-0000-4000-9000-0000000000aa', false)$q$), 'ok', 'a sample company can draft its page');
select is(pg_temp.run_as(:demo_o, $q$update public.landing_pages set published = true where company_id = 'de000000-0000-4000-9000-0000000000aa'$q$), 'ERR this is a sample', 'but not put it online');
select is(pg_temp.run_as(:demo_o, $q$insert into public.widget_settings (company_id, enabled) values ('de000000-0000-4000-9000-0000000000aa', true)$q$), 'ERR this is a sample', 'nor switch its website form on');
select is(pg_temp.run_as(:rosa, $q$insert into public.landing_pages (company_id, published) values ('b1000000-0000-0000-0000-000000000000', true)$q$), 'ok', 'a real company can');
select throws_ok(format('select public.submit_public_lead(%L, %L, %L, %L)', 'demo-solar', 'landing_page', repeat('a', 64), '{"consent": true, "full_name": "Real Person"}'), 'P0002', 'company not found', 'so nobody can leave their details with a sample');
select * from finish();
rollback;
