-- Sample technicians and service bookings (run seed.sql and workspace.sql first). Safe to run again.
-- No payments, refunds or payouts are made, so nothing shows up as money to send. Open jobs carry a
-- date 60 days ahead, so the "no technician in 24 hours" refund does not start.
begin;
-- Sample people. Banned, so nobody can sign in as them, and with no notice address, so nothing is emailed.
insert into auth.users (id, email, created_at) values
  ('de000000-0000-4000-8000-000000000001', 'demo-customer@example.com', now()),
  ('de000000-0000-4000-8000-000000000002', 'demo-tony@example.com', now()),
  ('de000000-0000-4000-8000-000000000003', 'demo-liza@example.com', now()),
  ('de000000-0000-4000-8000-000000000004', 'demo-rey@example.com', now())
on conflict (id) do nothing;
do $u$ begin
  -- Columns only the real Supabase has (the local test copy does not).
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'banned_until') then
    execute $q$update auth.users set instance_id = '00000000-0000-0000-0000-000000000000', aud = 'authenticated', role = 'authenticated', banned_until = '2100-01-01',
      confirmation_token = '', recovery_token = '', email_change_token_new = '', email_change = '', raw_app_meta_data = '{"provider": "email", "providers": ["email"]}',
      raw_user_meta_data = '{}', updated_at = now() where id::text like 'de000000-0000-4000-8000-%'$q$;
  end if;
end $u$;
update public.profiles p set email = null, full_name = v.name
from (values (1, 'Demo Customer'), (2, 'Tony Dela Cruz (Demo)'), (3, 'Liza Aquino (Demo)'), (4, 'Rey Bautista (Demo)')) v(n, name)
where p.id = ('de000000-0000-4000-8000-00000000000' || v.n)::uuid;

insert into public.technicians (kind, profile_id, display_name, phone_e164, licence_type, licence_no, licence_expiry, base_location, base_city, status, reviewed_at)
select 'individual', p.id, p.full_name, '+639000000000', v.licence, 'DEMO-0000', current_date + 365,
  extensions.st_setsrid(extensions.st_makepoint(v.lng, v.lat), 4326)::extensions.geography, v.city, v.status, case when v.status = 'approved' then now() end
from (values
  (2, 'TESDA', 'Santa Rosa', 121.11, 14.31, 'approved'),
  (3, 'PRC RME', 'Manila', 120.99, 14.60, 'approved'),
  (4, 'TESDA', 'Calamba', 121.16, 14.21, 'pending_review')
) v(n, licence, city, lng, lat, status) join public.profiles p on p.id = ('de000000-0000-4000-8000-00000000000' || v.n)::uuid
where not exists (select 1 from public.technicians t where t.profile_id = p.id);
insert into public.technicians (kind, company_id, display_name, phone_e164, licence_type, licence_no, licence_expiry, base_location, base_city, status, reviewed_at)
select 'company', c.id, c.legal_name, '+639000000000', 'TESDA', 'DEMO-0000', current_date + 365,
  extensions.st_setsrid(extensions.st_makepoint(v.lng, v.lat), 4326)::extensions.geography, v.city, v.status, case when v.status = 'approved' then now() end
from (values
  ('demo-rooftop-solar', 'Cabuyao', 121.12, 14.27, 'approved'),
  ('demo-bright-homes', 'Quezon City', 121.04, 14.65, 'approved'),
  ('demo-visayas-solar', 'Cebu City', 123.90, 10.32, 'pending_review')
) v(slug, city, lng, lat, status) join public.companies c on c.slug = v.slug
where not exists (select 1 from public.technicians t where t.company_id = c.id);

insert into public.service_bookings (customer_id, service, status, declared_kwp, address, city, location, visit_date, visit_window, contact_phone, notes,
  price_version, price_centavos, tech_centavos, paid_at, broadcast_at, technician_id, accepted_at, completed_at, checklist, created_at)
select case when v.mine then (select id from public.profiles where is_admin order by created_at limit 1) else 'de000000-0000-4000-8000-000000000001' end, v.service, v.status, v.kwp, 'Sample address', v.city,
  extensions.st_setsrid(extensions.st_makepoint(v.lng, v.lat), 4326)::extensions.geography, public.manila_today() + v.days, v.part, '+639000000000', 'Sample booking: ' || v.note,
  p.version, p.price_centavos, p.tech_centavos, null, case when v.status = 'broadcasted' then now() + interval '60 days' when p.id is not null then now() - interval '3 days' end,
  t.id, case when t.id is not null then now() - interval '2 days' end, case when v.status = 'completed' then now() - interval '1 day' end, '{}', now() - interval '3 days'
from (values
  ('cleaning', 'broadcasted', 4.0, 'Biñan', 121.08, 14.33, 3, 'morning', null, false, 'open job, try accepting it'),
  ('cleaning', 'broadcasted', 9.0, 'Cabuyao', 121.13, 14.28, 5, 'afternoon', null, false, 'open job, try accepting it'),
  ('cleaning', 'accepted', 5.0, 'Santa Rosa', 121.11, 14.31, 1, 'morning', 'demo-rooftop-solar', false, 'dusty panels beside the road'),
  ('cleaning', 'accepted', 3.0, 'Cabuyao', 121.13, 14.28, 4, 'afternoon', 'demo-rooftop-solar', false, 'bird droppings'),
  ('cleaning', 'completed', 8.0, 'Calamba', 121.16, 14.21, -2, 'morning', 'demo-rooftop-solar', false, 'yearly cleaning'),
  ('cleaning', 'accepted', 5.0, 'Manila', 120.98, 14.60, 2, 'morning', 'liza', true, 'my own panels'),
  ('inspection', 'quote_requested', 12.0, 'Biñan', 121.08, 14.33, 6, 'morning', null, false, 'inverter shows a red light')
) v(service, status, kwp, city, lng, lat, days, part, slug, mine, note)
left join public.companies c on c.slug = v.slug
left join public.technicians t on t.company_id = c.id or (v.slug = 'liza' and t.profile_id = 'de000000-0000-4000-8000-000000000003')
left join lateral (select * from public.service_prices s where s.service = v.service and s.max_kwp >= v.kwp order by s.version desc, s.max_kwp limit 1) p on v.service = 'cleaning'
where not exists (select 1 from public.service_bookings b where b.notes like 'Sample booking:%');

-- Public profiles, so people can see and pick them (needs 20270105000000_pick_technician).
update public.technicians t set listed = true, bio = v.bio, work = v.work::text[], day_rate_centavos = v.rate
from (values
  ('Tony Dela Cruz (Demo)', 'Sample profile. Panel cleaning and small repairs in Laguna. I bring my own water pump and safety gear.', '{cleaning,inspection,repair}', 150000),
  ('Liza Aquino (Demo)', 'Sample profile. Master electrician. I check inverters, wiring and breakers, and explain the problem in plain words.', '{cleaning,inspection,diagnostics,repair}', 250000),
  ('Rey Bautista (Demo)', 'Sample profile. Rail and panel installer for metal roofs.', '{crew,cleaning}', 130000),
  ('Demo Bright Homes Solar', 'Sample profile. A two-person team for cleaning and installation work in Metro Manila.', '{cleaning,crew}', 400000),
  ('Demo Rooftop Solar', 'Sample profile. Installer in Cabuyao. We also take crew work for other companies.', '{cleaning,inspection,diagnostics,crew}', 350000)
) v(name, bio, work, rate) where t.display_name = v.name and t.licence_no = 'DEMO-0000' and not t.listed;

-- Someone picked Demo Rooftop Solar and waits for its answer (asked in the future, so it does not time out).
insert into public.service_bookings (customer_id, service, status, declared_kwp, address, city, location, visit_date, visit_window, contact_phone, notes, requested_technician_id, requested_at)
select 'de000000-0000-4000-8000-000000000001', 'diagnostics', 'requested', 5.0, 'Sample address', 'Santa Rosa', 'SRID=4326;POINT(121.11 14.31)', public.manila_today() + 14, 'morning', '+639000000000',
  'Sample booking: the inverter shows an error every afternoon. Say yes and give your price.', t.id, now() + interval '13 days'
from public.technicians t join public.companies c on c.id = t.company_id and c.slug = 'demo-rooftop-solar'
where not exists (select 1 from public.service_bookings b where b.requested_technician_id = t.id);

-- Finished jobs with sample reviews, and one the VServe admin can review (needs 20270106000000_technician_reviews).
insert into public.service_bookings (customer_id, service, status, declared_kwp, address, city, location, visit_date, visit_window, contact_phone, notes, price_centavos, tech_centavos, technician_id, accepted_at, completed_at, created_at)
select case when v.mine then (select id from public.profiles where is_admin order by created_at limit 1) else 'de000000-0000-4000-8000-000000000001' end, v.service, 'completed', 5.0, 'Sample address', t.base_city, t.base_location,
  public.manila_today() - v.ago, 'morning', '+639000000000', 'Sample booking: ' || v.note, v.price, public.tech_share(v.price), t.id, now() - make_interval(days => v.ago + 2), now() - make_interval(days => v.ago), now() - make_interval(days => v.ago + 3)
from (values
  ('Tony Dela Cruz (Demo)', 'cleaning', 250000, 20, false, 'finished cleaning by Tony'),
  ('Tony Dela Cruz (Demo)', 'inspection', 180000, 9, false, 'finished inspection by Tony'),
  ('Liza Aquino (Demo)', 'diagnostics', 300000, 12, false, 'finished inverter check by Liza'),
  ('Tony Dela Cruz (Demo)', 'cleaning', 250000, 1, true, 'finished job you can review')
) v(name, service, price, ago, mine, note) join public.technicians t on t.display_name = v.name and t.licence_no = 'DEMO-0000'
where not exists (select 1 from public.service_bookings b where b.notes = 'Sample booking: ' || v.note);
insert into public.technician_reviews (technician_id, booking_id, reviewer_id, rating, body, status, reply, reply_at, created_at)
select b.technician_id, b.id, b.customer_id, v.stars, v.body, 'published', v.reply, case when v.reply is not null then now() end, b.completed_at + interval '1 day'
from (values
  ('finished cleaning by Tony', 5, 'Sample review: came on time, cleaned every panel and showed me the photos.', 'Sample reply: thank you!'),
  ('finished inspection by Tony', 4, 'Sample review: found a loose cable. Arrived a bit late, but called first.', null),
  ('finished inverter check by Liza', 5, 'Sample review: found the problem fast and explained it in plain words.', null)
) v(note, stars, body, reply) join public.service_bookings b on b.notes = 'Sample booking: ' || v.note
on conflict (booking_id) do nothing;
commit;
select (select count(*) from public.technicians) technicians, (select count(*) from public.service_bookings) bookings, (select count(*) from public.technician_reviews) reviews, (select count(*) from public.payouts) payouts;
