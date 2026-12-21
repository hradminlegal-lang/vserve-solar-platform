-- Prompt 16: financing. Lender products kept by VServe admins, loan applications with encrypted
-- financial fields, status updates by admins, and the contract gate.
-- Specs: docs/financing.md, docs/calculators.md (loanCompare, affordability).
-- Owner's decisions (2026-12-22):
--   - VServe gets no referral fees from lenders today; a product can carry a fee note that the page shows;
--   - VServe staff send applications to lenders by hand (no automatic email of financial data);
--   - financial fields are wiped 6 months after an application closes.

insert into public.settings (key, value, description) values
  ('finance.retention_months', '6', 'Months to keep income, debts and membership numbers after a loan application closes.'),
  ('finance.stale_days', '60', 'Lender products not checked for this many days are hidden from customers.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------- lender products
alter table public.lender_products
  add column fixed_years integer check (fixed_years is null or fixed_years between 1 and 40),
  add column referral_fee_note text check (length(referral_fee_note) <= 300),
  add column admin_note text check (length(admin_note) <= 1000),
  add column lender_contact text check (length(lender_contact) <= 300);
alter table public.lender_products
  add constraint lender_products_terms_ok check (cardinality(term_years_options) between 1 and 10
    and 0 < all (term_years_options) and 40 >= all (term_years_options)),
  add constraint lender_products_pcts_ok check (min_down_pct between 0 and 100 and fees_pct between 0 and 100
    and annual_rate_pct <= 100),
  add constraint lender_products_borrowers_ok check (borrower_types <@ array['employed', 'self_employed', 'ofw', 'business']),
  add constraint lender_products_source_ok check (source_url ~ '^https://');

-- Visible to customers: active and checked within the stale window (docs/financing.md).
create or replace function public.lender_product_visible(p public.lender_products) returns boolean
language sql stable set search_path = '' as $$
  select p.active and p.checked_on >= current_date
    - coalesce((select (value #>> '{}')::integer from public.settings where key = 'finance.stale_days'), 60);
$$;
drop policy lender_products_public on public.lender_products;
create policy lender_products_public on public.lender_products for select to anon, authenticated
  using (active and checked_on >= current_date
    - coalesce((select (value #>> '{}')::integer from public.settings where key = 'finance.stale_days'), 60));

create or replace function public.admin_save_lender_product(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if length(trim(coalesce(p ->> 'lender', ''))) < 2 or length(trim(coalesce(p ->> 'product_name', ''))) < 2 then
    raise exception 'lender and product name are required' using errcode = '23514';
  end if;
  if p ->> 'checked_on' is null or (p ->> 'checked_on')::date > current_date then
    raise exception 'checked-on date cannot be in the future' using errcode = '23514';
  end if;
  if p_id is null then
    insert into public.lender_products (lender, product_name, product_type, annual_rate_pct, rate_type, fixed_years,
      term_years_options, min_loan_centavos, max_loan_centavos, min_down_pct, fees_pct, borrower_types,
      required_documents, membership_required, source_url, checked_on, active, referral_fee_note, admin_note, lender_contact)
    values (trim(p ->> 'lender'), trim(p ->> 'product_name'), p ->> 'product_type', (p ->> 'annual_rate_pct')::numeric,
      coalesce(p ->> 'rate_type', 'fixed'), (p ->> 'fixed_years')::integer,
      array(select jsonb_array_elements_text(p -> 'term_years_options')::integer),
      (p ->> 'min_loan_centavos')::bigint, (p ->> 'max_loan_centavos')::bigint,
      coalesce((p ->> 'min_down_pct')::numeric, 0), coalesce((p ->> 'fees_pct')::numeric, 0),
      array(select jsonb_array_elements_text(coalesce(p -> 'borrower_types', '[]'))),
      array(select jsonb_array_elements_text(coalesce(p -> 'required_documents', '[]'))),
      nullif(trim(p ->> 'membership_required'), ''), trim(p ->> 'source_url'), (p ->> 'checked_on')::date,
      coalesce((p ->> 'active')::boolean, true), nullif(trim(p ->> 'referral_fee_note'), ''),
      nullif(trim(p ->> 'admin_note'), ''), nullif(trim(p ->> 'lender_contact'), ''))
    returning id into v_id;
  else
    update public.lender_products set
      lender = trim(p ->> 'lender'), product_name = trim(p ->> 'product_name'), product_type = p ->> 'product_type',
      annual_rate_pct = (p ->> 'annual_rate_pct')::numeric, rate_type = coalesce(p ->> 'rate_type', 'fixed'),
      fixed_years = (p ->> 'fixed_years')::integer,
      term_years_options = array(select jsonb_array_elements_text(p -> 'term_years_options')::integer),
      min_loan_centavos = (p ->> 'min_loan_centavos')::bigint, max_loan_centavos = (p ->> 'max_loan_centavos')::bigint,
      min_down_pct = coalesce((p ->> 'min_down_pct')::numeric, 0), fees_pct = coalesce((p ->> 'fees_pct')::numeric, 0),
      borrower_types = array(select jsonb_array_elements_text(coalesce(p -> 'borrower_types', '[]'))),
      required_documents = array(select jsonb_array_elements_text(coalesce(p -> 'required_documents', '[]'))),
      membership_required = nullif(trim(p ->> 'membership_required'), ''), source_url = trim(p ->> 'source_url'),
      checked_on = (p ->> 'checked_on')::date, active = coalesce((p ->> 'active')::boolean, true),
      referral_fee_note = nullif(trim(p ->> 'referral_fee_note'), ''), admin_note = nullif(trim(p ->> 'admin_note'), ''),
      lender_contact = nullif(trim(p ->> 'lender_contact'), '')
    where id = p_id
    returning id into v_id;
    if v_id is null then raise exception 'product not found' using errcode = 'P0002'; end if;
  end if;
  perform public.log_audit(case when p_id is null then 'lender_product_created' else 'lender_product_updated' end,
    'lender_products', v_id::text, jsonb_build_object('rate', p ->> 'annual_rate_pct', 'checked_on', p ->> 'checked_on'));
  return v_id;
end $$;
revoke execute on function public.admin_save_lender_product(uuid, jsonb) from public, anon;
grant execute on function public.admin_save_lender_product(uuid, jsonb) to authenticated;

-- "I checked the lender's page today and nothing changed."
create or replace function public.admin_mark_product_checked(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  update public.lender_products set checked_on = current_date where id = p_id;
  if not found then raise exception 'product not found' using errcode = 'P0002'; end if;
  perform public.log_audit('lender_product_checked', 'lender_products', p_id::text, '{}');
end $$;
revoke execute on function public.admin_mark_product_checked(uuid) from public, anon;
grant execute on function public.admin_mark_product_checked(uuid) to authenticated;

-- ---------------------------------------------------------------- encryption key
-- Income, debts and membership numbers are encrypted with pgcrypto (pgp_sym_encrypt). The key is a
-- random value in Supabase Vault; where Vault is missing (plain Postgres test runs) it lives in a
-- locked table that no API role can read.
create table public.finance_key_store (id integer primary key check (id = 1), k text not null);
alter table public.finance_key_store enable row level security;
revoke all on public.finance_key_store from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'vault' and c.relname = 'secrets') then
    execute $s$select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'finance_key',
      'Key for encrypted loan application fields')
      where not exists (select 1 from vault.secrets where name = 'finance_key')$s$;
  else
    insert into public.finance_key_store (id, k) values (1, encode(extensions.gen_random_bytes(32), 'hex'))
    on conflict (id) do nothing;
  end if;
end $$;

create or replace function public.finance_key() returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v text;
begin
  if exists (select 1 from pg_namespace where nspname = 'vault') then
    execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v using 'finance_key';
  end if;
  if v is null then select k into v from public.finance_key_store where id = 1; end if;
  if v is null then raise exception 'finance key missing' using errcode = '55000'; end if;
  return v;
end $$;
revoke execute on function public.finance_key() from public, anon, authenticated;

create or replace function public.fin_enc(p text) returns bytea
language sql stable security definer set search_path = '' as $$
  select case when p is null then null else extensions.pgp_sym_encrypt(p, public.finance_key()) end;
$$;
create or replace function public.fin_dec(p bytea) returns text
language sql stable security definer set search_path = '' as $$
  select case when p is null then null else extensions.pgp_sym_decrypt(p, public.finance_key()) end;
$$;
revoke execute on function public.fin_enc(text), public.fin_dec(bytea) from public, anon, authenticated;

-- ---------------------------------------------------------------- loan applications
create table public.loan_applications (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  product_id uuid not null references public.lender_products (id) on delete restrict,
  -- What the customer was shown, so later edits to the product do not change it.
  product jsonb not null check (jsonb_typeof(product) = 'object'),
  lead_id uuid references public.leads (id) on delete set null,
  proposal_id uuid references public.proposals (id) on delete set null,
  price_centavos bigint not null check (price_centavos > 0),
  down_centavos bigint not null check (down_centavos >= 0),
  loan_centavos bigint not null check (loan_centavos > 0),
  term_years integer not null check (term_years between 1 and 40),
  monthly_payment_centavos bigint not null check (monthly_payment_centavos > 0),
  employment_type text not null check (employment_type in ('employed', 'self_employed', 'ofw', 'business')),
  documents_ready text[] not null default '{}',
  -- Encrypted (sensitive personal information): income range, monthly income, monthly debts, membership numbers.
  income_range_enc bytea,
  income_enc bytea,
  debts_enc bytea,
  membership_enc bytea,
  consent_at timestamptz not null,
  status text not null default 'submitted'
    check (status in ('submitted', 'sent', 'contacted', 'approved', 'declined', 'withdrawn')),
  status_note text check (length(status_note) <= 500),
  status_changed_at timestamptz not null default now(),
  proceed_without_loan boolean not null default false,
  closed_at timestamptz,
  purged_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index loan_applications_pending_idx on public.loan_applications (owner_id, product_id)
  where status in ('submitted', 'sent', 'contacted');
create index loan_applications_lead_idx on public.loan_applications (lead_id);
create index loan_applications_status_idx on public.loan_applications (status, created_at desc);
create trigger loan_applications_touch before update on public.loan_applications for each row execute function public.touch_updated_at();

alter table public.loan_applications enable row level security;
create policy loan_applications_select on public.loan_applications for select to authenticated
  using (owner_id = auth.uid() or public.is_admin());
revoke all on public.loan_applications from anon, authenticated;
-- Encrypted columns are never granted: they are read only through the functions below.
grant select (id, owner_id, product_id, product, lead_id, proposal_id, price_centavos, down_centavos, loan_centavos,
  term_years, monthly_payment_centavos, employment_type, documents_ready, consent_at, status, status_note,
  status_changed_at, proceed_without_loan, closed_at, purged_at, created_at, updated_at)
  on public.loan_applications to authenticated;

create or replace function public.loan_pending(s text) returns boolean
language sql immutable set search_path = '' as $$ select s in ('submitted', 'sent', 'contacted') $$;

create or replace function public.amortized_centavos(p_loan bigint, p_rate numeric, p_years integer) returns bigint
language sql immutable set search_path = '' as $$
  select case
    when p_years <= 0 then 0
    when p_rate = 0 then ceil(p_loan::numeric / (p_years * 12))::bigint
    else round(p_loan * (p_rate / 1200) / (1 - power(1 + p_rate / 1200, -(p_years * 12))))::bigint
  end;
$$;

create or replace function public.submit_loan_application(p_product uuid, p_price_centavos bigint, p_term_years integer,
  p_proposal uuid, p_option integer, p_employment text, p_income_range text, p_income_centavos bigint,
  p_debts_centavos bigint, p_membership text, p_documents text[], p_consent boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  lp public.lender_products;
  pr public.proposals;
  v_price bigint := p_price_centavos;
  v_lead uuid;
  v_down bigint;
  v_loan bigint;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if (select privacy_consent_at from public.profiles where id = auth.uid()) is null then
    raise exception 'agree to the privacy notice first' using errcode = '42501';
  end if;
  if p_consent is not true then raise exception 'tick the consent box to send your application' using errcode = '23514'; end if;
  select * into lp from public.lender_products where id = p_product;
  if lp.id is null or not public.lender_product_visible(lp) then
    raise exception 'this loan is not available' using errcode = 'P0002';
  end if;
  if not (p_term_years = any (lp.term_years_options)) then raise exception 'choose one of the offered terms' using errcode = '23514'; end if;
  if cardinality(lp.borrower_types) > 0 and not (p_employment = any (lp.borrower_types)) then
    raise exception 'this loan is not open to your type of work' using errcode = '23514';
  end if;
  if p_income_range is not null and p_income_range not in ('under_20k', '20k_40k', '40k_70k', '70k_100k', '100k_plus') then
    raise exception 'choose an income range' using errcode = '23514';
  end if;
  if coalesce(p_income_centavos, 0) < 0 or coalesce(p_debts_centavos, 0) < 0 then
    raise exception 'amounts cannot be negative' using errcode = '23514';
  end if;
  if length(coalesce(p_membership, '')) > 200 then raise exception 'membership numbers are too long' using errcode = '23514'; end if;
  if p_proposal is not null then
    -- Price comes from the proposal the customer was shown, never from the form.
    select * into pr from public.proposals where id = p_proposal and status in ('sent', 'accepted');
    if pr.id is null or (public.request_proposal_owner(pr.id) is null and not exists (
        select 1 from public.leads l join public.customer_profiles cp on cp.id = l.customer_profile_id
        where l.id = pr.lead_id and cp.owner_id = auth.uid())) then
      raise exception 'proposal not found' using errcode = 'P0002';
    end if;
    select (o ->> 'totalCentavos')::bigint into v_price from jsonb_array_elements(pr.snapshot -> 'options') o
    where (o ->> 'position')::integer = p_option;
    if v_price is null then raise exception 'choose a package' using errcode = '23514'; end if;
    v_lead := pr.lead_id;
  end if;
  if v_price is null or v_price <= 0 or v_price > 10000000000 then raise exception 'enter the system price' using errcode = '23514'; end if;
  v_down := ceil(v_price * lp.min_down_pct / 100)::bigint;
  v_loan := v_price - v_down;
  if v_loan < lp.min_loan_centavos then
    raise exception 'not eligible: minimum loan ₱%', to_char(lp.min_loan_centavos / 100, 'FM999,999,999') using errcode = '23514';
  end if;
  if v_loan > lp.max_loan_centavos then
    raise exception 'not eligible: maximum loan ₱%', to_char(lp.max_loan_centavos / 100, 'FM999,999,999') using errcode = '23514';
  end if;
  if exists (select 1 from public.loan_applications where owner_id = auth.uid() and product_id = lp.id
      and public.loan_pending(status)) then
    raise exception 'you already have an open application for this loan' using errcode = '55000';
  end if;
  insert into public.loan_applications (product_id, product, lead_id, proposal_id, price_centavos, down_centavos,
    loan_centavos, term_years, monthly_payment_centavos, employment_type, documents_ready, income_range_enc, income_enc,
    debts_enc, membership_enc, consent_at)
  values (lp.id, jsonb_build_object('lender', lp.lender, 'product_name', lp.product_name, 'product_type', lp.product_type,
      'annual_rate_pct', lp.annual_rate_pct, 'rate_type', lp.rate_type, 'fixed_years', lp.fixed_years,
      'fees_pct', lp.fees_pct, 'checked_on', lp.checked_on, 'source_url', lp.source_url,
      'membership_required', lp.membership_required, 'required_documents', to_jsonb(lp.required_documents)),
    v_lead, p_proposal, v_price, v_down, v_loan, p_term_years,
    public.amortized_centavos(v_loan, lp.annual_rate_pct, p_term_years), p_employment,
    array(select d from unnest(coalesce(p_documents, '{}')) d where d = any (lp.required_documents)),
    public.fin_enc(p_income_range), public.fin_enc(p_income_centavos::text), public.fin_enc(p_debts_centavos::text),
    public.fin_enc(nullif(trim(coalesce(p_membership, '')), '')), now())
  returning id into v_id;
  if v_lead is not null then
    -- The company sees that a loan is pending, never the customer's income or debts.
    insert into public.lead_events (company_id, lead_id, kind, body, data)
    select l.company_id, l.id, 'note', 'Customer applied for a loan: ' || lp.lender || ' ' || lp.product_name || '.',
      jsonb_build_object('loan_application_id', v_id)
    from public.leads l where l.id = v_lead;
  end if;
  perform public.notify_profile(auth.uid(), 'loan_submitted', 'We got your loan application',
    'Your application for ' || lp.lender || ' ' || lp.product_name || ' is with VServe. We will send it to the lender and tell you when it moves. The lender makes the decision.',
    '/me/loans');
  return v_id;
end $$;
revoke execute on function public.submit_loan_application(uuid, bigint, integer, uuid, integer, text, text, bigint, bigint, text, text[], boolean) from public, anon;
grant execute on function public.submit_loan_application(uuid, bigint, integer, uuid, integer, text, text, bigint, bigint, text, text[], boolean) to authenticated;

-- The customer's own applications, with their own financial details.
create or replace function public.my_loan_applications()
returns table (id uuid, product jsonb, proposal_id uuid, price_centavos bigint, down_centavos bigint, loan_centavos bigint,
  term_years integer, monthly_payment_centavos bigint, employment_type text, documents_ready text[], income_range text,
  income_centavos bigint, debts_centavos bigint, membership text, status text, status_note text,
  status_changed_at timestamptz, proceed_without_loan boolean, purged boolean, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, a.product, a.proposal_id, a.price_centavos, a.down_centavos, a.loan_centavos, a.term_years,
    a.monthly_payment_centavos, a.employment_type, a.documents_ready, public.fin_dec(a.income_range_enc),
    public.fin_dec(a.income_enc)::bigint, public.fin_dec(a.debts_enc)::bigint, public.fin_dec(a.membership_enc),
    a.status, a.status_note, a.status_changed_at, a.proceed_without_loan, a.purged_at is not null, a.created_at
  from public.loan_applications a where a.owner_id = auth.uid()
  order by a.created_at desc;
$$;
revoke execute on function public.my_loan_applications() from public, anon;
grant execute on function public.my_loan_applications() to authenticated;

create or replace function public.withdraw_loan_application(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.loan_applications;
begin
  select * into a from public.loan_applications where id = p_id for update;
  if a.id is null or a.owner_id <> auth.uid() then raise exception 'application not found' using errcode = 'P0002'; end if;
  if not public.loan_pending(a.status) then raise exception 'this application is closed' using errcode = '55000'; end if;
  update public.loan_applications set status = 'withdrawn', status_note = 'Withdrawn by the customer',
    status_changed_at = now(), closed_at = now() where id = a.id;
  if a.lead_id is not null then
    insert into public.lead_events (company_id, lead_id, kind, body)
    select l.company_id, l.id, 'note', 'Customer withdrew their loan application.' from public.leads l where l.id = a.lead_id;
  end if;
end $$;
revoke execute on function public.withdraw_loan_application(uuid) from public, anon;
grant execute on function public.withdraw_loan_application(uuid) to authenticated;

-- docs/financing.md: the project can't move to contract with a loan pending unless the customer chooses to proceed.
create or replace function public.proceed_without_loan(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.loan_applications;
begin
  select * into a from public.loan_applications where id = p_id for update;
  if a.id is null or a.owner_id <> auth.uid() then raise exception 'application not found' using errcode = 'P0002'; end if;
  if not public.loan_pending(a.status) then raise exception 'this application is closed' using errcode = '55000'; end if;
  update public.loan_applications set proceed_without_loan = true where id = a.id;
  if a.lead_id is not null then
    insert into public.lead_events (company_id, lead_id, kind, body)
    select l.company_id, l.id, 'note', 'Customer chose to go ahead without waiting for the loan decision.'
    from public.leads l where l.id = a.lead_id;
  end if;
end $$;
revoke execute on function public.proceed_without_loan(uuid) from public, anon;
grant execute on function public.proceed_without_loan(uuid) to authenticated;

create or replace function public.loan_contract_gate() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.stage = 'contract' and old.stage is distinct from 'contract' and exists (
      select 1 from public.loan_applications a
      where a.lead_id = new.id and public.loan_pending(a.status) and not a.proceed_without_loan) then
    raise exception 'a loan application is still pending: wait for the lender, or the customer can choose to go ahead without it'
      using errcode = '55000';
  end if;
  return new;
end $$;
revoke execute on function public.loan_contract_gate() from public, anon, authenticated;
create trigger leads_loan_contract_gate before update of stage on public.leads
  for each row execute function public.loan_contract_gate();

-- The company's view: status only.
create or replace function public.lead_financing(p_lead uuid)
returns table (id uuid, lender text, product_name text, status text, status_changed_at timestamptz,
  proceed_without_loan boolean, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, a.product ->> 'lender', a.product ->> 'product_name', a.status, a.status_changed_at,
    a.proceed_without_loan, a.created_at
  from public.loan_applications a join public.leads l on l.id = a.lead_id
  where a.lead_id = p_lead and public.is_member(l.company_id)
  order by a.created_at desc;
$$;
revoke execute on function public.lead_financing(uuid) from public, anon;
grant execute on function public.lead_financing(uuid) to authenticated;

-- ---------------------------------------------------------------- admin
-- The lender package: everything the lender needs, decrypted for an admin, and logged.
create or replace function public.admin_loan_package(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a public.loan_applications;
  pr public.profiles;
  cp public.customer_profiles;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  select * into a from public.loan_applications where id = p_id;
  if a.id is null then raise exception 'application not found' using errcode = 'P0002'; end if;
  select * into pr from public.profiles where id = a.owner_id;
  select * into cp from public.customer_profiles where owner_id = a.owner_id order by updated_at desc limit 1;
  perform public.log_audit('loan_package_viewed', 'loan_applications', a.id::text, '{}');
  return jsonb_build_object(
    'id', a.id, 'status', a.status, 'status_note', a.status_note, 'created_at', a.created_at,
    'consent_at', a.consent_at, 'purged', a.purged_at is not null,
    'contact', jsonb_build_object('name', pr.full_name, 'phone', pr.phone_e164, 'email', pr.email),
    'property', jsonb_build_object('address', cp.address, 'barangay', cp.barangay, 'city', cp.city,
      'province', cp.province, 'property_type', cp.property_type),
    'product', a.product, 'lender_contact', (select lender_contact from public.lender_products where id = a.product_id),
    'price_centavos', a.price_centavos, 'down_centavos', a.down_centavos, 'loan_centavos', a.loan_centavos,
    'term_years', a.term_years, 'monthly_payment_centavos', a.monthly_payment_centavos,
    'employment_type', a.employment_type, 'documents_ready', to_jsonb(a.documents_ready),
    'income_range', public.fin_dec(a.income_range_enc), 'income_centavos', public.fin_dec(a.income_enc)::bigint,
    'debts_centavos', public.fin_dec(a.debts_enc)::bigint, 'membership', public.fin_dec(a.membership_enc),
    'company', (select public.company_display_name(l.company_id) from public.leads l where l.id = a.lead_id));
end $$;
revoke execute on function public.admin_loan_package(uuid) from public, anon;
grant execute on function public.admin_loan_package(uuid) to authenticated;

create or replace function public.admin_set_loan_status(p_id uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.loan_applications;
  v_ok boolean;
  v_text text;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  select * into a from public.loan_applications where id = p_id for update;
  if a.id is null then raise exception 'application not found' using errcode = 'P0002'; end if;
  v_ok := case a.status
    when 'submitted' then p_status in ('sent', 'withdrawn')
    when 'sent' then p_status in ('contacted', 'approved', 'declined', 'withdrawn')
    when 'contacted' then p_status in ('approved', 'declined', 'withdrawn')
    else false end;
  if not v_ok then raise exception 'cannot move from % to %', a.status, p_status using errcode = '55000'; end if;
  if p_status in ('declined', 'withdrawn') and length(trim(coalesce(p_note, ''))) < 3 then
    raise exception 'add a short note for the customer' using errcode = '23514';
  end if;
  update public.loan_applications set status = p_status, status_note = nullif(left(trim(coalesce(p_note, '')), 500), ''),
    status_changed_at = now(), closed_at = case when public.loan_pending(p_status) then null else now() end
  where id = a.id;
  perform public.log_audit('loan_status_changed', 'loan_applications', a.id::text,
    jsonb_build_object('from', a.status, 'to', p_status));
  v_text := case p_status
    when 'sent' then 'VServe sent your application to ' || (a.product ->> 'lender') || '. They may call you.'
    when 'contacted' then (a.product ->> 'lender') || ' has contacted you about your application.'
    when 'approved' then (a.product ->> 'lender') || ' approved your loan. They will send you the loan documents.'
    when 'declined' then (a.product ->> 'lender') || ' did not approve this loan. You can look at other options.'
    else 'Your loan application was closed.' end;
  perform public.notify_profile(a.owner_id, 'loan_' || p_status, 'Loan application: ' || p_status, v_text, '/me/loans');
  if a.lead_id is not null then
    insert into public.lead_events (company_id, lead_id, kind, body)
    select l.company_id, l.id, 'note', 'Loan application ' || p_status || '.' from public.leads l where l.id = a.lead_id;
  end if;
end $$;
revoke execute on function public.admin_set_loan_status(uuid, text, text) from public, anon;
grant execute on function public.admin_set_loan_status(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- retention
create or replace function public.finance_tick() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_months integer := coalesce((select (value #>> '{}')::integer from public.settings where key = 'finance.retention_months'), 6);
  n integer;
begin
  update public.loan_applications set income_range_enc = null, income_enc = null, debts_enc = null, membership_enc = null,
    purged_at = now()
  where closed_at is not null and closed_at < now() - make_interval(months => v_months) and purged_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.finance_tick() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $s$select cron.schedule('finance-tick', '20 17 * * *', 'select public.finance_tick()')$s$;
  end if;
end $$;
