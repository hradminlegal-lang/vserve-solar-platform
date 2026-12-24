-- See and pick a technician: public list, requests, prices, company hiring, timers.
begin;
create extension if not exists pgtap with schema extensions;
select plan(57);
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
create temp table t (k text primary key, v text);
insert into auth.users (id, email) values
  ('c1000000-0000-0000-0000-000000000001', 'rosa@c.test'), ('a1000000-0000-0000-0000-000000000001', 'tony@t.test'), ('a2000000-0000-0000-0000-000000000001', 'liza@t.test'),
  ('b1000000-0000-0000-0000-000000000001', 'owner@hire.test'), ('b1000000-0000-0000-0000-000000000002', 'sales@hire.test'), ('b2000000-0000-0000-0000-000000000001', 'owner@crew.test');
insert into public.companies (id, type, legal_name, slug, verification_level) values
  ('b1000000-0000-0000-0000-000000000000', 'installer', 'Hire Solar', 'hire', 'basic'), ('b2000000-0000-0000-0000-000000000000', 'installer', 'Crew Solar', 'crew', 'basic');
insert into public.company_members (company_id, profile_id, role) values
  ('b1000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000001', 'owner'), ('b1000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000002', 'sales'),
  ('b2000000-0000-0000-0000-000000000000', 'b2000000-0000-0000-0000-000000000001', 'owner');
insert into public.technicians (id, kind, profile_id, company_id, display_name, phone_e164, licence_type, licence_no, licence_expiry, base_location, base_city, status) values
  ('d1000000-0000-0000-0000-000000000000', 'individual', 'a1000000-0000-0000-0000-000000000001', null, 'Tony', '+639171111111', 'TESDA', 'T-111', current_date + 100, 'SRID=4326;POINT(121.12 14.27)', 'Cabuyao', 'approved'),
  ('d2000000-0000-0000-0000-000000000000', 'individual', 'a2000000-0000-0000-0000-000000000001', null, 'Liza', '+639172222222', 'PRC RME', 'R-222', current_date + 100, 'SRID=4326;POINT(121.05 14.60)', 'Quezon City', 'approved'),
  ('d3000000-0000-0000-0000-000000000000', 'company', null, 'b2000000-0000-0000-0000-000000000000', 'Crew Solar', '+639173333333', 'TESDA', 'T-333', current_date + 100, 'SRID=4326;POINT(121.10 14.30)', 'Santa Rosa', 'approved');
\set rosa '''c1000000-0000-0000-0000-000000000001'''
\set tony '''a1000000-0000-0000-0000-000000000001'''
\set liza '''a2000000-0000-0000-0000-000000000001'''
\set hirer '''b1000000-0000-0000-0000-000000000001'''
\set sales '''b1000000-0000-0000-0000-000000000002'''
\set crew '''b2000000-0000-0000-0000-000000000001'''
\set job '{"declared_kwp": 4.5, "address": "12 Mabini St", "city": "Cabuyao", "lat": 14.2716, "lng": 121.1250, "visit_window": "morning", "contact_phone": "+639171234567", "notes": "Red light"}'
create function pg_temp.book(p_uid uuid, p_job jsonb, p_more jsonb) returns text language sql as $$
  select pg_temp.run_as(p_uid, format('select public.create_booking(%L)::text', p_job || jsonb_build_object('visit_date', current_date + 5) || p_more)) $$;
create function pg_temp.st(p_id text) returns text language sql as $$ select status || coalesce('/' || price_centavos || '/' || tech_centavos, '') from public.service_bookings where id = p_id::uuid $$;

-- The list
select is(pg_temp.run_as(null, 'select count(*)::text from public.technician_directory()'), '0', 'nobody is shown until they choose to be');
select is(pg_temp.run_as(:tony, $q$select public.save_technician_listing('{"listed": true, "work": []}')::text$q$), 'ERR choose the work you do', 'a listed profile says what it does');
select is(pg_temp.run_as(:tony, $q$select public.save_technician_listing('{"listed": true, "work": ["cleaning"], "bio": "Text me 0917 111 1111"}')::text$q$), 'ERR leave phone numbers, emails and links out', 'no phone numbers in the description');
select is(pg_temp.run_as(:tony, $q$select public.save_technician_listing('{"listed": true, "work": ["cleaning"], "bio": "tony@x.com"}')::text$q$), 'ERR leave phone numbers, emails and links out', 'or emails');
select is(pg_temp.run_as(:tony, $q$select public.save_technician_listing('{"listed": true, "work": ["cleaning", "diagnostics", "crew"], "bio": "10 years on roofs, 2020 certified", "day_rate_centavos": 150000}')::text$q$), '', 'Tony turns his profile on');
select is(pg_temp.run_as(:liza, $q$select public.save_technician_listing('{"listed": true, "work": ["cleaning", "diagnostics"]}')::text$q$), '', 'so does Liza');
select is(pg_temp.run_as(:crew, $q$select public.save_technician_listing('{"listed": true, "work": ["crew"]}')::text$q$), '', 'and a company');
select is(pg_temp.run_as(:rosa, $q$select public.save_technician_listing('{"listed": true, "work": ["crew"]}')::text$q$), 'ERR apply as a technician first', 'only technicians have one');
select is(pg_temp.run_as(null, $q$select string_agg(display_name, ',') from public.technician_directory('cleaning')$q$), 'Liza,Tony', 'visitors can see and filter the list');
select is(pg_temp.run_as(null, $q$select string_agg(display_name, ',') from public.technician_directory(null, 'cabuyao')$q$), 'Tony', 'by city');
select is(pg_temp.run_as(null, $q$select (to_jsonb(d) ?| array['phone_e164', 'licence_no', 'base_location'])::text from public.technician_directory() d limit 1$q$), 'false', 'never a phone, licence number or place');
select is(pg_temp.run_as(null, 'select count(*)::text from public.technicians'), 'ERR permission denied for table technicians', 'the table itself stays closed');
update public.technicians set licence_expiry = current_date - 1 where display_name = 'Liza';
select is(pg_temp.run_as(null, $q$select string_agg(display_name, ',') from public.technician_directory('cleaning')$q$), 'Tony', 'an expired licence is not listed');
update public.technicians set licence_expiry = current_date + 100 where display_name = 'Liza';

-- Homeowner picks for cleaning: fixed price
insert into t select 'b1', pg_temp.book(:rosa, :'job', '{"service": "cleaning", "technician_id": "d1000000-0000-0000-0000-000000000000"}');
select is(pg_temp.st((select v from t where k = 'b1')), 'requested/250000/237500', 'asks Tony at the published price, nothing to pay yet');
select is(pg_temp.run_as(:tony, $q$select notes || '/' || city || '/' || tech_centavos || '/' || (to_jsonb(r) ?| array['address', 'contact_phone', 'customer_id']) from public.technician_requests() r$q$), 'Red light/Cabuyao/237500/false', 'Tony sees the job and his pay, not the address or phone');
select is(pg_temp.run_as(:tony, 'select count(*)::text from public.service_bookings'), '0', 'and cannot open the booking yet');
select is(pg_temp.run_as(:liza, 'select count(*)::text from public.technician_requests()'), '0', 'Liza sees nothing');
select is(pg_temp.run_as(:liza, format('select public.answer_request(%L, true, null, null)::text', (select v from t where k = 'b1'))), 'ERR booking not found', 'or answer it');
select is(pg_temp.run_as(:tony, format('select public.transition_booking(%L, ''accepted'')', (select v from t where k = 'b1'))), 'ERR this job was taken or is no longer open', 'he cannot skip the payment');
select is(pg_temp.run_as(:tony, format('select public.answer_request(%L, true, 900000, null)::text', (select v from t where k = 'b1'))), '', 'Tony says yes');
select is(pg_temp.st((select v from t where k = 'b1')), 'pending_payment/250000/237500', 'he cannot change a fixed price');
select is(pg_temp.run_as(:rosa, format('select display_name from public.booking_pick(%L)', (select v from t where k = 'b1'))), 'Tony', 'Rosa sees who said yes');
select is(public.record_payment('ev1', (select v from t where k = 'b1')::uuid, 250000, 'pay1'), 'recorded', 'she pays');
select is((select status || '/' || (technician_id = 'd1000000-0000-0000-0000-000000000000') from public.service_bookings where id = (select v from t where k = 'b1')::uuid), 'accepted/true', 'and the job is Tony''s, not sent to everyone');
select is(pg_temp.run_as(:tony, 'select address from public.service_bookings'), '12 Mabini St', 'now he sees the address');

-- Technician's own price
insert into t select 'b2', pg_temp.book(:rosa, :'job', '{"service": "diagnostics", "technician_id": "d1000000-0000-0000-0000-000000000000"}');
select is(pg_temp.st((select v from t where k = 'b2')), 'requested', 'no fixed price for diagnostics');
select is(pg_temp.run_as(:tony, format('select public.answer_request(%L, true, null, null)::text', (select v from t where k = 'b2'))), 'ERR enter your price', 'so he must give one');
select is(pg_temp.run_as(:tony, format('select public.answer_request(%L, false, null, ''Fully booked'')::text', (select v from t where k = 'b2'))), '', 'he says no');
select is(pg_temp.st((select v from t where k = 'b2')), 'pick_again', 'Rosa picks again');
select is(pg_temp.run_as(:tony, format('select public.pick_technician(%L, null)::text', (select v from t where k = 'b2'))), 'ERR booking not found', 'only the customer picks');
select is(pg_temp.run_as(:rosa, format('select public.pick_technician(%L, %L)::text', (select v from t where k = 'b2'), 'd3000000-0000-0000-0000-000000000000')), 'ERR this technician does not do that work', 'someone who does the work');
select is(pg_temp.run_as(:rosa, format('select string_agg(display_name || coalesce(distance_km > 20, null)::text, '','') from public.technician_directory(''diagnostics'', null, %L)', (select v from t where k = 'b2'))), 'Tonyfalse,Lizatrue', 'nearest first for her booking');
select is(pg_temp.run_as(:tony, format('select max(distance_km)::text from public.technician_directory(null, null, %L)', (select v from t where k = 'b2'))), null, 'no distances for someone else''s booking');
select is(pg_temp.run_as(:rosa, format('select public.pick_technician(%L, %L)::text', (select v from t where k = 'b2'), 'd2000000-0000-0000-0000-000000000000')), '', 'she asks Liza');
select is(pg_temp.run_as(:liza, format('select public.answer_request(%L, true, 300000, ''With report'')::text', (select v from t where k = 'b2'))), '', 'Liza gives ₱3,000');
select is(pg_temp.st((select v from t where k = 'b2')), 'pending_payment/300000/285000', '5% goes to VServe');
select is(pg_temp.run_as(:rosa, format('select public.pick_technician(%L, null)::text', (select v from t where k = 'b2'))), '', 'too much: she opens it to everyone');
select is(pg_temp.st((select v from t where k = 'b2')), 'quote_requested', 'and VServe prices it, as before');
select is(pg_temp.run_as(:rosa, format('select public.transition_booking(%L, ''cancelled'')', (select v from t where k = 'b2'))), 'cancelled', 'a request without a price can be closed');

-- A company hires
select is(pg_temp.book(:rosa, :'job', '{"service": "crew", "technician_id": "d1000000-0000-0000-0000-000000000000"}'), 'ERR bad service', 'homeowners do not hire crews');
select is(pg_temp.book(:sales, :'job', '{"service": "crew", "technician_id": "d1000000-0000-0000-0000-000000000000", "company_id": "b1000000-0000-0000-0000-000000000000"}'), 'ERR only the company owner or an admin can hire', 'owner or admin only');
select is(pg_temp.book(:hirer, :'job', '{"service": "crew", "company_id": "b1000000-0000-0000-0000-000000000000"}'), 'ERR pick a technician first', 'crew work needs a person');
select is(pg_temp.book(:crew, :'job', '{"service": "crew", "technician_id": "d3000000-0000-0000-0000-000000000000", "company_id": "b2000000-0000-0000-0000-000000000000"}'), 'ERR you cannot take your own booking', 'not your own company');
insert into t select 'h1', pg_temp.book(:hirer, :'job', '{"service": "crew", "work_days": 3, "technician_id": "d1000000-0000-0000-0000-000000000000", "company_id": "b1000000-0000-0000-0000-000000000000"}');
select is(pg_temp.run_as(:tony, $q$select hired_by || '/' || work_days || '/' || day_rate_centavos from public.technician_requests()$q$), 'Hire Solar/3/150000', 'Tony sees who hires, for how long, and his day rate');
select is(pg_temp.run_as(:tony, format('select public.answer_request(%L, true, 450000, null)::text', (select v from t where k = 'h1'))), '', 'he offers ₱4,500');
select is(pg_temp.st((select v from t where k = 'h1')), 'pending_payment/450000/427500', '5% fee on company jobs');
select is(pg_temp.run_as(:sales, 'select count(*)::text from public.service_bookings'), '0', 'other staff do not see it');
select is(pg_temp.run_as(:crew, 'select count(*)::text from public.service_bookings'), '0', 'nor other companies');
select is(pg_temp.run_as(:hirer, 'select count(*)::text from public.service_bookings'), '1', 'the hiring owner does');
insert into t select 'h2', pg_temp.book(:hirer, :'job', '{"service": "cleaning", "technician_id": "d1000000-0000-0000-0000-000000000000", "company_id": "b1000000-0000-0000-0000-000000000000"}');
select is(pg_temp.st((select v from t where k = 'h2')), 'requested/250000/237500', 'company cleaning: published price, 5% fee');

-- Suspended after saying yes: money goes back
update public.technicians set status = 'suspended' where display_name = 'Tony';
select is(public.record_payment('ev2', (select v from t where k = 'h1')::uuid, 450000, 'pay2'), 'refund_due', 'paid, but the technician was suspended');
select is((select status from public.service_bookings where id = (select v from t where k = 'h1')::uuid) || '/' || (select amount_centavos from public.refunds where booking_id = (select v from t where k = 'h1')::uuid), 'pick_again/450000', 'full refund and pick again');
select is(pg_temp.run_as(:tony, format('select public.answer_request(%L, true, null, null)::text', (select v from t where k = 'h2'))), 'ERR only approved technicians can accept jobs', 'a suspended technician cannot say yes');

-- Timers
update public.service_bookings set requested_at = now() - interval '25 hours' where id = (select v from t where k = 'h2')::uuid;
select public.bookings_tick();
select is(pg_temp.st((select v from t where k = 'h2')), 'pick_again/250000/237500', 'no answer in 24 hours');
update public.service_bookings set visit_date = current_date - 2 where id = (select v from t where k = 'h2')::uuid;
select public.bookings_tick();
select is(pg_temp.st((select v from t where k = 'h2')), 'cancelled/250000/237500', 'closed once the date has passed');
select is((select string_agg(distinct kind, ',') from public.notifications where kind like 'job_%' or kind like 'request_%'), 'job_paid,job_request,request_accepted,request_declined,request_unanswered', 'both sides are told at each step');
select is((select string_agg(proname, ',') from pg_proc where pronamespace = 'public'::regnamespace and proname in ('check_pick', 'tech_share', 'service_setting', 'notify_technician', 'notify_booker')
  and has_function_privilege('authenticated', oid, 'execute')), null, 'helpers are not callable from outside');
select * from finish();
rollback;
