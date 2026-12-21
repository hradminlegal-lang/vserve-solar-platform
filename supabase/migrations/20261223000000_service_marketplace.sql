-- Technician marketplace (maintenance bookings), built inside the platform (owner, 2026-12-21).
-- Spec: the owner's starter-kit/docs/maintenance-spec.md, copied to docs/maintenance-spec.md.
-- Owner's decisions: technicians can be individuals or companies; customers get a full refund if
-- they cancel before a technician accepts, after that an admin decides; inspection and inverter
-- diagnostics are quote requests until prices are set.

-- ---------------------------------------------------------------- prices (versioned, admin)
create table public.service_prices (
  id uuid primary key default gen_random_uuid(),
  version integer not null check (version >= 1),
  service text not null check (service in ('cleaning', 'inspection', 'diagnostics')),
  -- Tier covers systems above the previous tier's max up to and including this one.
  max_kwp numeric(8, 2) not null check (max_kwp > 0),
  price_centavos bigint not null check (price_centavos > 0),
  tech_centavos bigint not null check (tech_centavos > 0 and tech_centavos <= price_centavos),
  created_at timestamptz not null default now(),
  unique (version, service, max_kwp)
);
alter table public.service_prices enable row level security;
create policy service_prices_read on public.service_prices for select to anon, authenticated using (true);
create policy service_prices_admin on public.service_prices for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.service_prices from anon, authenticated;
grant select on public.service_prices to anon, authenticated;
grant insert, update, delete on public.service_prices to authenticated;
-- From the spec: above 0 to 3 kWp ₱1,500 (technician ₱1,200), to 5 kWp ₱2,500 (₱2,000), to 10 kWp ₱4,000 (₱3,200);
-- above 10 kWp is a quote request.
insert into public.service_prices (version, service, max_kwp, price_centavos, tech_centavos) values
  (1, 'cleaning', 3, 150000, 120000),
  (1, 'cleaning', 5, 250000, 200000),
  (1, 'cleaning', 10, 400000, 320000);

-- Latest price version for a service and system size; no row means "quote request".
create or replace function public.service_price(p_service text, p_kwp numeric)
returns table (version integer, price_centavos bigint, tech_centavos bigint)
language sql stable security definer set search_path = '' as $$
  select p.version, p.price_centavos, p.tech_centavos from public.service_prices p
  where p.service = p_service and p_kwp > 0 and p.max_kwp >= p_kwp
    and p.version = (select max(version) from public.service_prices where service = p_service)
  order by p.max_kwp limit 1;
$$;
revoke execute on function public.service_price(text, numeric) from public;
grant execute on function public.service_price(text, numeric) to anon, authenticated;

-- ---------------------------------------------------------------- technicians
create table public.technicians (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('individual', 'company')),
  profile_id uuid unique references public.profiles (id) on delete cascade,
  company_id uuid unique references public.companies (id) on delete cascade,
  display_name text not null check (length(display_name) between 2 and 120),
  phone_e164 text check (phone_e164 ~ '^\+639[0-9]{9}$'),
  licence_type text check (licence_type in ('PRC REE', 'PRC RME', 'TESDA')),
  licence_no text check (length(licence_no) between 3 and 40),
  licence_expiry date,
  id_document_path text,
  licence_document_path text,
  base_location extensions.geography(Point, 4326),
  base_city text check (length(base_city) <= 80),
  status text not null default 'not_submitted'
    check (status in ('not_submitted', 'pending_review', 'approved', 'rejected', 'suspended')),
  status_reason text check (length(status_reason) <= 500),
  strikes integer not null default 0 check (strikes >= 0),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'individual' and profile_id is not null and company_id is null)
      or (kind = 'company' and company_id is not null and profile_id is null))
);
create trigger technicians_touch before update on public.technicians for each row execute function public.touch_updated_at();
create index technicians_location_idx on public.technicians using gist (base_location);

-- Who may act for a technician: the person, or the company's owner, admin or installers.
create or replace function public.acts_for_technician(p_tech uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.technicians t where t.id = p_tech and (
      (t.kind = 'individual' and t.profile_id = auth.uid())
      or (t.kind = 'company' and public.has_role(t.company_id, array['owner', 'admin', 'installer']::public.member_role[]))
    )
  );
$$;
revoke execute on function public.acts_for_technician(uuid) from public, anon;
grant execute on function public.acts_for_technician(uuid) to authenticated;

alter table public.technicians enable row level security;
create policy technicians_select on public.technicians for select to authenticated
  using (public.acts_for_technician(id) or public.is_admin());
revoke all on public.technicians from anon, authenticated;
grant select on public.technicians to authenticated;

-- Application: creates or updates the caller's (or their company's) technician record. Submitting
-- sends it to review; an approved technician who changes licence details goes back to review.
create or replace function public.save_technician(p jsonb, p_submit boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_kind text := coalesce(p ->> 'kind', 'individual');
  v_company uuid := nullif(p ->> 'company_id', '')::uuid;
  t public.technicians;
  v_lat double precision := nullif(p ->> 'lat', '')::double precision;
  v_lng double precision := nullif(p ->> 'lng', '')::double precision;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if v_kind = 'company' then
    if v_company is null or not public.has_role(v_company, array['owner', 'admin']::public.member_role[]) then
      raise exception 'only the company owner or an admin can apply for the company' using errcode = '42501';
    end if;
    select * into t from public.technicians where company_id = v_company;
  elsif v_kind = 'individual' then
    select * into t from public.technicians where profile_id = auth.uid();
  else
    raise exception 'bad kind' using errcode = '22023';
  end if;
  if t.status = 'suspended' then raise exception 'suspended technicians cannot change their application' using errcode = '42501'; end if;
  if v_lat is not null and not (v_lat between 4 and 22 and v_lng between 116 and 127) then
    raise exception 'location must be in the Philippines' using errcode = '23514';
  end if;
  if t.id is null then
    insert into public.technicians (kind, profile_id, company_id, display_name)
    values (v_kind, case when v_kind = 'individual' then auth.uid() end, case when v_kind = 'company' then v_company end,
      coalesce(nullif(trim(p ->> 'display_name'), ''), 'Technician'))
    returning * into t;
  end if;
  update public.technicians set
    display_name = coalesce(nullif(trim(p ->> 'display_name'), ''), display_name),
    phone_e164 = nullif(p ->> 'phone_e164', ''),
    licence_type = nullif(p ->> 'licence_type', ''),
    licence_no = nullif(trim(p ->> 'licence_no'), ''),
    licence_expiry = nullif(p ->> 'licence_expiry', '')::date,
    id_document_path = coalesce(nullif(p ->> 'id_document_path', ''), id_document_path),
    licence_document_path = coalesce(nullif(p ->> 'licence_document_path', ''), licence_document_path),
    base_location = case when v_lat is null then base_location
      else extensions.st_setsrid(extensions.st_makepoint(v_lng, v_lat), 4326)::extensions.geography end,
    base_city = nullif(trim(p ->> 'base_city'), ''),
    status = case
      when p_submit then 'pending_review'
      when status = 'approved' and (licence_no is distinct from nullif(trim(p ->> 'licence_no'), '')
        or licence_type is distinct from nullif(p ->> 'licence_type', '')) then 'pending_review'
      else status end,
    status_reason = case when p_submit then null else status_reason end
  where id = t.id
  returning * into t;
  if p_submit and (t.phone_e164 is null or t.licence_type is null or t.licence_no is null or t.licence_expiry is null
      or t.licence_expiry < (now() at time zone 'Asia/Manila')::date or t.base_location is null
      or (t.kind = 'individual' and t.id_document_path is null) or t.licence_document_path is null) then
    raise exception 'application incomplete' using errcode = '23514';
  end if;
  return t.id;
end $$;
revoke execute on function public.save_technician(jsonb, boolean) from public, anon;
grant execute on function public.save_technician(jsonb, boolean) to authenticated;

create or replace function public.review_technician(p_tech uuid, p_decision text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if p_decision not in ('approved', 'rejected', 'suspended') then raise exception 'bad decision' using errcode = '22023'; end if;
  if p_decision <> 'approved' and length(trim(coalesce(p_reason, ''))) < 5 then
    raise exception 'give a reason' using errcode = '23514';
  end if;
  update public.technicians set status = p_decision, status_reason = nullif(trim(p_reason), ''),
    reviewed_by = auth.uid(), reviewed_at = now(), strikes = case when p_decision = 'approved' then 0 else strikes end
  where id = p_tech and (status = 'pending_review' or p_decision = 'suspended' or (status = 'suspended' and p_decision = 'approved'));
  if not found then raise exception 'nothing to review' using errcode = '55000'; end if;
end $$;
revoke execute on function public.review_technician(uuid, text, text) from public, anon;
grant execute on function public.review_technician(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- bookings
create table public.service_bookings (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  service text not null check (service in ('cleaning', 'inspection', 'diagnostics')),
  status text not null check (status in ('quote_requested', 'pending_payment', 'payment_expired', 'broadcasted',
    'no_technician', 'accepted', 'en_route', 'in_progress', 'awaiting_approval', 'completed', 'cancelled', 'disputed')),
  declared_kwp numeric(8, 2) not null check (declared_kwp > 0 and declared_kwp <= 1000),
  address text not null check (length(address) between 5 and 300),
  barangay text check (length(barangay) <= 80),
  city text not null check (length(city) between 2 and 80),
  province text check (length(province) <= 80),
  location extensions.geography(Point, 4326) not null,
  visit_date date not null,
  visit_window text not null check (visit_window in ('morning', 'afternoon')),
  contact_phone text not null check (contact_phone ~ '^\+639[0-9]{9}$'),
  notes text check (length(notes) <= 1000),
  roof_photo_path text,
  price_version integer,
  price_centavos bigint check (price_centavos > 0),
  tech_centavos bigint check (tech_centavos > 0 and tech_centavos <= price_centavos),
  payment_due_at timestamptz,
  checkout_session_id text,
  paid_at timestamptz,
  broadcast_at timestamptz,
  radius_km integer not null default 20 check (radius_km in (20, 40)),
  technician_id uuid references public.technicians (id) on delete set null,
  accepted_at timestamptz,
  reschedules integer not null default 0,
  checklist jsonb not null default '{}' check (jsonb_typeof(checklist) = 'object'),
  awaiting_since timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status = 'quote_requested' or (price_centavos is not null and tech_centavos is not null))
);
create index service_bookings_customer_idx on public.service_bookings (customer_id, created_at desc);
create index service_bookings_status_idx on public.service_bookings (status);
create index service_bookings_location_idx on public.service_bookings using gist (location);
create trigger service_bookings_touch before update on public.service_bookings for each row execute function public.touch_updated_at();
alter table public.service_bookings enable row level security;
-- Customers see their own; the assigned technician sees the whole booking (address and phone only
-- after accepting); admins see all. The job board is a function that shows less.
create policy service_bookings_select on public.service_bookings for select to authenticated
  using (customer_id = auth.uid() or public.is_admin()
    or (technician_id is not null and public.acts_for_technician(technician_id)));
revoke all on public.service_bookings from anon, authenticated;
grant select on public.service_bookings to authenticated;

create table public.booking_history (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.service_bookings (id) on delete cascade,
  from_status text,
  to_status text not null,
  actor_id uuid references public.profiles (id) on delete set null default auth.uid(),
  actor_role text not null check (actor_role in ('customer', 'technician', 'admin', 'system', 'payment')),
  note text check (length(note) <= 1000),
  created_at timestamptz not null default now()
);
create index booking_history_idx on public.booking_history (booking_id, created_at);
create table public.booking_photos (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.service_bookings (id) on delete cascade,
  kind text not null check (kind in ('before', 'after')),
  path text not null unique,
  uploaded_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.payment_events (
  event_id text primary key,
  received_at timestamptz not null default now()
);
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.service_bookings (id) on delete cascade,
  provider text not null default 'paymongo',
  event_id text not null unique references public.payment_events (event_id),
  provider_payment_id text,
  amount_centavos bigint not null,
  created_at timestamptz not null default now()
);
create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.service_bookings (id) on delete cascade,
  amount_centavos bigint not null check (amount_centavos >= 0),
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'done')),
  created_at timestamptz not null default now()
);
create table public.payouts (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.service_bookings (id) on delete cascade,
  technician_id uuid not null references public.technicians (id) on delete cascade,
  amount_centavos bigint not null check (amount_centavos > 0),
  status text not null default 'pending' check (status in ('pending', 'paid')),
  created_at timestamptz not null default now()
);
create table public.booking_disputes (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.service_bookings (id) on delete cascade,
  opened_by_role text not null check (opened_by_role in ('customer', 'technician')),
  kind text not null check (kind in ('no_show', 'unable_to_perform', 'unsafe_roof', 'system_bigger', 'issue', 'cancel_after_accept')),
  body text check (length(body) <= 1000),
  status text not null default 'open' check (status in ('open', 'resolved')),
  resolution text,
  resolved_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
alter table public.booking_history enable row level security;
alter table public.booking_photos enable row level security;
alter table public.payment_events enable row level security;
alter table public.payments enable row level security;
alter table public.refunds enable row level security;
alter table public.payouts enable row level security;
alter table public.booking_disputes enable row level security;
create or replace function public.can_see_booking(p_booking uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.service_bookings b where b.id = p_booking and (
    b.customer_id = auth.uid() or public.is_admin()
    or (b.technician_id is not null and public.acts_for_technician(b.technician_id))));
$$;
revoke execute on function public.can_see_booking(uuid) from public, anon;
grant execute on function public.can_see_booking(uuid) to authenticated;
create policy booking_history_select on public.booking_history for select to authenticated using (public.can_see_booking(booking_id));
create policy booking_photos_select on public.booking_photos for select to authenticated using (public.can_see_booking(booking_id));
create policy refunds_select on public.refunds for select to authenticated using (public.can_see_booking(booking_id));
create policy payments_select on public.payments for select to authenticated using (public.can_see_booking(booking_id));
create policy payouts_select on public.payouts for select to authenticated
  using (public.is_admin() or public.acts_for_technician(technician_id));
create policy booking_disputes_select on public.booking_disputes for select to authenticated using (public.can_see_booking(booking_id));
revoke all on public.booking_history, public.booking_photos, public.payment_events, public.payments, public.refunds,
  public.payouts, public.booking_disputes from anon, authenticated;
grant select on public.booking_history, public.booking_photos, public.payments, public.refunds, public.payouts,
  public.booking_disputes to authenticated;

-- ---------------------------------------------------------------- creating a booking
-- Price comes from service_price() here, never from the caller. Above the top tier, or for a
-- service without prices, the booking is a quote request for VServe to price by hand.
create or replace function public.create_booking(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_service text := p ->> 'service';
  v_kwp numeric := (p ->> 'declared_kwp')::numeric;
  v_lat double precision := (p ->> 'lat')::double precision;
  v_lng double precision := (p ->> 'lng')::double precision;
  v_date date := (p ->> 'visit_date')::date;
  v_price record;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if v_service not in ('cleaning', 'inspection', 'diagnostics') then raise exception 'bad service' using errcode = '22023'; end if;
  if not (v_lat between 4 and 22 and v_lng between 116 and 127) then
    raise exception 'location must be in the Philippines' using errcode = '23514';
  end if;
  if v_date < (now() at time zone 'Asia/Manila')::date + 1 or v_date > (now() at time zone 'Asia/Manila')::date + 60 then
    raise exception 'choose a date from tomorrow to 60 days ahead' using errcode = '23514';
  end if;
  if nullif(p ->> 'roof_photo_path', '') is not null and p ->> 'roof_photo_path' not like 'uploads/' || auth.uid() || '/%' then
    raise exception 'bad photo' using errcode = '22023';
  end if;
  select * into v_price from public.service_price(v_service, v_kwp);
  insert into public.service_bookings (service, status, declared_kwp, address, barangay, city, province, location,
    visit_date, visit_window, contact_phone, notes, roof_photo_path, price_version, price_centavos, tech_centavos, payment_due_at)
  values (v_service, case when v_price.version is null then 'quote_requested' else 'pending_payment' end, v_kwp,
    trim(p ->> 'address'), nullif(trim(p ->> 'barangay'), ''), trim(p ->> 'city'), nullif(trim(p ->> 'province'), ''),
    extensions.st_setsrid(extensions.st_makepoint(v_lng, v_lat), 4326)::extensions.geography,
    v_date, p ->> 'visit_window', p ->> 'contact_phone', nullif(trim(p ->> 'notes'), ''), nullif(p ->> 'roof_photo_path', ''),
    v_price.version, v_price.price_centavos, v_price.tech_centavos,
    case when v_price.version is null then null else now() + interval '60 minutes' end)
  returning id into v_id;
  insert into public.booking_history (booking_id, from_status, to_status, actor_role)
  values (v_id, null, case when v_price.version is null then 'quote_requested' else 'pending_payment' end, 'customer');
  return v_id;
end $$;
revoke execute on function public.create_booking(jsonb) from public, anon;
grant execute on function public.create_booking(jsonb) to authenticated;

-- Quote requests: an admin sets the price; the customer then has 60 minutes to pay.
create or replace function public.price_quote_request(p_booking uuid, p_price bigint, p_tech bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if not (p_price > 0 and p_tech > 0 and p_tech <= p_price) then raise exception 'bad price' using errcode = '23514'; end if;
  update public.service_bookings set status = 'pending_payment', price_centavos = p_price, tech_centavos = p_tech,
    price_version = null, payment_due_at = now() + interval '60 minutes'
  where id = p_booking and status = 'quote_requested';
  if not found then raise exception 'not a quote request' using errcode = '55000'; end if;
  insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
  values (p_booking, 'quote_requested', 'pending_payment', 'admin', 'Priced at ' || p_price || ' centavos');
end $$;
revoke execute on function public.price_quote_request(uuid, bigint, bigint) from public, anon;
grant execute on function public.price_quote_request(uuid, bigint, bigint) to authenticated;

-- ---------------------------------------------------------------- payment (webhook only)
-- Called by the paymongo-webhook Edge Function with the service role after the signature check.
create or replace function public.record_payment(p_event text, p_booking uuid, p_amount bigint, p_payment text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  b public.service_bookings;
begin
  insert into public.payment_events (event_id) values (p_event) on conflict do nothing;
  if not found then return 'duplicate'; end if;
  select * into b from public.service_bookings where id = p_booking for update;
  if b.id is null then return 'unknown_booking'; end if;
  insert into public.payments (booking_id, event_id, provider_payment_id, amount_centavos)
  values (b.id, p_event, p_payment, p_amount);
  if b.status = 'pending_payment' and p_amount = b.price_centavos then
    update public.service_bookings set status = 'broadcasted', paid_at = now(), broadcast_at = now() where id = b.id;
    insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
    values (b.id, b.status, 'broadcasted', 'payment', 'Paid; sent to technicians within 20 km');
    return 'recorded';
  end if;
  -- Paid twice, paid after the window closed, or a different amount: money goes back.
  insert into public.refunds (booking_id, amount_centavos, reason)
  values (b.id, p_amount, case when p_amount <> coalesce(b.price_centavos, -1) then 'amount does not match the booking'
    when b.status = 'payment_expired' then 'paid after the payment window closed' else 'paid twice' end);
  return case when p_amount <> coalesce(b.price_centavos, -1) then 'amount_mismatch' else 'refund_due' end;
end $$;
revoke execute on function public.record_payment(text, uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.record_payment(text, uuid, bigint, text) to service_role;

create or replace function public.set_checkout_session(p_booking uuid, p_session text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.service_bookings set checkout_session_id = p_session
  where id = p_booking and customer_id = auth.uid() and status = 'pending_payment';
  if not found then raise exception 'booking not payable' using errcode = '55000'; end if;
end $$;
revoke execute on function public.set_checkout_session(uuid, text) from public, anon;
grant execute on function public.set_checkout_session(uuid, text) to authenticated;

-- ---------------------------------------------------------------- job board
create or replace function public.my_technician() returns public.technicians
language sql stable security definer set search_path = '' as $$
  select t.* from public.technicians t
  where (t.kind = 'individual' and t.profile_id = auth.uid())
     or (t.kind = 'company' and public.has_role(t.company_id, array['owner', 'admin', 'installer']::public.member_role[]))
  order by (t.kind = 'individual') desc limit 1;
$$;
revoke execute on function public.my_technician() from public, anon;
grant execute on function public.my_technician() to authenticated;

-- Open jobs near an approved technician: area, size, date, roof photo and net payout only.
create or replace function public.open_jobs()
returns table (id uuid, service text, barangay text, city text, declared_kwp numeric, visit_date date,
  visit_window text, roof_photo_path text, payout_centavos bigint, distance_km numeric)
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.technicians := public.my_technician();
begin
  if t.id is null or t.status <> 'approved' then return; end if;
  return query
    select b.id, b.service, b.barangay, b.city, b.declared_kwp, b.visit_date, b.visit_window, b.roof_photo_path,
      b.tech_centavos, round((extensions.st_distance(b.location, t.base_location) / 1000)::numeric, 1)
    from public.service_bookings b
    where b.status = 'broadcasted' and b.customer_id <> auth.uid()
      and extensions.st_dwithin(b.location, t.base_location, b.radius_km * 1000)
    order by b.visit_date, b.broadcast_at;
end $$;
revoke execute on function public.open_jobs() from public, anon;
grant execute on function public.open_jobs() to authenticated;

-- ---------------------------------------------------------------- the one state machine
-- Every status change goes through here (spec). It checks the current status and who is asking.
create or replace function public.transition_booking(p_booking uuid, p_to text, p_note text default null,
  p_dispute_kind text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  b public.service_bookings;
  t public.technicians;
  v_role text;
  v_refund bigint := null;
begin
  select * into b from public.service_bookings where id = p_booking for update;
  if b.id is null then raise exception 'booking not found' using errcode = 'P0002'; end if;

  if p_to = 'accepted' then
    t := public.my_technician();
    if t.id is null or t.status <> 'approved' then raise exception 'only approved technicians can accept jobs' using errcode = '42501'; end if;
    if t.licence_expiry is null or t.licence_expiry < (now() at time zone 'Asia/Manila')::date then
      raise exception 'your licence has expired' using errcode = '42501';
    end if;
    if b.status <> 'broadcasted' then raise exception 'this job was taken or is no longer open' using errcode = '55000'; end if;
    if b.customer_id = auth.uid() then raise exception 'you cannot take your own booking' using errcode = '42501'; end if;
    if not extensions.st_dwithin(b.location, t.base_location, b.radius_km * 1000) then
      raise exception 'this job is outside your area' using errcode = '42501';
    end if;
    update public.service_bookings set status = 'accepted', technician_id = t.id, accepted_at = now() where id = b.id;
    insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
    values (b.id, b.status, 'accepted', 'technician', t.display_name);
    return 'accepted';
  end if;

  v_role := case
    when b.customer_id = auth.uid() then 'customer'
    when b.technician_id is not null and public.acts_for_technician(b.technician_id) then 'technician'
    when public.is_admin() then 'admin'
    else null end;
  if v_role is null then raise exception 'booking not found' using errcode = 'P0002'; end if;

  if v_role = 'customer' and b.status in ('pending_payment', 'quote_requested') and p_to = 'cancelled' then
    null;
  elsif v_role = 'customer' and b.status = 'broadcasted' and p_to = 'cancelled' then
    v_refund := b.price_centavos; -- full refund before a technician accepts
  elsif v_role = 'customer' and b.status in ('accepted', 'en_route') and p_to = 'disputed' and p_dispute_kind = 'cancel_after_accept' then
    null; -- after acceptance an admin decides the refund
  elsif v_role = 'customer' and b.status = 'awaiting_approval' and p_to = 'completed' then
    null;
  elsif v_role = 'customer' and b.status in ('accepted', 'en_route', 'in_progress', 'awaiting_approval') and p_to = 'disputed'
    and p_dispute_kind in ('no_show', 'issue') then
    null;
  elsif v_role = 'technician' and b.status = 'accepted' and p_to = 'en_route' then
    null;
  elsif v_role = 'technician' and b.status = 'en_route' and p_to = 'in_progress' then
    if (select count(*) from public.booking_photos where booking_id = b.id and kind = 'before') < 2 then
      raise exception 'take at least 2 before photos' using errcode = '23514';
    end if;
  elsif v_role = 'technician' and b.status = 'in_progress' and p_to = 'awaiting_approval' then
    if (select count(*) from public.booking_photos where booking_id = b.id and kind = 'after') < 2 then
      raise exception 'take at least 2 after photos' using errcode = '23514';
    end if;
    if not coalesce((b.checklist ->> 'complete')::boolean, false) then
      raise exception 'finish the checklist' using errcode = '23514';
    end if;
  elsif v_role = 'technician' and b.status in ('accepted', 'en_route', 'in_progress') and p_to = 'disputed'
    and p_dispute_kind in ('unable_to_perform', 'unsafe_roof', 'system_bigger') then
    null;
  else
    raise exception 'that change is not allowed now' using errcode = '55000';
  end if;

  update public.service_bookings set status = p_to,
    awaiting_since = case when p_to = 'awaiting_approval' then now() else awaiting_since end,
    completed_at = case when p_to = 'completed' then now() else completed_at end
  where id = b.id;
  insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
  values (b.id, b.status, p_to, v_role, left(p_note, 1000));
  if p_to = 'disputed' then
    insert into public.booking_disputes (booking_id, opened_by_role, kind, body)
    values (b.id, v_role, p_dispute_kind, left(p_note, 1000));
  end if;
  if p_to = 'completed' then
    insert into public.payouts (booking_id, technician_id, amount_centavos) values (b.id, b.technician_id, b.tech_centavos);
  end if;
  if v_refund is not null and b.paid_at is not null then
    insert into public.refunds (booking_id, amount_centavos, reason) values (b.id, v_refund, 'cancelled before a technician accepted');
  end if;
  return p_to;
end $$;
revoke execute on function public.transition_booking(uuid, text, text, text) from public, anon;
grant execute on function public.transition_booking(uuid, text, text, text) to authenticated;

-- Admin decision on a dispute: complete (payout), send out again, or cancel with a refund.
create or replace function public.resolve_dispute(p_booking uuid, p_outcome text, p_refund bigint, p_note text, p_strike boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  b public.service_bookings;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  select * into b from public.service_bookings where id = p_booking for update;
  if b.status <> 'disputed' then raise exception 'not disputed' using errcode = '55000'; end if;
  if length(trim(coalesce(p_note, ''))) < 5 then raise exception 'write what was decided' using errcode = '23514'; end if;
  if p_outcome = 'completed' then
    if b.technician_id is null then raise exception 'no technician to pay' using errcode = '55000'; end if;
    update public.service_bookings set status = 'completed', completed_at = now() where id = b.id;
    insert into public.payouts (booking_id, technician_id, amount_centavos) values (b.id, b.technician_id, b.tech_centavos)
    on conflict (booking_id) do nothing;
  elsif p_outcome = 'broadcasted' then
    update public.service_bookings set status = 'broadcasted', technician_id = null, accepted_at = null,
      broadcast_at = now(), radius_km = 20 where id = b.id;
  elsif p_outcome = 'cancelled' then
    if p_refund is null or p_refund < 0 or p_refund > b.price_centavos then raise exception 'refund must be between 0 and the price' using errcode = '23514'; end if;
    update public.service_bookings set status = 'cancelled' where id = b.id;
    if p_refund > 0 then
      insert into public.refunds (booking_id, amount_centavos, reason) values (b.id, p_refund, left(p_note, 300));
    end if;
  else
    raise exception 'bad outcome' using errcode = '22023';
  end if;
  update public.booking_disputes set status = 'resolved', resolution = p_outcome || ': ' || trim(p_note),
    resolved_by = auth.uid(), resolved_at = now() where booking_id = b.id and status = 'open';
  if p_strike and b.technician_id is not null then
    update public.technicians set strikes = strikes + 1,
      status = case when strikes + 1 >= 3 then 'suspended' else status end,
      status_reason = case when strikes + 1 >= 3 then '3 strikes' else status_reason end
    where id = b.technician_id;
  end if;
  insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
  values (b.id, 'disputed', p_outcome, 'admin', left(trim(p_note), 1000));
end $$;
revoke execute on function public.resolve_dispute(uuid, text, bigint, text, boolean) from public, anon;
grant execute on function public.resolve_dispute(uuid, text, bigint, text, boolean) to authenticated;

-- One free reschedule (for rain or other reasons) before the technician is on the way.
create or replace function public.reschedule_booking(p_booking uuid, p_date date, p_window text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.service_bookings;
begin
  select * into b from public.service_bookings where id = p_booking for update;
  if b.id is null or not (b.customer_id = auth.uid() or (b.technician_id is not null and public.acts_for_technician(b.technician_id))) then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if b.status not in ('broadcasted', 'accepted') then raise exception 'too late to reschedule' using errcode = '55000'; end if;
  if b.reschedules >= 1 then raise exception 'one free reschedule only; contact VServe' using errcode = '55000'; end if;
  if p_date < (now() at time zone 'Asia/Manila')::date + 1 or p_date > (now() at time zone 'Asia/Manila')::date + 60
    or p_window not in ('morning', 'afternoon') then
    raise exception 'choose a date from tomorrow to 60 days ahead' using errcode = '23514';
  end if;
  update public.service_bookings set visit_date = p_date, visit_window = p_window, reschedules = reschedules + 1 where id = b.id;
  insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
  values (b.id, b.status, b.status, case when b.customer_id = auth.uid() then 'customer' else 'technician' end,
    'Rescheduled to ' || p_date || ' ' || p_window);
end $$;
revoke execute on function public.reschedule_booking(uuid, date, text) from public, anon;
grant execute on function public.reschedule_booking(uuid, date, text) to authenticated;

-- Technician's checklist (saved as they go); complete = every item ticked.
create or replace function public.save_checklist(p_booking uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.service_bookings;
begin
  select * into b from public.service_bookings where id = p_booking for update;
  if b.id is null or b.technician_id is null or not public.acts_for_technician(b.technician_id) then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if b.status <> 'in_progress' then raise exception 'start the job first' using errcode = '55000'; end if;
  if jsonb_typeof(p_items) <> 'object' then raise exception 'bad checklist' using errcode = '22023'; end if;
  update public.service_bookings set checklist = p_items || jsonb_build_object('complete',
    not exists (select 1 from jsonb_each(p_items) e where e.value <> 'true'::jsonb)) where id = b.id;
end $$;
revoke execute on function public.save_checklist(uuid, jsonb) from public, anon;
grant execute on function public.save_checklist(uuid, jsonb) to authenticated;

create or replace function public.add_booking_photo(p_booking uuid, p_kind text, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.service_bookings;
begin
  select * into b from public.service_bookings where id = p_booking;
  if b.id is null or b.technician_id is null or not public.acts_for_technician(b.technician_id) then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if not ((p_kind = 'before' and b.status = 'en_route') or (p_kind = 'after' and b.status = 'in_progress')) then
    raise exception 'not the time for these photos' using errcode = '55000';
  end if;
  if p_path not like 'bookings/' || b.id || '/%' then raise exception 'bad path' using errcode = '22023'; end if;
  insert into public.booking_photos (booking_id, kind, path) values (b.id, p_kind, p_path) on conflict (path) do nothing;
end $$;
revoke execute on function public.add_booking_photo(uuid, text, text) from public, anon;
grant execute on function public.add_booking_photo(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- timers (pg_cron every 5 minutes)
create or replace function public.bookings_tick() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  n integer := 0;
begin
  for r in select * from public.service_bookings where status = 'pending_payment' and payment_due_at < now() for update loop
    update public.service_bookings set status = 'payment_expired' where id = r.id;
    insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
    values (r.id, r.status, 'payment_expired', 'system', 'Not paid within 60 minutes');
    n := n + 1;
  end loop;
  update public.service_bookings set radius_km = 40
  where status = 'broadcasted' and radius_km = 20 and broadcast_at < now() - interval '12 hours';
  for r in select * from public.service_bookings where status = 'broadcasted' and broadcast_at < now() - interval '24 hours' for update loop
    update public.service_bookings set status = 'no_technician' where id = r.id;
    insert into public.refunds (booking_id, amount_centavos, reason) values (r.id, r.price_centavos, 'no technician within 24 hours');
    insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
    values (r.id, r.status, 'no_technician', 'system', 'No technician accepted within 24 hours; full refund');
    n := n + 1;
  end loop;
  for r in select * from public.service_bookings where status = 'awaiting_approval' and awaiting_since < now() - interval '48 hours' for update loop
    update public.service_bookings set status = 'completed', completed_at = now() where id = r.id;
    insert into public.payouts (booking_id, technician_id, amount_centavos) values (r.id, r.technician_id, r.tech_centavos)
    on conflict (booking_id) do nothing;
    insert into public.booking_history (booking_id, from_status, to_status, actor_role, note)
    values (r.id, r.status, 'completed', 'system', 'Approved automatically after 48 hours');
    n := n + 1;
  end loop;
  update public.technicians set status = 'suspended', status_reason = 'licence expired'
  where status = 'approved' and licence_expiry < (now() at time zone 'Asia/Manila')::date;
  return n;
end $$;
revoke execute on function public.bookings_tick() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $s$select cron.schedule('bookings-tick', '*/5 * * * *', 'select public.bookings_tick()')$s$;
  end if;
end $$;

-- ---------------------------------------------------------------- files
-- service-files/bookings/<booking>/<file>: roof photo (customer), before/after photos (technician).
-- service-files/technicians/<profile or company>/<file>: ID and licence (the applicant; admins read).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('service-files', 'service-files', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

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
    select * into b from public.service_bookings where roof_photo_path = p_name limit 1;
    if b.id is null then return false; end if;
    if b.technician_id is not null and public.acts_for_technician(b.technician_id) then return true; end if;
    return b.status = 'broadcasted' and exists (select 1 from public.open_jobs() j where j.id = b.id);
  end if;
  if parts[1] = 'bookings' then
    select * into b from public.service_bookings where id::text = parts[2];
    if b.id is null then return false; end if;
    if b.customer_id = auth.uid() then return true; end if;
    if b.technician_id is not null and public.acts_for_technician(b.technician_id) then return true; end if;
    return false;
  end if;
  return false;
end $$;
revoke execute on function public.can_read_service_file(text) from public, anon;
grant execute on function public.can_read_service_file(text) to authenticated;

create policy service_files_read on storage.objects for select to authenticated
  using (bucket_id = 'service-files' and public.can_read_service_file(name));
-- Uploads: customers to uploads/<uid>/ before the booking exists (then referenced), technicians
-- to their booking's folder, applicants to their own technicians/ folder.
create policy service_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'service-files' and (
    (string_to_array(name, '/'))[1] = 'uploads' and (string_to_array(name, '/'))[2] = auth.uid()::text
    or ((string_to_array(name, '/'))[1] = 'technicians' and public.can_read_service_file(name))
    or ((string_to_array(name, '/'))[1] = 'bookings' and exists (
      select 1 from public.service_bookings b where b.id::text = (string_to_array(name, '/'))[2]
        and b.technician_id is not null and public.acts_for_technician(b.technician_id)))
  ));

-- ---------------------------------------------------------------- small read helpers
create or replace function public.tech_lat(t public.technicians) returns double precision
language sql stable set search_path = '' as $$ select extensions.st_y(t.base_location::extensions.geometry) $$;
create or replace function public.tech_lng(t public.technicians) returns double precision
language sql stable set search_path = '' as $$ select extensions.st_x(t.base_location::extensions.geometry) $$;
revoke execute on function public.tech_lat(public.technicians), public.tech_lng(public.technicians) from public, anon;
grant execute on function public.tech_lat(public.technicians), public.tech_lng(public.technicians) to authenticated;

-- The customer sees who is coming (name and phone) once a technician has accepted.
create or replace function public.booking_technician(p_booking uuid)
returns table (display_name text, phone_e164 text)
language sql stable security definer set search_path = '' as $$
  select t.display_name, t.phone_e164 from public.service_bookings b join public.technicians t on t.id = b.technician_id
  where b.id = p_booking and public.can_see_booking(b.id);
$$;
revoke execute on function public.booking_technician(uuid) from public, anon;
grant execute on function public.booking_technician(uuid) to authenticated;
