-- Prompt 07 part 3a: customer onboarding link (docs/sales-pipeline.md "Client onboarding").
-- A company sends a lead a link. The customer signs in, fills their own details, gives consent
-- and uploads bills. That creates their customer profile, shares it with the company
-- (profile_shares) and fills in the lead.

create table public.onboarding_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  token_hash text not null unique,
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  used_at timestamptz,
  used_by uuid references public.profiles (id) on delete set null,
  revoked_at timestamptz
);
create index onboarding_links_lead_idx on public.onboarding_links (lead_id);
alter table public.onboarding_links enable row level security;
-- Members see their company's links (never the token: only its hash is stored, and not granted).
create policy onboarding_links_select on public.onboarding_links for select to authenticated
  using (public.is_member(company_id));
revoke all on public.onboarding_links from anon, authenticated;
grant select (id, company_id, lead_id, created_by, created_at, expires_at, used_at, revoked_at)
  on public.onboarding_links to authenticated;

-- Creates a link for a lead and returns the one-time token. Earlier unused links stop working.
create or replace function public.create_onboarding_link(p_lead uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid;
  v_token text;
begin
  select company_id into v_company from public.leads where id = p_lead;
  if v_company is null or not public.is_member(v_company) then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;
  if not public.can_edit_leads(v_company) then
    raise exception 'only owner, admin or sales can send onboarding links' using errcode = '42501';
  end if;
  update public.onboarding_links set revoked_at = now()
  where lead_id = p_lead and used_at is null and revoked_at is null;
  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.onboarding_links (company_id, lead_id, token_hash)
  values (v_company, p_lead, public.hash_invite_token(v_token));
  insert into public.lead_events (company_id, lead_id, kind, body, actor_id)
  values (v_company, p_lead, 'onboarding', 'Onboarding link created', auth.uid());
  return v_token;
end $$;
revoke execute on function public.create_onboarding_link(uuid) from public, anon;
grant execute on function public.create_onboarding_link(uuid) to authenticated;

-- What the customer may see before signing in: the company's name and whether the link works.
create or replace function public.onboarding_link_info(p_token text)
returns table (company_name text, status text)
language sql stable security definer set search_path = '' as $$
  select coalesce(c.trade_name, c.legal_name),
    case
      when l.revoked_at is not null then 'revoked'
      when l.used_at is not null then 'used'
      when l.expires_at <= now() then 'expired'
      else 'open'
    end
  from public.onboarding_links l join public.companies c on c.id = l.company_id
  where l.token_hash = public.hash_invite_token(p_token);
$$;
revoke execute on function public.onboarding_link_info(text) from public;
grant execute on function public.onboarding_link_info(text) to anon, authenticated;

-- Saves the customer's answers. Runs as the signed-in customer; consent is required. Blank
-- answers keep what the company already had on the lead.
-- Returns {profile_id, link_id, company_id}; the last two name the folder for bills sent with it.
create or replace function public.complete_onboarding(p_token text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_link public.onboarding_links;
  v_lead public.leads;
  v_profile uuid;
  v_email text;
  v_kwh numeric := nullif(p ->> 'monthly_kwh', '')::numeric;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select * into v_link from public.onboarding_links
  where token_hash = public.hash_invite_token(p_token) for update;
  if not found or v_link.revoked_at is not null or v_link.used_at is not null or v_link.expires_at <= now() then
    raise exception 'link not valid' using errcode = 'P0002';
  end if;
  if coalesce((p ->> 'consent')::boolean, false) is not true then
    raise exception 'consent required' using errcode = '22023';
  end if;
  select * into v_lead from public.leads where id = v_link.lead_id;
  select email::text into v_email from auth.users where id = auth.uid();

  -- The customer's own profile: reuse the one already linked to this lead if it is theirs.
  select id into v_profile from public.customer_profiles
  where id = v_lead.customer_profile_id and owner_id = auth.uid();
  if v_profile is null then
    insert into public.customer_profiles (owner_id) values (auth.uid()) returning id into v_profile;
  end if;
  update public.customer_profiles set
    address = nullif(p ->> 'address', ''),
    barangay = nullif(p ->> 'barangay', ''),
    city = nullif(p ->> 'city', ''),
    province = nullif(p ->> 'province', ''),
    property_type = nullif(p ->> 'property_type', ''),
    roof_type = nullif(p ->> 'roof_type', ''),
    utility = nullif(p ->> 'utility', ''),
    monthly_kwh = case when v_kwh is null then null else array[v_kwh] end,
    daytime_share_pct = nullif(p ->> 'daytime_share_pct', '')::numeric,
    goals = jsonb_strip_nulls(jsonb_build_object(
      'goal', nullif(p ->> 'goal', ''),
      'occupancy', nullif(p ->> 'occupancy', ''),
      'timeline_months', nullif(p ->> 'timeline_months', '')::int,
      'appliances', nullif(p ->> 'appliances', ''),
      'planned_additions', nullif(p ->> 'planned_additions', ''))),
    budget_centavos = nullif(p ->> 'budget_centavos', '')::bigint,
    financing_interest = coalesce((p ->> 'financing_interest')::boolean, false)
  where id = v_profile;

  insert into public.profile_shares (customer_profile_id, company_id, scope)
  values (v_profile, v_link.company_id, 'full')
  on conflict (customer_profile_id, company_id)
  do update set revoked_at = null, expires_at = null, scope = 'full';

  update public.leads set
    customer_profile_id = v_profile,
    full_name = coalesce(nullif(p ->> 'full_name', ''), full_name),
    phone_e164 = coalesce(nullif(p ->> 'phone_e164', ''), phone_e164),
    email = coalesce(email, v_email),
    preferred_channel = coalesce(nullif(p ->> 'preferred_channel', ''), preferred_channel),
    address = coalesce(nullif(p ->> 'address', ''), address),
    barangay = coalesce(nullif(p ->> 'barangay', ''), barangay),
    city = coalesce(nullif(p ->> 'city', ''), city),
    province = coalesce(nullif(p ->> 'province', ''), province),
    property_type = coalesce(nullif(p ->> 'property_type', ''), property_type),
    occupancy = coalesce(nullif(p ->> 'occupancy', ''), occupancy),
    roof_type = coalesce(nullif(p ->> 'roof_type', ''), roof_type),
    roof_age_years = coalesce(nullif(p ->> 'roof_age_years', '')::smallint, roof_age_years),
    utility = coalesce(nullif(p ->> 'utility', ''), utility),
    monthly_bill_centavos = coalesce(nullif(p ->> 'monthly_bill_centavos', '')::bigint, monthly_bill_centavos),
    monthly_kwh = coalesce(v_kwh, monthly_kwh),
    daytime_share_pct = coalesce(nullif(p ->> 'daytime_share_pct', '')::numeric, daytime_share_pct),
    appliances = coalesce(nullif(p ->> 'appliances', ''), appliances),
    planned_additions = coalesce(nullif(p ->> 'planned_additions', ''), planned_additions),
    goal = coalesce(nullif(p ->> 'goal', ''), goal),
    budget_centavos = coalesce(nullif(p ->> 'budget_centavos', '')::bigint, budget_centavos),
    financing_interest = coalesce((p ->> 'financing_interest')::boolean, false),
    timeline_months = coalesce(nullif(p ->> 'timeline_months', '')::smallint, timeline_months),
    consent_at = now(),
    financing_share_consent = coalesce((p ->> 'financing_share_consent')::boolean, false),
    updated_at = now()
  where id = v_lead.id;

  update public.onboarding_links set used_at = now(), used_by = auth.uid() where id = v_link.id;
  insert into public.lead_events (company_id, lead_id, kind, body, actor_id)
  values (v_link.company_id, v_lead.id, 'onboarding', 'Customer filled in their details', auth.uid());
  return jsonb_build_object('profile_id', v_profile, 'link_id', v_link.id, 'company_id', v_link.company_id);
end $$;
revoke execute on function public.complete_onboarding(text, jsonb) from public, anon;
grant execute on function public.complete_onboarding(text, jsonb) to authenticated;

-- ---------------------------------------------------------------- bills sent with the form
-- The customer's own bills table stays private (see 01_tenancy). Bills the customer uploads in
-- the onboarding form are given to the company: they go into the company's lead files
-- (<company>/onboarding/<link id>/<file>), for one day after the form is sent, by that customer.
create or replace function public.onboarding_upload_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.onboarding_links l
    where (string_to_array(p_name, '/'))[2] = 'onboarding'
      and l.id::text = (string_to_array(p_name, '/'))[3]
      and l.company_id = public.company_from_path(p_name)
      and l.used_by = auth.uid()
      and l.used_at > now() - interval '1 day'
  );
$$;
revoke execute on function public.onboarding_upload_ok(text) from public, anon;
grant execute on function public.onboarding_upload_ok(text) to authenticated;

create policy company_files_onboarding_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'company-files' and public.onboarding_upload_ok(name));

-- Records an uploaded bill on the lead (kind 'bill'), so the team can read it like any other.
create or replace function public.add_onboarding_bill(p_path text, p_name text, p_mime text, p_size integer)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_link public.onboarding_links;
  v_id uuid;
begin
  if not public.onboarding_upload_ok(p_path) then
    raise exception 'upload not allowed' using errcode = '42501';
  end if;
  if p_mime not in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf') then
    raise exception 'unsupported file type' using errcode = '22023';
  end if;
  select * into v_link from public.onboarding_links where id::text = (string_to_array(p_path, '/'))[3];
  if (select count(*) from public.files where path like v_link.company_id || '/onboarding/' || v_link.id || '/%') >= 12 then
    raise exception 'too many files' using errcode = '54000';
  end if;
  insert into public.files (company_id, lead_id, kind, path, name, mime, size_bytes, uploaded_by)
  values (v_link.company_id, v_link.lead_id, 'bill', p_path, left(p_name, 120), p_mime, p_size, auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.add_onboarding_bill(text, text, text, integer) from public, anon;
grant execute on function public.add_onboarding_bill(text, text, text, integer) to authenticated;
