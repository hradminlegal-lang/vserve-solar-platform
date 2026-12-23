-- Prompt 06: roof check from address (Google Solar API, or the customer's own roof measurements).
-- Google Maps Platform Service Specific Terms, Solar API: solar data may be kept for up to 30 days,
-- then must be deleted. It may stay in a proposal request the customer made (proposal_requests.card).

insert into public.settings (key, value, description) values
  ('roof.daily_per_person', '5', 'Google roof lookups one person can make per day (Manila time).'),
  ('roof.daily_total', '300', 'Google roof lookups per day for the whole site. 300 a day stays inside the 10,000 free lookups a month.'),
  ('roof.losses_pct', '14', 'System losses taken off Google''s DC energy estimate, % (the PVWatts default).')
on conflict (key) do nothing;

alter table public.roof_checks
  add column owner_id uuid references public.profiles (id) on delete cascade,
  add column building_id text;
create index roof_checks_owner_idx on public.roof_checks (owner_id, fetched_at desc);
create policy roof_checks_own on public.roof_checks for select to authenticated using (owner_id = (select auth.uid()));

-- Building data for one pin (rounded to about a metre). Only the roof-check Edge Function (service role)
-- reads and writes it, so there are no policies for signed-in users. Emptied after 29 days.
create table public.roof_cache (
  key text primary key check (length(key) <= 60),
  building_id text,
  building jsonb not null check (octet_length(building::text) <= 200000),
  fetched_at timestamptz not null default now()
);
alter table public.roof_cache enable row level security;
revoke all on public.roof_cache from anon, authenticated;
grant all on public.roof_cache to service_role;

-- One row per Google lookup, for the daily limits. No location is kept here.
create table public.roof_lookups (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index roof_lookups_idx on public.roof_lookups (created_at, profile_id);
alter table public.roof_lookups enable row level security;
revoke all on public.roof_lookups from anon, authenticated;

-- Counts a lookup before it is made. Returns how many the person has left today.
create or replace function public.begin_roof_lookup() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila';
  v_max integer := (select (value #>> '{}')::integer from public.settings where key = 'roof.daily_per_person');
  v_total integer := (select (value #>> '{}')::integer from public.settings where key = 'roof.daily_total');
  v_mine integer;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('roof_lookups'));
  select count(*) into v_mine from public.roof_lookups where profile_id = auth.uid() and created_at >= v_day;
  if v_mine >= v_max then raise exception 'daily limit' using errcode = '54000'; end if;
  if (select count(*) from public.roof_lookups where created_at >= v_day) >= v_total then
    raise exception 'site limit' using errcode = '54000';
  end if;
  insert into public.roof_lookups (profile_id) values (auth.uid());
  return v_max - v_mine - 1;
end $$;

-- The customer's own measurements, worked out by the web server and labelled "manual" everywhere.
create or replace function public.save_manual_roof_check(p_lat double precision, p_lng double precision, p_segments jsonb,
  p_panels integer, p_kwp numeric, p_kwh numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if p_lat is null or p_lng is null or p_lat not between 4 and 22 or p_lng not between 116 and 127 then
    raise exception 'pin outside the Philippines' using errcode = '23514';
  end if;
  if p_panels is null or p_kwp is null or p_kwh is null or p_panels not between 1 and 5000 or p_kwp not between 0.1 and 5000
    or p_kwh not between 0 and p_kwp * 2500 or jsonb_typeof(p_segments) is distinct from 'array' or octet_length(p_segments::text) > 2000 then
    raise exception 'roof size out of range' using errcode = '23514';
  end if;
  if (select count(*) from public.roof_checks where owner_id = auth.uid() and source = 'manual' and fetched_at > now() - interval '1 day') >= 20 then
    raise exception 'daily limit' using errcode = '54000';
  end if;
  insert into public.roof_checks (owner_id, location, source, segments, max_panels, est_kwp, est_annual_kwh)
  values (auth.uid(), extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography, 'manual',
    p_segments, p_panels, p_kwp, p_kwh)
  returning id into v_id;
  return v_id;
end $$;

-- "Get proposals": puts the checked roof and its pin on the customer's solar profile.
create or replace function public.use_roof_check(p_check uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  rc public.roof_checks;
  v_profile uuid;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select * into rc from public.roof_checks where id = p_check and owner_id = auth.uid();
  if rc.id is null then raise exception 'roof check not found' using errcode = 'P0002'; end if;
  select id into v_profile from public.customer_profiles where owner_id = auth.uid() order by updated_at desc limit 1;
  if v_profile is null then
    insert into public.customer_profiles (owner_id, location) values (auth.uid(), rc.location) returning id into v_profile;
  else
    update public.customer_profiles set location = rc.location where id = v_profile;
  end if;
  update public.roof_checks set customer_profile_id = null where customer_profile_id = v_profile and id <> p_check;
  update public.roof_checks set customer_profile_id = v_profile where id = p_check;
  return v_profile;
end $$;

-- Deletes Google's data before day 30, and old lookup counts.
create or replace function public.roof_cleanup() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from public.roof_cache where fetched_at < now() - interval '29 days';
  delete from public.roof_lookups where created_at < now() - interval '2 days';
  delete from public.roof_checks where source = 'solar_api' and fetched_at < now() - interval '29 days';
  get diagnostics n = row_count;
  return n;
end $$;

-- A roof check only counts for the roof the pin is on: moving the pin to another house needs a new one.
create or replace function public.profile_missing(p_profile uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when p.address is null or length(trim(p.address)) < 5 or p.city is null then 'address' end,
    case when p.location is null then 'map pin' end,
    case when p.roof_type is null then 'roof type' end,
    case when p.monthly_kwh is null or (select coalesce(avg(x), 0) from unnest(p.monthly_kwh) x) <= 0 then 'monthly kWh' end,
    case when p.goals ->> 'goal' is null then 'goal' end,
    case when p.budget_centavos is null then 'budget' end,
    case when not exists (select 1 from public.roof_checks rc where rc.customer_profile_id = p.id
      and (p.location is null or extensions.st_dwithin(rc.location, p.location, 100))) then 'roof check' end,
    case when pr.full_name is null or pr.phone_e164 is null then 'name and mobile number' end
  ], null)
  from public.customer_profiles p join public.profiles pr on pr.id = p.owner_id
  where p.id = p_profile;
$$;

do $$
declare f text;
begin
  foreach f in array array['begin_roof_lookup()', 'save_manual_roof_check(double precision, double precision, jsonb, integer, numeric, numeric)', 'use_roof_check(uuid)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  revoke execute on function public.roof_cleanup() from public, anon, authenticated;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $s$select cron.schedule('roof-cleanup', '40 17 * * *', 'select public.roof_cleanup()')$s$;
  end if;
end $$;
