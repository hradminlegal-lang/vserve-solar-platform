-- One private link that opens the three sample accounts with a tap: no code, no password (owner, 2026-12-25).
-- More people can now be inside a sample account, so the last gaps to real people are closed here too.

-- Only a fingerprint of the link is kept, and it ends by itself after 31 days at most.
create table public.sample_links (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (expires_at <= created_at + interval '31 days')
);
alter table public.sample_links enable row level security;
-- No policy on purpose: only the two functions below read it.
revoke all on public.sample_links from anon, authenticated;

-- Does this link still work? The link is 32 random bytes, so it cannot be guessed.
create or replace function public.sample_link_open(p_token text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sample_links where token_hash = public.hash_invite_token(p_token) and expires_at > now()) $$;
revoke execute on function public.sample_link_open(text) from public;
grant execute on function public.sample_link_open(text) to anon, authenticated, service_role;

-- The address to sign in with, for the sample-sign-in Edge Function only. Never anyone but the three sample
-- people, and never VServe staff.
create or replace function public.sample_sign_in_email(p_token text, p_person text) returns text
language sql stable security definer set search_path = '' as $$
  select u.email::text from auth.users u join public.profiles p on p.id = u.id
  where public.sample_link_open(p_token) and not p.is_admin
    and u.id = case p_person when 'customer' then 'de000000-0000-4000-8000-000000000001'::uuid
      when 'technician' then 'de000000-0000-4000-8000-000000000002'::uuid when 'company' then 'de000000-0000-4000-8000-000000000005'::uuid end $$;
revoke execute on function public.sample_sign_in_email(text, text) from public, anon, authenticated;
grant execute on function public.sample_sign_in_email(text, text) to service_role;

-- ---------------------------------------------------------------- sample technicians never meet a real customer
create or replace function public.is_sample_technician(t public.technicians) returns boolean
language sql stable security definer set search_path = '' as $$ select public.is_sample_person(t.profile_id) or public.is_sample_company(t.company_id) $$;
create or replace function public.is_sample_booking(b public.service_bookings) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when b.company_id is null then public.is_sample_person(b.customer_id) else public.is_sample_company(b.company_id) end $$;
revoke execute on function public.is_sample_technician(public.technicians), public.is_sample_booking(public.service_bookings) from public, anon, authenticated;

-- Every way to a job (picked, hired, taken from the open jobs) sets one of these two columns. VServe staff may
-- book a sample technician to try things out.
create or replace function public.check_booking_sample() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.technicians t where t.id in (new.technician_id, new.requested_technician_id)
      and public.is_sample_technician(t) <> public.is_sample_booking(new))
    and not exists (select 1 from public.profiles where id = new.customer_id and is_admin) then
    raise exception 'this is a sample' using errcode = '55000';
  end if;
  return new;
end $$;
revoke execute on function public.check_booking_sample() from public, anon, authenticated;
create trigger service_bookings_sample before insert or update of technician_id, requested_technician_id on public.service_bookings
  for each row execute function public.check_booking_sample();

-- As before, without the other side's jobs.
create or replace function public.open_jobs()
returns table (id uuid, service text, barangay text, city text, declared_kwp numeric, visit_date date,
  visit_window text, roof_photo_path text, payout_centavos bigint, distance_km numeric)
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.technicians := public.my_technician();
  v_sample boolean;
begin
  if t.id is null or t.status <> 'approved' then return; end if;
  v_sample := public.is_sample_technician(t);
  return query
    select b.id, b.service, b.barangay, b.city, b.declared_kwp, b.visit_date, b.visit_window, b.roof_photo_path,
      b.tech_centavos, round((extensions.st_distance(b.location, t.base_location) / 1000)::numeric, 1)
    from public.service_bookings b
    where b.status = 'broadcasted' and b.customer_id <> auth.uid()
      and extensions.st_dwithin(b.location, t.base_location, b.radius_km * 1000)
      and public.is_sample_booking(b) = v_sample
    order by b.visit_date, b.broadcast_at;
end $$;

-- ---------------------------------------------------------------- a sample company never collects real people
create or replace function public.block_sample_publishing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(to_jsonb(new) ->> 'published', to_jsonb(new) ->> 'enabled')::boolean and public.is_sample_company(new.company_id) then
    raise exception 'this is a sample' using errcode = '55000';
  end if;
  return new;
end $$;
revoke execute on function public.block_sample_publishing() from public, anon, authenticated;
create trigger landing_pages_sample before insert or update on public.landing_pages for each row execute function public.block_sample_publishing();
create trigger widget_settings_sample before insert or update on public.widget_settings for each row execute function public.block_sample_publishing();
