-- Prompt 19: the homeowner's system record and service requests (docs/system-record.md).
-- Owner's decisions (2026-12-23): warranty years count from the day the system passed its tests; the
-- original installer is paid directly for repairs (VServe records the work only); a repeated serial goes to
-- VServe staff first and the homeowner hears after the review; the owner can remove any company at any time.

insert into public.settings (key, value, description) values
  ('service.response_hours', '48', 'Hours the original installer has to answer a service request.')
on conflict (key) do nothing;

create table public.system_records (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  source text not null check (source in ('platform', 'owner_entered')),
  project_id uuid unique references public.projects (id) on delete set null,
  installer_company_id uuid references public.companies (id) on delete set null,
  name text not null check (length(name) between 2 and 120),
  address text check (length(address) <= 300),
  city text check (length(city) <= 80),
  system_type text check (system_type in ('grid_tied', 'hybrid', 'off_grid')),
  kwp numeric(8, 3) not null check (kwp >= 0 and kwp <= 10000),
  -- Warranty years count from here.
  started_on date,
  -- As it was at the time of install: {name, contact, engineer: {name, type, no}}.
  installer jsonb not null default '{}' check (octet_length(installer::text) <= 4000),
  -- {panel_years, panel_performance, inverter_years, battery_years, workmanship_years}
  warranties jsonb not null default '{}' check (octet_length(warranties::text) <= 2000),
  -- Twelve monthly kWh from the accepted proposal, or null.
  expected_kwh jsonb check (expected_kwh is null or (jsonb_typeof(expected_kwh) = 'array' and jsonb_array_length(expected_kwh) = 12)),
  -- The owner's own copy of the handover pack.
  pack jsonb check (octet_length(pack::text) <= 1500000),
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index system_records_owner_idx on public.system_records (owner_id, created_at);
create trigger system_records_touch before update on public.system_records for each row execute function public.touch_updated_at();

create table public.record_assets (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references public.system_records (id) on delete cascade,
  kind text not null check (kind in ('panel', 'inverter', 'battery', 'optimiser', 'other')),
  item text not null check (length(item) between 2 and 120),
  serial text not null check (length(serial) between 1 and 80),
  serial_norm text not null generated always as (upper(regexp_replace(serial, '[^A-Za-z0-9]', '', 'g'))) stored,
  supplier text check (length(supplier) <= 200),
  purchased_on date,
  warranty_years numeric(4, 1) check (warranty_years between 0 and 50),
  warranty_text text check (length(warranty_text) <= 120),
  warranty_from date,
  added_by text not null check (added_by in ('handover', 'owner', 'service')),
  replaced_at timestamptz,
  replaced_by uuid references public.record_assets (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (record_id, serial_norm)
);
create index record_assets_serial_idx on public.record_assets (serial_norm);

create table public.production_logs (
  record_id uuid not null references public.system_records (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  kwh numeric(10, 1) not null check (kwh between 0 and 10000000),
  source text not null default 'owner' check (source in ('owner', 'inverter')),
  updated_at timestamptz not null default now(),
  primary key (record_id, month)
);

create table public.service_tickets (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references public.system_records (id) on delete cascade,
  category text not null check (category in ('no_production', 'inverter_error', 'leak', 'damage', 'cleaning', 'inspection')),
  description text not null check (length(description) between 10 and 2000),
  error_code text check (length(error_code) <= 120),
  -- open (nobody has it yet, or waiting for an answer), assigned, visited (more work needed),
  -- resolved (work recorded, waiting for the owner), closed
  status text not null default 'open' check (status in ('open', 'assigned', 'visited', 'resolved', 'closed')),
  routed_to text not null default 'none' check (routed_to in ('none', 'installer', 'technicians')),
  company_id uuid references public.companies (id) on delete set null,
  booking_id uuid unique references public.service_bookings (id) on delete set null,
  -- The technician who accepts may read the record until the job is finished.
  share_with_technician boolean not null default false,
  respond_by timestamptz,
  reminded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index service_tickets_record_idx on public.service_tickets (record_id, created_at desc);
create index service_tickets_company_idx on public.service_tickets (company_id, created_at desc);
create index service_tickets_wait_idx on public.service_tickets (respond_by) where status = 'open' and routed_to = 'installer';
create trigger service_tickets_touch before update on public.service_tickets for each row execute function public.touch_updated_at();
create table public.service_events (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.service_tickets (id) on delete cascade,
  actor text not null check (actor in ('owner', 'installer', 'technician', 'system')),
  kind text not null check (kind in ('created', 'routed', 'accepted', 'declined', 'no_answer', 'work', 'approved', 'not_fixed', 'closed', 'booking', 'access_removed')),
  note text check (length(note) <= 2000),
  created_at timestamptz not null default clock_timestamp()
);
create index service_events_idx on public.service_events (ticket_id, created_at);
-- Parts written down by whoever did the work; the record changes when the owner approves.
create table public.service_parts (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.service_tickets (id) on delete cascade,
  old_serial text check (length(old_serial) <= 80),
  item text not null check (length(item) between 2 and 120),
  new_serial text not null check (length(new_serial) between 4 and 60),
  applied_at timestamptz,
  created_at timestamptz not null default now()
);
create index service_parts_idx on public.service_parts (ticket_id);

create table public.record_documents (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references public.system_records (id) on delete cascade,
  ticket_id uuid references public.service_tickets (id) on delete cascade,
  kind text not null check (kind in ('contract', 'commissioning', 'permit', 'cfei', 'utility', 'handover', 'receipt', 'warranty', 'photo', 'other')),
  bucket text not null check (bucket in ('company-files', 'record-files')),
  path text not null,
  name text not null check (length(name) between 1 and 200),
  mime text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  uploaded_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (record_id, path)
);
create index record_documents_idx on public.record_documents (record_id, created_at);
create index record_documents_path_idx on public.record_documents (path);

create table public.record_shares (
  record_id uuid not null references public.system_records (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  -- Null only for the original installer, who keeps access until the owner removes it.
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (record_id, company_id)
);
create index record_shares_company_idx on public.record_shares (company_id);

create table public.serial_flags (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.record_assets (id) on delete cascade,
  other_asset_id uuid references public.record_assets (id) on delete cascade,
  reason text not null check (reason in ('duplicate', 'format')),
  status text not null default 'open' check (status in ('open', 'cleared', 'confirmed')),
  note text check (length(note) <= 500),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (asset_id, reason)
);

-- ---------------------------------------------------------------- who may see a record
-- 'owner', 'installer' or 'shared' (a company with an active share), 'technician' (on an unfinished job
-- the owner shared it with), or null. VServe staff are not on this list: records are private.
create or replace function public.record_access(p_record uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then null
    when r.owner_id = auth.uid() then 'owner'
    when exists (select 1 from public.record_shares s where s.record_id = r.id and s.revoked_at is null
      and (s.expires_at is null or s.expires_at > now()) and public.is_member(s.company_id) and s.company_id = r.installer_company_id) then 'installer'
    when exists (select 1 from public.record_shares s where s.record_id = r.id and s.revoked_at is null
      and s.expires_at > now() and public.is_member(s.company_id)) then 'shared'
    when exists (select 1 from public.service_tickets t join public.service_bookings b on b.id = t.booking_id
      where t.record_id = r.id and t.share_with_technician and t.status <> 'closed'
        and b.status in ('accepted', 'en_route', 'in_progress', 'awaiting_approval', 'disputed')
        and b.technician_id is not null and public.acts_for_technician(b.technician_id)) then 'technician'
  end from public.system_records r where r.id = p_record;
$$;
-- 'owner', 'installer' (the company the request was sent to, while it still has access) or 'technician'.
create or replace function public.ticket_access(p_ticket uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then null
    when r.owner_id = auth.uid() then 'owner'
    when t.routed_to = 'installer' and public.can_survey(t.company_id) and exists (select 1 from public.record_shares s
      where s.record_id = r.id and s.company_id = t.company_id and s.revoked_at is null and (s.expires_at is null or s.expires_at > now())) then 'installer'
    when t.routed_to = 'technicians' and exists (select 1 from public.service_bookings b where b.id = t.booking_id
      and b.technician_id is not null and public.acts_for_technician(b.technician_id)
      and b.status in ('accepted', 'en_route', 'in_progress', 'awaiting_approval', 'disputed')) then 'technician'
  end from public.service_tickets t join public.system_records r on r.id = t.record_id where t.id = p_ticket;
$$;
-- Contracts, receipts and other people's requests stay with the owner.
create or replace function public.can_read_record_document(p_record uuid, p_ticket uuid, p_kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(case public.record_access(p_record) when 'owner' then true
    else (public.record_access(p_record) is not null and p_ticket is null and p_kind not in ('contract', 'receipt'))
      or (p_ticket is not null and public.ticket_access(p_ticket) is not null) end, false);
$$;
revoke execute on function public.record_access(uuid), public.ticket_access(uuid), public.can_read_record_document(uuid, uuid, text) from public, anon;
grant execute on function public.record_access(uuid), public.ticket_access(uuid), public.can_read_record_document(uuid, uuid, text) to authenticated;

alter table public.system_records enable row level security;
alter table public.record_assets enable row level security;
alter table public.production_logs enable row level security;
alter table public.service_tickets enable row level security;
alter table public.service_events enable row level security;
alter table public.service_parts enable row level security;
alter table public.record_documents enable row level security;
alter table public.record_shares enable row level security;
alter table public.serial_flags enable row level security;
create policy system_records_select on public.system_records for select to authenticated using (public.record_access(id) is not null);
create policy record_assets_select on public.record_assets for select to authenticated using (public.record_access(record_id) is not null);
create policy production_logs_select on public.production_logs for select to authenticated using (public.record_access(record_id) is not null);
create policy service_tickets_select on public.service_tickets for select to authenticated using (public.ticket_access(id) is not null);
create policy service_events_select on public.service_events for select to authenticated using (public.ticket_access(ticket_id) is not null);
create policy service_parts_select on public.service_parts for select to authenticated using (public.ticket_access(ticket_id) is not null);
create policy record_documents_select on public.record_documents for select to authenticated using (public.can_read_record_document(record_id, ticket_id, kind));
create policy record_shares_select on public.record_shares for select to authenticated using (public.record_access(record_id) = 'owner' or public.is_member(company_id));
create policy serial_flags_select on public.serial_flags for select to authenticated using (public.is_admin());
revoke all on public.system_records, public.record_assets, public.production_logs, public.service_tickets, public.service_events, public.service_parts,
  public.record_documents, public.record_shares, public.serial_flags from anon, authenticated;
grant select on public.system_records, public.record_assets, public.production_logs, public.service_tickets, public.service_events, public.service_parts,
  public.record_documents, public.record_shares, public.serial_flags to authenticated;

-- ---------------------------------------------------------------- serial checks
create or replace function public.serial_ok(p_serial text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(trim(p_serial) ~ '^[A-Za-z0-9][A-Za-z0-9 ./_-]{3,59}$' and p_serial ~ '[0-9]', false);
$$;
create or replace function public.check_asset_serial() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_other uuid;
begin
  if not public.serial_ok(new.serial) then
    insert into public.serial_flags (asset_id, reason) values (new.id, 'format') on conflict do nothing;
  end if;
  select id into v_other from public.record_assets where serial_norm = new.serial_norm and record_id <> new.record_id and new.serial_norm <> ''
  order by created_at limit 1;
  if v_other is not null then
    insert into public.serial_flags (asset_id, other_asset_id, reason) values (new.id, v_other, 'duplicate') on conflict do nothing;
  end if;
  return null;
end $$;
revoke execute on function public.check_asset_serial() from public, anon, authenticated;
create trigger record_assets_check after insert on public.record_assets for each row execute function public.check_asset_serial();

create or replace function public.admin_serial_flags() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  -- Systems are named by city only; staff do not see the record.
  return (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'reason', f.reason, 'item', a.item, 'serial', a.serial,
      'addedBy', a.added_by, 'supplier', a.supplier, 'city', r.city, 'installer', r.installer ->> 'name', 'createdAt', f.created_at,
      'other', case when o.id is not null then jsonb_build_object('item', o.item, 'serial', o.serial, 'supplier', o.supplier, 'city', q.city,
        'installer', q.installer ->> 'name', 'addedAt', o.created_at) end) order by f.created_at), '[]')
    from public.serial_flags f join public.record_assets a on a.id = f.asset_id join public.system_records r on r.id = a.record_id
    left join public.record_assets o on o.id = f.other_asset_id left join public.system_records q on q.id = o.record_id
    where f.status = 'open');
end $$;
create or replace function public.admin_decide_serial(p_flag uuid, p_confirm boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  f public.serial_flags;
  a record;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if p_confirm and length(trim(coalesce(p_note, ''))) < 5 then raise exception 'write what the homeowner should know' using errcode = '23514'; end if;
  select * into f from public.serial_flags where id = p_flag for update;
  if f.id is null or f.status <> 'open' then raise exception 'already decided' using errcode = '55000'; end if;
  update public.serial_flags set status = case when p_confirm then 'confirmed' else 'cleared' end, note = nullif(trim(coalesce(p_note, '')), ''),
    decided_by = auth.uid(), decided_at = now() where id = f.id;
  perform public.log_audit('serial.' || case when p_confirm then 'confirm' else 'clear' end, 'serial_flags', f.id::text, jsonb_build_object('note', p_note));
  if p_confirm then
    select x.serial, x.item, r.id record_id, r.owner_id into a from public.record_assets x join public.system_records r on r.id = x.record_id where x.id = f.asset_id;
    perform public.notify_profile(a.owner_id, 'serial_flag', 'Check a serial number on your system', a.item || ', serial ' || a.serial || ': ' || trim(p_note), '/me/system/' || a.record_id);
  end if;
end $$;

-- ---------------------------------------------------------------- making records
create or replace function public.document_kind(p_permit_key text) returns text
language sql immutable set search_path = '' as $$
  select case p_permit_key when 'electrical_permit' then 'permit' when 'cfei' then 'cfei'
    when 'utility_application' then 'utility' when 'meter_installation' then 'utility' when 'first_bill' then 'utility' else 'photo' end;
$$;
create or replace function public.create_system_record(p_project uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  p public.projects;
  v_owner uuid;
  v_id uuid;
  l public.leads;
  s jsonb;
  f jsonb;
  w jsonb;
begin
  select id into v_id from public.system_records where project_id = p_project;
  if v_id is not null then return v_id; end if;
  select * into p from public.projects where id = p_project;
  v_owner := public.contract_customer(p.contract_id);
  if p.handed_over_at is null or v_owner is null then return null; end if;
  select * into l from public.leads where id = p.lead_id;
  select x.snapshot into s from public.contracts k join public.proposals x on x.id = k.proposal_id where k.id = p.contract_id;
  f := s -> 'fields';
  w := jsonb_build_object('panel_years', f -> 'panelWarrantyYears', 'panel_performance', nullif(f ->> 'panelPerformanceWarranty', ''),
    'inverter_years', f -> 'inverterWarrantyYears', 'workmanship_years', f -> 'workmanshipWarrantyYears');
  insert into public.system_records (owner_id, source, project_id, installer_company_id, name, address, city, system_type, kwp, started_on, installer, warranties, expected_kwh, pack)
  values (v_owner, 'platform', p.id, p.company_id, case when length(p.name) < 2 then 'Solar system' else p.name end, l.address, l.city, p.system_type, p.kwp, (p.commissioning ->> 'tested_on')::date,
    jsonb_build_object('name', public.company_display_name(p.company_id), 'contact', nullif(p.handover_pack ->> 'serviceContact', ''), 'engineer', p.commissioning -> 'engineer'), jsonb_strip_nulls(w),
    (select o -> 'energy' -> 'monthlyKwh' from jsonb_array_elements(s -> 'options') o join public.acceptances a on a.option_position = (o ->> 'position')::integer
      join public.contracts k on k.acceptance_id = a.id where k.id = p.contract_id and jsonb_typeof(o -> 'energy' -> 'monthlyKwh') = 'array'
        and jsonb_array_length(o -> 'energy' -> 'monthlyKwh') = 12 limit 1), p.handover_pack)
  returning id into v_id;
  insert into public.record_assets (record_id, kind, item, serial, supplier, purchased_on, warranty_years, warranty_text, warranty_from, added_by)
  select distinct on (upper(regexp_replace(z.serial, '[^A-Za-z0-9]', '', 'g'))) v_id, z.kind, z.item, z.serial, z.supplier, z.bought,
    case z.kind when 'panel' then (w ->> 'panel_years')::numeric when 'inverter' then (w ->> 'inverter_years')::numeric end,
    case z.kind when 'panel' then w ->> 'panel_performance' end, (p.commissioning ->> 'tested_on')::date, 'handover'
  from (select x ->> 'item' item, x ->> 'serial' serial, d.supplier, d.bought,
      coalesce((select case e ->> 'kind' when 'Panels' then 'panel' when 'Inverter' then 'inverter' when 'Battery' then 'battery' end
        from jsonb_array_elements(p.handover_pack -> 'equipment') e
        where position(lower(e ->> 'name') in lower(x ->> 'item')) > 0 or position(lower(x ->> 'item') in lower(e ->> 'name')) > 0 limit 1), 'other') kind
    from jsonb_array_elements(p.handover_pack -> 'serials') x
    left join lateral (select public.company_display_name(o.supplier_company_id) supplier, (o.delivered_at at time zone 'Asia/Manila')::date bought
      from public.serials d join public.purchase_orders o on o.id = d.po_id
      where d.lead_id = p.lead_id and d.serial = x ->> 'serial' and d.buyer_company_id = p.company_id limit 1) d on true) z
  on conflict (record_id, serial_norm) do nothing;
  insert into public.record_documents (record_id, kind, bucket, path, name, mime, uploaded_by)
  select v_id, public.document_kind(m.key), 'company-files', x.path, x.name, x.mime, x.uploaded_by
  from public.project_files x left join public.project_permits m on m.id = x.permit_id where x.project_id = p.id and x.customer_visible
  union all
  select v_id, 'contract', 'company-files', y.path, left(y.name, 200), y.mime, y.uploaded_by
  from public.contracts k join public.files y on y.id = k.signed_file_id where k.id = p.contract_id and y.mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic')
  on conflict do nothing;
  insert into public.record_shares (record_id, company_id) values (v_id, p.company_id);
  perform public.notify_profile(v_owner, 'system_record', 'Your system record is ready',
    'It holds your equipment, serial numbers, warranties and documents. It belongs to you. Please check and confirm it.', '/me/system/' || v_id);
  return v_id;
end $$;
revoke execute on function public.create_system_record(uuid) from public, anon, authenticated;
create or replace function public.handover_creates_record() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.create_system_record(new.id);
  return null;
end $$;
create trigger projects_create_record after update of handed_over_at on public.projects for each row
  when (old.handed_over_at is null and new.handed_over_at is not null) execute function public.handover_creates_record();
-- Files added or shared after handover (the CFEI, the first bill) reach the record too. They stay there
-- even when the company hides or loses its copy.
create or replace function public.project_file_to_record() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.customer_visible then
    insert into public.record_documents (record_id, kind, bucket, path, name, mime, uploaded_by)
    select r.id, public.document_kind((select key from public.project_permits where id = new.permit_id)), 'company-files', new.path, new.name, new.mime, new.uploaded_by
    from public.system_records r where r.project_id = new.project_id on conflict do nothing;
  end if;
  return null;
end $$;
create trigger project_files_to_record after insert or update of customer_visible on public.project_files for each row execute function public.project_file_to_record();
revoke execute on function public.handover_creates_record(), public.project_file_to_record() from public, anon, authenticated;
select public.create_system_record(id) from public.projects where handed_over_at is not null;

create or replace function public.my_systems() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return '[]'; end if;
  -- Projects handed over before the customer had an account.
  perform public.create_system_record(p.id) from public.projects p where p.handed_over_at is not null
    and not exists (select 1 from public.system_records where project_id = p.id) and public.contract_customer(p.contract_id) = auth.uid();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'kwp', r.kwp, 'city', r.city, 'source', r.source, 'confirmedAt', r.confirmed_at,
    'openTickets', (select count(*) from public.service_tickets t where t.record_id = r.id and t.status <> 'closed')) order by r.created_at), '[]')
    from public.system_records r where r.owner_id = auth.uid());
end $$;

create or replace function public.own_record(p_record uuid) returns public.system_records
language plpgsql security definer set search_path = '' as $$
declare
  r public.system_records;
begin
  select * into r from public.system_records where id = p_record and owner_id = auth.uid() for update;
  if r.id is null then raise exception 'system not found' using errcode = 'P0002'; end if;
  return r;
end $$;
revoke execute on function public.own_record(uuid) from public, anon, authenticated;
create or replace function public.confirm_system(p_record uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.own_record(p_record);
  update public.system_records set confirmed_at = coalesce(confirmed_at, now()) where id = p_record;
end $$;
-- A system installed outside the platform.
create or replace function public.add_system(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_kwp numeric := (p ->> 'kwp')::numeric;
  v_start date := nullif(p ->> 'started_on', '')::date;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if length(trim(coalesce(p ->> 'name', ''))) not between 2 and 120 then raise exception 'name the system' using errcode = '23514'; end if;
  if v_kwp is null or v_kwp <= 0 or v_kwp > 10000 then raise exception 'enter the system size' using errcode = '23514'; end if;
  if v_start > public.manila_today() or v_start < '1990-01-01' then raise exception 'check the install date' using errcode = '23514'; end if;
  if (select count(*) from public.system_records where owner_id = auth.uid()) >= 20 then raise exception 'you can keep 20 systems' using errcode = '55000'; end if;
  insert into public.system_records (owner_id, source, name, address, city, system_type, kwp, started_on, installer, warranties, confirmed_at)
  values (auth.uid(), 'owner_entered', trim(p ->> 'name'), left(nullif(trim(p ->> 'address'), ''), 300), left(nullif(trim(p ->> 'city'), ''), 80), nullif(p ->> 'system_type', ''), v_kwp, v_start,
    jsonb_strip_nulls(jsonb_build_object('name', left(nullif(trim(p ->> 'installer'), ''), 200), 'contact', left(nullif(trim(p ->> 'contact'), ''), 200))),
    jsonb_strip_nulls(jsonb_build_object('workmanship_years', nullif(p ->> 'workmanship_years', '')::numeric)), now()) returning id into v_id;
  return v_id;
end $$;
create or replace function public.add_assets(p_record uuid, p_kind text, p_item text, p_serials text[], p_supplier text, p_purchased date, p_years numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.system_records := public.own_record(p_record);
  v text;
begin
  if p_kind not in ('panel', 'inverter', 'battery', 'optimiser', 'other') or length(trim(coalesce(p_item, ''))) not between 2 and 120 then
    raise exception 'write the brand and model' using errcode = '23514'; end if;
  if coalesce(cardinality(p_serials), 0) not between 1 and 200 then raise exception 'enter at least one serial number' using errcode = '23514'; end if;
  if p_purchased > public.manila_today() then raise exception 'check the purchase date' using errcode = '23514'; end if;
  if p_years not between 0 and 50 then raise exception 'check the warranty years' using errcode = '23514'; end if;
  foreach v in array p_serials loop
    if not public.serial_ok(v) then raise exception 'check the serial numbers' using errcode = '23514'; end if;
  end loop;
  insert into public.record_assets (record_id, kind, item, serial, supplier, purchased_on, warranty_years, warranty_from, added_by)
  select r.id, p_kind, trim(p_item), trim(x), left(nullif(trim(p_supplier), ''), 200), p_purchased, p_years, coalesce(r.started_on, p_purchased), 'owner' from unnest(p_serials) x;
exception when unique_violation then
  raise exception 'one of these serial numbers is already on this system' using errcode = '23505';
end $$;
-- Only what the owner typed in, and only while no review of it is open.
create or replace function public.remove_asset(p_asset uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.record_assets;
begin
  select * into a from public.record_assets where id = p_asset;
  perform public.own_record(a.record_id);
  if a.added_by <> 'owner' then raise exception 'this came from the installer and stays on the record' using errcode = '55000'; end if;
  if exists (select 1 from public.serial_flags where (asset_id = a.id or other_asset_id = a.id) and status <> 'cleared') then
    raise exception 'VServe is checking this serial number, so it stays for now' using errcode = '55000'; end if;
  delete from public.record_assets where id = a.id;
end $$;
create or replace function public.log_production(p_record uuid, p_month date, p_kwh numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.system_records := public.own_record(p_record);
begin
  if p_month is null or p_month > public.manila_today() or p_month < date_trunc('month', coalesce(r.started_on, '2000-01-01'::date)) then
    raise exception 'choose a month since the system started' using errcode = '23514'; end if;
  -- More than every hour of the month at full power cannot be right.
  if p_kwh is null or p_kwh < 0 or (r.kwp > 0 and p_kwh > r.kwp * 744) then raise exception 'check the kWh' using errcode = '23514'; end if;
  insert into public.production_logs (record_id, month, kwh) values (r.id, date_trunc('month', p_month)::date, p_kwh)
  on conflict (record_id, month) do update set kwh = excluded.kwh, source = 'owner', updated_at = now();
end $$;

-- ---------------------------------------------------------------- sharing
create or replace function public.share_system(p_record uuid, p_company uuid, p_days integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.system_records := public.own_record(p_record);
begin
  if not exists (select 1 from public.companies where id = p_company and (verification_level <> 'unverified' or id = r.installer_company_id)) then
    raise exception 'choose a company' using errcode = '23514'; end if;
  if p_days is null and p_company is distinct from r.installer_company_id then raise exception 'choose how long' using errcode = '23514'; end if;
  if p_days not between 1 and 366 then raise exception 'choose how long' using errcode = '23514'; end if;
  insert into public.record_shares (record_id, company_id, expires_at) values (r.id, p_company, now() + make_interval(days => p_days))
  on conflict (record_id, company_id) do update set expires_at = excluded.expires_at, revoked_at = null, created_at = now();
end $$;
create or replace function public.unshare_system(p_record uuid, p_company uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t record;
begin
  perform public.own_record(p_record);
  update public.record_shares set revoked_at = now() where record_id = p_record and company_id = p_company and revoked_at is null;
  if not found then raise exception 'this company has no access' using errcode = '55000'; end if;
  for t in update public.service_tickets set routed_to = 'none', company_id = null, respond_by = null, status = 'open'
    where record_id = p_record and company_id = p_company and status <> 'closed' returning id loop
    insert into public.service_events (ticket_id, actor, kind, note) values (t.id, 'owner', 'access_removed', 'The company no longer has access. Send the request to someone else.');
  end loop;
end $$;
create or replace function public.stop_technician_access(p_ticket uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.own_record((select record_id from public.service_tickets where id = p_ticket));
  update public.service_tickets set share_with_technician = false where id = p_ticket;
end $$;

-- ---------------------------------------------------------------- service requests
create or replace function public.open_ticket(p_record uuid, p_category text, p_description text, p_error text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform public.own_record(p_record);
  if p_category not in ('no_production', 'inverter_error', 'leak', 'damage', 'cleaning', 'inspection') then raise exception 'choose what is wrong' using errcode = '23514'; end if;
  if length(trim(coalesce(p_description, ''))) not between 10 and 2000 then raise exception 'describe it in 10 to 2,000 characters' using errcode = '23514'; end if;
  if (select count(*) from public.service_tickets where record_id = p_record and status <> 'closed') >= 10 then raise exception 'close an older request first' using errcode = '55000'; end if;
  insert into public.service_tickets (record_id, category, description, error_code)
  values (p_record, p_category, trim(p_description), left(nullif(trim(coalesce(p_error, '')), ''), 120)) returning id into v_id;
  insert into public.service_events (ticket_id, actor, kind) values (v_id, 'owner', 'created');
  return v_id;
end $$;
-- Sending it to the original installer also shares the record with them again; the owner agrees to that on the form.
create or replace function public.send_ticket_to_installer(p_ticket uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.service_tickets;
  r public.system_records;
begin
  select * into t from public.service_tickets where id = p_ticket for update;
  r := public.own_record(t.record_id);
  if t.status <> 'open' or t.routed_to <> 'none' then raise exception 'this request is already with someone' using errcode = '55000'; end if;
  if r.installer_company_id is null then raise exception 'the installer is not on VServe' using errcode = '55000'; end if;
  if not exists (select 1 from public.record_shares where record_id = r.id and company_id = r.installer_company_id and revoked_at is null and expires_at is null) then
    perform public.share_system(r.id, r.installer_company_id, null);
  end if;
  update public.service_tickets set routed_to = 'installer', company_id = r.installer_company_id, reminded_at = null,
    respond_by = now() + make_interval(hours => public.setting_int('service.response_hours', 48)) where id = t.id;
  insert into public.service_events (ticket_id, actor, kind, note) values (t.id, 'owner', 'routed', 'Sent to ' || public.company_display_name(r.installer_company_id));
  perform public.notify_company(r.installer_company_id, array['owner', 'admin', 'installer']::public.member_role[], 'service_request', 'Service request: ' || r.name,
    'A customer asks for service on a system you installed. Please answer within ' || public.setting_int('service.response_hours', 48) || ' hours.', '/service-requests/' || t.id);
end $$;
-- The owner may take an unanswered or unfinished request back at any time, to send it elsewhere or close it.
create or replace function public.take_back_ticket(p_ticket uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.service_tickets;
begin
  select * into t from public.service_tickets where id = p_ticket for update;
  perform public.own_record(t.record_id);
  if t.routed_to <> 'installer' or t.status not in ('open', 'assigned', 'visited') then raise exception 'this cannot be taken back now' using errcode = '55000'; end if;
  update public.service_tickets set routed_to = 'none', company_id = null, respond_by = null, status = 'open' where id = t.id;
  insert into public.service_events (ticket_id, actor, kind, note) values (t.id, 'owner', 'routed', 'Taken back from ' || public.company_display_name(t.company_id));
  perform public.notify_company(t.company_id, array['owner', 'admin', 'installer']::public.member_role[], 'service_request', 'Service request taken back',
    'The customer took a service request back. Nothing more is needed from you.', null);
end $$;
create or replace function public.answer_ticket(p_ticket uuid, p_accept boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.service_tickets;
  v_owner uuid;
begin
  select * into t from public.service_tickets where id = p_ticket for update;
  if t.id is null or public.ticket_access(p_ticket) is distinct from 'installer' then raise exception 'request not found' using errcode = 'P0002'; end if;
  if t.status <> 'open' then raise exception 'this request is already answered' using errcode = '55000'; end if;
  if length(trim(coalesce(p_note, ''))) not between 5 and 1000 then raise exception 'tell the customer when you can come, or why you cannot' using errcode = '23514'; end if;
  select owner_id into v_owner from public.system_records where id = t.record_id;
  insert into public.service_events (ticket_id, actor, kind, note) values (t.id, 'installer', case when p_accept then 'accepted' else 'declined' end, trim(p_note));
  if p_accept then update public.service_tickets set status = 'assigned', respond_by = null where id = t.id;
  else update public.service_tickets set routed_to = 'none', company_id = null, respond_by = null where id = t.id; end if;
  perform public.notify_profile(v_owner, 'service_answer', case when p_accept then 'Your installer will handle your request' else 'Your installer cannot take your request' end,
    trim(p_note) || case when p_accept then '' else ' You can book a verified technician instead.' end, '/service-requests/' || t.id);
end $$;
-- Verified technicians: the owner books through the normal booking flow, then the booking joins the request.
create or replace function public.link_ticket_booking(p_ticket uuid, p_booking uuid, p_share boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.service_tickets;
begin
  select * into t from public.service_tickets where id = p_ticket for update;
  perform public.own_record(t.record_id);
  if t.status <> 'open' or t.routed_to = 'technicians' then raise exception 'this request is already with someone' using errcode = '55000'; end if;
  if not exists (select 1 from public.service_bookings where id = p_booking and customer_id = auth.uid()
    and status in ('quote_requested', 'pending_payment')) then raise exception 'booking not found' using errcode = 'P0002'; end if;
  update public.service_tickets set routed_to = 'technicians', company_id = null, booking_id = p_booking, share_with_technician = coalesce(p_share, false), respond_by = null where id = t.id;
  insert into public.service_events (ticket_id, actor, kind, note) values (t.id, 'owner', 'routed', 'Sent to verified technicians');
end $$;
create or replace function public.booking_moves_ticket() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  t public.service_tickets;
begin
  select * into t from public.service_tickets where booking_id = new.id for update;
  if t.id is null or t.status = 'closed' then return null; end if;
  if new.status = 'accepted' then
    update public.service_tickets set status = 'assigned' where id = t.id;
    insert into public.service_events (ticket_id, actor, kind, note) values (t.id, 'technician', 'accepted', (select display_name from public.technicians where id = new.technician_id));
  elsif new.status = 'completed' then
    -- Work the owner has not approved here yet keeps the request open for that.
    if t.status <> 'resolved' then
      update public.service_tickets set status = 'closed' where id = t.id;
      insert into public.service_events (ticket_id, actor, kind, note) values (t.id, 'system', 'closed', 'The booking was completed.');
    end if;
  elsif new.status in ('payment_expired', 'no_technician', 'cancelled') then
    update public.service_tickets set status = 'open', routed_to = 'none', booking_id = null, share_with_technician = false where id = t.id;
    insert into public.service_events (ticket_id, actor, kind, note) values (t.id, 'system', 'booking',
      case new.status when 'payment_expired' then 'The booking was not paid in time.' when 'no_technician' then 'No technician accepted the booking.' else 'The booking was cancelled.' end);
  end if;
  return null;
end $$;
revoke execute on function public.booking_moves_ticket() from public, anon, authenticated;
create trigger service_bookings_ticket after update of status on public.service_bookings for each row
  when (old.status is distinct from new.status) execute function public.booking_moves_ticket();

-- Findings and parts, by whoever did the work. p_parts: [{old, item, serial}].
create or replace function public.record_service_work(p_ticket uuid, p_findings text, p_fixed boolean, p_parts jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.service_tickets;
  v_side text := public.ticket_access(p_ticket);
  x jsonb;
begin
  select * into t from public.service_tickets where id = p_ticket for update;
  if t.id is null or v_side is null or v_side = 'owner' then raise exception 'request not found' using errcode = 'P0002'; end if;
  if t.status not in ('assigned', 'visited') then raise exception 'accept the request first' using errcode = '55000'; end if;
  if length(trim(coalesce(p_findings, ''))) not between 10 and 2000 then raise exception 'write what you found and did in 10 to 2,000 characters' using errcode = '23514'; end if;
  if jsonb_typeof(coalesce(p_parts, '[]')) <> 'array' or jsonb_array_length(coalesce(p_parts, '[]')) > 100 then raise exception 'check the parts' using errcode = '23514'; end if;
  for x in select * from jsonb_array_elements(coalesce(p_parts, '[]')) loop
    if not public.serial_ok(x ->> 'serial') or length(trim(coalesce(x ->> 'item', ''))) not between 2 and 120 then raise exception 'check the parts' using errcode = '23514'; end if;
    if nullif(trim(x ->> 'old'), '') is not null and not exists (select 1 from public.record_assets where record_id = t.record_id and replaced_at is null
      and serial_norm = upper(regexp_replace(x ->> 'old', '[^A-Za-z0-9]', '', 'g'))) then
      raise exception 'an old serial number is not on this system' using errcode = '23514'; end if;
    if exists (select 1 from public.record_assets where record_id = t.record_id and serial_norm = upper(regexp_replace(x ->> 'serial', '[^A-Za-z0-9]', '', 'g'))) then
      raise exception 'a new serial number is already on this system' using errcode = '23514'; end if;
    insert into public.service_parts (ticket_id, old_serial, item, new_serial) values (t.id, nullif(trim(x ->> 'old'), ''), trim(x ->> 'item'), trim(x ->> 'serial'));
  end loop;
  update public.service_tickets set status = case when p_fixed then 'resolved' else 'visited' end where id = t.id;
  insert into public.service_events (ticket_id, actor, kind, note) values (t.id, v_side, 'work', trim(p_findings));
  perform public.notify_profile((select owner_id from public.system_records where id = t.record_id), 'service_work',
    case when p_fixed then 'Check the work on your system' else 'Update on your service request' end, trim(p_findings), '/service-requests/' || t.id);
end $$;
create or replace function public.approve_service(p_ticket uuid, p_fixed boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.service_tickets;
  r public.system_records;
  x public.service_parts;
  o public.record_assets;
  v_new uuid;
begin
  select * into t from public.service_tickets where id = p_ticket for update;
  r := public.own_record(t.record_id);
  if t.status <> 'resolved' then raise exception 'there is no finished work to check' using errcode = '55000'; end if;
  if not p_fixed then
    if length(trim(coalesce(p_note, ''))) not between 5 and 1000 then raise exception 'say what is still wrong' using errcode = '23514'; end if;
    -- A finished booking has nobody left to come back, so the owner can send the request on.
    if t.routed_to = 'technicians' and exists (select 1 from public.service_bookings where id = t.booking_id and status = 'completed') then
      update public.service_tickets set status = 'open', routed_to = 'none', booking_id = null, share_with_technician = false where id = t.id;
    else update public.service_tickets set status = 'visited' where id = t.id; end if;
    insert into public.service_events (ticket_id, actor, kind, note) values (t.id, 'owner', 'not_fixed', trim(p_note));
    if t.company_id is not null then
      perform public.notify_company(t.company_id, array['owner', 'admin', 'installer']::public.member_role[], 'service_request', 'Not fixed yet: ' || r.name, trim(p_note), '/service-requests/' || t.id);
    end if;
    return;
  end if;
  for x in select * from public.service_parts where ticket_id = t.id and applied_at is null loop
    select * into o from public.record_assets where record_id = r.id and replaced_at is null and serial_norm = upper(regexp_replace(x.old_serial, '[^A-Za-z0-9]', '', 'g'));
    insert into public.record_assets (record_id, kind, item, serial, purchased_on, added_by)
    values (r.id, coalesce(o.kind, 'other'), x.item, x.new_serial, public.manila_today(), 'service') on conflict (record_id, serial_norm) do nothing returning id into v_new;
    if o.id is not null then update public.record_assets set replaced_at = now(), replaced_by = v_new where id = o.id; end if;
    update public.service_parts set applied_at = now() where id = x.id;
  end loop;
  update public.service_tickets set status = 'closed' where id = t.id;
  insert into public.service_events (ticket_id, actor, kind) values (t.id, 'owner', 'approved');
end $$;
create or replace function public.close_ticket(p_ticket uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.service_tickets;
begin
  select * into t from public.service_tickets where id = p_ticket for update;
  perform public.own_record(t.record_id);
  if t.status <> 'open' or t.routed_to <> 'none' then raise exception 'take the request back first' using errcode = '55000'; end if;
  update public.service_tickets set status = 'closed' where id = t.id;
  insert into public.service_events (ticket_id, actor, kind) values (t.id, 'owner', 'closed');
end $$;
-- Hourly: tell the owner when the installer has not answered in time. The request stays with the
-- installer until the owner sends it elsewhere, because a technician booking costs money.
create or replace function public.service_tick() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  t record;
  n integer := 0;
begin
  for t in update public.service_tickets x set reminded_at = now() where x.status = 'open' and x.routed_to = 'installer' and x.respond_by < now() and x.reminded_at is null
    returning x.id, x.record_id, x.company_id loop
    insert into public.service_events (ticket_id, actor, kind, note) values (t.id, 'system', 'no_answer', 'The installer did not answer in time.');
    perform public.notify_profile((select owner_id from public.system_records where id = t.record_id), 'service_no_answer', 'Your installer has not answered',
      'You can keep waiting, or take the request back and book a verified technician.', '/service-requests/' || t.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.service_tick() from public, anon, authenticated;

-- ---------------------------------------------------------------- documents: record-files/{record}/{file}
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('record-files', 'record-files', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;
create or replace function public.record_file_access(p_bucket text, p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_name, '/');
begin
  if p_write then
    return p_bucket = 'record-files' and cardinality(parts) = 2 and parts[1] ~ '^[0-9a-f-]{36}$' and (
      coalesce(public.record_access(parts[1]::uuid) = 'owner', false) or exists (select 1 from public.service_tickets t
        where t.record_id = parts[1]::uuid and t.status <> 'closed' and public.ticket_access(t.id) in ('installer', 'technician')));
  end if;
  return exists (select 1 from public.record_documents d where d.bucket = p_bucket and d.path = p_name and public.can_read_record_document(d.record_id, d.ticket_id, d.kind));
end $$;
revoke execute on function public.record_file_access(text, text, boolean) from public, anon;
grant execute on function public.record_file_access(text, text, boolean) to authenticated;
create policy record_files_insert on storage.objects for insert to authenticated with check (bucket_id = 'record-files' and public.record_file_access(bucket_id, name, true));
create policy record_files_read on storage.objects for select to authenticated using (bucket_id in ('record-files', 'company-files') and public.record_file_access(bucket_id, name, false));
create or replace function public.add_record_document(p_record uuid, p_ticket uuid, p_kind text, p_path text, p_name text, p_mime text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_ticket is null then perform public.own_record(p_record);
  elsif public.ticket_access(p_ticket) is null or not exists (select 1 from public.service_tickets where id = p_ticket and record_id = p_record and status <> 'closed') then
    raise exception 'request not found' using errcode = 'P0002'; end if;
  if p_path not like p_record || '/%' then raise exception 'file not found' using errcode = '23514'; end if;
  if (select count(*) from public.record_documents where record_id = p_record) >= 500 then raise exception 'a system can have 500 files' using errcode = '23514'; end if;
  insert into public.record_documents (record_id, ticket_id, kind, bucket, path, name, mime)
  values (p_record, p_ticket, case when p_ticket is null then p_kind else 'photo' end, 'record-files', p_path, left(p_name, 200), p_mime);
end $$;

-- ---------------------------------------------------------------- reads
create or replace function public.ticket_json(p_ticket uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'recordId', t.record_id, 'side', public.ticket_access(t.id), 'category', t.category, 'description', t.description, 'errorCode', t.error_code,
    'status', t.status, 'routedTo', t.routed_to, 'companyName', public.company_display_name(t.company_id), 'bookingId', t.booking_id, 'shareWithTechnician', t.share_with_technician,
    'respondBy', t.respond_by, 'createdAt', t.created_at,
    'events', (select coalesce(jsonb_agg(jsonb_build_object('actor', e.actor, 'kind', e.kind, 'note', e.note, 'at', e.created_at) order by e.created_at), '[]') from public.service_events e where e.ticket_id = t.id),
    'parts', (select coalesce(jsonb_agg(jsonb_build_object('old', p.old_serial, 'item', p.item, 'serial', p.new_serial, 'applied', p.applied_at is not null) order by p.created_at, p.id), '[]') from public.service_parts p where p.ticket_id = t.id))
  from public.service_tickets t where t.id = p_ticket;
$$;
revoke execute on function public.ticket_json(uuid) from public, anon, authenticated;
create or replace function public.system_detail(p_record uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  r public.system_records;
  v text := public.record_access(p_record);
begin
  if v is null then return null; end if;
  select * into r from public.system_records where id = p_record;
  return jsonb_build_object('id', r.id, 'side', v, 'source', r.source, 'name', r.name, 'address', r.address, 'city', r.city, 'systemType', r.system_type, 'kwp', r.kwp,
    'startedOn', r.started_on, 'installer', r.installer, 'installerOnPlatform', r.installer_company_id is not null, 'warranties', r.warranties, 'expectedKwh', r.expected_kwh, 'pack', r.pack,
    'confirmedAt', r.confirmed_at, 'createdAt', r.created_at,
    'assets', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'item', a.item, 'serial', a.serial, 'supplier', a.supplier, 'purchasedOn', a.purchased_on,
        'warrantyYears', a.warranty_years, 'warrantyText', a.warranty_text, 'warrantyUntil', (a.warranty_from + make_interval(months => (a.warranty_years * 12)::integer))::date, 'addedBy', a.added_by, 'replacedAt', a.replaced_at,
        'replacedBy', (select serial from public.record_assets b where b.id = a.replaced_by),
        'warning', case when v = 'owner' then (select f.note from public.serial_flags f where f.asset_id = a.id and f.status = 'confirmed' limit 1) end)
        order by array_position(array['panel', 'optimiser', 'inverter', 'battery', 'other'], a.kind), a.item, a.serial), '[]') from public.record_assets a where a.record_id = r.id),
    'documents', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'ticketId', d.ticket_id, 'kind', d.kind, 'bucket', d.bucket, 'path', d.path, 'name', d.name, 'mime', d.mime, 'at', d.created_at)
        order by d.created_at, d.id), '[]') from public.record_documents d where d.record_id = r.id and public.can_read_record_document(d.record_id, d.ticket_id, d.kind)),
    'production', (select coalesce(jsonb_agg(jsonb_build_object('month', l.month, 'kwh', l.kwh) order by l.month), '[]') from public.production_logs l where l.record_id = r.id),
    'payments', case when v = 'owner' then (select coalesce(jsonb_agg(jsonb_build_object('label', m.label, 'amountCentavos', m.amount_centavos, 'paidAt', m.paid_at,
        'reference', (select c.provider_payment_id from public.charges c where c.id = m.charge_id)) order by m.position), '[]')
      from public.projects p join public.project_milestones m on m.contract_id = p.contract_id where p.id = r.project_id and m.paid_at is not null) else '[]' end,
    'shares', case when v = 'owner' then (select coalesce(jsonb_agg(jsonb_build_object('companyId', s.company_id, 'name', public.company_display_name(s.company_id),
        'installer', s.company_id = r.installer_company_id, 'expiresAt', s.expires_at) order by s.created_at), '[]')
      from public.record_shares s where s.record_id = r.id and s.revoked_at is null and (s.expires_at is null or s.expires_at > now())) else '[]' end,
    'tickets', (select coalesce(jsonb_agg(public.ticket_json(t.id) order by t.created_at desc), '[]') from public.service_tickets t where t.record_id = r.id and public.ticket_access(t.id) is not null));
end $$;
-- One request, for the owner or whoever has the job. A technician without the record still gets what the job needs.
create or replace function public.service_ticket(p_ticket uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.service_tickets;
  r public.system_records;
begin
  if public.ticket_access(p_ticket) is null then return null; end if;
  select * into t from public.service_tickets where id = p_ticket;
  select * into r from public.system_records where id = t.record_id;
  return public.ticket_json(t.id) || jsonb_build_object('systemName', r.name, 'kwp', r.kwp, 'city', r.city, 'canSeeRecord', public.record_access(r.id) is not null,
    'contact', case when public.ticket_access(t.id) = 'installer' then (select jsonb_build_object('name', coalesce(p.full_name, l.full_name), 'phone', coalesce(p.phone_e164, l.phone_e164), 'email', p.email, 'address', r.address)
      from public.profiles p left join public.projects j on j.id = r.project_id left join public.leads l on l.id = j.lead_id where p.id = r.owner_id) end,
    'documents', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'ticketId', d.ticket_id, 'kind', d.kind, 'bucket', d.bucket, 'path', d.path, 'name', d.name, 'mime', d.mime, 'at', d.created_at) order by d.created_at), '[]')
      from public.record_documents d where d.ticket_id = t.id));
end $$;
create or replace function public.ticket_for_booking(p_booking uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.service_tickets where booking_id = p_booking and public.ticket_access(id) is not null;
$$;
-- The company's service desk: requests sent to it, and systems it may open.
create or replace function public.company_service(p_company uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_member(p_company) then return null; end if;
  return jsonb_build_object(
    'tickets', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'category', t.category, 'status', t.status, 'respondBy', t.respond_by, 'createdAt', t.created_at,
        'systemName', r.name, 'city', r.city, 'customer', coalesce(p.full_name, l.full_name)) order by (t.status = 'closed'), t.created_at desc), '[]')
      from public.service_tickets t join public.system_records r on r.id = t.record_id join public.profiles p on p.id = r.owner_id
        left join public.projects j on j.id = r.project_id left join public.leads l on l.id = j.lead_id
      where t.company_id = p_company and public.ticket_access(t.id) = 'installer'),
    'systems', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'city', r.city, 'kwp', r.kwp, 'expiresAt', s.expires_at) order by s.created_at desc), '[]')
      from public.record_shares s join public.system_records r on r.id = s.record_id
      where s.company_id = p_company and s.revoked_at is null and (s.expires_at is null or s.expires_at > now())));
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_serial_flags()', 'admin_decide_serial(uuid, boolean, text)', 'my_systems()', 'confirm_system(uuid)', 'add_system(jsonb)',
    'add_assets(uuid, text, text, text[], text, date, numeric)', 'remove_asset(uuid)', 'log_production(uuid, date, numeric)', 'share_system(uuid, uuid, integer)',
    'unshare_system(uuid, uuid)', 'stop_technician_access(uuid)', 'open_ticket(uuid, text, text, text)', 'send_ticket_to_installer(uuid)', 'take_back_ticket(uuid)',
    'answer_ticket(uuid, boolean, text)', 'link_ticket_booking(uuid, uuid, boolean)', 'record_service_work(uuid, text, boolean, jsonb)', 'approve_service(uuid, boolean, text)',
    'close_ticket(uuid)', 'add_record_document(uuid, uuid, text, text, text, text)', 'system_detail(uuid)', 'service_ticket(uuid)', 'ticket_for_booking(uuid)', 'company_service(uuid)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $s$select cron.schedule('service-tick', '20 * * * *', 'select public.service_tick()')$s$;
  end if;
end $$;
