-- The marketplace: posts, answers, picking, open customer requests, asking one company, supplier reviews, the company list.
begin;
create extension if not exists pgtap with schema extensions;
select plan(104);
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
create function pg_temp.g(p text) returns text language sql as $$ select v from t where k = p $$;
insert into auth.users (id, email) values
  ('c1000000-0000-0000-0000-000000000001', 'rosa@c.test'), ('c2000000-0000-0000-0000-000000000001', 'ben@c.test'),
  ('a1000000-0000-0000-0000-000000000001', 'tony@t.test'), ('a2000000-0000-0000-0000-000000000001', 'liza@t.test'), ('a3000000-0000-0000-0000-000000000001', 'new@t.test'),
  ('b1000000-0000-0000-0000-000000000001', 'owner@hire.test'), ('b1000000-0000-0000-0000-000000000002', 'sales@hire.test'), ('b2000000-0000-0000-0000-000000000001', 'owner@crew.test'),
  ('b3000000-0000-0000-0000-000000000001', 'owner@cebu.test'), ('b4000000-0000-0000-0000-000000000001', 'owner@parts.test'), ('b5000000-0000-0000-0000-000000000001', 'owner@new.test'),
  ('ad000000-0000-0000-0000-000000000001', 'admin@vserve.test'), ('de000000-0000-4000-8000-000000000001', 'demo-c@x.test'), ('de000000-0000-4000-8000-000000000002', 'demo-t@x.test');
update public.profiles set privacy_consent_at = now(), full_name = split_part(u.email, '@', 1) || ' Santos', phone_e164 = '+639171234567', email = u.email, created_at = now() - interval '30 days'
  from auth.users u where u.id = profiles.id;
update public.profiles set is_admin = true where id = 'ad000000-0000-0000-0000-000000000001';
insert into public.companies (id, type, legal_name, slug, cities, verification_level) values
  ('b1000000-0000-0000-0000-000000000000', 'installer', 'Hire Solar', 'hire', '{Cabuyao}', 'unverified'), ('b2000000-0000-0000-0000-000000000000', 'epc', 'Crew Solar', 'crew', '{Cabuyao,Calamba}', 'unverified'),
  ('b3000000-0000-0000-0000-000000000000', 'installer', 'Cebu Solar', 'cebu', '{Cebu City}', 'unverified'), ('b4000000-0000-0000-0000-000000000000', 'distributor', 'Parts Shop', 'parts', '{Cabuyao}', 'unverified'),
  ('b5000000-0000-0000-0000-000000000000', 'installer', 'New Solar', 'new-solar', '{Cabuyao}', 'unverified'), ('de000000-0000-4000-9000-0000000000aa', 'installer', 'Demo Solar', 'demo-solar', '{Cabuyao}', 'unverified');
update public.companies set verification_level = 'basic' where slug in ('hire', 'crew', 'cebu', 'demo-solar');
update public.companies set verification_level = 'verified' where slug = 'parts';
insert into public.company_members (company_id, profile_id, role) values
  ('b1000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000001', 'owner'), ('b1000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000002', 'installer'),
  ('b2000000-0000-0000-0000-000000000000', 'b2000000-0000-0000-0000-000000000001', 'owner'), ('b3000000-0000-0000-0000-000000000000', 'b3000000-0000-0000-0000-000000000001', 'owner'),
  ('b4000000-0000-0000-0000-000000000000', 'b4000000-0000-0000-0000-000000000001', 'owner'), ('b5000000-0000-0000-0000-000000000000', 'b5000000-0000-0000-0000-000000000001', 'owner');
insert into public.technicians (id, kind, profile_id, company_id, display_name, phone_e164, licence_type, licence_no, licence_expiry, base_location, base_city, status, listed, work) values
  ('d1000000-0000-0000-0000-000000000000', 'individual', 'a1000000-0000-0000-0000-000000000001', null, 'Tony', '+639171111111', 'TESDA', 'T-1', current_date + 100, 'SRID=4326;POINT(121.12 14.27)', 'Cabuyao', 'approved', true, '{cleaning,repair}'),
  ('d2000000-0000-0000-0000-000000000000', 'individual', 'a2000000-0000-0000-0000-000000000001', null, 'Liza', '+639172222222', 'PRC RME', 'R-2', current_date + 100, 'SRID=4326;POINT(121.05 14.60)', 'Quezon City', 'approved', false, '{}'),
  ('d3000000-0000-0000-0000-000000000000', 'individual', 'a3000000-0000-0000-0000-000000000001', null, 'Newbie', '+639173333333', 'TESDA', 'T-3', current_date + 100, 'SRID=4326;POINT(121.10 14.30)', 'Santa Rosa', 'pending_review', false, '{}'),
  ('d4000000-0000-0000-0000-000000000000', 'individual', 'de000000-0000-4000-8000-000000000002', null, 'Demo Tony', '+639000000000', 'TESDA', 'D-4', current_date + 100, 'SRID=4326;POINT(121.10 14.30)', 'Santa Rosa', 'approved', false, '{}');
\set rosa '''c1000000-0000-0000-0000-000000000001'''
\set ben '''c2000000-0000-0000-0000-000000000001'''
\set tony '''a1000000-0000-0000-0000-000000000001'''
\set liza '''a2000000-0000-0000-0000-000000000001'''
\set newbie '''a3000000-0000-0000-0000-000000000001'''
\set hirer '''b1000000-0000-0000-0000-000000000001'''
\set staff '''b1000000-0000-0000-0000-000000000002'''
\set crew '''b2000000-0000-0000-0000-000000000001'''
\set cebu '''b3000000-0000-0000-0000-000000000001'''
\set parts '''b4000000-0000-0000-0000-000000000001'''
\set newco '''b5000000-0000-0000-0000-000000000001'''
\set admin '''ad000000-0000-0000-0000-000000000001'''
\set democ '''de000000-0000-4000-8000-000000000001'''
\set demot '''de000000-0000-4000-8000-000000000002'''
create function pg_temp.post(p_uid uuid, p_more jsonb) returns text language sql as $$
  select pg_temp.run_as(p_uid, format('select public.create_market_post(%L)::text', '{"service": "repair", "details": "The inverter shows a red light since yesterday", "declared_kwp": 5, "address": "12 Mabini St", "barangay": "Pulo", "city": "Cabuyao", "lat": 14.2716, "lng": 121.1250, "visit_window": "morning", "contact_phone": "+639171234567"}'::jsonb
    || jsonb_build_object('start_date', current_date + 5) || p_more)) $$;

-- Homeowner posts
select is(pg_temp.post(null, '{}'), 'ERR permission denied for function create_market_post', 'visitors cannot post');
select is(pg_temp.post(:rosa, '{"details": "Call me 0917 123 4567 please"}'), 'ERR leave phone numbers, emails and links out', 'no phone numbers in a post');
select is(pg_temp.post(:rosa, '{"service": "crew"}'), 'ERR bad service', 'crew work is for companies');
select is(pg_temp.post(:rosa, '{"service": "cleaning"}'), 'ERR bad service', 'cleaning keeps its fixed price');
select is(pg_temp.post(:rosa, '{"photo_path": "uploads/c2000000-0000-0000-0000-000000000001/x.jpg"}'), 'ERR bad photo', 'only an own photo');
select is(pg_temp.post(:rosa, '{"start_date": "2020-01-01"}'), 'ERR choose a date from tomorrow to 60 days ahead', 'a date ahead');
insert into t values ('p1', pg_temp.post(:rosa, '{"on_board": true, "people": 5, "days": 9, "day_price_centavos": 99900, "photo_path": "uploads/c1000000-0000-0000-0000-000000000001/x.jpg"}'));
select is((select people || '/' || days || '/' || coalesce(day_price_centavos::text, '-') from public.market_posts where id = pg_temp.g('p1')::uuid), '1/1/-', 'a homeowner post is one visit, and technicians set the price');
insert into t values ('p2', pg_temp.post(:rosa, '{"service": "inspection", "details": "Yearly check of my system"}'));
select is(pg_temp.run_as(null, 'select string_agg(service, '','') from public.market_cards()'), 'repair', 'visitors see only posts with the box ticked');
select is(pg_temp.run_as(null, $q$select concat_ws('/', city, details, barangay, photo_path, blocked) from public.market_cards()$q$), 'Cabuyao/sign_in', 'and only the city, not her words, barangay or photo');
select is(pg_temp.run_as(null, $q$select (to_jsonb(c) ?| array['address', 'contact_phone', 'location', 'author_id'])::text from public.market_cards() c$q$), 'false', 'never the address or phone');
select is(pg_temp.run_as(:ben, 'select count(*)::text from public.market_cards()'), '1', 'another customer sees the same as a visitor');
select is(pg_temp.run_as(:ben, 'select count(*)::text from public.market_posts'), '0', 'and nothing in the table');
select is(pg_temp.run_as(:newbie, $q$select count(*) || '/' || max(blocked) from public.market_cards()$q$), '1/not_checked', 'nor does a technician who is not checked yet');
select is(pg_temp.run_as(:tony, $q$select string_agg(service || ':' || barangay || ':' || distance_km, ',' order by service) from public.market_cards()$q$), 'inspection:Pulo:1,repair:Pulo:1', 'a checked technician sees every post with the details');
select is(pg_temp.run_as(:tony, $q$select public.can_read_service_file('uploads/c1000000-0000-0000-0000-000000000001/x.jpg')::text$q$), 'true', 'and the photo');
select is(pg_temp.run_as(:ben, $q$select public.can_read_service_file('uploads/c1000000-0000-0000-0000-000000000001/x.jpg')::text$q$), 'false', 'others do not get the photo');
select is(pg_temp.run_as(:demot, 'select count(*) || ''/'' || max(coalesce(details, ''-'')) || ''/'' || max(blocked) from public.market_cards()'), '1/-/sample', 'a sample technician gets nothing private');
select is(pg_temp.run_as(null, $q$select count(*)::text from public.market_cards(null, null, null, 'manila')$q$), '0', 'search by city');

-- Answers
create function pg_temp.ans(p_uid uuid, p_post text, p_price text, p_note text default '') returns text language sql as $$
  select pg_temp.run_as(p_uid, format('select public.answer_market_post(%L, %s, %L)::text', p_post, p_price, p_note)) $$;
select is(pg_temp.ans(:newbie, pg_temp.g('p1'), '180000'), 'ERR VServe checks your licence first', 'only checked technicians answer');
select is(pg_temp.ans(:ben, pg_temp.g('p1'), '180000'), 'ERR apply as a technician first', 'and only technicians');
select is(pg_temp.ans(:demot, pg_temp.g('p1'), '180000'), 'ERR this is a sample', 'sample technicians cannot answer real people');
select is(pg_temp.ans(:tony, pg_temp.g('p1'), 'null'), 'ERR enter your price', 'with a price');
select is(pg_temp.ans(:tony, pg_temp.g('p1'), '180000', 'www.tony.ph'), 'ERR leave phone numbers, emails and links out', 'no links');
select is(pg_temp.ans(:tony, pg_temp.g('p1'), '200000', 'Monday morning'), '', 'Tony sends a price');
select is(pg_temp.ans(:tony, pg_temp.g('p1'), '180000', 'Monday morning'), '', 'and can change it');
select is(pg_temp.ans(:liza, pg_temp.g('p1'), '220000', 'Tomorrow'), '', 'Liza too');
select is((select count(*)::integer from public.notifications where kind = 'market_answer' and link = '/market/' || pg_temp.g('p1')), 2, 'Rosa hears once from each');
select is(pg_temp.run_as(:tony, $q$select string_agg(state || ':' || tech_centavos, ',') from public.my_market_answers()$q$), 'waiting:171000', 'he sees what he would get after the 5%');
select is(pg_temp.run_as(:tony, 'select count(*)::text from public.market_answers'), '1', 'he cannot read the other price');
select is(pg_temp.run_as(:ben, format('select count(*)::text from public.market_answer_list(%L)', pg_temp.g('p1'))), '0', 'neither can another customer');
select is(pg_temp.run_as(:rosa, format($q$select string_agg(name || ':' || total_centavos || ':' || coalesce(note, ''), ',') from public.market_answer_list(%L)$q$, pg_temp.g('p1'))), 'Tony:180000:Monday morning,Liza:220000:Tomorrow', 'Rosa sees both, lowest price first');
update public.settings set value = '2' where key = 'market.repair_prices';
insert into public.technicians (id, kind, profile_id, display_name, licence_type, licence_no, licence_expiry, base_location, status) values
  ('d5000000-0000-0000-0000-000000000000', 'individual', :ben, 'Ben', 'TESDA', 'T-5', current_date + 100, 'SRID=4326;POINT(121.10 14.30)', 'approved');
select is(pg_temp.ans(:ben, pg_temp.g('p1'), '100000'), 'ERR this post has enough prices', 'a post takes a limited number of prices');
select is(pg_temp.ans(:tony, pg_temp.g('p1'), '175000', 'Monday morning'), '', 'but those inside can still change theirs');
update public.settings set value = '5' where key = 'market.repair_prices';

-- Picking
insert into t select 'a_tony', a.id::text from public.market_answers a where a.technician_id = 'd1000000-0000-0000-0000-000000000000';
insert into t select 'a_liza', a.id::text from public.market_answers a where a.technician_id = 'd2000000-0000-0000-0000-000000000000';
select is(pg_temp.run_as(:ben, format('select public.pick_market_answer(%L)::text', pg_temp.g('a_tony'))), 'ERR answer not found', 'only the one who posted picks');
insert into t values ('b1', pg_temp.run_as(:rosa, format('select public.pick_market_answer(%L)::text', pg_temp.g('a_tony'))));
select is((select status || '/' || service || '/' || price_centavos || '/' || tech_centavos || '/' || address from public.service_bookings where id = pg_temp.g('b1')::uuid), 'pending_payment/repair/175000/166250/12 Mabini St', 'the pick is a booking at his price, less 5%');
select is(pg_temp.run_as(:tony, 'select count(*)::text from public.service_bookings'), '0', 'he sees no address before the payment');
select is(pg_temp.run_as(:tony, 'select string_agg(status || city, '','') from public.technician_requests()'), 'pending_paymentCabuyao', 'only that she picked him');
select is(pg_temp.run_as(:rosa, format('select public.pick_market_answer(%L)::text', pg_temp.g('a_liza'))), 'ERR you already have enough people', 'one pick for one visit');
select is(pg_temp.run_as(:tony, format('select public.take_back_market_answer(%L)::text', pg_temp.g('p1'))), 'ERR you are already picked', 'he cannot walk away now');
select is(pg_temp.run_as(:liza, $q$select string_agg(state, ',') from public.my_market_answers()$q$), 'other', 'Liza sees that someone else was picked');
select is(pg_temp.run_as(null, 'select count(*)::text from public.market_cards()'), '0', 'the post leaves the list');
update public.service_bookings set payment_due_at = now() - interval '1 minute' where id = pg_temp.g('b1')::uuid;
select ok(public.bookings_tick() >= 1, 'she does not pay in time');
select is(pg_temp.run_as(null, 'select count(*)::text from public.market_cards()'), '1', 'the post is open again');
insert into t values ('b2', pg_temp.run_as(:rosa, format('select public.pick_market_answer(%L)::text', pg_temp.g('a_tony'))));
select is(public.record_payment('ev1', pg_temp.g('b2')::uuid, 175000, 'pay1'), 'recorded', 'she picks him again and pays');
select is(pg_temp.run_as(:tony, 'select address || status from public.service_bookings'), '12 Mabini Staccepted', 'now he has the address');
select is(pg_temp.run_as(:tony, $q$select string_agg(state || (booking_id is not null), ',') from public.my_market_answers()$q$), 'jobtrue', 'and the job');
select is(pg_temp.run_as(:liza, format('select public.take_back_market_answer(%L)::text', pg_temp.g('p1'))), '', 'Liza can take hers back');
select is(pg_temp.run_as(:rosa, $q$select string_agg(service || ':' || places_left || ':' || answers, ',' order by service) from public.my_market_posts()$q$), 'inspection:1:0,repair:0:1', 'Rosa sees her posts');

-- Company job posts
select is(pg_temp.post(:staff, '{"company_id": "b1000000-0000-0000-0000-000000000000", "service": "crew"}'), 'ERR only the company owner or an admin can hire', 'only an owner or admin posts for a company');
select is(pg_temp.post(:hirer, '{"company_id": "b2000000-0000-0000-0000-000000000000", "service": "crew"}'), 'ERR only the company owner or an admin can hire', 'not for another company');
select is(pg_temp.post(:newco, '{"company_id": "b5000000-0000-0000-0000-000000000000", "service": "crew"}'), 'ERR VServe checks your company first', 'only checked companies post jobs');
insert into t values ('p3', pg_temp.post(:hirer, '{"company_id": "b1000000-0000-0000-0000-000000000000", "service": "crew", "details": "10 kWp on a metal roof. Bring your harness.", "people": 2, "days": 3, "day_price_centavos": 120000}'));
select is(pg_temp.run_as(null, $q$select company || '/' || details || '/' || people || 'x' || days || '/' || day_price_centavos || '/' || tech_day_centavos from public.market_cards(null, false)$q$), 'Hire Solar/10 kWp on a metal roof. Bring your harness./2x3/120000/114000', 'a job post is public, with what the technician gets');
select is(pg_temp.ans(:tony, pg_temp.g('p3'), '1'), '', 'I can do it');
select is(pg_temp.ans(:liza, pg_temp.g('p3'), '9900000'), '', 'so can Liza');
select is((select string_agg(distinct day_price_centavos::text, ',') from public.market_answers where post_id = pg_temp.g('p3')::uuid), '120000', 'at the pay in the post');
select is(pg_temp.ans(:ben, pg_temp.g('p3'), 'null'), '', 'and Ben');
insert into t select 'x' || row_number() over (order by a.created_at, t.display_name desc), a.id::text from public.market_answers a join public.technicians t on t.id = a.technician_id where a.post_id = pg_temp.g('p3')::uuid;
insert into t values ('b3', pg_temp.run_as(:hirer, format('select public.pick_market_answer(%L)::text', pg_temp.g('x1'))));
select is((select status || '/' || price_centavos || '/' || tech_centavos || '/' || work_days || '/' || (company_id = 'b1000000-0000-0000-0000-000000000000') from public.service_bookings
  where id = pg_temp.g('b3')::uuid), 'pending_payment/360000/342000/3/true', 'three days, paid by the company');
select is(pg_temp.run_as(:hirer, format('select places_left::text from public.market_cards(%L)', pg_temp.g('p3'))), '1', 'one more person needed');
select isnt(pg_temp.run_as(:hirer, format('select public.pick_market_answer(%L)::text', pg_temp.g('x2'))), null, 'picks the second');
select is(pg_temp.run_as(:hirer, format('select public.pick_market_answer(%L)::text', pg_temp.g('x3'))), 'ERR you already have enough people', 'then it is full');
select is(pg_temp.run_as(:rosa, format('select public.close_market_post(%L)::text', pg_temp.g('p3'))), 'ERR post not found', 'others cannot close it');
select is(pg_temp.run_as(:hirer, format('select public.close_market_post(%L)::text', pg_temp.g('p3'))), '', 'the company can');
select is(pg_temp.run_as(:rosa, format('select public.remove_market_post(%L, ''Not allowed'')::text', pg_temp.g('p2'))), 'ERR admins only', 'only VServe takes a post down');
select is(pg_temp.run_as(:admin, format('select public.remove_market_post(%L, ''Asks for something else'')::text', pg_temp.g('p2'))), '', 'with a reason');
select is(pg_temp.run_as(:rosa, format('select status || moderation_note from public.market_cards(%L)', pg_temp.g('p2'))), 'removedAsks for something else', 'that the poster can read');
select is(pg_temp.run_as(:tony, format('select count(*)::text from public.market_cards(%L)', pg_temp.g('p2'))), '0', 'and nobody else opens it');

-- A homeowner can also ask one technician for a repair
select is(split_part(pg_temp.run_as(:rosa, format('select public.create_booking(%L)::text', '{"service": "repair", "declared_kwp": 4.5, "address": "12 Mabini St", "city": "Cabuyao", "lat": 14.2716, "lng": 121.1250, "visit_window": "morning", "contact_phone": "+639171234567", "technician_id": "d1000000-0000-0000-0000-000000000000"}'::jsonb || jsonb_build_object('visit_date', current_date + 5))), ' ', 1) ~ '^[0-9a-f-]{36}$', true, 'asks Tony for a repair');

-- Customers who want solar
insert into public.customer_profiles (id, owner_id, address, barangay, city, location, property_type, roof_type, monthly_kwh, goals, budget_centavos)
select v.id::uuid, v.owner::uuid, '1 Rizal St', 'Pulo', 'Cabuyao', 'SRID=4326;POINT(121.125 14.2716)', 'house', 'metal', array[500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500], '{"goal": "save"}', 30000000
from (values ('e1000000-0000-0000-0000-000000000000', :rosa), ('e2000000-0000-0000-0000-000000000000', :ben), ('e3000000-0000-0000-0000-000000000000', :democ)) v(id, owner);
insert into public.roof_checks (customer_profile_id, location, source, est_kwp, max_panels, est_annual_kwh, imagery_quality) select id, location, 'solar_api', 5, 10, 7000, 'MEDIUM' from public.customer_profiles;
insert into t values ('r1', pg_temp.run_as(:rosa, $q$select public.ask_for_offers('Near the church', true)::text$q$));
select is((select string_agg(c.slug, ',' order by c.slug) from public.request_invites i join public.companies c on c.id = i.company_id where i.request_id = pg_temp.g('r1')::uuid), 'crew,hire', 'two companies serve her city; a sample company is never asked');
select is(pg_temp.run_as(null, $q$select city || '/' || avg_monthly_kwh || '/' || budget_centavos || '/' || places_left || '/' || coalesce(card::text, '-') from public.market_customers()$q$), 'Cabuyao/500/30000000/1/-', 'everyone sees city, use, budget and places');
select is(pg_temp.run_as(:hirer, $q$select (card ->> 'notes') || '/' || (card ->> 'barangay') || '/' || (card ?| array['name', 'phone', 'address']) from public.market_customers('b1000000-0000-0000-0000-000000000000')$q$), 'Near the church/Pulo/false', 'a checked installer sees the card, still without her name');
select is(pg_temp.run_as(:ben, $q$select coalesce(card::text, '-') || blocked from public.market_customers('b1000000-0000-0000-0000-000000000000')$q$), '-not_company', 'not by naming someone else''s company');
select is(pg_temp.run_as(:cebu, $q$select blocked from public.market_customers('b3000000-0000-0000-0000-000000000000')$q$), 'area', 'a company from another area is told so');
select is(pg_temp.run_as(:cebu, format('select public.take_open_request(%L, %L)::text', pg_temp.g('r1'), 'b3000000-0000-0000-0000-000000000000')), 'ERR this city is not in your area', 'and cannot take her');
select is(pg_temp.run_as(:parts, format('select public.take_open_request(%L, %L)::text', pg_temp.g('r1'), 'b4000000-0000-0000-0000-000000000000')), 'ERR only solar installers can take a customer', 'nor can a shop');
update public.companies set cities = '{Cebu City,Cabuyao}' where slug = 'cebu';
insert into t values ('l1', pg_temp.run_as(:cebu, format('select public.take_open_request(%L, %L)::text', pg_temp.g('r1'), 'b3000000-0000-0000-0000-000000000000')));
select is((select l.full_name || '/' || l.source from public.leads l where l.id = pg_temp.g('l1')::uuid), 'rosa Santos/marketplace', 'taking the free place opens her details as a lead');
select is((select sum(delta)::integer from public.lead_credits where company_id = 'b3000000-0000-0000-0000-000000000000' and reason = 'accept'), -1, 'for 1 credit');
select is(pg_temp.run_as(:rosa, format('select public.set_request_board(%L, false)::text', pg_temp.g('r1'))), '', 'she can stop showing it');
select is(pg_temp.run_as(null, 'select count(*)::text from public.market_customers()'), '0', 'and it is gone');

-- Asking one company
select is(pg_temp.run_as(:rosa, $q$select public.ask_company('b1000000-0000-0000-0000-000000000000', null)::text$q$), 'ERR you already asked this company', 'not twice');
select is(pg_temp.run_as(:ben, $q$select public.ask_company('de000000-0000-4000-9000-0000000000aa', null)::text$q$), 'ERR this is a sample', 'a real customer cannot ask a sample company');
select is(pg_temp.run_as(:ben, $q$select public.ask_company('b4000000-0000-0000-0000-000000000000', null)::text$q$), 'ERR company not found', 'only installers make offers');
insert into t values ('r2', pg_temp.run_as(:ben, $q$select public.ask_company('b1000000-0000-0000-0000-000000000000', 'Two floors')::text$q$));
select is((select count(*) || '/' || bool_and(r.hand_picked) || '/' || bool_or(r.on_board) from public.request_invites i join public.proposal_requests r on r.id = i.request_id where r.id = pg_temp.g('r2')::uuid), '1/true/false', 'only that company is asked, and nothing is public');
select is(pg_temp.run_as(:hirer, format('select public.respond_request_invite(%L, false, ''Busy'')::text', (select id from public.request_invites where request_id = pg_temp.g('r2')::uuid))), null, 'it says no');
select is((select count(*)::integer from public.request_invites where request_id = pg_temp.g('r2')::uuid), 1, 'nobody else is asked for him');
select is((select count(*)::integer from public.notifications where profile_id = :ben and kind = 'request_no'), 1, 'and he is told');
select is(pg_temp.run_as(:rosa, format('select public.fill_request(%L)::text', pg_temp.g('r2'))), 'ERR request not found', 'only he can ask for more');
select is(pg_temp.run_as(:ben, format('select public.fill_request(%L)::text', pg_temp.g('r2'))), '2', 'VServe finds two more');

-- Reviews of a supplier
insert into public.charges (id, kind, payer_id, amount_centavos, description, expires_at) values ('f1000000-0000-0000-0000-000000000000', 'order', :rosa, 100000, 'Equipment order', now() + interval '1 hour');
insert into public.orders (id, charge_id, buyer_id, seller_company_id, status, fulfilment, contact_phone, items_centavos, delivery_fee_centavos, total_centavos)
values ('f2000000-0000-0000-0000-000000000000', 'f1000000-0000-0000-0000-000000000000', :rosa, 'b4000000-0000-0000-0000-000000000000', 'shipped', 'pickup', '+639171234567', 100000, 0, 100000);
\set rev 'select public.submit_order_review(''f2000000-0000-0000-0000-000000000000'', 5, ''Arrived early and well packed, all six panels.'')'
select is(pg_temp.run_as(:rosa, :'rev'), 'ERR reviews open after the order arrives', 'not before it arrives');
update public.orders set status = 'delivered' where id = 'f2000000-0000-0000-0000-000000000000';
select is(pg_temp.run_as(:ben, :'rev'), 'ERR order not found', 'only the buyer');
insert into public.company_members (company_id, profile_id, role) values ('b4000000-0000-0000-0000-000000000000', :rosa, 'sales');
select is(pg_temp.run_as(:rosa, :'rev'), 'ERR you cannot review your own company', 'nobody from the shop itself');
delete from public.company_members where profile_id = :rosa;
select is(pg_temp.run_as(:rosa, $q$select can_review::text from public.my_order_review('f2000000-0000-0000-0000-000000000000')$q$), 'true', 'the order page offers it');
select is(pg_temp.run_as(:rosa, :'rev'), 'published', 'Rosa reviews her order');
select is(pg_temp.run_as(:rosa, :'rev'), 'ERR you already reviewed this order', 'once');
select is(pg_temp.run_as(null, $q$select reviewer || '/' || rating || '/' || bought from public.company_reviews('parts')$q$), 'rosa S./5/true', 'everyone reads it, marked as a buyer');

-- The company list
select is(pg_temp.run_as(null, $q$select string_agg(slug, ',') from public.market_companies('installer', 'cabuyao')$q$), 'cebu,crew,demo-solar,hire', 'checked installers that serve a city');
select is(pg_temp.run_as(null, $q$select slug || '/' || rating_avg || '/' || finished from public.market_companies('supplier')$q$), 'parts/5.00/1', 'suppliers with stars and delivered orders');
select is(pg_temp.run_as(:hirer, $q$insert into public.company_marketplace (company_id, about) values ('b1000000-0000-0000-0000-000000000000', 'Text 0917 123 4567 now')$q$), 'ERR leave phone numbers, emails and links out', 'no phone numbers on a profile');
select is(pg_temp.run_as(:hirer, $q$insert into public.company_photos (company_id, path, caption) values ('b2000000-0000-0000-0000-000000000000', 'b2000000-0000-0000-0000-000000000000/x.webp', 'Our work')$q$), 'ERR new row violates row-level security policy for table "company_photos"', 'no photos on another company');
select is(pg_temp.run_as(:hirer, $q$insert into public.company_photos (company_id, path, caption) values ('b1000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000000/x.webp', 'Home, 5 kWp')$q$), 'ok', 'photos on its own');
select is(pg_temp.run_as(null, $q$select photos -> 0 ->> 'caption' from public.market_companies(null, null, null, 'hire')$q$), 'Home, 5 kWp', 'everyone sees them');
select is(pg_temp.run_as(:hirer, format('select public.remove_company_photo(%L, ''Not a roof'')::text', (select id from public.company_photos))), 'ERR admins only', 'only VServe takes a photo down');
select is(pg_temp.run_as(:admin, format('select public.remove_company_photo(%L, ''Not a roof'')::text', (select id from public.company_photos))), '', 'with a reason');
select is(pg_temp.run_as(null, $q$select jsonb_array_length(photos)::text from public.market_companies(null, null, null, 'hire')$q$), '0', 'and it is gone');
select is(pg_temp.run_as(:hirer, $q$insert into public.company_photos (company_id, path, caption) values ('b1000000-0000-0000-0000-000000000000', 'sample/photos/roof.webp', 'Not ours')$q$), 'ERR new row violates row-level security policy for table "company_photos"', 'the site''s own pictures are only for sample companies');

select * from finish();
rollback;
