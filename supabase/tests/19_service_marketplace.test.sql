-- Technician marketplace: prices, applications, job board, payment webhook, state machine, timers.
begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

insert into auth.users (id, email) values
  ('c0000000-0000-0000-0000-000000000001', 'customer@x.test'),
  ('a0000000-0000-0000-0000-000000000001', 'tech1@x.test'),
  ('a0000000-0000-0000-0000-000000000002', 'tech2@x.test'),
  ('a0000000-0000-0000-0000-000000000003', 'farTech@x.test'),
  ('90000000-0000-0000-0000-000000000001', 'admin@vserve.test');
update public.profiles set is_admin = true where id = '90000000-0000-0000-0000-000000000001';

create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.err_as(uid uuid, stmt text) returns text language plpgsql as $$
declare m text := 'ok';
begin
  perform pg_temp.as_user(uid);
  begin execute stmt; exception when others then m := sqlerrm; end;
  execute 'reset role';
  return m;
end $$;
create function pg_temp.val_as(uid uuid, q text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(uid);
  execute q into v;
  execute 'reset role';
  return v;
end $$;
create temp table t (k text primary key, v text);
grant all on t to authenticated, service_role;
\set cust '''c0000000-0000-0000-0000-000000000001'''
\set booking '{"service": "cleaning", "declared_kwp": 4.5, "address": "12 Mabini St", "barangay": "Pulo", "city": "Cabuyao", "province": "Laguna", "lat": 14.2716, "lng": 121.1250, "visit_window": "morning", "contact_phone": "+639171234567"}'

-- Prices
select is((select price_centavos || '/' || tech_centavos from public.service_price('cleaning', 3)), '150000/120000', '3 kWp is the first tier');
select is((select price_centavos::text from public.service_price('cleaning', 3.01)), '250000', 'just above 3 kWp is the second tier');
select is((select price_centavos::text from public.service_price('cleaning', 10)), '400000', '10 kWp is the top tier');
select is((select count(*)::text from public.service_price('cleaning', 10.5)), '0', 'above 10 kWp is a quote request');
select is((select count(*)::text from public.service_price('inspection', 2)), '0', 'inspection has no price yet');

-- Booking: price from the server
insert into t select 'b1', pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select public.create_booking(%L::jsonb || jsonb_build_object('visit_date', current_date + 3, 'price_centavos', 1))$q$, :'booking'));
select is((select status || '/' || price_centavos || '/' || tech_centavos || '/' || price_version from public.service_bookings where id = (select v from t where k = 'b1')::uuid),
  'pending_payment/250000/200000/1', 'a 4.5 kWp cleaning costs ₱2,500, whatever the page sends');
insert into t select 'q1', pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select public.create_booking(%L::jsonb || jsonb_build_object('visit_date', current_date + 3, 'service', 'diagnostics'))$q$, :'booking'));
select is((select status || '/' || coalesce(price_centavos::text, 'none') from public.service_bookings where id = (select v from t where k = 'q1')::uuid),
  'quote_requested/none', 'diagnostics is a quote request');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.create_booking(%L::jsonb || jsonb_build_object('visit_date', current_date))$q$, :'booking')),
  'choose a date from tomorrow to 60 days ahead', 'no same-day bookings');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.price_quote_request(%L, 300000, 240000)$q$, (select v from t where k = 'q1'))),
  'admins only', 'only VServe prices quote requests');
select is(pg_temp.err_as('90000000-0000-0000-0000-000000000001', format($q$select public.price_quote_request(%L, 300000, 240000)$q$, (select v from t where k = 'q1'))),
  'ok', 'an admin prices it');

-- Technicians
\set app '{"display_name": "Juan Tech", "phone_e164": "+639181112222", "licence_type": "TESDA", "licence_no": "TESDA-123", "id_document_path": "technicians/x/id.jpg", "licence_document_path": "technicians/x/lic.jpg", "lat": 14.2800, "lng": 121.1300, "base_city": "Cabuyao"}'
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', $q$select public.save_technician('{"display_name": "Juan"}', true)$q$),
  'application incomplete', 'an incomplete application cannot be submitted');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', format($q$select public.save_technician(%L::jsonb || jsonb_build_object('licence_expiry', current_date + 365), true)$q$, :'app')), 'ok', 'technician 1 applies');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000002', format($q$select public.save_technician(%L::jsonb || jsonb_build_object('licence_expiry', current_date + 365, 'display_name', 'Pedro'), true)$q$, :'app')), 'ok', 'technician 2 applies');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000003', format($q$select public.save_technician(%L::jsonb || jsonb_build_object('licence_expiry', current_date + 365, 'lat', 10.3, 'lng', 123.9), true)$q$, :'app')), 'ok', 'a technician in Cebu applies');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', $q$select public.review_technician((select id from public.technicians limit 1), 'approved', null)$q$),
  'admins only', 'technicians cannot approve themselves');
select pg_temp.as_user('90000000-0000-0000-0000-000000000001');
select public.review_technician(id, 'approved', null) from public.technicians;
reset role;
select is(pg_temp.val_as('a0000000-0000-0000-0000-000000000001', 'select count(*) from public.open_jobs()'), '0', 'nothing on the board before payment');

-- Payment: webhook only, duplicates ignored
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.record_payment('evt_x', %L, 250000, 'pay_x')$q$, (select v from t where k = 'b1'))),
  'permission denied for function record_payment', 'nobody can mark a booking paid from the app');
set local role service_role;
select is(public.record_payment('evt_1', (select v from t where k = 'b1')::uuid, 250000, 'pay_1'), 'recorded', 'the verified webhook pays the booking');
select is(public.record_payment('evt_1', (select v from t where k = 'b1')::uuid, 250000, 'pay_1'), 'duplicate', 'a repeated event changes nothing');
select is(public.record_payment('evt_1b', (select v from t where k = 'b1')::uuid, 250000, 'pay_1'), 'duplicate', 'the same payment in another event is not a second payment');
select is(public.record_payment('evt_2', (select v from t where k = 'b1')::uuid, 250000, 'pay_2'), 'refund_due', 'a second payment is refunded');
reset role;
select is((select status || '/' || (select count(*) from public.payments) || '/' || (select count(*) from public.refunds) from public.service_bookings where id = (select v from t where k = 'b1')::uuid),
  'broadcasted/2/1', 'broadcast, two payments, one refund due');

-- Job board: area, size, payout; never the address or phone
select is(pg_temp.val_as('a0000000-0000-0000-0000-000000000001', $q$select city || '/' || declared_kwp || '/' || payout_centavos || '/' || distance_km from public.open_jobs()$q$),
  'Cabuyao/4.50/200000/1.1', 'a nearby technician sees the area, size and net payout');
select is(pg_temp.val_as('a0000000-0000-0000-0000-000000000003', 'select count(*) from public.open_jobs()'), '0', 'a technician 500 km away does not');
select is(pg_temp.val_as('a0000000-0000-0000-0000-000000000001', 'select count(*) from public.service_bookings'), '0', 'the address and phone stay hidden before accepting');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000003', format($q$select public.transition_booking(%L, 'accepted')$q$, (select v from t where k = 'b1'))),
  'this job is outside your area', 'out-of-area technicians cannot accept');

-- First to accept wins
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', format($q$select public.transition_booking(%L, 'accepted')$q$, (select v from t where k = 'b1'))), 'ok', 'technician 1 accepts');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000002', format($q$select public.transition_booking(%L, 'accepted')$q$, (select v from t where k = 'b1'))),
  'this job was taken or is no longer open', 'technician 2 is too late');
select is(pg_temp.val_as('a0000000-0000-0000-0000-000000000001', 'select contact_phone from public.service_bookings'), '+639171234567', 'after accepting, the phone is visible');

-- Visit: photos and checklist gate each step
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', format($q$select public.transition_booking(%L, 'en_route')$q$, (select v from t where k = 'b1'))), 'ok', 'on the way');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', format($q$select public.transition_booking(%L, 'in_progress')$q$, (select v from t where k = 'b1'))),
  'take at least 2 before photos', 'two before photos first');
select pg_temp.as_user('a0000000-0000-0000-0000-000000000001');
select public.add_booking_photo((select v from t where k = 'b1')::uuid, 'before', 'bookings/' || (select v from t where k = 'b1') || '/b' || i || '.jpg') from generate_series(1, 2) i;
select public.transition_booking((select v from t where k = 'b1')::uuid, 'in_progress');
select public.add_booking_photo((select v from t where k = 'b1')::uuid, 'after', 'bookings/' || (select v from t where k = 'b1') || '/a' || i || '.jpg') from generate_series(1, 2) i;
reset role;
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', format($q$select public.transition_booking(%L, 'awaiting_approval')$q$, (select v from t where k = 'b1'))),
  'finish the checklist', 'the checklist must be done');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', format($q$select public.save_checklist(%L, '{"panels_rinsed": true, "no_damage": true}')$q$, (select v from t where k = 'b1'))), 'ok', 'checklist ticked');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', format($q$select public.transition_booking(%L, 'awaiting_approval')$q$, (select v from t where k = 'b1'))), 'ok', 'job done, waiting for the customer');
select is(pg_temp.err_as('a0000000-0000-0000-0000-000000000001', format($q$select public.transition_booking(%L, 'completed')$q$, (select v from t where k = 'b1'))),
  'that change is not allowed now', 'the technician cannot approve their own job');
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.transition_booking(%L, 'completed')$q$, (select v from t where k = 'b1'))), 'ok', 'the customer approves');
select is((select amount_centavos::text from public.payouts), '200000', 'the technician''s payout is recorded');

-- Cancelling: full refund before acceptance; after acceptance it goes to the admin
insert into t select 'b2', pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select public.create_booking(%L::jsonb || jsonb_build_object('visit_date', current_date + 5))$q$, :'booking'));
set local role service_role;
select public.record_payment('evt_3', (select v from t where k = 'b2')::uuid, 250000, 'pay_3');
reset role;
select is(pg_temp.err_as('c0000000-0000-0000-0000-000000000001', format($q$select public.transition_booking(%L, 'cancelled')$q$, (select v from t where k = 'b2'))), 'ok', 'cancel before a technician accepts');
select is((select amount_centavos || '/' || reason from public.refunds where booking_id = (select v from t where k = 'b2')::uuid),
  '250000/cancelled before a technician accepted', 'full refund');

-- Timers
insert into t select 'b3', pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select public.create_booking(%L::jsonb || jsonb_build_object('visit_date', current_date + 5))$q$, :'booking'));
update public.service_bookings set payment_due_at = now() - interval '1 minute' where id = (select v from t where k = 'b3')::uuid;
insert into t select 'b4', pg_temp.val_as('c0000000-0000-0000-0000-000000000001', format($q$select public.create_booking(%L::jsonb || jsonb_build_object('visit_date', current_date + 5))$q$, :'booking'));
set local role service_role;
select public.record_payment('evt_4', (select v from t where k = 'b4')::uuid, 250000, 'pay_4');
reset role;
update public.service_bookings set broadcast_at = now() - interval '25 hours' where id = (select v from t where k = 'b4')::uuid;
select public.bookings_tick();
select is((select string_agg(status, ',' order by created_at) from public.service_bookings where id in ((select v from t where k = 'b3')::uuid, (select v from t where k = 'b4')::uuid)),
  'payment_expired,no_technician', 'unpaid after 60 minutes expires; no technician in 24 hours ends');
select is((select reason from public.refunds where booking_id = (select v from t where k = 'b4')::uuid), 'no technician within 24 hours', 'with a full refund');

select * from finish();
rollback;
