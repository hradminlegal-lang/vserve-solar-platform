-- Prompt 18 part 2: referrals. Owner's decisions (2026-12-23): only installers who opt in give a reward,
-- taken from their last stage payment; 1.5% for a referrer's installs 1-2 in a calendar year, 2% for 3-5,
-- 3% from the 6th, battery excluded; codes for customers with a finished installation and for ambassadors
-- VServe approves; no perk for the friend yet. From docs/referrals.md: first referrer wins, 90 days,
-- no self-referral, 14 days' wait, at least PHP 500 per payout.

insert into public.settings (key, value, description) values
  ('referrals.rates', '{"tier1": 1.5, "tier2": 2, "tier3": 3}', 'Referral reward, % of the job value without battery: installs 1-2, 3-5 and 6+ in a calendar year.'),
  ('referrals.window_days', '90', 'Days after opening a referral link in which the friend must contact an installer.'),
  ('referrals.hold_days', '14', 'Days after the last stage payment before a reward can be paid.'),
  ('referrals.min_payout_centavos', '50000', 'Smallest referral payout.')
on conflict (key) do nothing;

create table public.company_referral_settings (
  company_id uuid primary key references public.companies (id) on delete cascade,
  enabled boolean not null default false,
  enabled_at timestamptz
);
create table public.ambassador_applications (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  note text not null check (length(note) between 10 and 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.referral_codes (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.profiles (id) on delete cascade,
  code text not null unique check (code ~ '^[A-Z0-9]{2,20}-SOLAR[0-9]{0,6}$'),
  kind text not null check (kind in ('customer', 'ambassador')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
-- The visitor's cookie holds only the click id, so the time of the click cannot be changed by the visitor.
create table public.referral_clicks (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references public.referral_codes (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index referral_clicks_code_idx on public.referral_clicks (code_id, created_at);
create table public.referral_attributions (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  code_id uuid not null references public.referral_codes (id) on delete cascade,
  clicked_at timestamptz not null,
  created_at timestamptz not null default now()
);
create table public.referral_payout_details (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  method text not null check (method in ('gcash', 'bank')),
  bank_name text check (length(bank_name) between 2 and 80),
  account_name text not null check (length(account_name) between 2 and 120),
  account_number text not null check (account_number ~ '^[0-9 -]{6,30}$'),
  updated_at timestamptz not null default now(),
  check (method = 'gcash' or bank_name is not null)
);
create table public.referral_payouts (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles (id) on delete restrict,
  amount_centavos bigint not null check (amount_centavos > 0),
  reference text not null check (length(reference) between 3 and 200),
  paid_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.referrals (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null unique references public.contracts (id) on delete restrict,
  code_id uuid not null references public.referral_codes (id) on delete restrict,
  referrer_id uuid not null references public.profiles (id) on delete restrict,
  friend_id uuid not null references public.profiles (id) on delete restrict,
  company_id uuid not null references public.companies (id) on delete restrict,
  base_centavos bigint not null check (base_centavos > 0),
  -- pending (job not finished and paid), held (taken from the installer, waiting 14 days), approved, paid, reversed
  status text not null default 'pending' check (status in ('pending', 'held', 'approved', 'paid', 'reversed')),
  pct numeric(5, 2),
  amount_centavos bigint check (amount_centavos >= 0),
  milestone_id uuid references public.project_milestones (id) on delete restrict,
  held_at timestamptz,
  approve_at timestamptz,
  payout_id uuid references public.referral_payouts (id) on delete restrict,
  reversed_at timestamptz,
  reversed_reason text check (length(reversed_reason) <= 300),
  -- A reward reversed after it was paid is taken off this later payout.
  recovered_payout_id uuid references public.referral_payouts (id) on delete restrict,
  created_at timestamptz not null default now(),
  check (referrer_id <> friend_id)
);
create index referrals_referrer_idx on public.referrals (referrer_id, held_at);
create index referrals_company_idx on public.referrals (company_id);

alter table public.sale_payouts
  add column referral_centavos bigint not null default 0 check (referral_centavos >= 0),
  add column referral_id uuid unique references public.referrals (id) on delete restrict;
alter table public.sale_payouts drop constraint sale_payouts_check, drop constraint sale_payouts_check1;
alter table public.sale_payouts
  add constraint sale_payouts_one_source check (num_nonnulls(order_id, po_id, milestone_id, referral_id) = 1),
  add constraint sale_payouts_sum check (amount_centavos = gross_centavos - commission_centavos - referral_centavos);

-- ---------------------------------------------------------------- row-level security
alter table public.company_referral_settings enable row level security;
alter table public.ambassador_applications enable row level security;
alter table public.referral_codes enable row level security;
alter table public.referral_clicks enable row level security;
alter table public.referral_attributions enable row level security;
alter table public.referral_payout_details enable row level security;
alter table public.referral_payouts enable row level security;
alter table public.referrals enable row level security;
create policy company_referral_settings_select on public.company_referral_settings for select to authenticated using (public.is_member(company_id) or public.is_admin());
create policy ambassador_applications_select on public.ambassador_applications for select to authenticated using (profile_id = auth.uid() or public.is_admin());
create policy referral_codes_select on public.referral_codes for select to authenticated using (profile_id = auth.uid() or public.is_admin());
create policy referral_clicks_select on public.referral_clicks for select to authenticated using (public.is_admin());
create policy referral_attributions_select on public.referral_attributions for select to authenticated using (profile_id = auth.uid() or public.is_admin());
create policy referral_payout_details_select on public.referral_payout_details for select to authenticated using (profile_id = auth.uid() or public.is_admin());
create policy referral_payouts_select on public.referral_payouts for select to authenticated using (referrer_id = auth.uid() or public.is_admin());
-- Referrers and installers read theirs through functions that leave out who the other person is.
create policy referrals_select on public.referrals for select to authenticated using (public.is_admin());
revoke all on public.company_referral_settings, public.ambassador_applications, public.referral_codes, public.referral_clicks,
  public.referral_attributions, public.referral_payout_details, public.referral_payouts, public.referrals from anon, authenticated;
grant select on public.company_referral_settings, public.ambassador_applications, public.referral_codes, public.referral_clicks,
  public.referral_attributions, public.referral_payout_details, public.referral_payouts, public.referrals to authenticated;

-- ---------------------------------------------------------------- codes
create or replace function public.finished_customer(p_profile uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.projects p where p.commissioned_at is not null and public.contract_customer(p.contract_id) = p_profile);
$$;
revoke execute on function public.finished_customer(uuid) from public, anon, authenticated;

create or replace function public.get_referral_code() returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
  v_base text;
  v_kind text;
  n integer := 1;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('referral_codes'));
  select code into v_code from public.referral_codes where profile_id = auth.uid();
  if v_code is not null then return v_code; end if;
  v_kind := case when public.finished_customer(auth.uid()) then 'customer'
    when exists (select 1 from public.ambassador_applications where profile_id = auth.uid() and status = 'approved') then 'ambassador' end;
  if v_kind is null then raise exception 'codes are for customers with a finished installation and approved ambassadors' using errcode = '42501'; end if;
  select left(upper(regexp_replace(split_part(trim(coalesce(full_name, '')), ' ', 1), '[^A-Za-z]', '', 'g')), 20) into v_base from public.profiles where id = auth.uid();
  if length(v_base) < 2 then v_base := 'FRIEND'; end if;
  v_code := v_base || '-SOLAR';
  while exists (select 1 from public.referral_codes where code = v_code) loop
    n := n + 1;
    v_code := v_base || '-SOLAR' || n;
  end loop;
  insert into public.referral_codes (profile_id, code, kind) values (auth.uid(), v_code, v_kind);
  return v_code;
end $$;

create or replace function public.apply_ambassador(p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if length(trim(coalesce(p_note, ''))) not between 10 and 500 then raise exception 'tell us about yourself in 10 to 500 characters' using errcode = '23514'; end if;
  insert into public.ambassador_applications (profile_id, note) values (auth.uid(), trim(p_note)) on conflict (profile_id) do nothing;
  if not found then raise exception 'you already applied' using errcode = '55000'; end if;
end $$;
create or replace function public.admin_decide_ambassador(p_profile uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  update public.ambassador_applications set status = case when p_approve then 'approved' else 'declined' end, decided_by = auth.uid(), decided_at = now()
  where profile_id = p_profile;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  -- Declining someone who was approved also stops an ambassador code.
  update public.referral_codes set active = p_approve where profile_id = p_profile and kind = 'ambassador';
  perform public.log_audit('ambassador.' || case when p_approve then 'approve' else 'decline' end, 'ambassador_applications', p_profile::text);
  perform public.notify_profile(p_profile, 'ambassador', case when p_approve then 'You are a VServe Solar ambassador' else 'Your ambassador application' end,
    case when p_approve then 'Your referral code is ready.' else 'We cannot approve your application now.' end, '/me/referrals');
end $$;

-- ---------------------------------------------------------------- clicks and attribution
create or replace function public.record_referral_click(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_code uuid;
  v_id uuid;
begin
  select id into v_code from public.referral_codes where code = upper(trim(p_code)) and active;
  if v_code is null or (select count(*) from public.referral_clicks where code_id = v_code and created_at > now() - interval '1 day') >= 5000 then return null; end if;
  insert into public.referral_clicks (code_id) values (v_code) returning id into v_id;
  return v_id;
end $$;

create or replace function public.same_person(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_a = p_b
    or exists (select 1 from public.profiles a join public.profiles b on b.phone_e164 = a.phone_e164 where a.id = p_a and b.id = p_b)
    or exists (select 1 from public.customer_profiles a join public.customer_profiles b
        on regexp_replace(lower(b.address || coalesce(b.city, '')), '[^a-z0-9]', '', 'g') = regexp_replace(lower(a.address || coalesce(a.city, '')), '[^a-z0-9]', '', 'g')
      where a.owner_id = p_a and b.owner_id = p_b and length(trim(a.address)) >= 8);
$$;
revoke execute on function public.same_person(uuid, uuid) from public, anon, authenticated;

-- First referrer wins. Returns what happened: saved, already, expired or self.
create or replace function public.claim_referral(p_click uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  k record;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if exists (select 1 from public.referral_attributions where profile_id = auth.uid()) then return 'already'; end if;
  select c.created_at, r.id, r.profile_id into k from public.referral_clicks c join public.referral_codes r on r.id = c.code_id
  where c.id = p_click and r.active and c.created_at > now() - make_interval(days => public.setting_int('referrals.window_days', 90));
  if k.id is null then return 'expired'; end if;
  if public.same_person(k.profile_id, auth.uid()) then return 'self'; end if;
  insert into public.referral_attributions (profile_id, code_id, clicked_at) values (auth.uid(), k.id, k.created_at) on conflict do nothing;
  return 'saved';
end $$;

-- ---------------------------------------------------------------- the referral of one job
-- Made once the customer is known: they followed a link first, contacted the installer within the window,
-- the installer had opted in when the proposal was accepted, and referrer and friend are not the same person.
create or replace function public.referral_for_contract(p_contract uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  k record;
begin
  select id into v_id from public.referrals where contract_id = p_contract;
  if v_id is not null then return v_id; end if;
  select c.id, c.company_id, a.profile_id friend, r.id code_id, r.profile_id referrer, o.total_centavos - o.battery_centavos base into k
  from public.contracts c
  join public.leads l on l.id = c.lead_id
  join public.referral_attributions a on a.profile_id = public.contract_customer(c.id)
  join public.referral_codes r on r.id = a.code_id and r.active
  join public.company_referral_settings s on s.company_id = c.company_id and s.enabled and s.enabled_at <= c.created_at
  join public.acceptances x on x.id = c.acceptance_id
  join public.proposals p on p.id = c.proposal_id
  join public.quote_options o on o.quote_id = p.quote_id and o.position = x.option_position
  where c.id = p_contract and l.created_at >= a.clicked_at
    and l.created_at <= a.clicked_at + make_interval(days => public.setting_int('referrals.window_days', 90));
  if k.id is null or k.base <= 0 or public.same_person(k.referrer, k.friend) then return null; end if;
  insert into public.referrals (contract_id, code_id, referrer_id, friend_id, company_id, base_centavos)
  values (k.id, k.code_id, k.referrer, k.friend, k.company_id, k.base) on conflict (contract_id) do nothing returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.referral_for_contract(uuid) from public, anon, authenticated;
create or replace function public.contract_creates_referral() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.referral_for_contract(new.id);
  return null;
end $$;
revoke execute on function public.contract_creates_referral() from public, anon, authenticated;
create trigger contracts_create_referral after insert on public.contracts for each row execute function public.contract_creates_referral();

create or replace function public.referral_pct(p_nth integer) returns numeric
language sql stable security definer set search_path = '' as $$
  select (value ->> case when p_nth <= 2 then 'tier1' when p_nth <= 5 then 'tier2' else 'tier3' end)::numeric from public.settings where key = 'referrals.rates';
$$;
revoke execute on function public.referral_pct(integer) from public, anon, authenticated;

-- Called by settle_sale for a project stage. Returns the reward to take from this payment: 0 unless every
-- stage of the plan is now paid through the platform. Any refund on the job reverses the reward.
create or replace function public.settle_referral(p_milestone uuid, p_refund bigint, p_keep bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  m public.project_milestones;
  r public.referrals;
  v_plan integer;
  v_pct numeric;
  v_amount bigint;
begin
  select * into m from public.project_milestones where id = p_milestone;
  select * into r from public.referrals where id = public.referral_for_contract(m.contract_id) for update;
  if r.id is null or r.status <> 'pending' then return 0; end if;
  if p_refund > 0 then
    update public.referrals set status = 'reversed', reversed_at = now(), reversed_reason = 'Refund on the job' where id = r.id;
    return 0;
  end if;
  select jsonb_array_length(o -> 'milestones') into v_plan
  from public.contracts k join public.acceptances a on a.id = k.acceptance_id join public.proposals p on p.id = k.proposal_id
  cross join lateral jsonb_array_elements(p.snapshot -> 'options') o
  where k.id = m.contract_id and (o ->> 'position')::integer = a.option_position;
  if (select count(*) from public.project_milestones where contract_id = m.contract_id and status = 'released' and id <> m.id) + 1 < v_plan then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('referrer:' || r.referrer_id));
  v_pct := public.referral_pct(1 + (select count(*)::integer from public.referrals
    where referrer_id = r.referrer_id and status in ('held', 'approved', 'paid')
      and date_part('year', held_at at time zone 'Asia/Manila') = date_part('year', now() at time zone 'Asia/Manila')));
  v_amount := least(round(r.base_centavos * v_pct / 100), p_keep);
  update public.referrals set status = 'held', pct = v_pct, amount_centavos = v_amount, milestone_id = m.id, held_at = now(),
    approve_at = now() + make_interval(days => public.setting_int('referrals.hold_days', 14)) where id = r.id;
  return v_amount;
end $$;
revoke execute on function public.settle_referral(uuid, bigint, bigint) from public, anon, authenticated;

create or replace function public.settle_sale(p_kind text, p_id uuid, p_refund bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s record;
  v_payment text;
  v_keep bigint;
  v_pct numeric := 0;
  v_commission bigint := 0;
  v_referral bigint := 0;
begin
  perform public.lock_sale(p_kind, p_id);
  select * into s from public.sale_info(p_kind, p_id);
  if s.state not in ('held', 'disputed') then raise exception 'nothing is held for this sale' using errcode = '55000'; end if;
  if p_refund is null or p_refund < 0 or p_refund > s.total then
    raise exception 'the refund must be between 0 and the amount paid' using errcode = '23514';
  end if;
  select provider_payment_id into v_payment from public.charges where id = s.charge_id and status = 'paid';
  if v_payment is null then raise exception 'nothing is held for this sale' using errcode = '55000'; end if;
  v_keep := s.total - p_refund;
  if p_refund > 0 then
    insert into public.sale_refunds (charge_id, order_id, po_id, milestone_id, provider_payment_id, amount_centavos, reason)
    values (s.charge_id, case when p_kind = 'order' then p_id end, case when p_kind = 'po' then p_id end,
      case when p_kind = 'milestone' then p_id end, v_payment, p_refund, left(p_reason, 300));
  end if;
  -- Project stages: the last one paid in full funds the referral reward; any refund ends it.
  if p_kind = 'milestone' then v_referral := public.settle_referral(p_id, p_refund, v_keep); end if;
  if v_keep > 0 and not coalesce(public.is_vserve_company(s.seller_id), false) then
    if s.commission then
      select (value #>> '{}')::numeric into strict v_pct from public.settings where key = 'marketplace.commission_pct';
    end if;
    v_commission := round(greatest(s.items - p_refund, 0) * v_pct / 100);
    if v_keep > v_commission + v_referral then
      insert into public.sale_payouts (charge_id, order_id, po_id, milestone_id, company_id, gross_centavos, commission_pct,
        commission_centavos, referral_centavos, amount_centavos)
      values (s.charge_id, case when p_kind = 'order' then p_id end, case when p_kind = 'po' then p_id end,
        case when p_kind = 'milestone' then p_id end, s.seller_id, v_keep, v_pct, v_commission, v_referral, v_keep - v_commission - v_referral);
    end if;
  end if;
  perform public.set_sale_state(p_kind, p_id, case when v_keep = 0 then 'refunded' else 'released' end);
  if v_keep > 0 then
    perform public.notify_sale(p_kind, p_id, 'seller', 'sale_released', s.label || ': payment released',
      case when public.is_vserve_company(s.seller_id) then 'This sale is complete.'
        else 'VServe will send you ' || public.peso_text(v_keep - v_commission - v_referral)
          || case when v_commission > 0 then ' (' || public.peso_text(v_keep) || ' less ' || public.peso_text(v_commission) || ' commission).'
            when v_referral > 0 then ' (' || public.peso_text(v_keep) || ' less the ' || public.peso_text(v_referral) || ' referral reward).' else '.' end end);
  end if;
  if p_refund > 0 then
    perform public.notify_sale(p_kind, p_id, 'buyer', 'sale_refund', s.label || ': refund of ' || public.peso_text(p_refund),
      'We are sending it back the way you paid. Your bank or e-wallet decides how long it takes to show. If you paid by QR Ph, you get a second email with a link to claim it within 3 days.');
  end if;
end $$;

create or replace function public.admin_reverse_referral(p_referral uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.referrals;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 5 and 300 then raise exception 'write the reason' using errcode = '23514'; end if;
  select * into r from public.referrals where id = p_referral for update;
  if r.id is null then raise exception 'referral not found' using errcode = 'P0002'; end if;
  if r.status = 'reversed' then raise exception 'this reward is already reversed' using errcode = '55000'; end if;
  update public.referrals set status = 'reversed', reversed_at = now(), reversed_reason = trim(p_reason) where id = r.id;
  -- The installer gets back what was taken from the last stage payment.
  if r.amount_centavos > 0 and not coalesce(public.is_vserve_company(r.company_id), false) then
    insert into public.sale_payouts (charge_id, referral_id, company_id, gross_centavos, commission_pct, commission_centavos, amount_centavos)
    select m.charge_id, r.id, r.company_id, r.amount_centavos, 0, 0, r.amount_centavos from public.project_milestones m where m.id = r.milestone_id;
  end if;
  perform public.log_audit('referral.reverse', 'referrals', r.id::text, jsonb_build_object('reason', trim(p_reason), 'amount_centavos', r.amount_centavos));
  perform public.notify_profile(r.referrer_id, 'referral_reversed', 'A referral reward was reversed', trim(p_reason), '/me/referrals');
end $$;

-- What VServe owes a referrer now: approved rewards less rewards reversed after they were paid.
create or replace function public.referral_balance(p_profile uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case when status = 'approved' then amount_centavos else -amount_centavos end), 0)::bigint from public.referrals
  where referrer_id = p_profile and (status = 'approved' or (status = 'reversed' and payout_id is not null and recovered_payout_id is null));
$$;
revoke execute on function public.referral_balance(uuid) from public, anon, authenticated;

create or replace function public.admin_pay_referrer(p_profile uuid, p_reference text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_amount bigint;
  v_id uuid;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reference, ''))) not between 3 and 200 then raise exception 'write the transfer reference' using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtext('referrer:' || p_profile));
  perform 1 from public.referrals where referrer_id = p_profile for update;
  v_amount := public.referral_balance(p_profile);
  if v_amount < public.setting_int('referrals.min_payout_centavos', 50000) then raise exception 'below the smallest payout' using errcode = '55000'; end if;
  insert into public.referral_payouts (referrer_id, amount_centavos, reference) values (p_profile, v_amount, trim(p_reference)) returning id into v_id;
  update public.referrals set recovered_payout_id = v_id where referrer_id = p_profile and status = 'reversed' and payout_id is not null and recovered_payout_id is null;
  update public.referrals set status = 'paid', payout_id = v_id where referrer_id = p_profile and status = 'approved';
  perform public.log_audit('referral.payout', 'referral_payouts', v_id::text, jsonb_build_object('amount_centavos', v_amount, 'reference', trim(p_reference)));
  perform public.notify_profile(p_profile, 'referral_paid', 'VServe sent you ' || public.peso_text(v_amount), 'Your referral reward. Reference: ' || trim(p_reference), '/me/referrals');
end $$;

-- Every night: link jobs whose customer signed in later, approve rewards after the wait when the system is
-- commissioned, and forget old clicks.
create or replace function public.referrals_tick() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  k record;
  n integer := 0;
begin
  for k in select c.id from public.contracts c where c.created_at > now() - interval '1 year'
    and not exists (select 1 from public.referrals where contract_id = c.id)
    and exists (select 1 from public.referral_attributions where profile_id = public.contract_customer(c.id)) loop
    perform public.referral_for_contract(k.id);
  end loop;
  for k in update public.referrals r set status = 'approved' where status = 'held' and approve_at <= now()
    and exists (select 1 from public.projects p where p.contract_id = r.contract_id and p.commissioned_at is not null) returning r.referrer_id, r.amount_centavos loop
    perform public.notify_profile(k.referrer_id, 'referral_approved', 'You earned ' || public.peso_text(k.amount_centavos),
      'Your friend''s solar installation is finished and paid. Add your GCash or bank details if you have not yet.', '/me/referrals');
    n := n + 1;
  end loop;
  delete from public.referral_clicks where created_at < now() - make_interval(days => public.setting_int('referrals.window_days', 90) + 1);
  return n;
end $$;
revoke execute on function public.referrals_tick() from public, anon, authenticated;

-- ---------------------------------------------------------------- settings by the people concerned
create or replace function public.set_company_referrals(p_company uuid, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_role(p_company, array['owner', 'admin']::public.member_role[]) then
    raise exception 'only the owner or an admin can change this' using errcode = '42501';
  end if;
  insert into public.company_referral_settings (company_id, enabled, enabled_at) values (p_company, p_enabled, case when p_enabled then now() end)
  on conflict (company_id) do update set enabled = excluded.enabled,
    enabled_at = case when excluded.enabled and company_referral_settings.enabled then company_referral_settings.enabled_at else excluded.enabled_at end;
end $$;
create or replace function public.set_referral_payout_details(p_method text, p_bank text, p_name text, p_number text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if p_method not in ('gcash', 'bank') then raise exception 'choose GCash or bank' using errcode = '23514'; end if;
  if p_method = 'bank' and length(trim(coalesce(p_bank, ''))) < 2 then raise exception 'write the bank' using errcode = '23514'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'write the account name' using errcode = '23514'; end if;
  if (p_method = 'gcash' and coalesce(p_number, '') !~ '^09[0-9]{9}$') or coalesce(trim(p_number), '') !~ '^[0-9 -]{6,30}$' then
    raise exception 'check the account number' using errcode = '23514';
  end if;
  insert into public.referral_payout_details (profile_id, method, bank_name, account_name, account_number)
  values (auth.uid(), p_method, case when p_method = 'bank' then left(trim(p_bank), 80) end, left(trim(p_name), 120), trim(p_number))
  on conflict (profile_id) do update set method = excluded.method, bank_name = excluded.bank_name, account_name = excluded.account_name,
    account_number = excluded.account_number, updated_at = now();
end $$;

-- ---------------------------------------------------------------- reads
create or replace function public.my_referrals() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'eligible', public.finished_customer(auth.uid()) or exists (select 1 from public.ambassador_applications where profile_id = auth.uid() and status = 'approved'),
    'application', (select status from public.ambassador_applications where profile_id = auth.uid()),
    'code', (select code from public.referral_codes where profile_id = auth.uid() and active),
    'rates', (select value from public.settings where key = 'referrals.rates'),
    'minPayoutCentavos', public.setting_int('referrals.min_payout_centavos', 50000),
    'balanceCentavos', public.referral_balance(auth.uid()),
    'details', (select jsonb_build_object('method', method, 'bankName', bank_name, 'accountName', account_name, 'accountNumber', account_number)
      from public.referral_payout_details where profile_id = auth.uid()),
    -- No names: the friend did not agree to be shown.
    'referrals', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'status', status, 'pct', pct, 'amountCentavos', amount_centavos,
      'approveAt', approve_at, 'reason', reversed_reason, 'createdAt', created_at) order by created_at desc), '[]') from public.referrals where referrer_id = auth.uid()),
    'payouts', (select coalesce(jsonb_agg(jsonb_build_object('amountCentavos', amount_centavos, 'reference', reference, 'at', created_at) order by created_at desc), '[]')
      from public.referral_payouts where referrer_id = auth.uid())) end;
$$;
-- For the installer: this job's reward and the most it can be. No referrer name.
create or replace function public.project_referral(p_project uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', r.status, 'amountCentavos', r.amount_centavos, 'pct', r.pct,
    'maxCentavos', round(r.base_centavos * public.referral_pct(6) / 100)::bigint)
  from public.projects p join public.referrals r on r.contract_id = p.contract_id where p.id = p_project and public.is_member(p.company_id);
$$;
create or replace function public.admin_referral_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'applications', (select coalesce(jsonb_agg(jsonb_build_object('profileId', a.profile_id, 'name', p.full_name, 'email', p.email, 'note', a.note, 'createdAt', a.created_at) order by a.created_at), '[]')
      from public.ambassador_applications a join public.profiles p on p.id = a.profile_id where a.status = 'pending'),
    'payouts', (select coalesce(jsonb_agg(jsonb_build_object('profileId', p.id, 'name', p.full_name, 'email', p.email, 'amountCentavos', b.amount,
        'method', d.method, 'bankName', d.bank_name, 'accountName', d.account_name, 'accountNumber', d.account_number) order by b.amount desc), '[]')
      from (select x.referrer_id, public.referral_balance(x.referrer_id) amount from (select distinct referrer_id from public.referrals where status = 'approved') x) b
      join public.profiles p on p.id = b.referrer_id left join public.referral_payout_details d on d.profile_id = p.id
      where b.amount >= public.setting_int('referrals.min_payout_centavos', 50000)),
    'referrals', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'code', c.code, 'companyName', public.company_display_name(r.company_id), 'status', r.status,
        'amountCentavos', r.amount_centavos, 'approveAt', r.approve_at, 'createdAt', r.created_at) order by r.created_at desc), '[]')
      from (select * from public.referrals where status <> 'reversed' order by created_at desc limit 200) r join public.referral_codes c on c.id = r.code_id));
end $$;

create or replace function public.sale_status(p_kind text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s record;
  v_order uuid := case when p_kind = 'order' then p_id end;
  v_po uuid := case when p_kind = 'po' then p_id end;
  v_ms uuid := case when p_kind = 'milestone' then p_id end;
begin
  if not public.can_see_sale(v_order, v_po, v_ms) then return null; end if;
  select * into s from public.sale_info(p_kind, p_id);
  return jsonb_build_object(
    'state', s.state, 'side', public.sale_side(p_kind, p_id),
    'releaseAt', coalesce((select release_at from public.orders where id = v_order),
      (select release_at from public.purchase_orders where id = v_po), (select release_at from public.project_milestones where id = v_ms)),
    'doneAt', coalesce((select delivered_at from public.shipments where order_id = v_order),
      (select supplier_delivered_at from public.purchase_orders where id = v_po), (select done_at from public.project_milestones where id = v_ms)),
    'shippedAt', (select shipped_at from public.shipments where order_id = v_order),
    'tracking', (select tracking from public.shipments where order_id = v_order),
    'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.brand || ' ' || i.model, 'qty', i.qty,
        'needsSerials', i.category in ('panel', 'inverter', 'battery'),
        'serials', (select coalesce(jsonb_agg(z.serial order by z.serial), '[]') from public.shipment_serials z where z.order_item_id = i.id))
        order by i.brand, i.model) from public.order_items i where i.order_id = v_order),
    'dispute', (select jsonb_build_object('id', d.id, 'openedRole', d.opened_role, 'reason', d.reason, 'photos', d.photos,
        'status', d.status, 'dueAt', d.due_at, 'resolution', d.resolution, 'refundCentavos', d.refund_centavos)
      from public.sale_disputes d where d.order_id = v_order or d.po_id = v_po or d.milestone_id = v_ms order by d.created_at desc limit 1),
    'refund', (select jsonb_build_object('amountCentavos', sum(r.amount_centavos), 'done', bool_and(r.status = 'done'))
      from public.sale_refunds r where r.order_id = v_order or r.po_id = v_po or r.milestone_id = v_ms having count(*) > 0),
    'payout', case when public.is_member(s.seller_id) or public.is_admin() then
      (select jsonb_build_object('grossCentavos', y.gross_centavos, 'commissionCentavos', y.commission_centavos, 'referralCentavos', y.referral_centavos,
        'amountCentavos', y.amount_centavos, 'status', y.status, 'reference', y.reference)
      from public.sale_payouts y where y.order_id = v_order or y.po_id = v_po or y.milestone_id = v_ms) end);
end $$;

create or replace function public.admin_sales_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'disputes', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'label', s.label, 'sellerName', public.company_display_name(s.seller_id),
        'openedRole', d.opened_role, 'reason', d.reason, 'photos', d.photos, 'dueAt', d.due_at, 'totalCentavos', s.total,
        'upheld12m', (select count(*) from public.sale_disputes u where u.seller_company_id = d.seller_company_id
          and u.opened_role = 'buyer' and u.refund_centavos > 0 and u.resolved_at > now() - interval '12 months')) order by d.due_at), '[]')
      from public.sale_disputes d
      cross join lateral public.sale_info(case when d.order_id is not null then 'order' when d.po_id is not null then 'po' else 'milestone' end,
        coalesce(d.order_id, d.po_id, d.milestone_id)) s
      where d.status = 'open'),
    'payouts', (select coalesce(jsonb_agg(jsonb_build_object('id', y.id, 'label', coalesce(s.label, 'Referral reward returned'), 'sellerName', public.company_display_name(y.company_id),
        'grossCentavos', y.gross_centavos, 'commissionCentavos', y.commission_centavos, 'referralCentavos', y.referral_centavos, 'amountCentavos', y.amount_centavos,
        'createdAt', y.created_at) order by y.created_at), '[]')
      from public.sale_payouts y
      left join lateral public.sale_info(case when y.order_id is not null then 'order' when y.po_id is not null then 'po' else 'milestone' end,
        coalesce(y.order_id, y.po_id, y.milestone_id)) s on true
      where y.status = 'pending'),
    'refunds', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'label', coalesce(
          (select 'Order ' || number from public.orders where id = r.order_id),
          (select 'Purchase order ' || number from public.purchase_orders where id = r.po_id),
          (select label || ' payment' from public.project_milestones where id = r.milestone_id), c.description),
        'paymentId', r.provider_payment_id, 'amountCentavos', r.amount_centavos, 'reason', r.reason, 'status', r.status,
        'providerRefundId', r.provider_refund_id, 'error', r.error, 'createdAt', r.created_at) order by r.created_at), '[]')
      from public.sale_refunds r join public.charges c on c.id = r.charge_id where r.status <> 'done'),
    'odoo', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'label', o.number, 'kind', j.kind, 'status', j.status,
        'attempts', j.attempts, 'error', j.last_error) order by j.created_at), '[]')
      from public.odoo_jobs j join public.orders o on o.id = j.order_id where j.status <> 'done'));
end $$;

do $$
declare f text;
begin
  foreach f in array array['get_referral_code()', 'apply_ambassador(text)', 'admin_decide_ambassador(uuid, boolean)', 'claim_referral(uuid)',
    'admin_reverse_referral(uuid, text)', 'admin_pay_referrer(uuid, text)', 'set_company_referrals(uuid, boolean)',
    'set_referral_payout_details(text, text, text, text)', 'my_referrals()', 'project_referral(uuid)', 'admin_referral_queue()'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  revoke execute on function public.record_referral_click(text) from public;
  grant execute on function public.record_referral_click(text) to anon, authenticated;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $s$select cron.schedule('referrals-tick', '40 16 * * *', 'select public.referrals_tick()')$s$;
  end if;
end $$;
