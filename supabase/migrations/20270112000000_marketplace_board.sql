-- The marketplace: job posts and repair requests that technicians answer, open customer requests that
-- checked companies answer, asking one installer, reviews of suppliers and the company list
-- (docs/marketplace.md; owner, 2026-12-25). Same money rules as before: 1 credit for each customer,
-- service.fee_pct (5%) on technician work. Posting and answering are free.

insert into public.settings (key, value, description) values
  ('market.repair_prices', '5', 'How many technicians can send a price for one homeowner post.'),
  ('market.posts_per_day', '10', 'Marketplace posts one person can make in 24 hours.')
on conflict (key) do nothing;

-- Sample people and companies (supabase/demo) deal only with each other, so nobody signed in with a
-- sample account ever gets a real person's request, name or phone number.
create or replace function public.is_sample_person(p uuid) returns boolean
language sql immutable set search_path = '' as $$ select coalesce(p::text like 'de000000-0000-4000-8000-%', false) $$;
create or replace function public.is_sample_company(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.companies where id = p and slug like 'demo-%') $$;

-- ================================================================ posts and answers
create table public.market_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  -- Set when a company looks for people. Null: a homeowner asks for prices.
  company_id uuid references public.companies (id) on delete cascade,
  service text not null check (service in ('inspection', 'diagnostics', 'repair', 'crew')),
  details text not null check (length(details) between 10 and 1000),
  declared_kwp numeric(8, 2) not null check (declared_kwp > 0 and declared_kwp <= 1000),
  people integer not null default 1 check (people between 1 and 20),
  days integer not null default 1 check (days between 1 and 60),
  -- For each person, a day. Null: technicians say their own price.
  day_price_centavos bigint check (day_price_centavos between 10000 and 1000000000),
  start_date date not null,
  visit_window text not null check (visit_window in ('morning', 'afternoon')),
  -- Never shown in a list. The picked technician gets them after the payment, with the booking.
  address text not null check (length(address) between 5 and 300),
  location extensions.geography(Point, 4326) not null,
  contact_phone text not null check (contact_phone ~ '^\+639[0-9]{9}$'),
  barangay text check (length(barangay) <= 80),
  city text not null check (length(city) between 2 and 80),
  province text check (length(province) <= 80),
  photo_path text,
  -- Homeowners choose this. Off: only checked technicians see the post.
  on_board boolean not null default false,
  status text not null default 'open' check (status in ('open', 'closed', 'removed')),
  moderation_note text check (length(moderation_note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint market_posts_company check (company_id is not null or service <> 'crew' and people = 1 and days = 1 and day_price_centavos is null),
  constraint market_posts_company_public check (company_id is null or on_board)
);
create index market_posts_open_idx on public.market_posts (start_date) where status = 'open';
create index market_posts_author_idx on public.market_posts (author_id, created_at desc);
create index market_posts_company_idx on public.market_posts (company_id, created_at desc);
create trigger market_posts_touch before update on public.market_posts for each row execute function public.touch_updated_at();

create table public.market_answers (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.market_posts (id) on delete cascade,
  technician_id uuid not null references public.technicians (id) on delete cascade,
  day_price_centavos bigint not null check (day_price_centavos between 10000 and 1000000000),
  note text check (length(note) <= 300),
  -- Set when the poster picks this answer.
  booking_id uuid references public.service_bookings (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (post_id, technician_id)
);
create index market_answers_technician_idx on public.market_answers (technician_id, created_at desc);
create index market_answers_booking_idx on public.market_answers (booking_id);

-- The homeowner who posted, or an owner or admin of the company that posted.
create or replace function public.posts_as(p public.market_posts) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p.company_id is null then p.author_id = auth.uid()
    else public.has_role(p.company_id, array['owner', 'admin']::public.member_role[]) end;
$$;
alter table public.market_posts enable row level security;
alter table public.market_answers enable row level security;
create policy market_posts_select on public.market_posts for select to authenticated
  using (public.posts_as(market_posts) or public.is_admin());
create policy market_answers_select on public.market_answers for select to authenticated
  using (public.acts_for_technician(technician_id) or public.is_admin()
    or exists (select 1 from public.market_posts p where p.id = post_id and public.posts_as(p)));
revoke all on public.market_posts, public.market_answers from anon, authenticated;
grant select on public.market_posts, public.market_answers to authenticated;

-- A homeowner can now also book a repair with a technician they chose. Crew work stays for companies.
alter table public.service_bookings drop constraint service_bookings_company_work;
alter table public.service_bookings add constraint service_bookings_company_work check (company_id is not null or service <> 'crew');
do $$
declare v_old text := pg_get_functiondef('public.create_booking(jsonb)'::regprocedure);
  v_new text := replace(v_old, $a$if v_service in ('repair', 'crew') and v_company is null then$a$, $a$if v_service = 'crew' and v_company is null then$a$);
begin
  if v_new = v_old then raise exception 'create_booking changed; update this step'; end if;
  execute v_new;
end $$;

-- A pick counts until its booking is cancelled or the payment time runs out. Then the place is open again.
create or replace function public.market_pick_alive(p_booking uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.service_bookings where id = p_booking and status not in ('cancelled', 'payment_expired', 'no_technician')) $$;
create or replace function public.market_places_left(p_post uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select greatest(p.people - (select count(*)::integer from public.market_answers a where a.post_id = p.id and public.market_pick_alive(a.booking_id)), 0)
  from public.market_posts p where p.id = p_post $$;
create or replace function public.technician_checked(t public.technicians) returns boolean
language sql stable security definer set search_path = '' as $$
  select t.id is not null and t.status = 'approved' and t.licence_expiry is not null and t.licence_expiry >= public.manila_today() $$;
create or replace function public.same_sample(p public.market_posts, t public.technicians) returns boolean
language sql stable security definer set search_path = '' as $$
  select (public.is_sample_person(p.author_id) and p.company_id is null or public.is_sample_company(p.company_id))
    = (public.is_sample_person(t.profile_id) or public.is_sample_company(t.company_id)) $$;

-- Why the signed-in person cannot answer this post; null when they can.
create or replace function public.market_answer_block(p public.market_posts, t public.technicians) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then 'sign_in'
    when public.posts_as(p) then 'own'
    when t.id is null then 'not_technician'
    when not public.technician_checked(t) then 'not_checked'
    when p.company_id is not null and (public.is_member(p.company_id) or t.company_id = p.company_id) then 'own'
    when not public.same_sample(p, t) then 'sample'
    when p.status <> 'open' or p.start_date <= public.manila_today() then 'closed'
    when public.market_places_left(p.id) <= 0 then 'full'
    when p.company_id is null and (select count(*) from public.market_answers a where a.post_id = p.id and a.technician_id <> t.id)
      >= public.service_setting('market.repair_prices') then 'enough'
  end $$;

create or replace function public.create_market_post(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := nullif(p ->> 'company_id', '')::uuid;
  v_lat double precision := (p ->> 'lat')::double precision;
  v_lng double precision := (p ->> 'lng')::double precision;
  v_date date := (p ->> 'start_date')::date;
  v_details text := trim(coalesce(p ->> 'details', ''));
  v_photo text := nullif(p ->> 'photo_path', '');
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if (select privacy_consent_at from public.profiles where id = auth.uid()) is null then
    raise exception 'agree to the privacy notice first' using errcode = '42501';
  end if;
  if v_company is not null then
    if not public.has_role(v_company, array['owner', 'admin']::public.member_role[]) then
      raise exception 'only the company owner or an admin can hire' using errcode = '42501';
    end if;
    if not exists (select 1 from public.companies where id = v_company and verification_level <> 'unverified') then
      raise exception 'VServe checks your company first' using errcode = '42501';
    end if;
  end if;
  if coalesce(p ->> 'service', '') not in ('inspection', 'diagnostics', 'repair', 'crew') or v_company is null and p ->> 'service' = 'crew' then
    raise exception 'bad service' using errcode = '22023';
  end if;
  if length(v_details) not between 10 and 1000 then raise exception 'say what needs to be done' using errcode = '23514'; end if;
  perform public.community_check(v_details);
  if not coalesce(v_lat between 4 and 22 and v_lng between 116 and 127, false) then
    raise exception 'location must be in the Philippines' using errcode = '23514';
  end if;
  if v_date is null or v_date < public.manila_today() + 1 or v_date > public.manila_today() + 60 then
    raise exception 'choose a date from tomorrow to 60 days ahead' using errcode = '23514';
  end if;
  if v_photo is not null and v_photo not like 'uploads/' || auth.uid() || '/%' then raise exception 'bad photo' using errcode = '22023'; end if;
  if (select count(*) from public.market_posts where author_id = auth.uid() and created_at > now() - interval '24 hours') >= public.service_setting('market.posts_per_day') then
    raise exception 'that is enough for today' using errcode = '55000';
  end if;
  insert into public.market_posts (company_id, service, details, declared_kwp, people, days, day_price_centavos, start_date, visit_window,
    address, location, contact_phone, barangay, city, province, photo_path, on_board)
  values (v_company, p ->> 'service', v_details, (p ->> 'declared_kwp')::numeric,
    case when v_company is null then 1 else coalesce((p ->> 'people')::integer, 1) end,
    case when v_company is null then 1 else coalesce((p ->> 'days')::integer, 1) end,
    case when v_company is not null then (p ->> 'day_price_centavos')::bigint end,
    v_date, p ->> 'visit_window', trim(p ->> 'address'),
    extensions.st_setsrid(extensions.st_makepoint(v_lng, v_lat), 4326)::extensions.geography, p ->> 'contact_phone',
    nullif(trim(p ->> 'barangay'), ''), trim(p ->> 'city'), nullif(trim(p ->> 'province'), ''), v_photo,
    v_company is not null or coalesce((p ->> 'on_board')::boolean, false))
  returning id into v_id;
  return v_id;
end $$;

-- The list, and one post (p_id). Everyone: the work, the city, the date and the pay. A homeowner's own words,
-- barangay and photo go only to checked technicians. Address and phone are never here.
create or replace function public.market_cards(p_id uuid default null, p_home boolean default null, p_service text default null, p_city text default null,
  p_limit integer default 30, p_offset integer default 0)
returns table (id uuid, home boolean, service text, company text, company_slug text, details text, photo_path text, declared_kwp numeric,
  barangay text, city text, province text, people integer, days integer, start_date date, visit_window text, day_price_centavos bigint, tech_day_centavos bigint,
  answers integer, places_left integer, max_answers integer, status text, moderation_note text, sample boolean, on_board boolean, mine boolean, distance_km integer, blocked text,
  my_price_centavos bigint, my_note text, my_booking uuid, my_pick_alive boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  t public.technicians;
  v_checked boolean := false;
  v_admin boolean := false;
begin
  if auth.uid() is not null then
    t := public.my_technician();
    v_checked := public.technician_checked(t);
    v_admin := public.is_admin();
  end if;
  return query
  select p.id, p.company_id is null, p.service, public.company_display_name(p.company_id), c.slug,
    case when p.company_id is not null or s.full_view then p.details end, case when s.full_view then p.photo_path end, p.declared_kwp,
    case when s.full_view then p.barangay end, p.city, p.province, p.people, p.days, p.start_date, p.visit_window,
    p.day_price_centavos, public.tech_share(p.day_price_centavos),
    (select count(*)::integer from public.market_answers a where a.post_id = p.id), public.market_places_left(p.id),
    case when p.company_id is null then public.service_setting('market.repair_prices')::integer end,
    p.status, case when s.own then p.moderation_note end,
    public.is_sample_person(p.author_id) and p.company_id is null or public.is_sample_company(p.company_id), p.on_board, s.own,
    case when v_checked then round(extensions.st_distance(p.location, t.base_location) / 1000)::integer end,
    public.market_answer_block(p, t), m.day_price_centavos, m.note, m.booking_id, public.market_pick_alive(m.booking_id), p.created_at
  from public.market_posts p
  left join public.companies c on c.id = p.company_id
  left join public.market_answers m on m.post_id = p.id and m.technician_id = t.id
  cross join lateral (select coalesce(public.posts_as(p), false) own) o
  cross join lateral (select o.own, o.own or v_admin or v_checked and public.same_sample(p, t) full_view) s
  where (p_id is null or p.id = p_id) and (p_home is null or (p.company_id is null) = p_home) and (p_service is null or p.service = p_service)
    and (nullif(trim(p_city), '') is null or position(lower(trim(p_city)) in lower(p.city)) > 0)
    and (case when p_id is null then p.status = 'open' and p.start_date > public.manila_today() and public.market_places_left(p.id) > 0 and (p.on_board or s.full_view)
      else p.status = 'open' and (p.on_board or s.full_view) or s.own or v_admin or m.id is not null end)
  order by p.created_at desc, p.id limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0);
end $$;

-- "I can do it", or a price. Answering again changes it, until the poster picks.
create or replace function public.answer_market_post(p_post uuid, p_price bigint, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.market_posts;
  t public.technicians := public.my_technician();
  a public.market_answers;
  v_block text;
  v_price bigint;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into p from public.market_posts where id = p_post for update;
  if p.id is null then raise exception 'post not found' using errcode = 'P0002'; end if;
  select * into a from public.market_answers where post_id = p.id and technician_id = t.id;
  if public.market_pick_alive(a.booking_id) then raise exception 'you are already picked' using errcode = '55000'; end if;
  v_block := public.market_answer_block(p, t);
  if v_block is not null then
    raise exception '%', case v_block when 'sign_in' then 'sign in first' when 'own' then 'you cannot take your own booking'
      when 'not_technician' then 'apply as a technician first' when 'not_checked' then 'VServe checks your licence first'
      when 'sample' then 'this is a sample' when 'closed' then 'this post is closed' when 'full' then 'someone is already picked'
      else 'this post has enough prices' end using errcode = case when v_block in ('closed', 'full', 'enough', 'sample') then '55000' else '42501' end;
  end if;
  if length(v_note) > 300 then raise exception 'keep the message short' using errcode = '23514'; end if;
  perform public.community_check(coalesce(v_note, ''));
  v_price := coalesce(p.day_price_centavos, p_price);
  if v_price is null or v_price not between 10000 and 1000000000 then raise exception 'enter your price' using errcode = '23514'; end if;
  insert into public.market_answers (post_id, technician_id, day_price_centavos, note) values (p.id, t.id, v_price, v_note)
  on conflict (post_id, technician_id) do update set day_price_centavos = excluded.day_price_centavos, note = excluded.note, booking_id = null;
  if a.id is not null then return; end if;
  if p.company_id is null then
    perform public.notify_profile(p.author_id, 'market_answer', t.display_name || ' sent you a price', 'See the price and the profile, then pick someone. You pay only after you pick.', '/market/' || p.id);
  else
    perform public.notify_company(p.company_id, array['owner', 'admin']::public.member_role[], 'market_answer', t.display_name || ' answered your job post',
      'See the profile and pick the people you want. You pay only after you pick.', '/market/' || p.id);
  end if;
end $$;

create or replace function public.take_back_market_answer(p_post uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.market_answers;
begin
  select * into a from public.market_answers where post_id = p_post and public.acts_for_technician(technician_id) for update;
  if a.id is null then raise exception 'post not found' using errcode = 'P0002'; end if;
  if public.market_pick_alive(a.booking_id) then raise exception 'you are already picked' using errcode = '55000'; end if;
  delete from public.market_answers where id = a.id;
end $$;

-- Who answered. For the person or company that posted, and VServe.
create or replace function public.market_answer_list(p_post uuid)
returns table (id uuid, technician_id uuid, name text, city text, licence_type text, listed boolean, jobs_done integer, rating_avg numeric, rating_count integer,
  distance_km integer, day_price_centavos bigint, total_centavos bigint, note text, booking_id uuid, booking_status text, picked boolean, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, t.id, t.display_name, t.base_city, t.licence_type, t.listed and public.technician_checked(t),
    (select count(*)::integer from public.service_bookings s where s.technician_id = t.id and s.status = 'completed'), t.rating_avg, t.rating_count,
    round(extensions.st_distance(p.location, extensions.st_snaptogrid(t.base_location::extensions.geometry, 0.05)::extensions.geography) / 1000)::integer,
    a.day_price_centavos, a.day_price_centavos * p.days, a.note, a.booking_id, b.status, public.market_pick_alive(a.booking_id), a.created_at
  from public.market_answers a join public.market_posts p on p.id = a.post_id join public.technicians t on t.id = a.technician_id
  left join public.service_bookings b on b.id = a.booking_id
  where a.post_id = p_post and (public.posts_as(p) or public.is_admin())
  -- Lowest price first, then best rated. Nothing here can be paid for.
  order by a.day_price_centavos, (t.rating_count * coalesce(t.rating_avg, 0) + 5 * 4.0) / (t.rating_count + 5) desc, a.created_at;
$$;

-- Picking makes the booking. From here everything is as before: pay, address, photos, approval, payout.
create or replace function public.pick_market_answer(p_answer uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  a public.market_answers;
  p public.market_posts;
  t public.technicians;
  v_total bigint;
  v_id uuid;
begin
  select x.* into p from public.market_posts x join public.market_answers y on y.post_id = x.id where y.id = p_answer for update of x;
  if p.id is null or not public.posts_as(p) then raise exception 'answer not found' using errcode = 'P0002'; end if;
  select * into a from public.market_answers where id = p_answer for update;
  if a.id is null then raise exception 'answer not found' using errcode = 'P0002'; end if;
  if public.market_pick_alive(a.booking_id) then raise exception 'you already picked this person' using errcode = '55000'; end if;
  if p.status <> 'open' then raise exception 'this post is closed' using errcode = '55000'; end if;
  if p.start_date <= public.manila_today() then raise exception 'the visit date is too close; book again with a new date' using errcode = '55000'; end if;
  if public.market_places_left(p.id) <= 0 then raise exception 'you already have enough people' using errcode = '55000'; end if;
  select * into t from public.technicians where id = a.technician_id;
  if not public.technician_checked(t) then raise exception 'this technician is not taking requests' using errcode = '55000'; end if;
  v_total := a.day_price_centavos * p.days;
  insert into public.service_bookings (customer_id, company_id, service, status, declared_kwp, address, barangay, city, province, location, visit_date, visit_window,
    contact_phone, notes, roof_photo_path, price_centavos, tech_centavos, payment_due_at, requested_technician_id, requested_at, work_days)
  values (auth.uid(), p.company_id, p.service, 'pending_payment', p.declared_kwp, p.address, p.barangay, p.city, p.province, p.location, p.start_date, p.visit_window,
    p.contact_phone, p.details, p.photo_path, v_total, public.tech_share(v_total),
    now() + make_interval(hours => public.service_setting('service.pay_hours')::integer), t.id, now(), p.days)
  returning id into v_id;
  insert into public.booking_history (booking_id, from_status, to_status, actor_role, note) values (v_id, null, 'pending_payment', 'customer', 'Picked ' || t.display_name || ' in the marketplace');
  update public.market_answers set booking_id = v_id where id = a.id;
  perform public.notify_technician(t.id, 'market_picked', 'You were picked for a job in ' || p.city,
    'They have ' || public.service_setting('service.pay_hours')::integer || ' hours to pay. After that you see the address and phone number.', '/technicians/jobs');
  return v_id;
end $$;

create or replace function public.close_market_post(p_post uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.market_posts;
begin
  select * into p from public.market_posts where id = p_post for update;
  if p.id is null or not public.posts_as(p) then raise exception 'post not found' using errcode = 'P0002'; end if;
  if p.status <> 'open' then raise exception 'this post is closed' using errcode = '55000'; end if;
  update public.market_posts set status = 'closed' where id = p.id;
end $$;

-- VServe staff take a post down, with a reason the poster can read.
create or replace function public.remove_market_post(p_post uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.market_posts;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if length(trim(coalesce(p_note, ''))) not between 5 and 300 then raise exception 'give a reason' using errcode = '23514'; end if;
  update public.market_posts set status = 'removed', moderation_note = trim(p_note) where id = p_post and status <> 'removed' returning * into p;
  if p.id is null then raise exception 'post not found' using errcode = 'P0002'; end if;
  perform public.log_audit('market_post_removed', 'market_posts', p.id::text, jsonb_build_object('reason', trim(p_note)));
  if p.company_id is null then perform public.notify_profile(p.author_id, 'market_removed', 'VServe took down your post', trim(p_note), '/market/' || p.id);
  else perform public.notify_company(p.company_id, array['owner', 'admin']::public.member_role[], 'market_removed', 'VServe took down your job post', trim(p_note), '/market/' || p.id);
  end if;
end $$;

-- Posts of the signed-in homeowner, or of one company.
create or replace function public.my_market_posts(p_company uuid default null)
returns table (id uuid, service text, city text, start_date date, days integer, people integer, places_left integer, answers integer, status text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.service, p.city, p.start_date, p.days, p.people, public.market_places_left(p.id),
    (select count(*)::integer from public.market_answers a where a.post_id = p.id),
    case when p.status = 'open' and p.start_date <= public.manila_today() then 'closed' else p.status end, p.created_at
  from public.market_posts p
  where public.posts_as(p) and p.company_id is not distinct from p_company and (p_company is not null or p.author_id = auth.uid())
  order by p.created_at desc limit 50;
$$;

-- Answers of the signed-in technician.
create or replace function public.my_market_answers()
returns table (post_id uuid, home boolean, service text, company text, city text, start_date date, days integer, tech_centavos bigint, state text, booking_id uuid, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.company_id is null, p.service, public.company_display_name(p.company_id), p.city, p.start_date, p.days, public.tech_share(a.day_price_centavos * p.days),
    case when b.status = 'pending_payment' then 'picked' when public.market_pick_alive(a.booking_id) then 'job'
      when p.status <> 'open' or p.start_date <= public.manila_today() then 'closed' when public.market_places_left(p.id) <= 0 then 'other' else 'waiting' end,
    case when b.technician_id = a.technician_id then b.id end, a.created_at
  from public.market_answers a join public.market_posts p on p.id = a.post_id left join public.service_bookings b on b.id = a.booking_id
  where public.acts_for_technician(a.technician_id) order by a.created_at desc limit 50;
$$;

-- A photo in an open post: for checked technicians too.
create or replace function public.can_read_service_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_name, '/');
  b public.service_bookings;
begin
  if public.is_admin() then return true; end if;
  if parts[1] = 'technicians' then
    return parts[2] = auth.uid()::text
      or (parts[2] ~ '^[0-9a-f-]{36}$' and public.has_role(parts[2]::uuid, array['owner', 'admin']::public.member_role[]));
  end if;
  if parts[1] = 'uploads' then
    if parts[2] = auth.uid()::text then return true; end if;
    if exists (select 1 from public.market_posts p cross join lateral public.my_technician() t
      where p.photo_path = p_name and p.status = 'open' and public.technician_checked(t) and public.same_sample(p, t)) then return true; end if;
    select * into b from public.service_bookings where roof_photo_path = p_name order by created_at desc limit 1;
    if b.id is null then return false; end if;
    if b.technician_id is not null and public.acts_for_technician(b.technician_id) then return true; end if;
    if b.requested_technician_id is not null and b.status in ('requested', 'pending_payment') and public.acts_for_technician(b.requested_technician_id) then return true; end if;
    if public.books_as_customer(b) then return true; end if;
    return b.status = 'broadcasted' and exists (select 1 from public.open_jobs() j where j.id = b.id);
  end if;
  if parts[1] = 'bookings' then
    select * into b from public.service_bookings where id::text = parts[2];
    if b.id is null then return false; end if;
    if public.books_as_customer(b) then return true; end if;
    if b.technician_id is not null and public.acts_for_technician(b.technician_id) then return true; end if;
    return false;
  end if;
  return false;
end $$;

-- ================================================================ customers who want solar
alter table public.proposal_requests
  -- The customer chose to show city, use and budget to everyone. Checked companies can take a free place.
  add column on_board boolean not null default false,
  -- The customer picked the companies; nobody else is asked for them.
  add column hand_picked boolean not null default false;
create index proposal_requests_board_idx on public.proposal_requests (created_at desc) where status = 'open' and on_board;

create or replace function public.request_places_left(p_request uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select greatest(3 - count(*)::integer, 0) from public.request_invites
  where request_id = p_request and (status = 'accepted' or status = 'offered' and expires_at >= now()) $$;
create or replace function public.company_covers(c public.companies, p_location extensions.geography, p_city text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(c.service_area is not null and extensions.st_covers(c.service_area, p_location), false)
    or lower(trim(p_city)) in (select lower(trim(x)) from unnest(c.cities) x) $$;

-- As before, and sample companies only for sample customers (and the other way round).
create or replace function public.rank_companies(p_request uuid)
returns table (company_id uuid, reasons jsonb)
language sql stable security definer set search_path = '' as $$
  with r as (select * from public.proposal_requests where id = p_request),
  resp as (
    select i.company_id, percentile_cont(0.5) within group (order by extract(epoch from i.responded_at - i.offered_at) / 3600) as hours
    from public.request_invites i where i.responded_at is not null and i.status in ('accepted', 'declined')
    group by i.company_id
  ),
  used as (
    select i.company_id, count(*) as n from public.request_invites i
    where i.status = 'accepted' and (i.responded_at at time zone 'Asia/Manila') >= date_trunc('month', now() at time zone 'Asia/Manila')
    group by i.company_id
  ),
  cand as (
    select c.id, c.verification_level, c.created_at,
      (4.0 * 5 + coalesce(c.rating_avg, 0) * c.rating_count) / (5 + c.rating_count) as bayes,
      c.rating_count, resp.hours,
      case when c.service_area is not null then round((extensions.st_distance(extensions.st_centroid(c.service_area::extensions.geometry)::extensions.geography, r.location) / 1000)::numeric, 1) end as km,
      case when c.service_area is not null and extensions.st_covers(c.service_area, r.location) then 'service area' else 'city' end as area,
      m.monthly_capacity - coalesce(used.n, 0) as capacity_left
    from public.companies c cross join r
    left join public.company_marketplace m on m.company_id = c.id
    left join resp on resp.company_id = c.id
    left join used on used.company_id = c.id
    where c.type in ('installer', 'epc')
      and c.verification_level <> 'unverified'
      and coalesce(m.accepting, true)
      and (m.monthly_capacity is null or coalesce(used.n, 0) < m.monthly_capacity)
      and public.company_covers(c, r.location, r.city)
      and (c.slug like 'demo-%') = public.is_sample_person(r.owner_id)
      and not exists (select 1 from public.request_invites i where i.request_id = r.id and i.company_id = c.id)
      and not exists (select 1 from public.company_members cm where cm.company_id = c.id and cm.profile_id = r.owner_id)
  )
  select id, jsonb_build_object('level', verification_level, 'rating', round(bayes::numeric, 2), 'reviews', rating_count,
      'response_hours', round(hours::numeric, 1), 'distance_km', km, 'area', area, 'capacity_left', capacity_left)
  from cand
  order by public.level_rank(verification_level) desc, bayes desc, hours asc nulls last, km asc nulls last, created_at asc;
$$;

create or replace function public.invite_company(p_request uuid, p_company uuid, p_slot integer, p_replaces uuid, p_reasons jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_hours integer := coalesce((select (value #>> '{}')::integer from public.settings where key = 'marketplace.invite_hours'), 24);
begin
  insert into public.request_invites (request_id, company_id, slot, replaces, rank, reasons, expires_at)
  values (p_request, p_company, p_slot, p_replaces, coalesce((select max(rank) from public.request_invites where request_id = p_request), 0) + 1, p_reasons,
    now() + make_interval(hours => v_hours))
  returning id into v_id;
  perform public.notify_company(p_company, array['owner', 'admin', 'sales']::public.member_role[], 'request_new',
    'New customer request in ' || (select city from public.proposal_requests where id = p_request),
    'A customer asks for a solar proposal. Accept within ' || v_hours || ' hours to see their details (costs 1 lead credit), or decline.',
    '/w/' || (select slug from public.companies where id = p_company) || '/requests');
  return v_id;
end $$;
-- As before. Now it also stops at 3 companies (one can come from the marketplace), and at hand-picked requests.
create or replace function public.offer_request(p_request uuid, p_slot integer, p_replaces uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  perform 1 from public.proposal_requests where id = p_request for update;
  if (select hand_picked from public.proposal_requests where id = p_request) or public.request_places_left(p_request) = 0 then return null; end if;
  select * into c from public.rank_companies(p_request) limit 1;
  if c.company_id is null then return null; end if;
  return public.invite_company(p_request, c.company_id, p_slot, p_replaces, c.reasons);
end $$;
create or replace function public.free_request_slot(p_request uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(min(s), 3) from generate_series(1, 3) s where not exists (select 1 from public.request_invites i where i.request_id = p_request and i.slot = s
    and (i.status = 'accepted' or i.status = 'offered' and i.expires_at >= now())) $$;

-- The request itself, from the customer's profile.
create or replace function public.new_solar_request(p_notes text, p_board boolean, p_hand_picked boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  p public.customer_profiles;
  rc public.roof_checks;
  v_missing text[];
  v_id uuid;
  v_avg numeric;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if (select privacy_consent_at from public.profiles where id = auth.uid()) is null then
    raise exception 'agree to the privacy notice first' using errcode = '42501';
  end if;
  select * into p from public.customer_profiles where owner_id = auth.uid() order by updated_at desc limit 1;
  if p.id is null then raise exception 'complete your solar profile first' using errcode = '23514'; end if;
  v_missing := public.profile_missing(p.id);
  if cardinality(v_missing) > 0 then
    raise exception 'profile incomplete: %', array_to_string(v_missing, ', ') using errcode = '23514';
  end if;
  if exists (select 1 from public.proposal_requests where customer_profile_id = p.id and status = 'open') then
    raise exception 'you already have an open request' using errcode = '55000';
  end if;
  select * into rc from public.roof_checks where customer_profile_id = p.id order by fetched_at desc limit 1;
  select avg(x) into v_avg from unnest(p.monthly_kwh) x;
  insert into public.proposal_requests (customer_profile_id, location, city, card, notes, on_board, hand_picked)
  values (p.id, p.location, trim(p.city), jsonb_build_object(
      'city', trim(p.city), 'barangay', p.barangay, 'province', p.province,
      'property_type', p.property_type, 'roof_type', p.roof_type, 'utility', p.utility,
      'avg_monthly_kwh', round(v_avg, 0), 'daytime_share_pct', p.daytime_share_pct,
      'goal', p.goals ->> 'goal', 'timeline_months', (p.goals ->> 'timeline_months')::integer,
      'budget_centavos', p.budget_centavos, 'financing_interest', p.financing_interest,
      'roof', jsonb_build_object('source', rc.source, 'est_kwp', rc.est_kwp, 'max_panels', rc.max_panels,
        'est_annual_kwh', rc.est_annual_kwh, 'imagery_quality', rc.imagery_quality)),
    nullif(left(trim(coalesce(p_notes, '')), 1000), ''), coalesce(p_board, false), p_hand_picked)
  returning id into v_id;
  return v_id;
end $$;
create or replace function public.ask_for_offers(p_notes text, p_board boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := public.new_solar_request(p_notes, p_board, false); s integer;
begin
  for s in 1..3 loop
    exit when public.offer_request(v_id, s, null) is null;
  end loop;
  return v_id;
end $$;
create or replace function public.create_proposal_request(p_notes text) returns uuid
language sql security definer set search_path = '' as $$ select public.ask_for_offers(p_notes, false) $$;

-- One company the customer chose. An open request gets one more company; without one, a new request goes only to them.
create or replace function public.ask_company(p_company uuid, p_notes text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  c public.companies;
  r public.proposal_requests;
  v_loc extensions.geography;
  v_city text;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select * into c from public.companies where id = p_company and type in ('installer', 'epc') and verification_level <> 'unverified';
  if c.id is null then raise exception 'company not found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.company_members where company_id = c.id and profile_id = auth.uid()) then raise exception 'this is your own company' using errcode = '42501'; end if;
  if public.is_sample_company(c.id) <> public.is_sample_person(auth.uid()) then raise exception 'this is a sample' using errcode = '55000'; end if;
  if exists (select 1 from public.company_marketplace m where m.company_id = c.id and (not m.accepting or m.monthly_capacity <= (select count(*) from public.request_invites i
    where i.company_id = c.id and i.status = 'accepted' and (i.responded_at at time zone 'Asia/Manila') >= date_trunc('month', now() at time zone 'Asia/Manila')))) then
    raise exception 'this company takes no new customers now' using errcode = '55000';
  end if;
  select * into r from public.proposal_requests where owner_id = auth.uid() and status = 'open' order by created_at desc limit 1 for update;
  if r.id is null then
    select location, city into v_loc, v_city from public.customer_profiles where owner_id = auth.uid() order by updated_at desc limit 1;
  else
    v_loc := r.location; v_city := r.city;
  end if;
  if v_loc is not null and v_city is not null and not public.company_covers(c, v_loc, v_city) then
    raise exception 'this company does not work in your city' using errcode = '55000';
  end if;
  if r.id is null then
    r.id := public.new_solar_request(p_notes, false, true);
  elsif exists (select 1 from public.request_invites where request_id = r.id and company_id = c.id) then
    raise exception 'you already asked this company' using errcode = '55000';
  elsif public.request_places_left(r.id) = 0 then
    raise exception 'three companies already have your request' using errcode = '55000';
  end if;
  perform public.invite_company(r.id, c.id, public.free_request_slot(r.id), null, jsonb_build_object('chosen', true, 'level', c.verification_level));
  return r.id;
end $$;

-- "Ask more companies": VServe fills the free places. Also turns a hand-picked request into a normal one.
create or replace function public.fill_request(p_request uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.proposal_requests; n integer := 0;
begin
  select * into r from public.proposal_requests where id = p_request for update;
  if r.id is null or r.owner_id <> auth.uid() then raise exception 'request not found' using errcode = 'P0002'; end if;
  if r.status <> 'open' then raise exception 'this request is closed' using errcode = '55000'; end if;
  update public.proposal_requests set hand_picked = false where id = r.id;
  while public.request_places_left(r.id) > 0 and public.offer_request(r.id, public.free_request_slot(r.id), null) is not null loop n := n + 1; end loop;
  return n;
end $$;
create or replace function public.set_request_board(p_request uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.proposal_requests set on_board = p_on where id = p_request and owner_id = auth.uid() and status = 'open';
  if not found then raise exception 'request not found' using errcode = 'P0002'; end if;
end $$;

-- Tell the customer when a company they chose says no or does not answer (nobody replaces it).
create or replace function public.tell_hand_picked() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.proposal_requests;
begin
  select * into r from public.proposal_requests where id = new.request_id;
  if r.hand_picked and r.status = 'open' then
    perform public.notify_profile(r.owner_id, 'request_no', public.company_display_name(new.company_id) || ' cannot make you an offer now',
      'You can ask another company, or let VServe find more companies for you.', '/me/requests/' || r.id);
  end if;
  return null;
end $$;
create trigger request_invites_tell after update of status on public.request_invites for each row
  when (old.status = 'offered' and new.status in ('declined', 'expired')) execute function public.tell_hand_picked();

-- Why this company cannot take a place; null when it can.
create or replace function public.request_take_block(r public.proposal_requests, c public.companies) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then 'sign_in'
    when c.id is null or not public.is_member(c.id) then 'not_company'
    when c.type not in ('installer', 'epc') then 'not_installer'
    when c.verification_level = 'unverified' then 'not_checked'
    when public.is_sample_company(c.id) <> public.is_sample_person(r.owner_id) then 'sample'
    when r.owner_id = auth.uid() or exists (select 1 from public.company_members m where m.company_id = c.id and m.profile_id = r.owner_id) then 'own'
    when exists (select 1 from public.request_invites i where i.request_id = r.id and i.company_id = c.id and i.status = 'accepted') then 'have'
    when r.status <> 'open' or not r.on_board then 'closed'
    when not public.can_edit_leads(c.id) then 'role'
    when public.request_places_left(r.id) = 0
      and not exists (select 1 from public.request_invites i where i.request_id = r.id and i.company_id = c.id and i.status = 'offered' and i.expires_at >= now()) then 'full'
    when not public.company_covers(c, r.location, r.city) then 'area'
  end $$;

-- Customers who ticked "Show it in the marketplace". Everyone: city, use and budget. Checked installers: the
-- card they also get with an invite (still no name, phone or address).
create or replace function public.market_customers(p_company uuid default null, p_id uuid default null, p_city text default null, p_limit integer default 30, p_offset integer default 0)
returns table (id uuid, city text, avg_monthly_kwh numeric, budget_centavos bigint, places_left integer, sample boolean, card jsonb, blocked text, lead_id uuid, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare c public.companies;
begin
  if p_company is not null and public.is_member(p_company) then select * into c from public.companies where id = p_company; end if;
  return query
  select r.id, r.city, (r.card ->> 'avg_monthly_kwh')::numeric, (r.card ->> 'budget_centavos')::bigint, public.request_places_left(r.id), public.is_sample_person(r.owner_id),
    case when b.why is null or b.why in ('have', 'role', 'full', 'area') then r.card || jsonb_build_object('notes', r.notes) end, b.why,
    (select i.lead_id from public.request_invites i where i.request_id = r.id and i.company_id = c.id), r.created_at
  from public.proposal_requests r cross join lateral (select public.request_take_block(r, c) why) b
  where r.status = 'open' and r.on_board and (p_id is null or r.id = p_id)
    and (nullif(trim(p_city), '') is null or position(lower(trim(p_city)) in lower(r.city)) > 0)
  order by r.created_at desc, r.id limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0);
end $$;

-- A company takes a free place: the same 1 credit, the same lead, as accepting an invite.
create or replace function public.take_open_request(p_request uuid, p_company uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.proposal_requests;
  c public.companies;
  i public.request_invites;
  v_block text;
begin
  select * into r from public.proposal_requests where id = p_request for update;
  if r.id is null then raise exception 'request not found' using errcode = 'P0002'; end if;
  select * into c from public.companies where id = p_company;
  v_block := public.request_take_block(r, c);
  if v_block is not null then
    raise exception '%', case v_block when 'sign_in' then 'sign in first' when 'role' then 'only the owner, an admin or sales can answer requests'
      when 'full' then 'three companies already have this customer' when 'area' then 'this city is not in your area' when 'sample' then 'this is a sample'
      when 'have' then 'you already have this customer' when 'closed' then 'this request is no longer open'
      when 'not_checked' then 'VServe checks your company first' when 'own' then 'this is your own request'
      else 'only solar installers can take a customer' end using errcode = case when v_block in ('full', 'area', 'sample', 'have', 'closed') then '55000' else '42501' end;
  end if;
  select * into i from public.request_invites where request_id = r.id and company_id = c.id;
  if i.id is null then
    insert into public.request_invites (request_id, company_id, slot, rank, reasons, expires_at)
    values (r.id, c.id, public.free_request_slot(r.id), coalesce((select max(rank) from public.request_invites where request_id = r.id), 0) + 1,
      jsonb_build_object('marketplace', true, 'level', c.verification_level), now() + interval '1 hour') returning * into i;
  elsif i.status <> 'offered' or i.expires_at < now() then
    update public.request_invites set status = 'offered', slot = public.free_request_slot(r.id), offered_at = now(), expires_at = now() + interval '1 hour', responded_at = null, decline_reason = null where id = i.id;
  end if;
  return public.respond_request_invite(i.id, true, null);
end $$;

-- ================================================================ reviews of suppliers
-- One list of reviews for every company. A review now comes from a finished solar job or from a delivered shop order.
alter table public.reviews
  alter column invite_id drop not null,
  add column order_id uuid unique references public.orders (id) on delete cascade,
  add constraint reviews_one_source check (num_nonnulls(invite_id, order_id) = 1);

create or replace function public.order_review_until(p_order uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.delivered_at from public.shipments s where s.order_id = o.id), o.updated_at) + interval '180 days'
  from public.orders o where o.id = p_order and o.buyer_id = auth.uid() and o.status in ('delivered', 'released') $$;
create or replace function public.my_order_review(p_order uuid)
returns table (can_review boolean, rating smallint, body text, status text, reply text)
language sql stable security definer set search_path = '' as $$
  select v.id is null and coalesce(public.order_review_until(o.id) >= now(), false)
      and not exists (select 1 from public.company_members m where m.company_id = o.seller_company_id and m.profile_id = auth.uid()), v.rating, v.body, v.status, v.reply
  from public.orders o left join public.reviews v on v.order_id = o.id where o.id = p_order and o.buyer_id = auth.uid() $$;
create or replace function public.submit_order_review(p_order uuid, p_rating integer, p_body text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  v_body text := trim(coalesce(p_body, ''));
  v_flags text[] := '{}';
  v_status text;
begin
  select * into o from public.orders where id = p_order and buyer_id = auth.uid();
  if o.id is null then raise exception 'order not found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.company_members where company_id = o.seller_company_id and profile_id = auth.uid()) then raise exception 'you cannot review your own company' using errcode = '42501'; end if;
  if exists (select 1 from public.reviews where order_id = o.id) then raise exception 'you already reviewed this order' using errcode = '55000'; end if;
  if coalesce(public.order_review_until(o.id) < now(), true) then raise exception 'reviews open after the order arrives' using errcode = '55000'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'choose 1 to 5 stars' using errcode = '23514'; end if;
  if length(v_body) not between 20 and 2000 then raise exception 'write 20 to 2000 characters' using errcode = '23514'; end if;
  -- The same checks as submit_review: a person at VServe reads a flagged review first.
  if v_body ~* '(https?://|www\.|[a-z0-9-]+\.(com|ph|net|org)\b|[^\s@]+@[^\s@]+|(\+?63|0)9[0-9]{2}[\s.-]?[0-9]{3}[\s.-]?[0-9]{4})' then v_flags := array_append(v_flags, 'contact_or_link'); end if;
  if v_body ~* '\m(putang|tangina|gago|tarantado|fuck|shit|bitch)' then v_flags := array_append(v_flags, 'profanity'); end if;
  if exists (select 1 from public.reviews where lower(body) = lower(v_body)) then v_flags := array_append(v_flags, 'duplicate_text'); end if;
  if (select created_at from public.profiles where id = auth.uid()) > now() - interval '7 days' then v_flags := array_append(v_flags, 'new_account'); end if;
  v_status := case when cardinality(v_flags) = 0 then 'published' else 'pending' end;
  insert into public.reviews (company_id, order_id, rating, body, status, flags) values (o.seller_company_id, o.id, p_rating, v_body, v_status, v_flags);
  perform public.notify_company(o.seller_company_id, array['owner', 'admin']::public.member_role[], 'review_new', 'New customer review',
    'A buyer left a ' || p_rating || '-star review of order ' || o.number || '.' || case when v_status = 'pending' then ' VServe checks it before it is shown.' else ' You can reply once, publicly.' end,
    '/w/' || (select slug from public.companies where id = o.seller_company_id) || '/reviews');
  return v_status;
end $$;

drop function public.company_reviews(text);
create function public.company_reviews(p_slug text)
returns table (rating smallint, body text, reviewer text, created_at timestamptz, system_kwp numeric, reply text, reply_at timestamptz, removed integer, bought boolean)
language sql stable security definer set search_path = '' as $$
  with c as (select id from public.companies where slug = p_slug)
  select v.rating, v.body,
    coalesce(split_part(trim(p.full_name), ' ', 1) || coalesce(' ' || left(nullif(split_part(trim(p.full_name), ' ', 2), ''), 1) || '.', ''), 'Customer'),
    v.created_at, v.system_kwp, v.reply, v.reply_at,
    (select count(*)::integer from public.reviews h where h.company_id = (select id from c) and h.status = 'hidden'), v.order_id is not null
  from public.reviews v join public.profiles p on p.id = v.reviewer_id
  where v.company_id = (select id from c) and v.status = 'published'
  order by v.created_at desc limit 50;
$$;

-- ================================================================ the company list
alter table public.company_marketplace
  add column about text check (length(about) <= 500),
  add column serves text[] not null default '{}' check (serves <@ array['home', 'business']);
create or replace function public.check_company_about() returns trigger
language plpgsql security definer set search_path = '' as $$ begin perform public.community_check(coalesce(new.about, '')); return new; end $$;
create trigger company_marketplace_about before insert or update of about on public.company_marketplace for each row execute function public.check_company_about();

create table public.company_photos (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  -- In the public company-logos bucket, in the company's own folder. "sample/…" is a picture of the site itself, for sample companies.
  path text not null check (public.company_from_path(path) = company_id or path like 'sample/%'),
  caption text not null check (length(caption) between 3 and 120),
  status text not null default 'shown' check (status in ('shown', 'removed')),
  created_at timestamptz not null default now()
);
create index company_photos_company_idx on public.company_photos (company_id, created_at desc);
alter table public.company_photos enable row level security;
create policy company_photos_select on public.company_photos for select to authenticated using (public.is_member(company_id) or public.is_admin());
create policy company_photos_insert on public.company_photos for insert to authenticated
  with check (public.has_role(company_id, array['owner', 'admin']::public.member_role[]) and public.company_from_path(path) = company_id);
create policy company_photos_delete on public.company_photos for delete to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]) and status = 'shown');
revoke all on public.company_photos from anon, authenticated;
grant select, delete on public.company_photos to authenticated;
grant insert (company_id, path, caption) on public.company_photos to authenticated;
create or replace function public.check_company_photo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.community_check(new.caption);
  if (select count(*) from public.company_photos where company_id = new.company_id and status = 'shown') >= 12 then
    raise exception 'you have 12 photos already' using errcode = '55000';
  end if;
  return new;
end $$;
create trigger company_photos_check before insert on public.company_photos for each row execute function public.check_company_photo();
-- Removing a file needs to see it first: the company its own files, VServe staff any of them.
create policy company_logos_select on storage.objects for select to authenticated
  using (bucket_id = 'company-logos' and (public.is_member(public.company_from_path(name)) or public.is_admin()));
create policy company_logos_staff_delete on storage.objects for delete to authenticated using (bucket_id = 'company-logos' and public.is_admin());
create or replace function public.remove_company_photo(p_photo uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare f public.company_photos;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if length(trim(coalesce(p_note, ''))) not between 5 and 300 then raise exception 'give a reason' using errcode = '23514'; end if;
  update public.company_photos set status = 'removed' where id = p_photo and status = 'shown' returning * into f;
  if f.id is null then raise exception 'photo not found' using errcode = 'P0002'; end if;
  perform public.log_audit('company_photo_removed', 'company_photos', f.id::text, jsonb_build_object('reason', trim(p_note)));
  perform public.notify_company(f.company_id, array['owner', 'admin']::public.member_role[], 'market_removed', 'VServe took down a photo from your profile', trim(p_note), null);
end $$;

-- Checked companies, for everyone. Installers (kind 'installer') or shops and distributors (kind 'supplier').
-- Order: checked level, stars (few reviews count as close to 4), finished work, name. Nobody can pay to be higher.
create or replace function public.market_companies(p_kind text default null, p_city text default null, p_serves text default null, p_slug text default null)
returns table (slug text, name text, type public.company_type, level public.verification_level, cities text[], about text, serves text[], rating_avg numeric, rating_count integer,
  finished integer, brands text[], items integer, photos jsonb, takes_customers boolean)
language sql stable security definer set search_path = '' as $$
  with c as (
    select x.*, public.company_display_name(x.id) shown, m.about, coalesce(m.serves, '{}') serves, coalesce(m.accepting, true) accepting,
      case when x.type in ('installer', 'epc') then (select count(*)::integer from public.request_invites i where i.company_id = x.id and i.completed_at is not null)
        else (select count(*)::integer from public.orders o where o.seller_company_id = x.id and o.status in ('delivered', 'released')) end done,
      case when public.market_seller_ok(x.id) then (select count(*)::integer from public.listings l where l.company_id = x.id and l.active) else 0 end items
    from public.companies x left join public.company_marketplace m on m.company_id = x.id
    where x.verification_level <> 'unverified' and (p_slug is null or x.slug = p_slug)
  )
  select c.slug, c.shown, c.type, c.verification_level, c.cities, c.about, c.serves, c.rating_avg, c.rating_count, c.done,
    array(select distinct p.brand from public.listings l join public.products p on p.id = l.product_id where l.company_id = c.id and l.active and c.items > 0 order by 1 limit 12), c.items,
    coalesce((select jsonb_agg(jsonb_build_object('path', f.path, 'caption', f.caption) order by f.created_at desc) from public.company_photos f where f.company_id = c.id and f.status = 'shown'), '[]'),
    c.type in ('installer', 'epc') and c.accepting
  from c
  where (p_kind is null or p_kind = 'installer' and c.type in ('installer', 'epc') or p_kind = 'supplier' and (c.type = 'distributor' or c.items > 0))
    and (p_serves is null or p_serves = any (c.serves))
    and (nullif(trim(p_city), '') is null or exists (select 1 from unnest(c.cities) y where position(lower(trim(p_city)) in lower(y)) > 0))
  order by public.level_rank(c.verification_level) desc, (4.0 * 5 + coalesce(c.rating_avg, 0) * c.rating_count) / (5 + c.rating_count) desc, c.done desc, c.shown limit 100;
$$;

-- ================================================================ who may call what
do $$
declare f text;
begin
  -- Internal.
  foreach f in array array['is_sample_person(uuid)', 'is_sample_company(uuid)', 'market_pick_alive(uuid)', 'market_places_left(uuid)', 'technician_checked(public.technicians)',
    'same_sample(public.market_posts, public.technicians)', 'market_answer_block(public.market_posts, public.technicians)', 'request_places_left(uuid)',
    'company_covers(public.companies, extensions.geography, text)', 'rank_companies(uuid)', 'invite_company(uuid, uuid, integer, uuid, jsonb)', 'offer_request(uuid, integer, uuid)',
    'free_request_slot(uuid)', 'new_solar_request(text, boolean, boolean)', 'tell_hand_picked()', 'request_take_block(public.proposal_requests, public.companies)',
    'order_review_until(uuid)', 'check_company_about()', 'check_company_photo()'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon, authenticated';
  end loop;
  -- Signed in.
  foreach f in array array['posts_as(public.market_posts)', 'create_market_post(jsonb)', 'answer_market_post(uuid, bigint, text)', 'take_back_market_answer(uuid)', 'market_answer_list(uuid)',
    'pick_market_answer(uuid)', 'close_market_post(uuid)', 'remove_market_post(uuid, text)', 'my_market_posts(uuid)', 'my_market_answers()', 'can_read_service_file(text)',
    'ask_for_offers(text, boolean)', 'create_proposal_request(text)', 'ask_company(uuid, text)', 'fill_request(uuid)', 'set_request_board(uuid, boolean)', 'take_open_request(uuid, uuid)',
    'my_order_review(uuid)', 'submit_order_review(uuid, integer, text)', 'remove_company_photo(uuid, text)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  -- Everyone.
  foreach f in array array['market_cards(uuid, boolean, text, text, integer, integer)', 'market_customers(uuid, uuid, text, integer, integer)', 'company_reviews(text)',
    'market_companies(text, text, text, text)'] loop
    execute 'revoke execute on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
end $$;
