-- Prompt 08 part 4: lead capture from Meta Lead Ads and Google Ads lead forms.
-- Webhooks arrive at Edge Functions (meta-leads, google-leads), which check signatures or keys
-- and then call ingest_ad_lead with the service role. Each provider lead is saved once.

create table public.ad_connections (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  provider text not null check (provider in ('meta', 'google')),
  enabled boolean not null default true,
  -- Meta: the Facebook Page whose lead forms belong to this company.
  meta_page_id text check (meta_page_id is null or meta_page_id ~ '^[0-9]{5,30}$'),
  -- Google: sha-256 of the webhook key the company pastes into Google Ads (the key is shown once).
  google_key_hash text check (google_key_hash is null or google_key_hash ~ '^[0-9a-f]{64}$'),
  -- {"provider field name": "full_name" | "phone" | "email" | "city" | "monthly_bill" | "note"}
  field_map jsonb not null default '{}' check (jsonb_typeof(field_map) = 'object'),
  last_lead_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, provider),
  constraint ad_connections_shape check (
    (provider = 'meta' and google_key_hash is null) or (provider = 'google' and meta_page_id is null)
  )
);
create unique index ad_connections_meta_page_idx on public.ad_connections (meta_page_id) where meta_page_id is not null;
create trigger ad_connections_touch before update on public.ad_connections for each row execute function public.touch_updated_at();
alter table public.ad_connections enable row level security;
create policy ad_connections_select on public.ad_connections for select to authenticated using (public.is_member(company_id));
create policy ad_connections_write on public.ad_connections for all to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_role(company_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.ad_connections from anon, authenticated;
grant select (id, company_id, provider, enabled, meta_page_id, field_map, last_lead_at, created_at, updated_at)
  on public.ad_connections to authenticated;
grant insert (company_id, provider, enabled, meta_page_id, field_map), update (enabled, meta_page_id, field_map)
  on public.ad_connections to authenticated;

-- Meta Page access tokens: written by owners/admins through set_meta_page_token, read only by
-- the service role (Edge Function). Nobody else can read them.
create table public.ad_connection_secrets (
  connection_id uuid primary key references public.ad_connections (id) on delete cascade,
  meta_page_token text not null,
  updated_at timestamptz not null default now()
);
alter table public.ad_connection_secrets enable row level security;
revoke all on public.ad_connection_secrets from anon, authenticated;

create or replace function public.set_meta_page_token(p_company uuid, p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_conn uuid;
begin
  if not public.has_role(p_company, array['owner', 'admin']::public.member_role[]) then
    raise exception 'only the owner or an admin can connect ads' using errcode = '42501';
  end if;
  if length(p_token) < 20 or length(p_token) > 1000 or p_token ~ '[[:space:]]' then
    raise exception 'invalid token' using errcode = '22023';
  end if;
  select id into v_conn from public.ad_connections where company_id = p_company and provider = 'meta';
  if v_conn is null then
    raise exception 'connect a page first' using errcode = 'P0002';
  end if;
  insert into public.ad_connection_secrets (connection_id, meta_page_token) values (v_conn, p_token)
  on conflict (connection_id) do update set meta_page_token = excluded.meta_page_token, updated_at = now();
end $$;
revoke execute on function public.set_meta_page_token(uuid, text) from public, anon;
grant execute on function public.set_meta_page_token(uuid, text) to authenticated;

-- Makes a new Google webhook key for the company and returns it once.
create or replace function public.create_google_key(p_company uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if not public.has_role(p_company, array['owner', 'admin']::public.member_role[]) then
    raise exception 'only the owner or an admin can connect ads' using errcode = '42501';
  end if;
  insert into public.ad_connections (company_id, provider, google_key_hash)
  values (p_company, 'google', encode(extensions.digest(v_key, 'sha256'), 'hex'))
  on conflict (company_id, provider) do update set google_key_hash = excluded.google_key_hash, enabled = true;
  return v_key;
end $$;
revoke execute on function public.create_google_key(uuid) from public, anon;
grant execute on function public.create_google_key(uuid) to authenticated;

-- One row per provider lead: the guard against duplicate deliveries.
create table public.ad_lead_receipts (
  provider text not null check (provider in ('meta', 'google')),
  external_id text not null check (length(external_id) between 1 and 200),
  company_id uuid not null references public.companies (id) on delete cascade,
  lead_id uuid references public.leads (id) on delete set null,
  received_at timestamptz not null default now(),
  primary key (provider, external_id)
);
alter table public.ad_lead_receipts enable row level security;
create policy ad_receipts_select on public.ad_lead_receipts for select to authenticated using (public.is_member(company_id));
revoke all on public.ad_lead_receipts from anon, authenticated;
grant select on public.ad_lead_receipts to authenticated;

-- Called by the Edge Functions (service role) after checking the webhook. p_lead holds mapped
-- fields: full_name, phone_e164, email, city, monthly_bill_centavos, note, ad_ref, is_test.
-- Returns 'created' or 'duplicate'.
create or replace function public.ingest_ad_lead(p_connection uuid, p_external_id text, p_lead jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_conn public.ad_connections;
  v_lead uuid;
  v_name text := left(coalesce(nullif(trim(p_lead ->> 'full_name'), ''), 'Ad lead'), 120);
begin
  select * into v_conn from public.ad_connections where id = p_connection and enabled;
  if not found then
    raise exception 'connection not found' using errcode = 'P0002';
  end if;
  insert into public.ad_lead_receipts (provider, external_id, company_id)
  values (v_conn.provider, p_external_id, v_conn.company_id)
  on conflict do nothing;
  if not found then
    return 'duplicate';
  end if;
  if length(v_name) < 2 then v_name := 'Ad lead'; end if;
  if coalesce((p_lead ->> 'is_test')::boolean, false) then v_name := left('Test: ' || v_name, 120); end if;

  insert into public.leads (company_id, full_name, phone_e164, email, city, monthly_bill_centavos, source, utm, ad_ref, consent_at, stage)
  values (
    v_conn.company_id,
    v_name,
    case when p_lead ->> 'phone_e164' ~ '^\+[1-9][0-9]{7,14}$' then p_lead ->> 'phone_e164' end,
    case when p_lead ->> 'email' ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then lower(p_lead ->> 'email') end,
    left(nullif(p_lead ->> 'city', ''), 80),
    case when (p_lead ->> 'monthly_bill_centavos') ~ '^[0-9]{1,12}$' then (p_lead ->> 'monthly_bill_centavos')::bigint end,
    case v_conn.provider when 'meta' then 'meta_ads'::public.lead_source else 'google_ads'::public.lead_source end,
    jsonb_build_object('utm_source', case v_conn.provider when 'meta' then 'facebook' else 'google' end, 'utm_medium', 'lead_form'),
    left(nullif(p_lead ->> 'ad_ref', ''), 120),
    now(),
    'new'
  )
  returning id into v_lead;
  update public.ad_lead_receipts set lead_id = v_lead where provider = v_conn.provider and external_id = p_external_id;
  update public.ad_connections set last_lead_at = now() where id = v_conn.id;
  if nullif(p_lead ->> 'note', '') is not null then
    insert into public.lead_events (company_id, lead_id, kind, body)
    values (v_conn.company_id, v_lead, 'note', left(p_lead ->> 'note', 2000));
  end if;
  return 'created';
end $$;
revoke execute on function public.ingest_ad_lead(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_ad_lead(uuid, text, jsonb) to service_role;

-- For the Edge Functions: find the connection for a webhook.
create or replace function public.ad_connection_for(p_provider text, p_key text) returns table (id uuid, field_map jsonb, page_token text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.field_map, s.meta_page_token
  from public.ad_connections c left join public.ad_connection_secrets s on s.connection_id = c.id
  where c.enabled and c.provider = p_provider
    and case p_provider
      when 'meta' then c.meta_page_id = p_key
      else c.google_key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex')
    end;
$$;
revoke execute on function public.ad_connection_for(text, text) from public, anon, authenticated;
grant execute on function public.ad_connection_for(text, text) to service_role;

-- For the settings screen: when the Meta Page token was last saved (never the token).
create or replace function public.meta_token_saved_at(p_company uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select s.updated_at from public.ad_connection_secrets s
  join public.ad_connections c on c.id = s.connection_id
  where c.company_id = p_company and c.provider = 'meta' and public.is_member(p_company);
$$;
revoke execute on function public.meta_token_saved_at(uuid) from public, anon;
grant execute on function public.meta_token_saved_at(uuid) to authenticated;
