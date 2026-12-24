-- VServe Solar update: technician reviews and one 5% fee. Paste all of it into the Supabase SQL editor and tap Run.
-- It deletes no data.
begin;
-- Technician reviews, and one 5% VServe fee on every service job (owner, 2026-12-24: "Peg all at 5%").

-- ---------------------------------------------------------------- 5% everywhere
-- Homeowner cleaning kept 20% until now. New price version: same prices for customers, technicians get 95%.
-- Bookings already made keep the split they were made with.
insert into public.service_prices (version, service, max_kwp, price_centavos, tech_centavos)
select 2, service, max_kwp, price_centavos, public.tech_share(price_centavos) from public.service_prices where version = 1 and service = 'cleaning'
  and not exists (select 1 from public.service_prices where version = 2);
-- When VServe prices a job by hand, the technician's part is worked out here (p_tech is no longer read).
CREATE OR REPLACE FUNCTION public.price_quote_request(p_booking uuid, p_price bigint, p_tech bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if p_price is null or p_price not between 10000 and 1000000000 then raise exception 'bad price' using errcode = '23514'; end if;
  update public.service_bookings set status = 'pending_payment', price_centavos = p_price, tech_centavos = public.tech_share(p_price),
    price_version = null, payment_due_at = now() + interval '60 minutes'
  where id = p_booking and status = 'quote_requested';
  if not found then raise exception 'not a quote request' using errcode = '55000'; end if;
  insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
  values (p_booking, 'quote_requested', 'pending_payment', 'admin', 'Priced at ' || p_price || ' centavos');
end $function$;

-- ---------------------------------------------------------------- reviews (docs/trust.md)
-- Only the customer of a completed job, once per job. They open as soon as the work is approved (a cleaning
-- can be judged at once, unlike a new solar system) and close after 180 days.
create table public.technician_reviews (
  id uuid primary key default gen_random_uuid(),
  technician_id uuid not null references public.technicians (id) on delete cascade,
  booking_id uuid not null unique references public.service_bookings (id) on delete cascade,
  reviewer_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  rating smallint not null check (rating between 1 and 5),
  body text not null check (length(body) between 20 and 2000),
  status text not null default 'pending' check (status in ('pending', 'published', 'hidden')),
  flags text[] not null default '{}',
  moderation_note text check (length(moderation_note) <= 500),
  moderated_by uuid references public.profiles (id) on delete set null,
  moderated_at timestamptz,
  reply text check (length(reply) between 1 and 1000),
  reply_at timestamptz,
  created_at timestamptz not null default now()
);
create index technician_reviews_idx on public.technician_reviews (technician_id, created_at desc);
alter table public.technician_reviews enable row level security;
create policy technician_reviews_select on public.technician_reviews for select to authenticated
  using (reviewer_id = auth.uid() or public.acts_for_technician(technician_id) or public.is_admin()
    or exists (select 1 from public.service_bookings b where b.id = booking_id and public.books_as_customer(b)));
revoke all on public.technician_reviews from anon, authenticated;
grant select on public.technician_reviews to authenticated;

alter table public.technicians add column rating_avg numeric(3, 2), add column rating_count integer not null default 0;
create or replace function public.refresh_technician_rating() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.technicians t set
    rating_avg = (select round(avg(rating), 2) from public.technician_reviews where technician_id = t.id and status = 'published'),
    rating_count = (select count(*) from public.technician_reviews where technician_id = t.id and status = 'published')
  where t.id = coalesce(new.technician_id, old.technician_id);
  return null;
end $$;
create trigger technician_reviews_rating after insert or delete or update of status on public.technician_reviews
  for each row execute function public.refresh_technician_rating();

-- Same automatic flags as company reviews. A person decides; nothing is deleted.
create or replace function public.submit_technician_review(p_booking uuid, p_rating integer, p_body text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  b public.service_bookings;
  v_flags text[] := '{}';
  v_body text := trim(coalesce(p_body, ''));
  v_status text;
begin
  select * into b from public.service_bookings where id = p_booking for update;
  if b.id is null or not public.books_as_customer(b) then raise exception 'booking not found' using errcode = 'P0002'; end if;
  if b.status <> 'completed' or b.technician_id is null or b.completed_at < now() - interval '180 days'
    or exists (select 1 from public.technician_reviews where booking_id = b.id) then
    raise exception 'reviews are not open for this job' using errcode = '55000';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'choose 1 to 5 stars' using errcode = '23514'; end if;
  if length(v_body) not between 20 and 2000 then raise exception 'write 20 to 2000 characters' using errcode = '23514'; end if;
  if v_body ~* '(https?://|www\.|[a-z0-9-]+\.(com|ph|net|org)\M|[^\s@]+@[^\s@]+|(\+?63|0)9[0-9]{2}[\s.-]?[0-9]{3}[\s.-]?[0-9]{4})' then
    v_flags := array_append(v_flags, 'contact_or_link');
  end if;
  if v_body ~* '\m(putang|tangina|gago|tarantado|fuck|shit|bitch)' then v_flags := array_append(v_flags, 'profanity'); end if;
  if exists (select 1 from public.technician_reviews where lower(body) = lower(v_body)) or exists (select 1 from public.reviews where lower(body) = lower(v_body)) then
    v_flags := array_append(v_flags, 'duplicate_text');
  end if;
  if (select created_at from public.profiles where id = auth.uid()) > now() - interval '7 days' then v_flags := array_append(v_flags, 'new_account'); end if;
  v_status := case when cardinality(v_flags) = 0 then 'published' else 'pending' end;
  insert into public.technician_reviews (technician_id, booking_id, rating, body, status, flags) values (b.technician_id, b.id, p_rating, v_body, v_status, v_flags);
  perform public.notify_technician(b.technician_id, 'review_new', 'New customer review', 'A customer left a ' || p_rating || '-star review.'
    || case when v_status = 'pending' then ' VServe checks it before it is shown.' else ' You can reply once, publicly.' end, '/technicians/reviews');
  return v_status;
end $$;

create or replace function public.moderate_technician_review(p_review uuid, p_publish boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if p_publish is not true and length(trim(coalesce(p_note, ''))) < 5 then raise exception 'give a reason' using errcode = '23514'; end if;
  update public.technician_reviews set status = case when p_publish then 'published' else 'hidden' end,
    moderation_note = nullif(trim(coalesce(p_note, '')), ''), moderated_by = auth.uid(), moderated_at = now() where id = p_review;
  if not found then raise exception 'review not found' using errcode = 'P0002'; end if;
end $$;

-- One public reply. Technicians cannot edit, hide or delete a review.
create or replace function public.reply_technician_review(p_review uuid, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.technician_reviews;
begin
  select * into v from public.technician_reviews where id = p_review for update;
  if v.id is null or not public.acts_for_technician(v.technician_id) then raise exception 'review not found' using errcode = 'P0002'; end if;
  if v.status <> 'published' then raise exception 'reply after the review is published' using errcode = '55000'; end if;
  if v.reply is not null then raise exception 'you already replied' using errcode = '55000'; end if;
  if length(trim(coalesce(p_text, ''))) not between 1 and 1000 then raise exception 'write a reply' using errcode = '23514'; end if;
  update public.technician_reviews set reply = trim(p_text), reply_at = now() where id = v.id;
end $$;

-- Public: homeowners by first name and last initial; companies by name.
create or replace function public.technician_public_reviews(p_id uuid)
returns table (rating smallint, body text, reviewer text, service text, created_at timestamptz, reply text, removed integer)
language sql stable security definer set search_path = '' as $$
  select v.rating, v.body,
    case when b.company_id is not null then public.company_display_name(b.company_id)
      else coalesce(split_part(trim(p.full_name), ' ', 1) || coalesce(' ' || left(nullif(split_part(trim(p.full_name), ' ', 2), ''), 1) || '.', ''), 'Customer') end,
    b.service, v.created_at, v.reply,
    (select count(*)::integer from public.technician_reviews h where h.technician_id = p_id and h.status = 'hidden')
  from public.technician_reviews v join public.service_bookings b on b.id = v.booking_id join public.profiles p on p.id = v.reviewer_id
  where v.technician_id = p_id and v.status = 'published' and exists (select 1 from public.technicians t where t.id = p_id and t.listed and t.status = 'approved')
  order by v.created_at desc limit 50;
$$;

-- Ask for the review when a job is completed (approved by the customer, or by itself after 48 hours).
create or replace function public.ask_technician_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.technician_id is not null then
    perform public.notify_booker(new.id, 'review_ask', 'How was the work?', 'Your job is complete. A short review helps other people choose.');
  end if;
  return null;
end $$;
create trigger service_bookings_ask_review after update of status on public.service_bookings for each row
  when (old.status <> 'completed' and new.status = 'completed') execute function public.ask_technician_review();

do $$
declare f text;
begin
  foreach f in array array['submit_technician_review(uuid, integer, text)', 'moderate_technician_review(uuid, boolean, text)', 'reply_technician_review(uuid, text)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  revoke execute on function public.refresh_technician_rating(), public.ask_technician_review() from public, anon, authenticated;
  revoke execute on function public.technician_public_reviews(uuid) from public;
  grant execute on function public.technician_public_reviews(uuid) to anon, authenticated;
end $$;

-- ---------------------------------------------------------------- the list shows ratings
-- Order (published on the page): nearest first in steps of 10 km when the place is known, then rating (pulled
-- towards 4.0 until there are several reviews, like companies), then finished jobs, then name.
drop function public.technician_directory(text, text, uuid, uuid);
CREATE OR REPLACE FUNCTION public.technician_directory(p_service text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_booking uuid DEFAULT NULL::uuid, p_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, kind text, display_name text, base_city text, licence_type text, bio text, work text[], day_rate_centavos bigint, jobs_done integer, company_slug text, distance_km integer, rating_avg numeric, rating_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with b as (select x.location from public.service_bookings x where x.id = p_booking and public.books_as_customer(x)),
  l as (
    select t.*, (select count(*)::integer from public.service_bookings s where s.technician_id = t.id and s.status = 'completed') done,
      (select round(extensions.st_distance(b.location, extensions.st_snaptogrid(t.base_location::extensions.geometry, 0.05)::extensions.geography) / 1000)::integer from b) km
    from public.technicians t
    where t.status = 'approved' and t.listed and t.licence_expiry >= public.manila_today()
      and (p_id is null or t.id = p_id) and (p_service is null or p_service = any (t.work))
      and (nullif(trim(p_city), '') is null or position(lower(trim(p_city)) in lower(coalesce(t.base_city, ''))) > 0)
  )
  select l.id, l.kind, l.display_name, l.base_city, l.licence_type, l.bio, l.work, l.day_rate_centavos, l.done,
    (select c.slug from public.companies c where c.id = l.company_id and c.verification_level <> 'unverified'), l.km, l.rating_avg, l.rating_count
  from l order by l.km / 10 nulls last, (l.rating_count * coalesce(l.rating_avg, 0) + 5 * 4.0) / (l.rating_count + 5) desc, l.done desc, l.display_name limit 100;
$function$;
revoke execute on function public.technician_directory(text, text, uuid, uuid) from public;
grant execute on function public.technician_directory(text, text, uuid, uuid) to anon, authenticated;
commit;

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
