-- Prompt 18 part 1: projects from accepted quotes. Install checklist with photos, commissioning test
-- record, serial numbers, permit and net-metering tracker with reminders, and the handover pack.
-- Permit days are official targets, kept in settings so staff can change them: LGU electrical permit 3 and
-- CFEI 7 working days (DOE-DILG-DPWH JMC 001 s.2026), utility 10 working days (DOE/ERC 2026).
-- They only set the first reminder date. Public holidays are not counted.

insert into public.settings (key, value, description) values
  ('delivery.checklist', '[
    {"label": "Roof condition before work", "photo": true},
    {"label": "Mounting and roof seals", "photo": true},
    {"label": "Panels installed", "photo": true},
    {"label": "DC cables secured and labelled", "photo": true},
    {"label": "Inverter installed", "photo": true},
    {"label": "Breakers, isolators and surge protection", "photo": true},
    {"label": "Earthing connected", "photo": true},
    {"label": "Connection to the main panel", "photo": true},
    {"label": "Monitoring online", "photo": false},
    {"label": "Site cleaned up", "photo": false}]', 'Install checklist copied to every new project.'),
  ('delivery.permits', '[
    {"key": "electrical_permit", "label": "City or municipal electrical permit", "days": 3, "utility": false},
    {"key": "cfei", "label": "Certificate of Final Electrical Inspection (CFEI)", "days": 7, "utility": false},
    {"key": "utility_application", "label": "Net-metering application with the electric utility", "days": 10, "utility": true},
    {"key": "meter_installation", "label": "Two-way meter installed", "days": 10, "utility": true},
    {"key": "first_bill", "label": "First net-metered bill checked", "days": 30, "utility": true}]',
    'Permit and net-metering steps copied to every new project; days = working days to the first reminder.')
on conflict (key) do nothing;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null unique references public.contracts (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  system_type text not null check (system_type in ('grid_tied', 'hybrid', 'off_grid')),
  kwp numeric(8, 3) not null default 0,
  design_id uuid references public.designs (id) on delete set null,
  design_version integer,
  -- {tested_on, strings: [{label, voc_v, isc_a}], insulation_mohm, earth_ohm, ac_voltage_v, ac_power_kw,
  --  polarity_ok, grid_loss, notes, engineer: {name, type, no}}
  commissioning jsonb check (octet_length(commissioning::text) <= 20000),
  commissioned_at timestamptz,
  commissioned_by uuid references public.profiles (id) on delete set null,
  -- What the customer keeps, frozen at handover.
  handover_pack jsonb check (octet_length(handover_pack::text) <= 1500000),
  handed_over_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index projects_company_idx on public.projects (company_id, created_at desc);
create index projects_lead_idx on public.projects (lead_id);
create trigger projects_touch before update on public.projects for each row execute function public.touch_updated_at();

create table public.project_checklist (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  pos integer not null,
  label text not null check (length(label) between 2 and 120),
  needs_photo boolean not null default false,
  note text check (length(note) <= 500),
  done_at timestamptz,
  done_by uuid references public.profiles (id) on delete set null,
  unique (project_id, pos)
);
create table public.project_permits (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  pos integer not null,
  key text not null,
  label text not null check (length(label) between 2 and 120),
  target_days integer not null check (target_days between 1 and 365),
  owner text not null default 'company' check (owner in ('company', 'customer')),
  status text not null default 'not_started' check (status in ('not_started', 'filed', 'done', 'not_needed')),
  filed_on date,
  done_on date,
  remind_on date,
  reference text check (length(reference) <= 120),
  note text check (length(note) <= 500),
  updated_at timestamptz not null default now(),
  unique (project_id, key),
  unique (project_id, pos)
);
create index project_permits_remind_idx on public.project_permits (remind_on) where status in ('not_started', 'filed');
create trigger project_permits_touch before update on public.project_permits for each row execute function public.touch_updated_at();
create table public.project_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  checklist_id uuid references public.project_checklist (id) on delete cascade,
  permit_id uuid references public.project_permits (id) on delete cascade,
  path text not null unique,
  name text not null check (length(name) between 1 and 200),
  mime text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  customer_visible boolean not null default true,
  uploaded_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (num_nonnulls(checklist_id, permit_id) <= 1)
);
create index project_files_project_idx on public.project_files (project_id, created_at);
create table public.project_serials (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  item text not null check (length(item) between 2 and 120),
  serial text not null check (length(serial) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (project_id, serial)
);

-- ---------------------------------------------------------------- who may do what
-- 'company' (owner, admin, sales, engineer, installer), 'viewer' (other members), 'customer' or null.
create or replace function public.project_side(p_project uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then null
    when public.can_survey(p.company_id) then 'company'
    when public.contract_customer(p.contract_id) = auth.uid() then 'customer'
    when public.is_member(p.company_id) or public.is_admin() then 'viewer'
  end from public.projects p where p.id = p_project;
$$;
revoke execute on function public.project_side(uuid) from public, anon;
grant execute on function public.project_side(uuid) to authenticated;

alter table public.projects enable row level security;
alter table public.project_checklist enable row level security;
alter table public.project_permits enable row level security;
alter table public.project_files enable row level security;
alter table public.project_serials enable row level security;
create policy projects_select on public.projects for select to authenticated using (public.project_side(id) is not null);
create policy project_checklist_select on public.project_checklist for select to authenticated using (public.project_side(project_id) is not null);
create policy project_permits_select on public.project_permits for select to authenticated using (public.project_side(project_id) is not null);
create policy project_files_select on public.project_files for select to authenticated
  using (case public.project_side(project_id) when 'customer' then customer_visible or uploaded_by = auth.uid() else public.project_side(project_id) is not null end);
create policy project_serials_select on public.project_serials for select to authenticated using (public.project_side(project_id) is not null);
revoke all on public.projects, public.project_checklist, public.project_permits, public.project_files, public.project_serials from anon, authenticated;
grant select on public.projects, public.project_checklist, public.project_permits, public.project_files, public.project_serials to authenticated;

-- ---------------------------------------------------------------- creating projects
create or replace function public.add_working_days(p_from date, p_days integer) returns date
language plpgsql immutable set search_path = '' as $$
declare
  d date := p_from;
  n integer := 0;
begin
  while n < p_days loop
    d := d + 1;
    if extract(isodow from d) < 6 then n := n + 1; end if;
  end loop;
  return d;
end $$;
create or replace function public.manila_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Manila')::date $$;

create or replace function public.create_project(p_contract uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  k public.contracts;
  a public.acceptances;
  q public.quote_options;
begin
  select id into v_id from public.projects where contract_id = p_contract;
  if v_id is not null then return v_id; end if;
  select * into k from public.contracts where id = p_contract;
  select * into a from public.acceptances where id = k.acceptance_id;
  select o.* into q from public.quote_options o join public.proposals p on p.quote_id = o.quote_id
  where p.id = k.proposal_id and o.position = a.option_position;
  insert into public.projects (contract_id, company_id, lead_id, name, system_type, kwp, design_id, design_version)
  values (k.id, k.company_id, k.lead_id, a.option_name, coalesce(q.system_type, 'grid_tied'), coalesce(q.kwp, 0), q.design_id, q.design_version)
  returning id into v_id;
  insert into public.project_checklist (project_id, company_id, pos, label, needs_photo)
  select v_id, k.company_id, x.n, x.i ->> 'label', coalesce((x.i ->> 'photo')::boolean, false)
  from public.settings s, jsonb_array_elements(s.value) with ordinality as x(i, n) where s.key = 'delivery.checklist';
  insert into public.project_permits (project_id, company_id, pos, key, label, target_days, status)
  select v_id, k.company_id, x.n, x.i ->> 'key', x.i ->> 'label', (x.i ->> 'days')::integer,
    case when q.system_type = 'off_grid' and (x.i ->> 'utility')::boolean then 'not_needed' else 'not_started' end
  from public.settings s, jsonb_array_elements(s.value) with ordinality as x(i, n) where s.key = 'delivery.permits';
  return v_id;
end $$;
revoke execute on function public.create_project(uuid) from public, anon, authenticated;
create or replace function public.contract_creates_project() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.create_project(new.id);
  return null;
end $$;
revoke execute on function public.contract_creates_project() from public, anon, authenticated;
create trigger contracts_create_project after insert on public.contracts for each row execute function public.contract_creates_project();
select public.create_project(id) from public.contracts;

-- ---------------------------------------------------------------- installing
-- The project, locked, for the company's own team; raises when it is someone else's or closed.
create or replace function public.project_for_team(p_project uuid, p_open boolean) returns public.projects
language plpgsql security definer set search_path = '' as $$
declare
  p public.projects;
begin
  select * into p from public.projects where id = p_project for update;
  if p.id is null or public.project_side(p_project) is null then raise exception 'project not found' using errcode = 'P0002'; end if;
  if public.project_side(p_project) <> 'company' then raise exception 'only the installer''s team can do this' using errcode = '42501'; end if;
  if p_open and p.handed_over_at is not null then raise exception 'this project is already handed over' using errcode = '55000'; end if;
  return p;
end $$;
revoke execute on function public.project_for_team(uuid, boolean) from public, anon, authenticated;

create or replace function public.set_checklist_item(p_item uuid, p_done boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  i public.project_checklist;
  p public.projects;
begin
  select * into i from public.project_checklist where id = p_item;
  p := public.project_for_team(i.project_id, true);
  if p.commissioned_at is not null then raise exception 'the tests are already recorded' using errcode = '55000'; end if;
  if p_done and i.needs_photo and not exists (select 1 from public.project_files where checklist_id = i.id and mime like 'image/%') then
    raise exception 'add a photo first' using errcode = '23514';
  end if;
  update public.project_checklist set note = nullif(trim(coalesce(p_note, '')), ''),
    done_at = case when p_done then coalesce(done_at, now()) end, done_by = case when p_done then coalesce(done_by, auth.uid()) end
  where id = i.id;
  if p_done then perform public.advance_lead(p.lead_id, 'installation', 'Installation started'); end if;
end $$;
create or replace function public.add_checklist_item(p_project uuid, p_label text, p_photo boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.projects := public.project_for_team(p_project, true);
  n integer;
begin
  if p.commissioned_at is not null then raise exception 'the tests are already recorded' using errcode = '55000'; end if;
  if length(trim(coalesce(p_label, ''))) not between 2 and 120 then raise exception 'describe the item in 2 to 120 characters' using errcode = '23514'; end if;
  select coalesce(max(pos), 0) into n from public.project_checklist where project_id = p.id;
  if n >= 40 then raise exception 'a checklist can have 40 items' using errcode = '23514'; end if;
  insert into public.project_checklist (project_id, company_id, pos, label, needs_photo) values (p.id, p.company_id, n + 1, trim(p_label), coalesce(p_photo, false));
end $$;

create or replace function public.add_project_serials(p_project uuid, p_item text, p_serials text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.projects := public.project_for_team(p_project, true);
begin
  if length(trim(coalesce(p_item, ''))) not between 2 and 120 then raise exception 'write the brand and model' using errcode = '23514'; end if;
  if coalesce(cardinality(p_serials), 0) not between 1 and 500 then raise exception 'enter at least one serial number' using errcode = '23514'; end if;
  insert into public.project_serials (project_id, company_id, item, serial)
  select distinct p.id, p.company_id, trim(p_item), trim(s) from unnest(p_serials) s where trim(s) <> '';
  if not found then raise exception 'enter at least one serial number' using errcode = '23514'; end if;
exception when unique_violation then
  raise exception 'one of these serial numbers is already on this project' using errcode = '23505';
end $$;
create or replace function public.remove_project_serial(p_serial uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.project_for_team((select project_id from public.project_serials where id = p_serial), true);
  delete from public.project_serials where id = p_serial;
end $$;

-- Test record: every checklist item done, measured values above zero, the two safety checks passed, and
-- the unexpired licence of the engineer responsible. It moves the lead to Commissioned.
create or replace function public.commission_project(p_project uuid, p jsonb, p_licence uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  j public.projects := public.project_for_team(p_project, true);
  l public.company_licences;
  v_day date;
begin
  if j.commissioned_at is not null then raise exception 'the tests are already recorded' using errcode = '55000'; end if;
  if exists (select 1 from public.project_checklist where project_id = j.id and done_at is null) then
    raise exception 'finish the install checklist first' using errcode = '55000';
  end if;
  select * into l from public.company_licences where id = p_licence and company_id = j.company_id and licence_type in ('PRC REE', 'PRC RME');
  if l.id is null then raise exception 'choose the licensed engineer or electrician' using errcode = '23514'; end if;
  if l.expiry is not null and l.expiry < public.manila_today() then raise exception 'that licence has expired' using errcode = '23514'; end if;
  v_day := (p ->> 'tested_on')::date;
  if v_day is null or v_day > public.manila_today() or v_day < j.created_at::date - 1 then raise exception 'check the test date' using errcode = '23514'; end if;
  if jsonb_typeof(p -> 'strings') is distinct from 'array' or jsonb_array_length(p -> 'strings') not between 1 and 60
    or exists (select 1 from jsonb_array_elements(p -> 'strings') s
      where length(trim(coalesce(s ->> 'label', ''))) = 0 or coalesce((s ->> 'voc_v')::numeric, 0) <= 0 or coalesce((s ->> 'isc_a')::numeric, 0) <= 0) then
    raise exception 'enter the voltage and current of every string' using errcode = '23514';
  end if;
  if coalesce((p ->> 'insulation_mohm')::numeric, 0) <= 0 or coalesce((p ->> 'earth_ohm')::numeric, 0) <= 0
    or coalesce((p ->> 'ac_voltage_v')::numeric, 0) <= 0 then
    raise exception 'enter every measured value' using errcode = '23514';
  end if;
  if (p ->> 'polarity_ok')::boolean is not true or (p ->> 'grid_loss') is null
    or (p ->> 'grid_loss') not in ('passed', case when j.system_type = 'off_grid' then 'not_applicable' else 'passed' end) then
    raise exception 'the polarity and grid-loss tests must pass' using errcode = '23514';
  end if;
  update public.projects set commissioned_at = now(), commissioned_by = auth.uid(),
    commissioning = jsonb_build_object('tested_on', v_day, 'strings', p -> 'strings', 'insulation_mohm', (p ->> 'insulation_mohm')::numeric,
      'earth_ohm', (p ->> 'earth_ohm')::numeric, 'ac_voltage_v', (p ->> 'ac_voltage_v')::numeric, 'ac_power_kw', (p ->> 'ac_power_kw')::numeric,
      'polarity_ok', true, 'grid_loss', p ->> 'grid_loss', 'notes', left(p ->> 'notes', 1000),
      'engineer', jsonb_build_object('name', l.full_name, 'type', l.licence_type, 'no', l.licence_no))
  where id = j.id;
  perform public.advance_lead(j.lead_id, 'commissioned', 'Commissioning tests recorded');
  perform public.notify_profile(public.contract_customer(j.contract_id), 'project_commissioned', 'Your solar system is tested and running',
    public.company_display_name(j.company_id) || ' recorded the commissioning tests. See the results in your project.', '/me/projects/' || j.id)
  where public.contract_customer(j.contract_id) is not null;
end $$;

-- ---------------------------------------------------------------- permits
-- The installer's team updates any step and says who does it; the customer updates the steps they own.
create or replace function public.set_project_permit(p_permit uuid, p_status text, p_owner text, p_reference text, p_note text, p_remind_on date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.project_permits;
  v_side text;
  v_owner text;
begin
  select * into m from public.project_permits where id = p_permit for update;
  v_side := public.project_side(m.project_id);
  if m.id is null or v_side is null then raise exception 'step not found' using errcode = 'P0002'; end if;
  if v_side = 'viewer' or (v_side = 'customer' and m.owner <> 'customer') then
    raise exception 'this step is not yours to update' using errcode = '42501';
  end if;
  if p_status not in ('not_started', 'filed', 'done', 'not_needed') then raise exception 'choose a status' using errcode = '23514'; end if;
  if v_side = 'customer' and p_status = 'not_needed' then raise exception 'this step is not yours to update' using errcode = '42501'; end if;
  if p_status = 'not_needed' and length(trim(coalesce(p_note, ''))) < 5 then raise exception 'say why this step is not needed' using errcode = '23514'; end if;
  v_owner := case when v_side = 'company' then coalesce(p_owner, m.owner) else m.owner end;
  if v_owner not in ('company', 'customer') then raise exception 'choose who does this step' using errcode = '23514'; end if;
  if v_owner = 'customer' and public.contract_customer((select contract_id from public.projects where id = m.project_id)) is null then
    raise exception 'the customer has no VServe account linked to this project; send them the onboarding link first' using errcode = '55000';
  end if;
  update public.project_permits set status = p_status, owner = v_owner,
    reference = nullif(trim(coalesce(p_reference, '')), ''), note = nullif(trim(coalesce(p_note, '')), ''),
    filed_on = case when p_status = 'not_started' then null when p_status in ('filed', 'done') then coalesce(filed_on, public.manila_today()) else filed_on end,
    done_on = case when p_status = 'done' then coalesce(done_on, public.manila_today()) end,
    remind_on = case when p_status in ('done', 'not_needed') then null when p_remind_on is not null then p_remind_on
      when p_status = 'filed' and m.status <> 'filed' then public.add_working_days(public.manila_today(), m.target_days) else remind_on end
  where id = m.id;
  if v_side = 'company' and v_owner = 'customer' and m.owner <> 'customer' and p_status not in ('done', 'not_needed') then
    perform public.notify_profile(public.contract_customer(k.contract_id), 'permit_yours', 'A step for you: ' || m.label,
      public.company_display_name(m.company_id) || ' asks you to do this step for your solar project.', '/me/projects/' || k.id)
    from public.projects k where k.id = m.project_id;
  elsif v_side = 'company' and p_status = 'done' and m.status <> 'done' then
    perform public.notify_profile(public.contract_customer(k.contract_id), 'permit_done', 'Done: ' || m.label,
      'This step of your solar project is finished.', '/me/projects/' || k.id)
    from public.projects k where k.id = m.project_id and public.contract_customer(k.contract_id) is not null;
  elsif v_side = 'customer' then
    perform public.notify_company(m.company_id, array['owner', 'admin', 'sales']::public.member_role[], 'permit_customer',
      'The customer updated: ' || m.label, 'Status: ' || replace(p_status, '_', ' ') || '.',
      '/w/' || (select slug from public.companies where id = m.company_id) || '/projects/' || m.project_id);
  end if;
end $$;

-- Every morning: remind whoever owns a step whose reminder date has come, then again every 7 days.
create or replace function public.projects_tick() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  m record;
  n integer := 0;
begin
  for m in select x.*, p.contract_id, c.slug from public.project_permits x join public.projects p on p.id = x.project_id
    join public.companies c on c.id = x.company_id
    where x.status in ('not_started', 'filed') and x.remind_on <= public.manila_today() for update of x loop
    if m.owner = 'customer' then
      perform public.notify_profile(public.contract_customer(m.contract_id), 'permit_reminder', 'Reminder: ' || m.label,
        'This step of your solar project is still open. Check it, then update it here.', '/me/projects/' || m.project_id)
      where public.contract_customer(m.contract_id) is not null;
    else
      perform public.notify_company(m.company_id, array['owner', 'admin', 'sales']::public.member_role[], 'permit_reminder', 'Reminder: ' || m.label,
        case when m.filed_on is not null then 'Filed on ' || to_char(m.filed_on, 'FMMonth DD, YYYY') || ' and still open. Follow it up, then update it here.'
          else 'This step is still open. Update it here.' end, '/w/' || m.slug || '/projects/' || m.project_id);
    end if;
    update public.project_permits set remind_on = public.manila_today() + 7 where id = m.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.projects_tick() from public, anon, authenticated;

-- ---------------------------------------------------------------- files: company-files/{company}/projects/{project}/{file}
create or replace function public.project_file_access(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_name, '/');
  v_side text;
begin
  if cardinality(parts) <> 4 or parts[2] <> 'projects' or parts[3] !~ '^[0-9a-f-]{36}$' then return false; end if;
  if not exists (select 1 from public.projects where id = parts[3]::uuid and company_id::text = parts[1]) then return false; end if;
  v_side := public.project_side(parts[3]::uuid);
  if p_write then
    return coalesce(v_side = 'company' or (v_side = 'customer'
      and exists (select 1 from public.project_permits where project_id = parts[3]::uuid and owner = 'customer')), false);
  end if;
  return coalesce(v_side = 'customer' and exists (select 1 from public.project_files f where f.path = p_name and (f.customer_visible or f.uploaded_by = auth.uid())), false);
end $$;
revoke execute on function public.project_file_access(text, boolean) from public, anon;
grant execute on function public.project_file_access(text, boolean) to authenticated;
create policy project_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'company-files' and public.project_file_access(name, true));
create policy project_files_read on storage.objects for select to authenticated
  using (bucket_id = 'company-files' and public.project_file_access(name, false));

create or replace function public.add_project_file(p_project uuid, p_checklist uuid, p_permit uuid, p_path text, p_name text, p_mime text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  p public.projects;
  v_side text := public.project_side(p_project);
  v_id uuid;
begin
  select * into p from public.projects where id = p_project;
  if v_side is null then raise exception 'project not found' using errcode = 'P0002'; end if;
  if v_side = 'viewer' or (v_side = 'customer' and not exists (
    select 1 from public.project_permits where id = p_permit and project_id = p.id and owner = 'customer')) then
    raise exception 'this step is not yours to update' using errcode = '42501';
  end if;
  if (p_checklist is not null and not exists (select 1 from public.project_checklist where id = p_checklist and project_id = p.id))
    or (p_permit is not null and not exists (select 1 from public.project_permits where id = p_permit and project_id = p.id)) then
    raise exception 'step not found' using errcode = 'P0002';
  end if;
  if p_path not like p.company_id || '/projects/' || p.id || '/%' then raise exception 'file not found' using errcode = '23514'; end if;
  if (select count(*) from public.project_files where project_id = p.id) >= 300 then raise exception 'a project can have 300 files' using errcode = '23514'; end if;
  insert into public.project_files (project_id, company_id, checklist_id, permit_id, path, name, mime)
  values (p.id, p.company_id, p_checklist, p_permit, p_path, left(p_name, 200), p_mime) returning id into v_id;
  return v_id;
end $$;
create or replace function public.set_project_file_visible(p_file uuid, p_visible boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.project_for_team((select project_id from public.project_files where id = p_file), false);
  update public.project_files set customer_visible = p_visible where id = p_file;
end $$;

-- ---------------------------------------------------------------- handover
-- p_pack is built by the server from the as-built design version; serials and tests come from here.
create or replace function public.handover_project(p_project uuid, p_design_version integer, p_pack jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.projects := public.project_for_team(p_project, true);
begin
  if p.commissioned_at is null then raise exception 'record the commissioning tests first' using errcode = '55000'; end if;
  if not exists (select 1 from public.project_serials where project_id = p.id) and not exists (select 1 from public.serials where lead_id = p.lead_id) then
    raise exception 'add the serial numbers first' using errcode = '55000';
  end if;
  if length(trim(coalesce(p_pack ->> 'monitoring', ''))) < 10 then raise exception 'write how the customer opens the monitoring app' using errcode = '23514'; end if;
  if length(trim(coalesce(p_pack ->> 'maintenance', ''))) < 10 then raise exception 'write the maintenance schedule' using errcode = '23514'; end if;
  if p.design_id is not null and p_design_version is not null and not exists (
    select 1 from public.design_versions where design_id = p.design_id and version = p_design_version) then
    raise exception 'choose the as-built design version' using errcode = '23514';
  end if;
  update public.projects set handed_over_at = now(), design_version = coalesce(p_design_version, design_version),
    handover_pack = p_pack || jsonb_build_object('commissioning', p.commissioning, 'serials', public.project_all_serials(p.id))
  where id = p.id;
  perform public.advance_lead(p.lead_id, 'handover', 'Handover pack given to the customer');
  perform public.notify_profile(public.contract_customer(p.contract_id), 'project_handover', 'Your solar handover pack is ready',
    'It has your as-built drawings, serial numbers, warranties, monitoring instructions and maintenance schedule. Keep a copy.', '/me/projects/' || p.id || '/handover')
  where public.contract_customer(p.contract_id) is not null;
end $$;
-- Typed in here, plus those confirmed on the project's parts deliveries.
create or replace function public.project_all_serials(p_project uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'item', x.item, 'serial', x.serial) order by x.item, x.serial), '[]')
  from (select s.id, s.item, s.serial from public.project_serials s where s.project_id = p_project
    union all select null, d.item, d.serial from public.serials d join public.projects p on p.lead_id = d.lead_id and p.company_id = d.buyer_company_id
      where p.id = p_project and not exists (select 1 from public.project_serials z where z.project_id = p_project and z.serial = d.serial)) x;
$$;
revoke execute on function public.project_all_serials(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- one read for both sides
create or replace function public.project_detail(p_project uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  p public.projects;
  v_side text := public.project_side(p_project);
begin
  if v_side is null then return null; end if;
  select * into p from public.projects where id = p_project;
  return jsonb_build_object('id', p.id, 'side', v_side, 'companyId', p.company_id, 'companyName', public.company_display_name(p.company_id),
    'contractId', p.contract_id, 'leadId', case when v_side <> 'customer' then p.lead_id end, 'name', p.name, 'systemType', p.system_type, 'kwp', p.kwp,
    'designId', case when v_side <> 'customer' then p.design_id end, 'designVersion', p.design_version,
    'hasCustomer', public.contract_customer(p.contract_id) is not null,
    'commissioning', p.commissioning, 'commissionedAt', p.commissioned_at, 'handedOverAt', p.handed_over_at, 'pack', p.handover_pack, 'createdAt', p.created_at,
    'checklist', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label, 'needsPhoto', c.needs_photo,
      'note', case when v_side <> 'customer' then c.note end, 'doneAt', c.done_at) order by c.pos), '[]') from public.project_checklist c where c.project_id = p.id),
    'permits', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'label', m.label, 'owner', m.owner, 'status', m.status, 'filedOn', m.filed_on,
      'doneOn', m.done_on, 'remindOn', m.remind_on, 'reference', m.reference, 'note', m.note) order by m.pos), '[]') from public.project_permits m where m.project_id = p.id),
    'files', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'checklistId', f.checklist_id, 'permitId', f.permit_id, 'path', f.path, 'name', f.name,
      'mime', f.mime, 'customerVisible', f.customer_visible) order by f.created_at), '[]') from public.project_files f
      where f.project_id = p.id and (v_side <> 'customer' or f.customer_visible or f.uploaded_by = auth.uid())),
    'serials', public.project_all_serials(p.id));
end $$;

create or replace function public.company_projects(p_company uuid)
returns table (id uuid, name text, customer text, city text, kwp numeric, checklist_done bigint, checklist_total bigint,
  permits_open bigint, permits_due bigint, commissioned_at timestamptz, handed_over_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, l.full_name, l.city, p.kwp,
    (select count(*) from public.project_checklist c where c.project_id = p.id and c.done_at is not null),
    (select count(*) from public.project_checklist c where c.project_id = p.id),
    (select count(*) from public.project_permits m where m.project_id = p.id and m.status in ('not_started', 'filed')),
    (select count(*) from public.project_permits m where m.project_id = p.id and m.status in ('not_started', 'filed') and m.remind_on <= public.manila_today()),
    p.commissioned_at, p.handed_over_at, p.created_at
  from public.projects p join public.leads l on l.id = p.lead_id
  where p.company_id = p_company and public.is_member(p_company) order by p.handed_over_at nulls first, p.created_at desc limit 500;
$$;
create or replace function public.project_for_contract(p_contract uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.projects where contract_id = p_contract and public.project_side(id) is not null;
$$;

do $$
declare f text;
begin
  foreach f in array array['set_checklist_item(uuid, boolean, text)', 'add_checklist_item(uuid, text, boolean)', 'add_project_serials(uuid, text, text[])',
    'remove_project_serial(uuid)', 'commission_project(uuid, jsonb, uuid)', 'set_project_permit(uuid, text, text, text, text, date)',
    'add_project_file(uuid, uuid, uuid, text, text, text)', 'set_project_file_visible(uuid, boolean)', 'handover_project(uuid, integer, jsonb)',
    'project_detail(uuid)', 'company_projects(uuid)', 'project_for_contract(uuid)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    -- 08:10 in Manila.
    execute $s$select cron.schedule('projects-tick', '10 0 * * *', 'select public.projects_tick()')$s$;
  end if;
end $$;
