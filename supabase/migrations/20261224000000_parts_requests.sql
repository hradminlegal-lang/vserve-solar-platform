-- Prompt 14: parts price requests to suppliers (docs/supplier-rfq.md, data-model.md, screens W8/W9).
-- Payment stays offline. Suppliers never see each other's prices or a buyer's other quotes.
-- Notifications go to an outbox: email now; SMS rows only when the notify.sms.enabled setting is on
-- (owner, 2026-12-21: email only for now, SMS later). The send-notifications Edge Function sends them.

-- ================================================================ notification outbox
insert into public.settings (key, value, description) values
  ('notify.sms.enabled', 'false', 'Also send SMS copies of notifications. Turn on only after an SMS provider is set up.'),
  ('notify.function_url', 'null', 'Address of the send-notifications Edge Function, called every minute by pg_cron.')
on conflict (key) do nothing;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles (id) on delete cascade,
  company_id uuid references public.companies (id) on delete cascade,
  channel text not null check (channel in ('email', 'sms')),
  to_address text not null check (length(to_address) between 3 and 320),
  kind text not null check (length(kind) between 2 and 60),
  subject text not null check (length(subject) between 1 and 200),
  body text not null check (length(body) <= 4000),
  -- Path inside the site, e.g. /w/alpha/parts/<id>; the sender adds SITE_URL.
  link text check (link is null or link ~ '^/[^/]'),
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0,
  last_error text check (length(last_error) <= 500),
  provider_id text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index notifications_pending_idx on public.notifications (created_at) where status in ('pending', 'sending');
create index notifications_profile_idx on public.notifications (profile_id, created_at desc);
alter table public.notifications enable row level security;
create policy notifications_select on public.notifications for select to authenticated
  using (profile_id = auth.uid() or public.is_admin());
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;

create or replace function public.company_display_name(p_company uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(trim(trade_name), ''), legal_name) from public.companies where id = p_company;
$$;
revoke execute on function public.company_display_name(uuid) from public, anon;
grant execute on function public.company_display_name(uuid) to authenticated;

-- One email per member with one of the roles (plus an extra address such as a supplier's quote
-- contact), and SMS copies when switched on. Internal: called by other functions only.
create or replace function public.notify_company(p_company uuid, p_roles public.member_role[], p_kind text,
  p_subject text, p_body text, p_link text, p_extra_email text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer := 0;
  c integer;
begin
  insert into public.notifications (profile_id, company_id, channel, to_address, kind, subject, body, link)
  select distinct on (lower(p.email)) p.id, p_company, 'email', p.email, p_kind, left(p_subject, 200), left(p_body, 4000), p_link
  from public.company_members m join public.profiles p on p.id = m.profile_id
  where m.company_id = p_company and m.role = any (p_roles) and p.email is not null;
  get diagnostics c = row_count;
  n := n + c;
  if p_extra_email is not null and not exists (
    select 1 from public.company_members m join public.profiles p on p.id = m.profile_id
    where m.company_id = p_company and m.role = any (p_roles) and lower(p.email) = lower(p_extra_email)) then
    insert into public.notifications (company_id, channel, to_address, kind, subject, body, link)
    values (p_company, 'email', p_extra_email, p_kind, left(p_subject, 200), left(p_body, 4000), p_link);
    n := n + 1;
  end if;
  if coalesce((select value from public.settings where key = 'notify.sms.enabled'), 'false'::jsonb) = 'true'::jsonb then
    -- SMS: short, no links to private pages beyond the path, no emoji.
    insert into public.notifications (profile_id, company_id, channel, to_address, kind, subject, body, link)
    select distinct on (p.phone_e164) p.id, p_company, 'sms', p.phone_e164, p_kind, left(p_subject, 200),
      left('VServe Solar: ' || p_subject, 300), p_link
    from public.company_members m join public.profiles p on p.id = m.profile_id
    where m.company_id = p_company and m.role = any (p_roles) and p.phone_e164 ~ '^\+639[0-9]{9}$';
    get diagnostics c = row_count;
    n := n + c;
  end if;
  return n;
end $$;
revoke execute on function public.notify_company(uuid, public.member_role[], text, text, text, text, text) from public, anon, authenticated;

-- Sender side (service role only): take a batch, then report each result.
create or replace function public.claim_notifications(p_channels text[], p_limit integer)
returns setof public.notifications
language plpgsql security definer set search_path = '' as $$
begin
  -- Rows stuck in "sending" for 10 minutes (a crashed run) go back to the queue.
  update public.notifications set status = 'pending'
  where status = 'sending' and sent_at is null and created_at < now() - interval '10 minutes'
    and attempts < 5;
  return query
  update public.notifications n set status = 'sending', attempts = n.attempts + 1
  where n.id in (
    select id from public.notifications
    where status = 'pending' and channel = any (p_channels)
    order by created_at limit least(greatest(p_limit, 1), 100)
    for update skip locked)
  returning n.*;
end $$;
revoke execute on function public.claim_notifications(text[], integer) from public, anon, authenticated;
grant execute on function public.claim_notifications(text[], integer) to service_role;

create or replace function public.finish_notification(p_id uuid, p_ok boolean, p_provider_id text, p_error text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications set
    status = case when p_ok then 'sent' when attempts >= 5 then 'failed' else 'pending' end,
    sent_at = case when p_ok then now() else sent_at end,
    provider_id = left(p_provider_id, 200),
    last_error = case when p_ok then null else left(p_error, 500) end
  where id = p_id and status = 'sending';
end $$;
revoke execute on function public.finish_notification(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.finish_notification(uuid, boolean, text, text) to service_role;

-- The cron call carries a random key kept in Supabase Vault; the function checks it here, so no
-- copy of the key lives anywhere else.
create or replace function public.notify_key_ok(p_key text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v text;
begin
  if p_key is null or length(p_key) < 32 then return false; end if;
  if not exists (select 1 from pg_namespace where nspname = 'vault') then return false; end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v using 'notify_cron_key';
  return v is not null and v = p_key;
end $$;
revoke execute on function public.notify_key_ok(text) from public, anon, authenticated;
grant execute on function public.notify_key_ok(text) to service_role;

-- ================================================================ suppliers
-- A company that sells parts: distributors, or installers that also sell. Suggested to buyers only
-- when verified (docs/supplier-rfq.md); buyers can still pick any active supplier.
create or replace function public.ph_regions() returns text[]
language sql immutable set search_path = '' as $$
  select array['NCR', 'CAR', 'I', 'II', 'III', 'IV-A', 'MIMAROPA', 'V', 'VI', 'NIR', 'VII', 'VIII', 'IX', 'X', 'XI',
    'XII', 'XIII', 'BARMM'];
$$;

create table public.supplier_profiles (
  company_id uuid primary key references public.companies (id) on delete cascade,
  active boolean not null default true,
  kind text not null check (kind in ('distributor', 'installer_seller')),
  regions text[] not null default '{}' check (regions <@ public.ph_regions()),
  brands text[] not null default '{}' check (cardinality(brands) <= 60),
  contact_name text check (length(contact_name) <= 120),
  contact_email text check (contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  contact_phone text check (contact_phone ~ '^\+639[0-9]{9}$'),
  updated_at timestamptz not null default now()
);
create trigger supplier_profiles_touch before update on public.supplier_profiles for each row execute function public.touch_updated_at();
alter table public.supplier_profiles enable row level security;
-- Signed-in companies can see the supplier directory (needed to choose suppliers).
create policy supplier_profiles_select on public.supplier_profiles for select to authenticated using (true);
create policy supplier_profiles_write on public.supplier_profiles for all to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_role(company_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.supplier_profiles from anon, authenticated;
grant select, insert, update on public.supplier_profiles to authenticated;

-- Buyers: owner, admin, engineer (docs/supplier-rfq.md). Supplier staff who quote: owner, admin, sales.
create or replace function public.rfq_buyer(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.has_role(p_company, array['owner', 'admin', 'engineer']::public.member_role[]);
$$;
create or replace function public.rfq_seller(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.has_role(p_company, array['owner', 'admin', 'sales']::public.member_role[]);
$$;
revoke execute on function public.rfq_buyer(uuid), public.rfq_seller(uuid) from public, anon;
grant execute on function public.rfq_buyer(uuid), public.rfq_seller(uuid) to authenticated;

-- ================================================================ requests
create table public.supplier_rfqs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  lead_id uuid references public.leads (id) on delete set null,
  design_id uuid references public.designs (id) on delete set null,
  design_version integer,
  title text not null check (length(title) between 3 and 120),
  delivery_address text not null check (length(delivery_address) between 5 and 300),
  delivery_region text not null check (delivery_region = any (public.ph_regions())),
  needed_by date not null,
  deadline timestamptz,
  status text not null default 'draft' check (status in ('draft', 'open', 'awarded', 'closed', 'cancelled')),
  notes text check (length(notes) <= 2000),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  deadline_noticed_at timestamptz
);
create index supplier_rfqs_company_idx on public.supplier_rfqs (company_id, created_at desc);
create trigger supplier_rfqs_touch before update on public.supplier_rfqs for each row execute function public.touch_updated_at();

create table public.supplier_rfq_lines (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references public.supplier_rfqs (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  position integer not null check (position between 1 and 200),
  item text not null check (length(item) between 1 and 160),
  brand text check (length(brand) <= 80),
  category text not null default 'other' check (length(category) <= 30),
  unit text not null check (length(unit) between 1 and 20),
  qty numeric(12, 2) not null check (qty > 0 and qty <= 1000000),
  alternatives_policy text not null default 'same_specs' check (alternatives_policy in ('any', 'same_specs', 'named')),
  allowed_models text check (length(allowed_models) <= 300),
  -- Panels, inverters and batteries: serial numbers recorded at delivery.
  needs_serials boolean not null default false,
  source_key text check (length(source_key) <= 160),
  unique (rfq_id, position),
  check (not needs_serials or qty = trunc(qty))
);

create table public.supplier_rfq_invites (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references public.supplier_rfqs (id) on delete cascade,
  buyer_company_id uuid not null references public.companies (id) on delete cascade,
  supplier_company_id uuid not null references public.companies (id) on delete cascade,
  status text not null default 'invited' check (status in ('invited', 'quoted', 'declined', 'expired')),
  decline_reason text check (length(decline_reason) <= 500),
  invited_at timestamptz not null default now(),
  responded_at timestamptz,
  reminded_at timestamptz,
  unique (rfq_id, supplier_company_id),
  check (buyer_company_id <> supplier_company_id)
);
create index supplier_rfq_invites_supplier_idx on public.supplier_rfq_invites (supplier_company_id, invited_at desc);

create table public.supplier_quotes (
  id uuid primary key default gen_random_uuid(),
  invite_id uuid not null unique references public.supplier_rfq_invites (id) on delete cascade,
  rfq_id uuid not null references public.supplier_rfqs (id) on delete cascade,
  buyer_company_id uuid not null references public.companies (id) on delete cascade,
  supplier_company_id uuid not null references public.companies (id) on delete cascade,
  valid_until date not null,
  delivery_fee_centavos bigint not null check (delivery_fee_centavos between 0 and 100000000000),
  delivery_date date not null,
  notes text check (length(notes) <= 2000),
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.supplier_quote_lines (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.supplier_quotes (id) on delete cascade,
  rfq_line_id uuid not null references public.supplier_rfq_lines (id) on delete cascade,
  buyer_company_id uuid not null references public.companies (id) on delete cascade,
  supplier_company_id uuid not null references public.companies (id) on delete cascade,
  -- Null: this supplier does not offer the line.
  unit_price_centavos bigint check (unit_price_centavos between 0 and 100000000000),
  qty_available numeric(12, 2) not null default 0 check (qty_available >= 0),
  lead_time_days integer check (lead_time_days between 0 and 365),
  alternative text check (length(alternative) <= 300),
  alternative_changes_specs boolean not null default false,
  authorised_channel boolean not null default false,
  warranty_terms text check (length(warranty_terms) <= 300),
  unique (quote_id, rfq_line_id),
  check (alternative is not null or not alternative_changes_specs)
);

create table public.stock_holds (
  id uuid primary key default gen_random_uuid(),
  quote_line_id uuid not null references public.supplier_quote_lines (id) on delete cascade,
  quote_id uuid not null references public.supplier_quotes (id) on delete cascade,
  rfq_id uuid not null references public.supplier_rfqs (id) on delete cascade,
  buyer_company_id uuid not null references public.companies (id) on delete cascade,
  supplier_company_id uuid not null references public.companies (id) on delete cascade,
  status text not null default 'requested' check (status in ('requested', 'confirmed', 'declined', 'lapsed', 'released')),
  requested_at timestamptz not null default now(),
  responded_at timestamptz,
  expires_at timestamptz not null
);
create unique index stock_holds_active_idx on public.stock_holds (quote_line_id) where status in ('requested', 'confirmed');

create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  rfq_id uuid not null references public.supplier_rfqs (id) on delete cascade,
  quote_id uuid not null references public.supplier_quotes (id) on delete cascade,
  buyer_company_id uuid not null references public.companies (id) on delete cascade,
  supplier_company_id uuid not null references public.companies (id) on delete cascade,
  lead_id uuid references public.leads (id) on delete set null,
  status text not null default 'issued' check (status in ('issued', 'dispatched', 'delivered', 'cancelled')),
  items_centavos bigint not null,
  delivery_fee_centavos bigint not null,
  total_centavos bigint not null,
  delivery_address text not null,
  delivery_date date not null,
  payment_status text not null default 'offline' check (payment_status in ('offline', 'paid')),
  payment_note text check (length(payment_note) <= 300),
  tracking text check (length(tracking) <= 300),
  dispatched_at timestamptz,
  delivered_at timestamptz,
  received_by text check (length(received_by) <= 120),
  pod_photo_path text,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (buyer_company_id, number),
  check (total_centavos = items_centavos + delivery_fee_centavos)
);
create trigger purchase_orders_touch before update on public.purchase_orders for each row execute function public.touch_updated_at();
create table public.purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  po_id uuid not null references public.purchase_orders (id) on delete cascade,
  rfq_line_id uuid not null references public.supplier_rfq_lines (id) on delete cascade,
  quote_line_id uuid not null references public.supplier_quote_lines (id) on delete cascade,
  item text not null,
  unit text not null,
  qty numeric(12, 2) not null,
  unit_price_centavos bigint not null,
  line_total_centavos bigint not null,
  alternative text,
  needs_serials boolean not null default false
);
create table public.serials (
  id uuid primary key default gen_random_uuid(),
  po_id uuid not null references public.purchase_orders (id) on delete cascade,
  po_line_id uuid not null references public.purchase_order_lines (id) on delete cascade,
  buyer_company_id uuid not null references public.companies (id) on delete cascade,
  lead_id uuid references public.leads (id) on delete set null,
  item text not null,
  serial text not null check (length(serial) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (po_line_id, serial)
);
create index serials_lead_idx on public.serials (lead_id);

-- ---------------------------------------------------------------- visibility
create or replace function public.can_see_rfq(p_rfq uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.supplier_rfqs r where r.id = p_rfq and (
    public.is_member(r.company_id)
    or (r.status <> 'draft' and exists (select 1 from public.supplier_rfq_invites i
      where i.rfq_id = r.id and public.is_member(i.supplier_company_id)))));
$$;
revoke execute on function public.can_see_rfq(uuid) from public, anon;
grant execute on function public.can_see_rfq(uuid) to authenticated;

alter table public.supplier_rfqs enable row level security;
alter table public.supplier_rfq_lines enable row level security;
alter table public.supplier_rfq_invites enable row level security;
alter table public.supplier_quotes enable row level security;
alter table public.supplier_quote_lines enable row level security;
alter table public.stock_holds enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_lines enable row level security;
alter table public.serials enable row level security;
create policy supplier_rfqs_select on public.supplier_rfqs for select to authenticated using (public.can_see_rfq(id));
create policy supplier_rfq_lines_select on public.supplier_rfq_lines for select to authenticated using (public.can_see_rfq(rfq_id));
-- A supplier sees only its own invite; the buyer sees all of them.
create policy supplier_rfq_invites_select on public.supplier_rfq_invites for select to authenticated
  using (public.is_member(buyer_company_id) or public.is_member(supplier_company_id));
create policy supplier_quotes_select on public.supplier_quotes for select to authenticated
  using (public.is_member(buyer_company_id) or public.is_member(supplier_company_id));
create policy supplier_quote_lines_select on public.supplier_quote_lines for select to authenticated
  using (public.is_member(buyer_company_id) or public.is_member(supplier_company_id));
create policy stock_holds_select on public.stock_holds for select to authenticated
  using (public.is_member(buyer_company_id) or public.is_member(supplier_company_id));
create policy purchase_orders_select on public.purchase_orders for select to authenticated
  using (public.is_member(buyer_company_id) or public.is_member(supplier_company_id));
create policy purchase_order_lines_select on public.purchase_order_lines for select to authenticated
  using (exists (select 1 from public.purchase_orders p where p.id = po_id
    and (public.is_member(p.buyer_company_id) or public.is_member(p.supplier_company_id))));
create policy serials_select on public.serials for select to authenticated
  using (exists (select 1 from public.purchase_orders p where p.id = po_id
    and (public.is_member(p.buyer_company_id) or public.is_member(p.supplier_company_id))));
revoke all on public.supplier_rfqs, public.supplier_rfq_lines, public.supplier_rfq_invites, public.supplier_quotes,
  public.supplier_quote_lines, public.stock_holds, public.purchase_orders, public.purchase_order_lines, public.serials
  from anon, authenticated;
grant select on public.supplier_rfqs, public.supplier_rfq_lines, public.supplier_rfq_invites, public.supplier_quotes,
  public.supplier_quote_lines, public.stock_holds, public.purchase_orders, public.purchase_order_lines, public.serials
  to authenticated;

-- ---------------------------------------------------------------- buyer: draft and send
-- p: {company_id, title, lead_id?, design_id?, design_version?, delivery_address, delivery_region, needed_by, notes,
--     lines: [{item, brand, category, unit, qty, alternatives_policy, allowed_models, needs_serials, source_key}]}
create or replace function public.save_rfq(p_rfq uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.supplier_rfqs;
  v_company uuid;
  v_design uuid := nullif(p ->> 'design_id', '')::uuid;
  v_version integer := nullif(p ->> 'design_version', '')::integer;
  v_lead uuid := nullif(p ->> 'lead_id', '')::uuid;
  v_id uuid;
  v_lines jsonb := coalesce(p -> 'lines', '[]');
begin
  if p_rfq is null then
    v_company := (p ->> 'company_id')::uuid;
  else
    select * into r from public.supplier_rfqs where id = p_rfq for update;
    if r.id is null or not public.is_member(r.company_id) then raise exception 'request not found' using errcode = 'P0002'; end if;
    if r.status <> 'draft' then raise exception 'request already sent' using errcode = '55000'; end if;
    v_company := r.company_id;
  end if;
  if not public.rfq_buyer(v_company) then
    raise exception 'only the owner, an admin or an engineer can request parts prices' using errcode = '42501';
  end if;
  if jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) not between 1 and 200 then
    raise exception 'add 1 to 200 lines' using errcode = '23514';
  end if;
  if (p ->> 'needed_by')::date < (now() at time zone 'Asia/Manila')::date then
    raise exception 'needed-by date is in the past' using errcode = '23514';
  end if;
  if v_design is not null then
    select d.lead_id into v_lead from public.designs d where d.id = v_design and d.company_id = v_company;
    if not found or not exists (select 1 from public.design_versions where design_id = v_design and version = v_version) then
      raise exception 'design not found' using errcode = 'P0002';
    end if;
  elsif v_lead is not null and not exists (select 1 from public.leads where id = v_lead and company_id = v_company) then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;
  if p_rfq is null then
    insert into public.supplier_rfqs (company_id, lead_id, design_id, design_version, title, delivery_address, delivery_region,
      needed_by, notes)
    values (v_company, v_lead, v_design, case when v_design is null then null else v_version end, trim(p ->> 'title'),
      trim(p ->> 'delivery_address'), p ->> 'delivery_region', (p ->> 'needed_by')::date, nullif(trim(p ->> 'notes'), ''))
    returning id into v_id;
  else
    v_id := p_rfq;
    update public.supplier_rfqs set title = trim(p ->> 'title'), delivery_address = trim(p ->> 'delivery_address'),
      delivery_region = p ->> 'delivery_region', needed_by = (p ->> 'needed_by')::date, notes = nullif(trim(p ->> 'notes'), '')
    where id = v_id;
    delete from public.supplier_rfq_lines where rfq_id = v_id;
  end if;
  insert into public.supplier_rfq_lines (rfq_id, company_id, position, item, brand, category, unit, qty,
    alternatives_policy, allowed_models, needs_serials, source_key)
  select v_id, v_company, o.ord::integer, trim(l ->> 'item'), nullif(trim(l ->> 'brand'), ''), coalesce(nullif(l ->> 'category', ''), 'other'),
    trim(l ->> 'unit'), (l ->> 'qty')::numeric, coalesce(nullif(l ->> 'alternatives_policy', ''), 'same_specs'),
    nullif(trim(l ->> 'allowed_models'), ''), coalesce((l ->> 'needs_serials')::boolean, false), nullif(l ->> 'source_key', '')
  from jsonb_array_elements(v_lines) with ordinality as o(l, ord);
  return v_id;
end $$;
revoke execute on function public.save_rfq(uuid, jsonb) from public, anon;
grant execute on function public.save_rfq(uuid, jsonb) to authenticated;

-- Suppliers to choose from: every active supplier except the caller's company, with whether it
-- covers the region, how many asked brands it lists, and whether it is suggested (verified too).
create or replace function public.supplier_directory(p_rfq uuid)
returns table (company_id uuid, name text, slug text, kind text, verification_level text, covers_region boolean,
  brand_matches integer, suggested boolean, regions text[], brands text[])
language plpgsql stable security definer set search_path = '' as $$
declare
  r public.supplier_rfqs;
  v_brands text[];
begin
  select * into r from public.supplier_rfqs where id = p_rfq;
  if r.id is null or not public.is_member(r.company_id) then return; end if;
  select coalesce(array_agg(distinct lower(brand)) filter (where brand is not null), '{}') into v_brands
  from public.supplier_rfq_lines where rfq_id = r.id;
  return query
    select s.company_id, public.company_display_name(c.id), c.slug, s.kind, c.verification_level::text,
      r.delivery_region = any (s.regions),
      (select count(*)::integer from unnest(s.brands) b where lower(b) = any (v_brands)),
      r.delivery_region = any (s.regions) and c.verification_level <> 'unverified'
        and (cardinality(v_brands) = 0 or exists (select 1 from unnest(s.brands) b where lower(b) = any (v_brands))),
      s.regions, s.brands
    from public.supplier_profiles s join public.companies c on c.id = s.company_id
    where s.active and s.company_id <> r.company_id
    order by 8 desc, 7 desc, 2;
end $$;
revoke execute on function public.supplier_directory(uuid) from public, anon;
grant execute on function public.supplier_directory(uuid) to authenticated;

create or replace function public.send_rfq(p_rfq uuid, p_suppliers uuid[], p_deadline timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.supplier_rfqs;
  s uuid;
  v_buyer text;
begin
  select * into r from public.supplier_rfqs where id = p_rfq for update;
  if r.id is null or not public.is_member(r.company_id) then raise exception 'request not found' using errcode = 'P0002'; end if;
  if not public.rfq_buyer(r.company_id) then
    raise exception 'only the owner, an admin or an engineer can request parts prices' using errcode = '42501';
  end if;
  if r.status <> 'draft' then raise exception 'request already sent' using errcode = '55000'; end if;
  if cardinality(p_suppliers) is null or (select count(distinct x) from unnest(p_suppliers) x) not between 2 and 8 then
    raise exception 'choose 2 to 8 suppliers' using errcode = '23514';
  end if;
  if p_deadline < now() + interval '2 hours' or p_deadline > now() + interval '14 days' then
    raise exception 'deadline must be 2 hours to 14 days from now' using errcode = '23514';
  end if;
  if exists (select 1 from unnest(p_suppliers) x where x = r.company_id
      or not exists (select 1 from public.supplier_profiles sp where sp.company_id = x and sp.active)) then
    raise exception 'not a supplier' using errcode = '23514';
  end if;
  update public.supplier_rfqs set status = 'open', deadline = p_deadline, sent_at = now() where id = r.id;
  v_buyer := public.company_display_name(r.company_id);
  foreach s in array (select array_agg(distinct x) from unnest(p_suppliers) x) loop
    insert into public.supplier_rfq_invites (rfq_id, buyer_company_id, supplier_company_id) values (r.id, r.company_id, s);
    perform public.notify_company(s, array['owner', 'admin', 'sales']::public.member_role[], 'rfq_new',
      'New parts price request from ' || v_buyer,
      v_buyer || ' asks for prices on "' || r.title || '" (' || (select count(*) from public.supplier_rfq_lines where rfq_id = r.id)
        || ' lines), delivery in region ' || r.delivery_region || ' by ' || to_char(r.needed_by, 'Mon DD, YYYY')
        || '. Answer by ' || to_char(p_deadline at time zone 'Asia/Manila', 'Mon DD, YYYY HH12:MI AM') || ' Manila time.',
      '/w/' || (select slug from public.companies where id = s) || '/supplier',
      (select contact_email from public.supplier_profiles where company_id = s));
  end loop;
end $$;
revoke execute on function public.send_rfq(uuid, uuid[], timestamptz) from public, anon;
grant execute on function public.send_rfq(uuid, uuid[], timestamptz) to authenticated;

create or replace function public.cancel_rfq(p_rfq uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.supplier_rfqs;
  i record;
begin
  select * into r from public.supplier_rfqs where id = p_rfq for update;
  if r.id is null or not public.is_member(r.company_id) then raise exception 'request not found' using errcode = 'P0002'; end if;
  if not public.rfq_buyer(r.company_id) then
    raise exception 'only the owner, an admin or an engineer can request parts prices' using errcode = '42501';
  end if;
  if r.status not in ('draft', 'open') then raise exception 'request already awarded' using errcode = '55000'; end if;
  update public.supplier_rfqs set status = 'cancelled' where id = r.id;
  update public.stock_holds set status = 'released', responded_at = coalesce(responded_at, now())
  where rfq_id = r.id and status in ('requested', 'confirmed');
  for i in select supplier_company_id from public.supplier_rfq_invites where rfq_id = r.id and status <> 'declined' loop
    perform public.notify_company(i.supplier_company_id, array['owner', 'admin', 'sales']::public.member_role[], 'rfq_cancelled',
      'Price request cancelled: ' || r.title, public.company_display_name(r.company_id) || ' cancelled this request. Any stock holds are released.',
      null, (select contact_email from public.supplier_profiles where company_id = i.supplier_company_id));
  end loop;
end $$;
revoke execute on function public.cancel_rfq(uuid) from public, anon;
grant execute on function public.cancel_rfq(uuid) to authenticated;

-- ---------------------------------------------------------------- supplier: quote or decline
-- p: {valid_until, delivery_fee_centavos, delivery_date, notes, lines: [{rfq_line_id, unit_price_centavos (null = not offered),
--     qty_available, lead_time_days, alternative, alternative_changes_specs, authorised_channel, warranty_terms}]}
create or replace function public.submit_supplier_quote(p_invite uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  i public.supplier_rfq_invites;
  r public.supplier_rfqs;
  v_quote uuid;
  v_lines jsonb := coalesce(p -> 'lines', '[]');
begin
  select * into i from public.supplier_rfq_invites where id = p_invite for update;
  if i.id is null or not public.is_member(i.supplier_company_id) then raise exception 'request not found' using errcode = 'P0002'; end if;
  if not public.rfq_seller(i.supplier_company_id) then
    raise exception 'only the owner, an admin or sales can quote' using errcode = '42501';
  end if;
  select * into r from public.supplier_rfqs where id = i.rfq_id;
  if r.status <> 'open' or i.status not in ('invited', 'quoted') or r.deadline < now() then
    raise exception 'this request is closed' using errcode = '55000';
  end if;
  if exists (select 1 from public.stock_holds where quote_id = (select id from public.supplier_quotes where invite_id = i.id)
      and status in ('requested', 'confirmed')) then
    raise exception 'a stock hold is active on this quote' using errcode = '55000';
  end if;
  if (p ->> 'valid_until')::date < (now() at time zone 'Asia/Manila')::date
      or (p ->> 'delivery_date')::date < (now() at time zone 'Asia/Manila')::date then
    raise exception 'dates must be today or later' using errcode = '23514';
  end if;
  if jsonb_typeof(v_lines) <> 'array'
      or exists (select 1 from jsonb_array_elements(v_lines) l
        where not exists (select 1 from public.supplier_rfq_lines rl where rl.id = (l ->> 'rfq_line_id')::uuid and rl.rfq_id = r.id))
      or (select count(distinct l ->> 'rfq_line_id') from jsonb_array_elements(v_lines) l) <> jsonb_array_length(v_lines) then
    raise exception 'lines do not match the request' using errcode = '23514';
  end if;
  if not exists (select 1 from jsonb_array_elements(v_lines) l where nullif(l ->> 'unit_price_centavos', '') is not null) then
    raise exception 'price at least one line, or decline' using errcode = '23514';
  end if;
  insert into public.supplier_quotes (invite_id, rfq_id, buyer_company_id, supplier_company_id, valid_until, delivery_fee_centavos,
    delivery_date, notes)
  values (i.id, r.id, r.company_id, i.supplier_company_id, (p ->> 'valid_until')::date, coalesce((p ->> 'delivery_fee_centavos')::bigint, 0),
    (p ->> 'delivery_date')::date, nullif(trim(p ->> 'notes'), ''))
  on conflict (invite_id) do update set valid_until = excluded.valid_until, delivery_fee_centavos = excluded.delivery_fee_centavos,
    delivery_date = excluded.delivery_date, notes = excluded.notes, updated_at = now()
  returning id into v_quote;
  delete from public.supplier_quote_lines where quote_id = v_quote;
  insert into public.supplier_quote_lines (quote_id, rfq_line_id, buyer_company_id, supplier_company_id, unit_price_centavos,
    qty_available, lead_time_days, alternative, alternative_changes_specs, authorised_channel, warranty_terms)
  select v_quote, (l ->> 'rfq_line_id')::uuid, r.company_id, i.supplier_company_id, nullif(l ->> 'unit_price_centavos', '')::bigint,
    coalesce(nullif(l ->> 'qty_available', '')::numeric, 0), nullif(l ->> 'lead_time_days', '')::integer,
    nullif(trim(l ->> 'alternative'), ''),
    coalesce((l ->> 'alternative_changes_specs')::boolean, false) and nullif(trim(l ->> 'alternative'), '') is not null,
    coalesce((l ->> 'authorised_channel')::boolean, false), nullif(trim(l ->> 'warranty_terms'), '')
  from jsonb_array_elements(v_lines) l;
  update public.supplier_rfq_invites set status = 'quoted', responded_at = coalesce(responded_at, now()) where id = i.id;
  perform public.notify_company(r.company_id, array['owner', 'admin', 'engineer']::public.member_role[], 'rfq_quote',
    'Quote received for ' || r.title, public.company_display_name(i.supplier_company_id) || ' sent prices for "' || r.title || '".',
    '/w/' || (select slug from public.companies where id = r.company_id) || '/parts/' || r.id);
  return v_quote;
end $$;
revoke execute on function public.submit_supplier_quote(uuid, jsonb) from public, anon;
grant execute on function public.submit_supplier_quote(uuid, jsonb) to authenticated;

create or replace function public.decline_rfq_invite(p_invite uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  i public.supplier_rfq_invites;
  r public.supplier_rfqs;
begin
  select * into i from public.supplier_rfq_invites where id = p_invite for update;
  if i.id is null or not public.is_member(i.supplier_company_id) then raise exception 'request not found' using errcode = 'P0002'; end if;
  if not public.rfq_seller(i.supplier_company_id) then
    raise exception 'only the owner, an admin or sales can quote' using errcode = '42501';
  end if;
  select * into r from public.supplier_rfqs where id = i.rfq_id;
  if r.status <> 'open' or i.status not in ('invited', 'quoted') then raise exception 'this request is closed' using errcode = '55000'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'give a reason' using errcode = '23514'; end if;
  update public.supplier_rfq_invites set status = 'declined', decline_reason = trim(p_reason), responded_at = now() where id = i.id;
  update public.stock_holds set status = 'released', responded_at = now()
  where quote_id in (select id from public.supplier_quotes where invite_id = i.id) and status in ('requested', 'confirmed');
  perform public.notify_company(r.company_id, array['owner', 'admin', 'engineer']::public.member_role[], 'rfq_declined',
    public.company_display_name(i.supplier_company_id) || ' declined ' || r.title, 'Reason: ' || trim(p_reason),
    '/w/' || (select slug from public.companies where id = r.company_id) || '/parts/' || r.id);
end $$;
revoke execute on function public.decline_rfq_invite(uuid, text) from public, anon;
grant execute on function public.decline_rfq_invite(uuid, text) to authenticated;

-- ---------------------------------------------------------------- stock holds (72 hours)
create or replace function public.request_stock_hold(p_quote uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  q public.supplier_quotes;
  r public.supplier_rfqs;
  n integer;
begin
  select * into q from public.supplier_quotes where id = p_quote;
  if q.id is null or not public.is_member(q.buyer_company_id) then raise exception 'quote not found' using errcode = 'P0002'; end if;
  if not public.rfq_buyer(q.buyer_company_id) then
    raise exception 'only the owner, an admin or an engineer can request parts prices' using errcode = '42501';
  end if;
  select * into r from public.supplier_rfqs where id = q.rfq_id;
  if r.status <> 'open' then raise exception 'request already awarded' using errcode = '55000'; end if;
  if q.valid_until < (now() at time zone 'Asia/Manila')::date then raise exception 'this quote has expired' using errcode = '55000'; end if;
  insert into public.stock_holds (quote_line_id, quote_id, rfq_id, buyer_company_id, supplier_company_id, expires_at)
  select ql.id, q.id, q.rfq_id, q.buyer_company_id, q.supplier_company_id, now() + interval '72 hours'
  from public.supplier_quote_lines ql
  where ql.quote_id = q.id and ql.unit_price_centavos is not null and ql.qty_available > 0
    and not exists (select 1 from public.stock_holds h where h.quote_line_id = ql.id and h.status in ('requested', 'confirmed'));
  get diagnostics n = row_count;
  if n = 0 then raise exception 'nothing to hold' using errcode = '55000'; end if;
  perform public.notify_company(q.supplier_company_id, array['owner', 'admin', 'sales']::public.member_role[], 'hold_requested',
    public.company_display_name(q.buyer_company_id) || ' asks you to hold stock for ' || r.title,
    'Please confirm or decline the hold. It lapses on its own after 72 hours.',
    '/w/' || (select slug from public.companies where id = q.supplier_company_id) || '/supplier/' || q.invite_id,
    (select contact_email from public.supplier_profiles where company_id = q.supplier_company_id));
  return n;
end $$;
revoke execute on function public.request_stock_hold(uuid) from public, anon;
grant execute on function public.request_stock_hold(uuid) to authenticated;

create or replace function public.respond_stock_hold(p_quote uuid, p_confirm boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  q public.supplier_quotes;
  n integer;
begin
  select * into q from public.supplier_quotes where id = p_quote;
  if q.id is null or not public.is_member(q.supplier_company_id) then raise exception 'quote not found' using errcode = 'P0002'; end if;
  if not public.rfq_seller(q.supplier_company_id) then
    raise exception 'only the owner, an admin or sales can quote' using errcode = '42501';
  end if;
  update public.stock_holds set status = case when p_confirm then 'confirmed' else 'declined' end, responded_at = now()
  where quote_id = q.id and status = 'requested' and expires_at > now();
  get diagnostics n = row_count;
  if n = 0 then raise exception 'no hold to answer' using errcode = '55000'; end if;
  perform public.notify_company(q.buyer_company_id, array['owner', 'admin', 'engineer']::public.member_role[], 'hold_answered',
    public.company_display_name(q.supplier_company_id) || case when p_confirm then ' is holding the stock' else ' cannot hold the stock' end,
    case when p_confirm then 'The hold ends ' || to_char((select max(expires_at) from public.stock_holds where quote_id = q.id and status = 'confirmed')
      at time zone 'Asia/Manila', 'Mon DD, HH12:MI AM') || ' Manila time unless you award first.'
      else 'You can still award this quote; stock is not reserved.' end,
    '/w/' || (select slug from public.companies where id = q.buyer_company_id) || '/parts/' || q.rfq_id);
  return n;
end $$;
revoke execute on function public.respond_stock_hold(uuid, boolean) from public, anon;
grant execute on function public.respond_stock_hold(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- award (split allowed) and purchase orders
-- p_choices: [{rfq_line_id, quote_line_id, confirm_alternative}]
create or replace function public.award_rfq(p_rfq uuid, p_choices jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r public.supplier_rfqs;
  c record;
  s record;
  v_po uuid;
  v_items bigint;
  v_n integer := 0;
  v_year text := to_char(now() at time zone 'Asia/Manila', 'YYYY');
  v_seq integer;
  v_slug text;
begin
  select * into r from public.supplier_rfqs where id = p_rfq for update;
  if r.id is null or not public.is_member(r.company_id) then raise exception 'request not found' using errcode = 'P0002'; end if;
  if not public.rfq_buyer(r.company_id) then
    raise exception 'only the owner, an admin or an engineer can request parts prices' using errcode = '42501';
  end if;
  if r.status <> 'open' then raise exception 'request already awarded' using errcode = '55000'; end if;
  if jsonb_typeof(p_choices) <> 'array' or jsonb_array_length(p_choices) = 0 then
    raise exception 'choose a supplier for at least one line' using errcode = '23514';
  end if;
  create temp table if not exists pg_temp.award_pick (rfq_line_id uuid, quote_line_id uuid, quote_id uuid, supplier uuid,
    qty numeric, unit_price bigint, item text, unit text, alternative text, needs_serials boolean) on commit drop;
  delete from pg_temp.award_pick;
  for c in
    select (x ->> 'rfq_line_id')::uuid as rfq_line_id, (x ->> 'quote_line_id')::uuid as quote_line_id,
      coalesce((x ->> 'confirm_alternative')::boolean, false) as confirm
    from jsonb_array_elements(p_choices) x
  loop
    if exists (select 1 from pg_temp.award_pick where rfq_line_id = c.rfq_line_id) then
      raise exception 'one supplier per line' using errcode = '23514';
    end if;
    insert into pg_temp.award_pick
    select rl.id, ql.id, q.id, q.supplier_company_id, rl.qty, ql.unit_price_centavos, rl.item, rl.unit, ql.alternative, rl.needs_serials
    from public.supplier_rfq_lines rl
    join public.supplier_quote_lines ql on ql.rfq_line_id = rl.id
    join public.supplier_quotes q on q.id = ql.quote_id
    join public.supplier_rfq_invites i on i.id = q.invite_id
    where rl.id = c.rfq_line_id and rl.rfq_id = r.id and ql.id = c.quote_line_id and i.status = 'quoted';
    if not found then raise exception 'choice does not match the request' using errcode = '23514'; end if;
    if (select unit_price from pg_temp.award_pick where rfq_line_id = c.rfq_line_id) is null then
      raise exception 'that supplier did not price this line' using errcode = '23514';
    end if;
    if exists (select 1 from public.supplier_quotes q where q.id = (select quote_id from pg_temp.award_pick where rfq_line_id = c.rfq_line_id)
        and q.valid_until < (now() at time zone 'Asia/Manila')::date) then
      raise exception 'this quote has expired' using errcode = '55000';
    end if;
    if (select alternative from pg_temp.award_pick where rfq_line_id = c.rfq_line_id) is not null and not c.confirm then
      raise exception 'confirm each alternative before awarding' using errcode = '23514';
    end if;
    -- A spec-changing alternative on a signed design needs a newer signed version first.
    if exists (select 1 from public.supplier_quote_lines where id = c.quote_line_id and alternative_changes_specs)
        and r.design_id is not null
        and exists (select 1 from public.design_versions where design_id = r.design_id and version = r.design_version and signed_off_at is not null)
        and not exists (select 1 from public.design_versions where design_id = r.design_id and version > r.design_version and signed_off_at is not null) then
      raise exception 'alternative changes a signed design' using errcode = '23514';
    end if;
  end loop;

  perform pg_advisory_xact_lock(hashtext('po:' || r.company_id::text));
  v_slug := (select slug from public.companies where id = r.company_id);
  for s in select supplier, quote_id from pg_temp.award_pick group by supplier, quote_id loop
    v_seq := (select count(*) + 1 from public.purchase_orders where buyer_company_id = r.company_id and number like 'PO-' || v_year || '-%');
    select coalesce(sum(round(qty * unit_price)), 0)::bigint into v_items from pg_temp.award_pick where supplier = s.supplier;
    insert into public.purchase_orders (number, rfq_id, quote_id, buyer_company_id, supplier_company_id, lead_id, items_centavos,
      delivery_fee_centavos, total_centavos, delivery_address, delivery_date)
    select 'PO-' || v_year || '-' || lpad(v_seq::text, 4, '0'), r.id, q.id, r.company_id, s.supplier, r.lead_id, v_items,
      q.delivery_fee_centavos, v_items + q.delivery_fee_centavos, r.delivery_address, q.delivery_date
    from public.supplier_quotes q where q.id = s.quote_id
    returning id into v_po;
    insert into public.purchase_order_lines (po_id, rfq_line_id, quote_line_id, item, unit, qty, unit_price_centavos, line_total_centavos,
      alternative, needs_serials)
    select v_po, rfq_line_id, quote_line_id, item, unit, qty, unit_price, round(qty * unit_price)::bigint, alternative, needs_serials
    from pg_temp.award_pick where supplier = s.supplier;
    perform public.notify_company(s.supplier, array['owner', 'admin', 'sales']::public.member_role[], 'po_issued',
      'Purchase order from ' || public.company_display_name(r.company_id),
      public.company_display_name(r.company_id) || ' awarded you lines of "' || r.title || '". Open the purchase order to see the lines and delivery address.',
      '/w/' || (select slug from public.companies where id = s.supplier) || '/parts/po/' || v_po,
      (select contact_email from public.supplier_profiles where company_id = s.supplier));
    v_n := v_n + 1;
  end loop;
  -- Suppliers who quoted but won nothing.
  for s in select i.supplier_company_id as supplier from public.supplier_rfq_invites i
    where i.rfq_id = r.id and i.status = 'quoted' and i.supplier_company_id not in (select supplier from pg_temp.award_pick) loop
    perform public.notify_company(s.supplier, array['owner', 'admin', 'sales']::public.member_role[], 'rfq_not_awarded',
      'Not awarded: ' || r.title, public.company_display_name(r.company_id) || ' chose other offers this time. Thank you for quoting.',
      null, (select contact_email from public.supplier_profiles where company_id = s.supplier));
  end loop;
  update public.supplier_rfqs set status = 'awarded' where id = r.id;
  update public.stock_holds set status = 'released', responded_at = coalesce(responded_at, now())
  where rfq_id = r.id and status in ('requested', 'confirmed');
  return v_n;
end $$;
revoke execute on function public.award_rfq(uuid, jsonb) from public, anon;
grant execute on function public.award_rfq(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- fulfilment
create or replace function public.dispatch_po(p_po uuid, p_tracking text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.purchase_orders;
begin
  select * into o from public.purchase_orders where id = p_po for update;
  if o.id is null or not public.is_member(o.supplier_company_id) then raise exception 'order not found' using errcode = 'P0002'; end if;
  if not public.rfq_seller(o.supplier_company_id) then
    raise exception 'only the owner, an admin or sales can quote' using errcode = '42501';
  end if;
  if o.status <> 'issued' then raise exception 'order already dispatched' using errcode = '55000'; end if;
  update public.purchase_orders set status = 'dispatched', dispatched_at = now(), tracking = nullif(trim(p_tracking), '') where id = o.id;
  perform public.notify_company(o.buyer_company_id, array['owner', 'admin', 'engineer']::public.member_role[], 'po_dispatched',
    o.number || ' is on its way', public.company_display_name(o.supplier_company_id) || ' dispatched the order.'
      || coalesce(' Tracking: ' || nullif(trim(p_tracking), ''), ''),
    '/w/' || (select slug from public.companies where id = o.buyer_company_id) || '/parts/po/' || o.id);
end $$;
revoke execute on function public.dispatch_po(uuid, text) from public, anon;
grant execute on function public.dispatch_po(uuid, text) to authenticated;

-- Buyer confirms delivery: who received it, a photo, and the serial numbers of panels, inverters
-- and batteries (one per unit). Serials are linked to the project (lead).
create or replace function public.confirm_po_delivery(p_po uuid, p_received_by text, p_photo_path text, p_serials jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.purchase_orders;
  l record;
  v_list text[];
begin
  select * into o from public.purchase_orders where id = p_po for update;
  if o.id is null or not public.is_member(o.buyer_company_id) then raise exception 'order not found' using errcode = 'P0002'; end if;
  if not public.rfq_buyer(o.buyer_company_id) then
    raise exception 'only the owner, an admin or an engineer can request parts prices' using errcode = '42501';
  end if;
  if o.status not in ('issued', 'dispatched') then raise exception 'order already delivered' using errcode = '55000'; end if;
  if length(trim(coalesce(p_received_by, ''))) < 2 then raise exception 'write who received the delivery' using errcode = '23514'; end if;
  if p_photo_path is null or p_photo_path not like 'po/' || o.id || '/%' then
    raise exception 'add a photo of the delivery' using errcode = '23514';
  end if;
  for l in select * from public.purchase_order_lines where po_id = o.id and needs_serials loop
    select coalesce(array_agg(distinct trim(x)) filter (where trim(x) <> ''), '{}') into v_list
    from jsonb_array_elements_text(coalesce(p_serials -> l.id::text, '[]')) x;
    if cardinality(v_list) <> l.qty::integer then
      raise exception 'enter % serial numbers for %', l.qty::integer, l.item using errcode = '23514';
    end if;
    insert into public.serials (po_id, po_line_id, buyer_company_id, lead_id, item, serial)
    select o.id, l.id, o.buyer_company_id, o.lead_id, l.item, s from unnest(v_list) s;
  end loop;
  update public.purchase_orders set status = 'delivered', delivered_at = now(), received_by = trim(p_received_by),
    pod_photo_path = p_photo_path where id = o.id;
  if not exists (select 1 from public.purchase_orders where rfq_id = o.rfq_id and status not in ('delivered', 'cancelled')) then
    update public.supplier_rfqs set status = 'closed' where id = o.rfq_id;
  end if;
  perform public.notify_company(o.supplier_company_id, array['owner', 'admin', 'sales']::public.member_role[], 'po_delivered',
    o.number || ' delivered', public.company_display_name(o.buyer_company_id) || ' confirmed delivery (received by ' || trim(p_received_by) || ').',
    '/w/' || (select slug from public.companies where id = o.supplier_company_id) || '/parts/po/' || o.id,
    (select contact_email from public.supplier_profiles where company_id = o.supplier_company_id));
end $$;
revoke execute on function public.confirm_po_delivery(uuid, text, text, jsonb) from public, anon;
grant execute on function public.confirm_po_delivery(uuid, text, text, jsonb) to authenticated;

-- Offline payment (bank transfer or terms) recorded by the buyer.
create or replace function public.mark_po_paid(p_po uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.purchase_orders;
begin
  select * into o from public.purchase_orders where id = p_po for update;
  if o.id is null or not public.is_member(o.buyer_company_id) then raise exception 'order not found' using errcode = 'P0002'; end if;
  if not public.has_role(o.buyer_company_id, array['owner', 'admin']::public.member_role[]) then
    raise exception 'only the owner or an admin can record payments' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'write the payment reference' using errcode = '23514'; end if;
  update public.purchase_orders set payment_status = 'paid', payment_note = trim(p_note) where id = o.id;
end $$;
revoke execute on function public.mark_po_paid(uuid, text) from public, anon;
grant execute on function public.mark_po_paid(uuid, text) to authenticated;

-- ---------------------------------------------------------------- supplier metrics (shown to buyers)
create or replace function public.supplier_metrics(p_supplier uuid)
returns table (invites integer, quotes integer, response_hours numeric, awards integer, award_pct numeric,
  delivered integer, on_time_pct numeric)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*)::integer from public.supplier_rfq_invites where supplier_company_id = p_supplier),
    (select count(*)::integer from public.supplier_rfq_invites where supplier_company_id = p_supplier and status = 'quoted'),
    (select round(avg(extract(epoch from responded_at - invited_at) / 3600)::numeric, 1)
       from public.supplier_rfq_invites where supplier_company_id = p_supplier and responded_at is not null),
    (select count(distinct rfq_id)::integer from public.purchase_orders where supplier_company_id = p_supplier),
    (select case when count(*) = 0 then null else round(100.0 * count(*) filter (where exists (
        select 1 from public.purchase_orders po where po.rfq_id = i.rfq_id and po.supplier_company_id = p_supplier)) / count(*), 0) end
       from public.supplier_rfq_invites i where i.supplier_company_id = p_supplier and i.status = 'quoted'),
    (select count(*)::integer from public.purchase_orders where supplier_company_id = p_supplier and status = 'delivered'),
    (select case when count(*) = 0 then null
       else round(100.0 * count(*) filter (where (delivered_at at time zone 'Asia/Manila')::date <= delivery_date) / count(*), 0) end
       from public.purchase_orders where supplier_company_id = p_supplier and status = 'delivered');
$$;
revoke execute on function public.supplier_metrics(uuid) from public, anon;
grant execute on function public.supplier_metrics(uuid) to authenticated;

-- ---------------------------------------------------------------- timers
create or replace function public.parts_tick() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  n integer := 0;
begin
  -- Reminders 12 hours before the deadline to suppliers that have not answered.
  for r in select i.id, i.supplier_company_id, q.title, q.deadline from public.supplier_rfq_invites i
    join public.supplier_rfqs q on q.id = i.rfq_id
    where q.status = 'open' and i.status = 'invited' and i.reminded_at is null
      and q.deadline between now() and now() + interval '12 hours' for update of i loop
    update public.supplier_rfq_invites set reminded_at = now() where id = r.id;
    perform public.notify_company(r.supplier_company_id, array['owner', 'admin', 'sales']::public.member_role[], 'rfq_reminder',
      'Reminder: prices for ' || r.title || ' are due soon',
      'Answer by ' || to_char(r.deadline at time zone 'Asia/Manila', 'Mon DD, HH12:MI AM') || ' Manila time, or decline.',
      '/w/' || (select slug from public.companies where id = r.supplier_company_id) || '/supplier',
      (select contact_email from public.supplier_profiles where company_id = r.supplier_company_id));
    n := n + 1;
  end loop;
  -- Deadline passed: unanswered invites expire; the buyer hears once.
  for r in select * from public.supplier_rfqs where status = 'open' and deadline < now() and deadline_noticed_at is null for update loop
    update public.supplier_rfq_invites set status = 'expired' where rfq_id = r.id and status = 'invited';
    update public.supplier_rfqs set deadline_noticed_at = now() where id = r.id;
    perform public.notify_company(r.company_id, array['owner', 'admin', 'engineer']::public.member_role[], 'rfq_deadline',
      'Deadline passed: ' || r.title,
      (select count(*) from public.supplier_rfq_invites where rfq_id = r.id and status = 'quoted') || ' of '
        || (select count(*) from public.supplier_rfq_invites where rfq_id = r.id) || ' suppliers sent prices. Compare and award.',
      '/w/' || (select slug from public.companies where id = r.company_id) || '/parts/' || r.id);
    n := n + 1;
  end loop;
  -- Holds lapse after 72 hours.
  for r in select quote_id, buyer_company_id, supplier_company_id, rfq_id from public.stock_holds
    where status in ('requested', 'confirmed') and expires_at < now() group by 1, 2, 3, 4 loop
    update public.stock_holds set status = 'lapsed' where quote_id = r.quote_id and status in ('requested', 'confirmed') and expires_at < now();
    perform public.notify_company(r.buyer_company_id, array['owner', 'admin', 'engineer']::public.member_role[], 'hold_lapsed',
      'Stock hold ended: ' || public.company_display_name(r.supplier_company_id),
      'The 72-hour hold ended. The supplier may sell the stock to others.',
      '/w/' || (select slug from public.companies where id = r.buyer_company_id) || '/parts/' || r.rfq_id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.parts_tick() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $s$select cron.schedule('parts-tick', '*/5 * * * *', 'select public.parts_tick()')$s$;
    if exists (select 1 from pg_available_extensions where name = 'pg_net') then
      create extension if not exists pg_net;
      -- Calls send-notifications every minute once its address is in settings and a key is in Vault.
      execute $s$select cron.schedule('send-notifications', '* * * * *', $c$
        select net.http_post(
          url := (select value #>> '{}' from public.settings where key = 'notify.function_url'),
          headers := jsonb_build_object('content-type', 'application/json', 'x-cron-key',
            (select decrypted_secret from vault.decrypted_secrets where name = 'notify_cron_key')),
          body := '{}'::jsonb)
        where (select value #>> '{}' from public.settings where key = 'notify.function_url') is not null
          and exists (select 1 from vault.decrypted_secrets where name = 'notify_cron_key')
          and exists (select 1 from public.notifications where status = 'pending')
      $c$)$s$;
    end if;
  end if;
  if exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'vault' and c.relname = 'secrets') then
    -- A random key, made here and never shown anywhere.
    execute $s$select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'notify_cron_key',
      'Key for the send-notifications cron call')
      where not exists (select 1 from vault.secrets where name = 'notify_cron_key')$s$;
  end if;
end $$;

-- ---------------------------------------------------------------- delivery photos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('parts-files', 'parts-files', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create or replace function public.can_use_parts_file(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_name, '/');
  o public.purchase_orders;
begin
  if parts[1] <> 'po' or parts[2] !~ '^[0-9a-f-]{36}$' then return false; end if;
  select * into o from public.purchase_orders where id = parts[2]::uuid;
  if o.id is null then return false; end if;
  if p_write then return public.rfq_buyer(o.buyer_company_id) and o.status in ('issued', 'dispatched'); end if;
  return public.is_member(o.buyer_company_id) or public.is_member(o.supplier_company_id);
end $$;
revoke execute on function public.can_use_parts_file(text, boolean) from public, anon;
grant execute on function public.can_use_parts_file(text, boolean) to authenticated;
create policy parts_files_read on storage.objects for select to authenticated
  using (bucket_id = 'parts-files' and public.can_use_parts_file(name, false));
create policy parts_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'parts-files' and public.can_use_parts_file(name, true));
