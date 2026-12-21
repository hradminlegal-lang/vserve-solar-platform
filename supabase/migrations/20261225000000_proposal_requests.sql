-- Prompt 15: customer proposal requests, matching, lead credits, comparison and reviews.
-- Specs: docs/marketplace.md (Proposal requests), docs/trust.md (Reviews, Ranking).
-- Owner's decisions (2026-12-21):
--   - companies at Basic level and up can receive requests (Verified and Pro rank higher);
--   - ranking is a fixed order: level, Bayesian rating (prior 4.0, weight 5), median response time, distance;
--   - a complete profile needs the satellite roof check (prompt 06), address and pin, roof type, usage, goal, budget;
--   - a job is completed when the company moves the lead to Commissioned (or later);
--   - lead credits are given by VServe by hand; 5 free credits when a company first reaches Basic.

insert into public.settings (key, value, description) values
  ('marketplace.starter_credits', '5', 'Free lead credits a company gets once, when it first reaches Basic level.'),
  ('marketplace.invite_hours', '24', 'Hours a company has to accept or decline a request before it is offered to another company.')
on conflict (key) do nothing;

-- ================================================================ helpers
create or replace function public.notify_profile(p_profile uuid, p_kind text, p_subject text, p_body text, p_link text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
begin
  select email into v_email from public.profiles where id = p_profile;
  if v_email is null then return 0; end if;
  insert into public.notifications (profile_id, channel, to_address, kind, subject, body, link)
  values (p_profile, 'email', v_email, p_kind, left(p_subject, 200), left(p_body, 4000), p_link);
  return 1;
end $$;
revoke execute on function public.notify_profile(uuid, text, text, text, text) from public, anon, authenticated;

create or replace function public.level_rank(l public.verification_level) returns integer
language sql immutable set search_path = '' as $$
  select case l when 'pro' then 3 when 'verified' then 2 when 'basic' then 1 else 0 end;
$$;

-- ================================================================ lead credits
create table public.company_marketplace (
  company_id uuid primary key references public.companies (id) on delete cascade,
  accepting boolean not null default true,
  monthly_capacity integer check (monthly_capacity between 1 and 1000),
  updated_at timestamptz not null default now()
);
create trigger company_marketplace_touch before update on public.company_marketplace for each row execute function public.touch_updated_at();
alter table public.company_marketplace enable row level security;
create policy company_marketplace_select on public.company_marketplace for select to authenticated using (public.is_member(company_id));
create policy company_marketplace_write on public.company_marketplace for all to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_role(company_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.company_marketplace from anon, authenticated;
grant select, insert, update on public.company_marketplace to authenticated;

create table public.lead_credit_balances (
  company_id uuid primary key references public.companies (id) on delete cascade,
  -- Credits can never go below zero.
  balance integer not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);
create table public.lead_credits (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  delta integer not null check (delta <> 0),
  reason text not null check (reason in ('starter', 'grant', 'adjust', 'accept')),
  invite_id uuid,
  note text check (length(note) <= 300),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index lead_credits_starter_idx on public.lead_credits (company_id) where reason = 'starter';
create unique index lead_credits_accept_idx on public.lead_credits (invite_id) where reason = 'accept';
create index lead_credits_company_idx on public.lead_credits (company_id, created_at desc);
alter table public.lead_credit_balances enable row level security;
alter table public.lead_credits enable row level security;
create policy lead_credit_balances_select on public.lead_credit_balances for select to authenticated
  using (public.is_member(company_id) or public.is_admin());
create policy lead_credits_select on public.lead_credits for select to authenticated
  using (public.is_member(company_id) or public.is_admin());
revoke all on public.lead_credit_balances, public.lead_credits from anon, authenticated;
grant select on public.lead_credit_balances, public.lead_credits to authenticated;

-- The one place credits change: ledger row and balance together.
create or replace function public.change_credits(p_company uuid, p_delta integer, p_reason text, p_invite uuid, p_note text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v integer;
begin
  insert into public.lead_credit_balances (company_id, balance) values (p_company, 0) on conflict (company_id) do nothing;
  select balance into v from public.lead_credit_balances where company_id = p_company for update;
  if v + p_delta < 0 then raise exception 'no lead credits left' using errcode = '23514'; end if;
  update public.lead_credit_balances set balance = v + p_delta, updated_at = now() where company_id = p_company;
  insert into public.lead_credits (company_id, delta, reason, invite_id, note) values (p_company, p_delta, p_reason, p_invite, p_note);
  return v + p_delta;
end $$;
revoke execute on function public.change_credits(uuid, integer, text, uuid, text) from public, anon, authenticated;

-- VServe staff top up or correct a company's credits (no payment for now).
create or replace function public.grant_lead_credits(p_company uuid, p_delta integer, p_note text) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 1000 then raise exception 'credits must be between -1000 and 1000' using errcode = '23514'; end if;
  if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'write a note' using errcode = '23514'; end if;
  if not exists (select 1 from public.companies where id = p_company) then raise exception 'company not found' using errcode = 'P0002'; end if;
  return public.change_credits(p_company, p_delta, case when p_delta > 0 then 'grant' else 'adjust' end, null, trim(p_note));
end $$;
revoke execute on function public.grant_lead_credits(uuid, integer, text) from public, anon;
grant execute on function public.grant_lead_credits(uuid, integer, text) to authenticated;

-- Starter credits, once, when a company first reaches Basic.
create or replace function public.starter_credits() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v integer := coalesce((select (value #>> '{}')::integer from public.settings where key = 'marketplace.starter_credits'), 0);
begin
  if new.verification_level <> 'unverified' and old.verification_level = 'unverified' and v > 0
     and not exists (select 1 from public.lead_credits where company_id = new.id and reason = 'starter') then
    perform public.change_credits(new.id, v, 'starter', null, 'Welcome credits');
  end if;
  return new;
end $$;
revoke execute on function public.starter_credits() from public, anon, authenticated;
create trigger companies_starter_credits after update of verification_level on public.companies
  for each row execute function public.starter_credits();
-- Companies already at Basic or above get theirs now.
do $$
declare c record;
begin
  for c in select id from public.companies where verification_level <> 'unverified' loop
    perform public.change_credits(c.id, coalesce((select (value #>> '{}')::integer from public.settings where key = 'marketplace.starter_credits'), 5),
      'starter', null, 'Welcome credits');
  end loop;
end $$;

-- ================================================================ requests and invites
create table public.proposal_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  customer_profile_id uuid not null references public.customer_profiles (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'accepted', 'cancelled')),
  location extensions.geography(Point, 4326) not null,
  city text not null,
  -- What companies see before accepting: no name, phone, email or street address.
  card jsonb not null check (jsonb_typeof(card) = 'object'),
  notes text check (length(notes) <= 1000),
  accepted_proposal_id uuid references public.proposals (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index proposal_requests_open_idx on public.proposal_requests (customer_profile_id) where status = 'open';
create index proposal_requests_owner_idx on public.proposal_requests (owner_id, created_at desc);
create trigger proposal_requests_touch before update on public.proposal_requests for each row execute function public.touch_updated_at();

create table public.request_invites (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.proposal_requests (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  slot integer not null check (slot between 1 and 3),
  -- Set on a replacement: the invite it replaces (each slot is replaced once).
  replaces uuid references public.request_invites (id) on delete set null,
  status text not null default 'offered' check (status in ('offered', 'accepted', 'declined', 'expired', 'withdrawn')),
  rank integer not null,
  reasons jsonb not null default '{}',
  offered_at timestamptz not null default now(),
  expires_at timestamptz not null,
  responded_at timestamptz,
  decline_reason text check (length(decline_reason) <= 300),
  lead_id uuid references public.leads (id) on delete set null,
  completed_at timestamptz,
  unique (request_id, company_id)
);
create index request_invites_company_idx on public.request_invites (company_id, offered_at desc);
create index request_invites_lead_idx on public.request_invites (lead_id);

alter table public.proposal_requests enable row level security;
alter table public.request_invites enable row level security;
create policy proposal_requests_select on public.proposal_requests for select to authenticated
  using (owner_id = auth.uid() or public.is_admin());
-- Companies read their invites (status, timing, why they were chosen) but never the request row;
-- the card comes from my_request_invites().
create policy request_invites_select on public.request_invites for select to authenticated
  using (public.is_member(company_id) or public.is_admin()
    or exists (select 1 from public.proposal_requests r where r.id = request_id and r.owner_id = auth.uid()));
revoke all on public.proposal_requests, public.request_invites from anon, authenticated;
grant select on public.proposal_requests, public.request_invites to authenticated;

-- Companies that may get this request, best first, with the published reasons.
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
      and ((c.service_area is not null and extensions.st_covers(c.service_area, r.location))
        or lower(trim(r.city)) = any (select lower(trim(x)) from unnest(c.cities) x))
      and not exists (select 1 from public.request_invites i where i.request_id = r.id and i.company_id = c.id)
      and not exists (select 1 from public.company_members cm where cm.company_id = c.id and cm.profile_id = r.owner_id)
  )
  select id, jsonb_build_object('level', verification_level, 'rating', round(bayes::numeric, 2), 'reviews', rating_count,
      'response_hours', round(hours::numeric, 1), 'distance_km', km, 'area', area, 'capacity_left', capacity_left)
  from cand
  order by public.level_rank(verification_level) desc, bayes desc, hours asc nulls last, km asc nulls last, created_at asc;
$$;
revoke execute on function public.rank_companies(uuid) from public, anon, authenticated;

-- Offers the next-best company a slot. Returns the invite, or null when no company is left.
create or replace function public.offer_request(p_request uuid, p_slot integer, p_replaces uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  c record;
  v_id uuid;
  v_rank integer := coalesce((select max(rank) from public.request_invites where request_id = p_request), 0) + 1;
  v_hours integer := coalesce((select (value #>> '{}')::integer from public.settings where key = 'marketplace.invite_hours'), 24);
begin
  select * into c from public.rank_companies(p_request) limit 1;
  if c.company_id is null then return null; end if;
  insert into public.request_invites (request_id, company_id, slot, replaces, rank, reasons, expires_at)
  values (p_request, c.company_id, p_slot, p_replaces, v_rank, c.reasons, now() + make_interval(hours => v_hours))
  returning id into v_id;
  perform public.notify_company(c.company_id, array['owner', 'admin', 'sales']::public.member_role[], 'request_new',
    'New customer request in ' || (select city from public.proposal_requests where id = p_request),
    'A customer asks for a solar proposal. Accept within ' || v_hours || ' hours to see their details (costs 1 lead credit), or decline.',
    '/w/' || (select slug from public.companies where id = c.company_id) || '/requests');
  return v_id;
end $$;
revoke execute on function public.offer_request(uuid, integer, uuid) from public, anon, authenticated;

-- A profile is complete when it has everything companies need to quote (owner's decision).
create or replace function public.profile_missing(p_profile uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when p.address is null or length(trim(p.address)) < 5 or p.city is null then 'address' end,
    case when p.location is null then 'map pin' end,
    case when p.roof_type is null then 'roof type' end,
    case when p.monthly_kwh is null or (select coalesce(avg(x), 0) from unnest(p.monthly_kwh) x) <= 0 then 'monthly kWh' end,
    case when p.goals ->> 'goal' is null then 'goal' end,
    case when p.budget_centavos is null then 'budget' end,
    case when not exists (select 1 from public.roof_checks rc where rc.customer_profile_id = p.id) then 'roof check' end,
    case when pr.full_name is null or pr.phone_e164 is null then 'name and mobile number' end
  ], null)
  from public.customer_profiles p join public.profiles pr on pr.id = p.owner_id
  where p.id = p_profile;
$$;
revoke execute on function public.profile_missing(uuid) from public, anon;
grant execute on function public.profile_missing(uuid) to authenticated;

create or replace function public.create_proposal_request(p_notes text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  p public.customer_profiles;
  rc public.roof_checks;
  v_missing text[];
  v_id uuid;
  v_avg numeric;
  s integer;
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
  insert into public.proposal_requests (customer_profile_id, location, city, card, notes)
  values (p.id, p.location, trim(p.city), jsonb_build_object(
      'city', trim(p.city), 'barangay', p.barangay, 'province', p.province,
      'property_type', p.property_type, 'roof_type', p.roof_type, 'utility', p.utility,
      'avg_monthly_kwh', round(v_avg, 0), 'daytime_share_pct', p.daytime_share_pct,
      'goal', p.goals ->> 'goal', 'timeline_months', (p.goals ->> 'timeline_months')::integer,
      'budget_centavos', p.budget_centavos, 'financing_interest', p.financing_interest,
      'roof', jsonb_build_object('source', rc.source, 'est_kwp', rc.est_kwp, 'max_panels', rc.max_panels,
        'est_annual_kwh', rc.est_annual_kwh, 'imagery_quality', rc.imagery_quality)),
    nullif(left(trim(coalesce(p_notes, '')), 1000), ''))
  returning id into v_id;
  for s in 1..3 loop
    exit when public.offer_request(v_id, s, null) is null;
  end loop;
  return v_id;
end $$;
revoke execute on function public.create_proposal_request(text) from public, anon;
grant execute on function public.create_proposal_request(text) to authenticated;

create or replace function public.cancel_proposal_request(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.proposal_requests;
  i record;
begin
  select * into r from public.proposal_requests where id = p_request for update;
  if r.id is null or r.owner_id <> auth.uid() then raise exception 'request not found' using errcode = 'P0002'; end if;
  if r.status <> 'open' then raise exception 'this request is closed' using errcode = '55000'; end if;
  update public.proposal_requests set status = 'cancelled' where id = r.id;
  for i in select * from public.request_invites where request_id = r.id and status in ('offered', 'accepted') loop
    if i.status = 'offered' then
      update public.request_invites set status = 'withdrawn' where id = i.id;
    end if;
    perform public.notify_company(i.company_id, array['owner', 'admin', 'sales']::public.member_role[], 'request_cancelled',
      'A customer in ' || r.city || ' closed their request', 'The customer no longer needs proposals from this request.', null);
  end loop;
end $$;
revoke execute on function public.cancel_proposal_request(uuid) from public, anon;
grant execute on function public.cancel_proposal_request(uuid) to authenticated;

-- Lead cards for a company: masked until accepted, then the lead.
create or replace function public.my_request_invites(p_company uuid)
returns table (invite_id uuid, status text, offered_at timestamptz, expires_at timestamptz, card jsonb, reasons jsonb,
  lead_id uuid, request_status text)
language sql stable security definer set search_path = '' as $$
  select i.id, case when i.status = 'offered' and i.expires_at < now() then 'expired' else i.status end,
    i.offered_at, i.expires_at, r.card || jsonb_build_object('notes', r.notes), i.reasons, i.lead_id, r.status
  from public.request_invites i join public.proposal_requests r on r.id = i.request_id
  where i.company_id = p_company and public.is_member(p_company)
  order by i.offered_at desc;
$$;
revoke execute on function public.my_request_invites(uuid) from public, anon;
grant execute on function public.my_request_invites(uuid) to authenticated;

-- Accept (1 credit; contact details unlock as a CRM lead) or decline (the slot goes to the next company once).
create or replace function public.respond_request_invite(p_invite uuid, p_accept boolean, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  i public.request_invites;
  r public.proposal_requests;
  p public.customer_profiles;
  who public.profiles;
  v_lead uuid;
  v_avg numeric;
begin
  select * into i from public.request_invites where id = p_invite for update;
  if i.id is null or not public.is_member(i.company_id) then raise exception 'request not found' using errcode = 'P0002'; end if;
  if not public.can_edit_leads(i.company_id) then
    raise exception 'only the owner, an admin or sales can answer requests' using errcode = '42501';
  end if;
  select * into r from public.proposal_requests where id = i.request_id;
  if i.status <> 'offered' or i.expires_at < now() or r.status <> 'open' then
    raise exception 'this request is no longer open' using errcode = '55000';
  end if;
  if not p_accept then
    update public.request_invites set status = 'declined', responded_at = now(), decline_reason = nullif(left(trim(coalesce(p_reason, '')), 300), '')
    where id = i.id;
    if i.replaces is null then perform public.offer_request(r.id, i.slot, i.id); end if;
    return null;
  end if;
  perform public.change_credits(i.company_id, -1, 'accept', i.id, null);
  select * into p from public.customer_profiles where id = r.customer_profile_id;
  select * into who from public.profiles where id = r.owner_id;
  select avg(x) into v_avg from unnest(p.monthly_kwh) x;
  insert into public.leads (company_id, customer_profile_id, full_name, phone_e164, email, address, location, barangay, city,
    province, property_type, roof_type, utility, monthly_kwh, daytime_share_pct, goal, budget_centavos, financing_interest,
    timeline_months, consent_at, source)
  values (i.company_id, p.id, coalesce(who.full_name, 'Customer'), who.phone_e164, who.email, p.address, p.location, p.barangay,
    p.city, p.province, p.property_type, p.roof_type, p.utility, round(v_avg, 2), p.daytime_share_pct,
    case when p.goals ->> 'goal' in ('save', 'backup', 'both') then p.goals ->> 'goal' end, p.budget_centavos,
    p.financing_interest, (p.goals ->> 'timeline_months')::smallint, now(), 'marketplace')
  returning id into v_lead;
  insert into public.lead_events (company_id, lead_id, kind, body, data)
  values (i.company_id, v_lead, 'note', 'From a VServe Solar proposal request. The customer compares up to 3 proposals.',
    jsonb_build_object('request_id', r.id, 'invite_id', i.id));
  insert into public.profile_shares (customer_profile_id, company_id, scope)
  values (p.id, i.company_id, 'full')
  on conflict (customer_profile_id, company_id) do update set scope = 'full', revoked_at = null, expires_at = null;
  update public.request_invites set status = 'accepted', responded_at = now(), lead_id = v_lead where id = i.id;
  perform public.notify_profile(r.owner_id, 'request_accepted',
    public.company_display_name(i.company_id) || ' will send you a solar proposal',
    public.company_display_name(i.company_id) || ' accepted your request and may call you to check details. Proposals appear on your request page.',
    '/me/requests/' || r.id);
  return v_lead;
end $$;
revoke execute on function public.respond_request_invite(uuid, boolean, text) from public, anon;
grant execute on function public.respond_request_invite(uuid, boolean, text) to authenticated;

-- ================================================================ proposals to the customer
-- The latest sent or accepted proposal of each company that accepted the request.
create or replace function public.request_proposals(p_request uuid)
returns table (invite_id uuid, invite_status text, company_id uuid, company_name text, company_slug text, level text,
  rating_avg numeric, rating_count integer, proposal_id uuid, proposal_status text, expires_at timestamptz, snapshot jsonb,
  completed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.id, case when i.status = 'offered' and i.expires_at < now() then 'expired' else i.status end,
    c.id, public.company_display_name(c.id), c.slug, c.verification_level::text, c.rating_avg, c.rating_count,
    pp.id, case when pp.status = 'sent' and pp.expires_at < now() then 'expired' else pp.status end, pp.expires_at, pp.snapshot,
    i.completed_at
  from public.request_invites i
  join public.proposal_requests r on r.id = i.request_id
  join public.companies c on c.id = i.company_id
  left join lateral (
    select * from public.proposals x where x.lead_id = i.lead_id and x.status in ('sent', 'accepted')
    order by x.created_at desc limit 1
  ) pp on true
  where i.request_id = p_request and r.owner_id = auth.uid()
  order by i.slot, i.offered_at;
$$;
revoke execute on function public.request_proposals(uuid) from public, anon;
grant execute on function public.request_proposals(uuid) to authenticated;

-- Shared by the link (token + PIN) and the signed-in customer: records the acceptance, moves the
-- lead to Won and makes the contract and task (as prompt 13).
create or replace function public.accept_proposal_core(p_id uuid, p_option integer, p_name text, p_terms boolean,
  p_ip text, p_user_agent text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  v_opt jsonb;
  v_acc uuid;
  v_lead public.leads;
  v_terms text;
begin
  select * into p from public.proposals where id = p_id for update;
  if p.id is null then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  if p.status = 'accepted' then raise exception 'already accepted' using errcode = '55000'; end if;
  if p.status <> 'sent' then raise exception 'this proposal was replaced' using errcode = '55000'; end if;
  if p.expires_at < now() then raise exception 'proposal expired' using errcode = '55000'; end if;
  if p_terms is not true then raise exception 'accept the terms' using errcode = '23514'; end if;
  if length(trim(coalesce(p_name, ''))) < 3 then raise exception 'type your full name' using errcode = '23514'; end if;
  select o into v_opt from jsonb_array_elements(p.snapshot -> 'options') o where (o ->> 'position')::int = p_option;
  if v_opt is null then raise exception 'choose a package' using errcode = '23514'; end if;
  insert into public.acceptances (company_id, proposal_id, option_position, option_name, full_name, ip, user_agent, version_hash)
  values (p.company_id, p.id, p_option, v_opt ->> 'name', left(trim(p_name), 120), left(p_ip, 64), left(p_user_agent, 400), p.snapshot_hash)
  returning id into v_acc;
  update public.proposals set status = 'accepted' where id = p.id;
  update public.quotes set status = 'accepted' where id = p.quote_id;
  select contract_terms into v_terms from public.quote_settings where company_id = p.company_id;
  insert into public.contracts (company_id, lead_id, proposal_id, acceptance_id, terms)
  values (p.company_id, p.lead_id, p.id, v_acc, v_terms);
  perform public.advance_lead(p.lead_id, 'won', 'Proposal accepted');
  select * into v_lead from public.leads where id = p.lead_id;
  insert into public.lead_events (company_id, lead_id, kind, body, data)
  values (p.company_id, p.lead_id, 'note', 'Proposal accepted by ' || left(trim(p_name), 120) || ': ' || (v_opt ->> 'name'),
    jsonb_build_object('proposal_id', p.id));
  insert into public.tasks (company_id, lead_id, title, due_at, assigned_to, created_by)
  values (p.company_id, p.lead_id, 'Proposal accepted: send the contract for signature', now() + interval '1 day',
    coalesce(v_lead.assigned_to, p.created_by), p.created_by);
  return v_acc;
end $$;
revoke execute on function public.accept_proposal_core(uuid, integer, text, boolean, text, text) from public, anon, authenticated;

create or replace function public.accept_proposal(p_token text, p_pin text, p_option integer, p_name text, p_terms boolean,
  p_ip text, p_user_agent text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals := public.proposal_by_token(p_token);
begin
  if p.id is null then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  if not public.proposal_pin_ok(p, p_pin) then raise exception 'wrong PIN' using errcode = '28000'; end if;
  return public.accept_proposal_core(p.id, p_option, p_name, p_terms, p_ip, p_user_agent);
end $$;
revoke execute on function public.accept_proposal(text, text, integer, text, boolean, text, text) from public;
grant execute on function public.accept_proposal(text, text, integer, text, boolean, text, text) to anon, authenticated;

-- The signed-in customer reads a proposal from one of their requests (no link or PIN needed).
create or replace function public.request_proposal_owner(p_proposal uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select r.id from public.proposals x
  join public.request_invites i on i.lead_id = x.lead_id
  join public.proposal_requests r on r.id = i.request_id
  where x.id = p_proposal and r.owner_id = auth.uid() limit 1;
$$;
revoke execute on function public.request_proposal_owner(uuid) from public, anon, authenticated;

create or replace function public.get_request_proposal(p_proposal uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  a public.acceptances;
  v_req uuid := public.request_proposal_owner(p_proposal);
begin
  if v_req is null then return jsonb_build_object('state', 'not_found'); end if;
  select * into p from public.proposals where id = p_proposal;
  select * into a from public.acceptances where proposal_id = p.id;
  return jsonb_build_object('state', 'ok', 'request_id', v_req,
    'status', case when p.status = 'sent' and p.expires_at < now() then 'expired' else p.status end,
    'expires_at', p.expires_at, 'snapshot', p.snapshot,
    'accepted', case when a.id is null then null else jsonb_build_object('option', a.option_position, 'name', a.full_name, 'at', a.accepted_at) end);
end $$;
revoke execute on function public.get_request_proposal(uuid) from public, anon;
grant execute on function public.get_request_proposal(uuid) to authenticated;

create or replace function public.accept_request_proposal(p_proposal uuid, p_option integer, p_name text, p_terms boolean,
  p_ip text, p_user_agent text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_req uuid := public.request_proposal_owner(p_proposal);
  r public.proposal_requests;
  v_acc uuid;
  i record;
  v_winner uuid;
begin
  if v_req is null then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  select * into r from public.proposal_requests where id = v_req for update;
  if r.status <> 'open' then raise exception 'you already chose a proposal' using errcode = '55000'; end if;
  v_acc := public.accept_proposal_core(p_proposal, p_option, p_name, p_terms, p_ip, p_user_agent);
  v_winner := (select company_id from public.proposals where id = p_proposal);
  update public.proposal_requests set status = 'accepted', accepted_proposal_id = p_proposal where id = r.id;
  for i in select * from public.request_invites where request_id = r.id and status in ('offered', 'accepted') and company_id <> v_winner loop
    if i.status = 'offered' then update public.request_invites set status = 'withdrawn' where id = i.id; end if;
    perform public.notify_company(i.company_id, array['owner', 'admin', 'sales']::public.member_role[], 'request_lost',
      'The customer in ' || r.city || ' chose another company', 'Thank you for your proposal. The customer chose another offer.', null);
  end loop;
  return v_acc;
end $$;
revoke execute on function public.accept_request_proposal(uuid, integer, text, boolean, text, text) from public, anon;
grant execute on function public.accept_request_proposal(uuid, integer, text, boolean, text, text) to authenticated;

-- A marketplace job is completed when its lead reaches Commissioned (owner's decision).
create or replace function public.mark_invite_completed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.stage is distinct from old.stage and new.stage <> 'lost'
     and public.lead_stage_rank(new.stage) >= public.lead_stage_rank('commissioned') then
    update public.request_invites set completed_at = coalesce(completed_at, now()) where lead_id = new.id and status = 'accepted';
  end if;
  return new;
end $$;
revoke execute on function public.mark_invite_completed() from public, anon, authenticated;
create trigger leads_marketplace_completed after update of stage on public.leads
  for each row execute function public.mark_invite_completed();

-- ================================================================ timer
create or replace function public.requests_tick() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  i record;
  n integer := 0;
begin
  for i in select x.* from public.request_invites x join public.proposal_requests r on r.id = x.request_id
    where x.status = 'offered' and x.expires_at < now() for update of x loop
    update public.request_invites set status = 'expired' where id = i.id;
    if i.replaces is null and (select status from public.proposal_requests where id = i.request_id) = 'open' then
      perform public.offer_request(i.request_id, i.slot, i.id);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.requests_tick() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $s$select cron.schedule('requests-tick', '*/5 * * * *', 'select public.requests_tick()')$s$;
  end if;
end $$;

-- ================================================================ reviews (docs/trust.md)
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  invite_id uuid not null unique references public.request_invites (id) on delete cascade,
  reviewer_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  rating smallint not null check (rating between 1 and 5),
  body text not null check (length(body) between 20 and 2000),
  system_kwp numeric(8, 2) check (system_kwp > 0 and system_kwp <= 1000),
  bill_before_centavos bigint check (bill_before_centavos >= 0),
  bill_after_centavos bigint check (bill_after_centavos >= 0),
  status text not null default 'pending' check (status in ('pending', 'published', 'hidden')),
  flags text[] not null default '{}',
  moderation_note text check (length(moderation_note) <= 500),
  moderated_by uuid references public.profiles (id) on delete set null,
  moderated_at timestamptz,
  reply text check (length(reply) between 1 and 1000),
  reply_at timestamptz,
  created_at timestamptz not null default now()
);
create index reviews_company_idx on public.reviews (company_id, created_at desc);
alter table public.reviews enable row level security;
create policy reviews_select on public.reviews for select to authenticated
  using (reviewer_id = auth.uid() or public.is_member(company_id) or public.is_admin());
revoke all on public.reviews from anon, authenticated;
grant select on public.reviews to authenticated;

-- Open 14 to 180 days after completion, for the customer of an accepted invite, once.
create or replace function public.review_window(p_invite uuid)
returns table (opens_at timestamptz, closes_at timestamptz, can_review boolean)
language sql stable security definer set search_path = '' as $$
  select i.completed_at + interval '14 days', i.completed_at + interval '180 days',
    i.completed_at is not null and now() between i.completed_at + interval '14 days' and i.completed_at + interval '180 days'
      and not exists (select 1 from public.reviews v where v.invite_id = i.id)
  from public.request_invites i join public.proposal_requests r on r.id = i.request_id
  where i.id = p_invite and i.status = 'accepted' and r.owner_id = auth.uid();
$$;
revoke execute on function public.review_window(uuid) from public, anon;
grant execute on function public.review_window(uuid) to authenticated;

create or replace function public.submit_review(p_invite uuid, p_rating integer, p_body text, p_kwp numeric,
  p_bill_before bigint, p_bill_after bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  w record;
  i public.request_invites;
  v_flags text[] := '{}';
  v_body text := trim(coalesce(p_body, ''));
  v_id uuid;
  v_status text;
begin
  select * into w from public.review_window(p_invite);
  if w.opens_at is null then raise exception 'review not found' using errcode = 'P0002'; end if;
  if not w.can_review then raise exception 'reviews are not open for this job' using errcode = '55000'; end if;
  if p_rating not between 1 and 5 then raise exception 'choose 1 to 5 stars' using errcode = '23514'; end if;
  if length(v_body) not between 20 and 2000 then raise exception 'write 20 to 2000 characters' using errcode = '23514'; end if;
  select * into i from public.request_invites where id = p_invite;
  -- Auto-flags for a person to check (docs/trust.md). A person decides; nothing is deleted.
  if v_body ~* '(https?://|www\.|[a-z0-9-]+\.(com|ph|net|org)\b|[^\s@]+@[^\s@]+|(\+?63|0)9[0-9]{2}[\s.-]?[0-9]{3}[\s.-]?[0-9]{4})' then
    v_flags := array_append(v_flags, 'contact_or_link');
  end if;
  if v_body ~* '\m(putang|tangina|gago|tarantado|fuck|shit|bitch)' then v_flags := array_append(v_flags, 'profanity'); end if;
  if exists (select 1 from public.reviews where lower(body) = lower(v_body)) then v_flags := array_append(v_flags, 'duplicate_text'); end if;
  if (select created_at from public.profiles where id = auth.uid()) > now() - interval '7 days' then
    v_flags := array_append(v_flags, 'new_account');
  end if;
  v_status := case when cardinality(v_flags) = 0 then 'published' else 'pending' end;
  insert into public.reviews (company_id, invite_id, rating, body, system_kwp, bill_before_centavos, bill_after_centavos, status, flags)
  values (i.company_id, i.id, p_rating, v_body, p_kwp, p_bill_before, p_bill_after, v_status, v_flags)
  returning id into v_id;
  perform public.notify_company(i.company_id, array['owner', 'admin']::public.member_role[], 'review_new',
    'New customer review', 'A customer left a ' || p_rating || '-star review.'
      || case when v_status = 'pending' then ' VServe checks it before it is shown.' else ' You can reply once, publicly.' end,
    '/w/' || (select slug from public.companies where id = i.company_id) || '/reviews');
  return v_id;
end $$;
revoke execute on function public.submit_review(uuid, integer, text, numeric, bigint, bigint) from public, anon;
grant execute on function public.submit_review(uuid, integer, text, numeric, bigint, bigint) to authenticated;

create or replace function public.moderate_review(p_review uuid, p_publish boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if not p_publish and length(trim(coalesce(p_note, ''))) < 5 then raise exception 'give a reason' using errcode = '23514'; end if;
  update public.reviews set status = case when p_publish then 'published' else 'hidden' end,
    moderation_note = nullif(trim(coalesce(p_note, '')), ''), moderated_by = auth.uid(), moderated_at = now()
  where id = p_review;
  if not found then raise exception 'review not found' using errcode = 'P0002'; end if;
end $$;
revoke execute on function public.moderate_review(uuid, boolean, text) from public, anon;
grant execute on function public.moderate_review(uuid, boolean, text) to authenticated;

-- Installers reply once, publicly; they cannot edit, hide or delete reviews.
create or replace function public.reply_review(p_review uuid, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.reviews;
begin
  select * into v from public.reviews where id = p_review for update;
  if v.id is null or not public.is_member(v.company_id) then raise exception 'review not found' using errcode = 'P0002'; end if;
  if not public.has_role(v.company_id, array['owner', 'admin']::public.member_role[]) then
    raise exception 'only the owner or an admin can reply' using errcode = '42501';
  end if;
  if v.status <> 'published' then raise exception 'reply after the review is published' using errcode = '55000'; end if;
  if v.reply is not null then raise exception 'you already replied' using errcode = '55000'; end if;
  if length(trim(coalesce(p_text, ''))) not between 1 and 1000 then raise exception 'write a reply' using errcode = '23514'; end if;
  update public.reviews set reply = trim(p_text), reply_at = now() where id = v.id;
end $$;
revoke execute on function public.reply_review(uuid, text) from public, anon;
grant execute on function public.reply_review(uuid, text) to authenticated;

-- Company rating = published reviews only (hidden ones count in the internal "removed" number).
create or replace function public.refresh_company_rating() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.companies c set
    rating_avg = (select round(avg(rating)::numeric, 2) from public.reviews where company_id = c.id and status = 'published'),
    rating_count = (select count(*) from public.reviews where company_id = c.id and status = 'published')
  where c.id = coalesce(new.company_id, old.company_id);
  return null;
end $$;
revoke execute on function public.refresh_company_rating() from public, anon, authenticated;
create trigger reviews_rating after insert or update of status on public.reviews
  for each row execute function public.refresh_company_rating();

-- Public reviews of a company: first name and last initial only.
create or replace function public.company_reviews(p_slug text)
returns table (rating smallint, body text, reviewer text, created_at timestamptz, system_kwp numeric, reply text,
  reply_at timestamptz, removed integer)
language sql stable security definer set search_path = '' as $$
  with c as (select id from public.companies where slug = p_slug)
  select v.rating, v.body,
    coalesce(split_part(trim(p.full_name), ' ', 1) || coalesce(' ' || left(nullif(split_part(trim(p.full_name), ' ', 2), ''), 1) || '.', ''), 'Customer'),
    v.created_at, v.system_kwp, v.reply, v.reply_at,
    (select count(*)::integer from public.reviews h where h.company_id = (select id from c) and h.status = 'hidden')
  from public.reviews v join public.profiles p on p.id = v.reviewer_id
  where v.company_id = (select id from c) and v.status = 'published'
  order by v.created_at desc limit 50;
$$;
revoke execute on function public.company_reviews(text) from public;
grant execute on function public.company_reviews(text) to anon, authenticated;

-- Computed columns so the app can read a profile's pin (lat:profile_lat, lng:profile_lng).
create or replace function public.profile_lat(p public.customer_profiles) returns double precision
language sql stable set search_path = '' as $$ select extensions.st_y(p.location::extensions.geometry) $$;
create or replace function public.profile_lng(p public.customer_profiles) returns double precision
language sql stable set search_path = '' as $$ select extensions.st_x(p.location::extensions.geometry) $$;
revoke execute on function public.profile_lat(public.customer_profiles), public.profile_lng(public.customer_profiles) from public, anon;
grant execute on function public.profile_lat(public.customer_profiles), public.profile_lng(public.customer_profiles) to authenticated;
