-- Prompt 07: CRM. Spec: docs/sales-pipeline.md, docs/data-model.md (CRM), decisions 2026-12-16.
-- Every table is company-owned (company_id) with row-level security:
--   read: any member of the company only (customer data: not even VServe admins);
--   write: owner, admin, sales ("lead editors"); engineers and installers may add notes.
-- Stage, lost reason and score change only through database functions.

-- ---------------------------------------------------------------- types
create type public.lead_stage as enum (
  'new', 'contacted', 'qualified', 'site_survey', 'design', 'proposal_sent', 'negotiation', 'won',
  'financing', 'contract', 'installation', 'commissioned', 'handover', 'lost'
);
create type public.lead_source as enum (
  'landing_page', 'marketplace', 'meta_ads', 'google_ads', 'manual', 'walk_in', 'referral', 'website_embed', 'onboarding_link'
);
create type public.lost_reason as enum ('price', 'timing', 'financing_denied', 'competitor', 'not_qualified', 'no_response');

-- Roles that may change leads (decisions 2026-12-16).
create or replace function public.can_edit_leads(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.has_role(p_company, array['owner', 'admin', 'sales']::public.member_role[]);
$$;
revoke execute on function public.can_edit_leads(uuid) from public, anon;
grant execute on function public.can_edit_leads(uuid) to authenticated;

-- ---------------------------------------------------------------- pipeline settings per company
create table public.pipeline_settings (
  company_id uuid primary key references public.companies (id) on delete cascade,
  stage_labels jsonb not null default '{}',
  -- Hours per stage, counted in working hours. Default: new leads contacted within 2 hours.
  stage_sla_hours jsonb not null default '{"new": 2}',
  -- ISO weekdays (1 = Monday) and local opening hours, Asia/Manila.
  working_hours jsonb not null default '{"days": [1, 2, 3, 4, 5, 6], "start": "08:00", "end": "17:00"}',
  updated_at timestamptz not null default now()
);
create trigger pipeline_settings_touch before update on public.pipeline_settings
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- campaigns (spend entered monthly)
create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  name text not null check (length(name) between 2 and 120),
  channel text not null check (channel in ('meta', 'google', 'tiktok', 'print', 'event', 'other')),
  starts_on date,
  ends_on date,
  -- {"2026-12": 1500000, ...} centavos per month
  spend_centavos jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index campaigns_company_idx on public.campaigns (company_id);
create trigger campaigns_touch before update on public.campaigns for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- leads
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  customer_profile_id uuid references public.customer_profiles (id) on delete set null,
  -- contact
  full_name text not null check (length(full_name) between 2 and 120),
  phone_e164 text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  email text check (email is null or email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  preferred_channel text check (preferred_channel in ('call', 'sms', 'viber', 'messenger', 'email')),
  -- property
  address text,
  location extensions.geography(Point, 4326),
  barangay text,
  city text,
  province text,
  property_type text check (property_type in ('house', 'townhouse', 'condo', 'commercial')),
  occupancy text check (occupancy in ('owner', 'tenant')),
  roof_type text,
  roof_age_years smallint check (roof_age_years between 0 and 150),
  roof_suitable boolean,
  -- energy and goals
  utility text,
  monthly_bill_centavos bigint check (monthly_bill_centavos >= 0),
  monthly_kwh numeric(10, 2) check (monthly_kwh >= 0),
  daytime_share_pct numeric(5, 2) check (daytime_share_pct between 0 and 100),
  appliances text,
  planned_additions text,
  goal text check (goal in ('save', 'backup', 'both')),
  budget_centavos bigint check (budget_centavos >= 0),
  estimate_low_centavos bigint check (estimate_low_centavos >= 0),
  financing_interest boolean not null default false,
  timeline_months smallint check (timeline_months between 0 and 60),
  consent_at timestamptz,
  financing_share_consent boolean not null default false,
  -- pipeline
  source public.lead_source not null default 'manual',
  campaign_id uuid references public.campaigns (id) on delete set null,
  utm jsonb not null default '{}',
  ad_ref text,
  stage public.lead_stage not null default 'new',
  stage_changed_at timestamptz not null default now(),
  lost_reason public.lost_reason,
  score smallint check (score between 0 and 100),
  value_centavos bigint check (value_centavos >= 0),
  assigned_to uuid references public.profiles (id) on delete set null,
  next_task_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint leads_lost_needs_reason check ((stage = 'lost') = (lost_reason is not null))
);
create index leads_company_stage_idx on public.leads (company_id, stage, stage_changed_at);
create index leads_company_assigned_idx on public.leads (company_id, assigned_to);
create index leads_location_gix on public.leads using gist (location);
create trigger leads_touch before update on public.leads for each row execute function public.touch_updated_at();

-- The person assigned must be on the same company team.
create or replace function public.check_lead_assignee() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.assigned_to is not null and not exists (
    select 1 from public.company_members where company_id = new.company_id and profile_id = new.assigned_to
  ) then
    raise exception 'assignee is not on this company team' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger leads_assignee before insert or update of assigned_to, company_id on public.leads
  for each row execute function public.check_lead_assignee();
revoke execute on function public.check_lead_assignee() from public, anon, authenticated;

-- ---------------------------------------------------------------- timeline, tasks, messages, files
create table public.lead_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  kind text not null check (kind in ('created', 'stage_changed', 'note', 'call', 'message', 'file', 'task', 'assigned', 'bill_read', 'onboarding')),
  body text,
  data jsonb not null default '{}',
  actor_id uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index lead_events_lead_idx on public.lead_events (lead_id, created_at desc);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  title text not null check (length(title) between 2 and 200),
  due_at timestamptz not null,
  assigned_to uuid references public.profiles (id) on delete set null,
  done_at timestamptz,
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index tasks_lead_idx on public.tasks (lead_id, due_at);
create index tasks_company_open_idx on public.tasks (company_id, assigned_to, due_at) where done_at is null;

create table public.message_templates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  name text not null check (length(name) between 2 and 80),
  channel text not null check (channel in ('sms', 'email', 'viber', 'messenger')),
  subject text,
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index message_templates_company_idx on public.message_templates (company_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  channel text not null check (channel in ('sms', 'email', 'viber', 'messenger', 'call')),
  direction text not null default 'out' check (direction in ('out', 'in')),
  body text not null,
  template_id uuid references public.message_templates (id) on delete set null,
  status text not null default 'logged' check (status in ('logged', 'queued', 'sent', 'failed', 'copied')),
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index messages_lead_idx on public.messages (lead_id, created_at desc);

create table public.files (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  lead_id uuid references public.leads (id) on delete cascade,
  kind text not null check (kind in ('bill', 'photo', 'document', 'other')),
  path text not null check (public.company_from_path(path) = company_id),
  name text not null,
  mime text not null,
  size_bytes integer not null check (size_bytes between 1 and 20971520),
  uploaded_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index files_lead_idx on public.files (lead_id, created_at desc);

-- ---------------------------------------------------------------- row-level security
alter table public.pipeline_settings enable row level security;
alter table public.campaigns enable row level security;
alter table public.leads enable row level security;
alter table public.lead_events enable row level security;
alter table public.tasks enable row level security;
alter table public.message_templates enable row level security;
alter table public.messages enable row level security;
alter table public.files enable row level security;

-- Read: members of the company; VServe admins for support.
create policy pipeline_settings_select on public.pipeline_settings for select to authenticated using (public.is_member(company_id));
create policy campaigns_select on public.campaigns for select to authenticated using (public.is_member(company_id));
create policy leads_select on public.leads for select to authenticated using (public.is_member(company_id));
create policy lead_events_select on public.lead_events for select to authenticated using (public.is_member(company_id));
create policy tasks_select on public.tasks for select to authenticated using (public.is_member(company_id));
create policy templates_select on public.message_templates for select to authenticated using (public.is_member(company_id));
create policy messages_select on public.messages for select to authenticated using (public.is_member(company_id));
create policy files_select on public.files for select to authenticated using (public.is_member(company_id));

-- Settings and campaigns: owner and admin.
create policy pipeline_settings_write on public.pipeline_settings for all to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_role(company_id, array['owner', 'admin']::public.member_role[]));
create policy campaigns_write on public.campaigns for all to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_role(company_id, array['owner', 'admin']::public.member_role[]));
create policy templates_write on public.message_templates for all to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_role(company_id, array['owner', 'admin']::public.member_role[]));

-- Leads: editors insert and update (stage, lost reason and score columns are not granted).
create policy leads_insert on public.leads for insert to authenticated
  with check (public.can_edit_leads(company_id) and stage = 'new' and lost_reason is null and score is null);
create policy leads_update on public.leads for update to authenticated
  using (public.can_edit_leads(company_id)) with check (public.can_edit_leads(company_id));

-- Events: editors log calls and notes; engineers and installers add notes. Other kinds come from functions.
create policy lead_events_insert on public.lead_events for insert to authenticated
  with check (
    actor_id = auth.uid()
    and exists (select 1 from public.leads l where l.id = lead_id and l.company_id = lead_events.company_id)
    and (
      (kind in ('note', 'call') and public.can_edit_leads(company_id))
      or (kind = 'note' and public.has_role(company_id, array['engineer', 'installer']::public.member_role[]))
    )
  );

-- Tasks, messages, files: editors.
create policy tasks_write on public.tasks for all to authenticated
  using (public.can_edit_leads(company_id))
  with check (public.can_edit_leads(company_id) and exists (select 1 from public.leads l where l.id = lead_id and l.company_id = tasks.company_id));
create policy messages_insert on public.messages for insert to authenticated
  with check (public.can_edit_leads(company_id) and created_by = auth.uid()
    and exists (select 1 from public.leads l where l.id = lead_id and l.company_id = messages.company_id));
create policy files_insert on public.files for insert to authenticated
  with check (public.can_edit_leads(company_id) and uploaded_by = auth.uid()
    and (lead_id is null or exists (select 1 from public.leads l where l.id = lead_id and l.company_id = files.company_id)));

-- ---------------------------------------------------------------- privileges
revoke all on public.pipeline_settings, public.campaigns, public.leads, public.lead_events, public.tasks,
  public.message_templates, public.messages, public.files from anon, authenticated;
grant select on public.pipeline_settings, public.campaigns, public.leads, public.lead_events, public.tasks,
  public.message_templates, public.messages, public.files to authenticated;
grant insert, update, delete on public.pipeline_settings, public.campaigns, public.message_templates, public.tasks to authenticated;
grant insert on public.lead_events, public.messages, public.files to authenticated;
grant insert (company_id, customer_profile_id, full_name, phone_e164, email, preferred_channel, address, location, barangay,
  city, province, property_type, occupancy, roof_type, roof_age_years, roof_suitable, utility, monthly_bill_centavos,
  monthly_kwh, daytime_share_pct, appliances, planned_additions, goal, budget_centavos, estimate_low_centavos,
  financing_interest, timeline_months, consent_at, financing_share_consent, source, campaign_id, utm, ad_ref,
  value_centavos, assigned_to, next_task_at, created_by) on public.leads to authenticated;
grant update (customer_profile_id, full_name, phone_e164, email, preferred_channel, address, location, barangay,
  city, province, property_type, occupancy, roof_type, roof_age_years, roof_suitable, utility, monthly_bill_centavos,
  monthly_kwh, daytime_share_pct, appliances, planned_additions, goal, budget_centavos, estimate_low_centavos,
  financing_interest, timeline_months, consent_at, financing_share_consent, campaign_id, value_centavos, assigned_to,
  next_task_at) on public.leads to authenticated;

-- Private bucket for lead files (bills, photos): same folder rule as verification documents.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('company-files', 'company-files', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;
create policy company_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'company-files' and public.can_edit_leads(public.company_from_path(name)));
create policy company_files_select on storage.objects for select to authenticated
  using (bucket_id = 'company-files' and public.is_member(public.company_from_path(name)));

-- ---------------------------------------------------------------- functions
-- New lead: inserts the lead and its "created" event. Returns the lead id.
create or replace function public.log_lead_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.lead_events (company_id, lead_id, kind, data, actor_id)
  values (new.company_id, new.id, 'created', jsonb_build_object('source', new.source), auth.uid());
  return new;
end $$;
create trigger leads_created after insert on public.leads for each row execute function public.log_lead_created();
revoke execute on function public.log_lead_created() from public, anon, authenticated;

-- Moves a lead to another stage. Lost needs a reason; leaving lost clears it.
create or replace function public.move_lead(p_lead uuid, p_stage public.lead_stage, p_lost_reason public.lost_reason default null, p_note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.leads;
begin
  select * into v from public.leads where id = p_lead for update;
  if not found or not public.is_member(v.company_id) then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;
  if not public.can_edit_leads(v.company_id) then
    raise exception 'only owner, admin or sales can move leads' using errcode = '42501';
  end if;
  if p_stage = v.stage then
    return;
  end if;
  if p_stage = 'lost' and p_lost_reason is null then
    raise exception 'a lost lead needs a reason' using errcode = '23514';
  end if;
  update public.leads
  set stage = p_stage,
      lost_reason = case when p_stage = 'lost' then p_lost_reason end,
      stage_changed_at = now()
  where id = p_lead;
  insert into public.lead_events (company_id, lead_id, kind, body, data, actor_id)
  values (v.company_id, p_lead, 'stage_changed', nullif(trim(p_note), ''),
    jsonb_build_object('from', v.stage, 'to', p_stage, 'lost_reason', p_lost_reason), auth.uid());
end $$;
revoke execute on function public.move_lead(uuid, public.lead_stage, public.lost_reason, text) from public, anon;
grant execute on function public.move_lead(uuid, public.lead_stage, public.lost_reason, text) to authenticated;

-- Default pipeline settings for every company (new and existing).
insert into public.pipeline_settings (company_id) select id from public.companies on conflict do nothing;
create or replace function public.create_pipeline_settings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.pipeline_settings (company_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger companies_pipeline_settings after insert on public.companies
  for each row execute function public.create_pipeline_settings();
revoke execute on function public.create_pipeline_settings() from public, anon, authenticated;

-- Score settings (decisions 2026-12-16).
insert into public.settings (key, value, description) values
  ('crm.score.pointsPerCheck', '20', 'Points for each qualification check (5 checks)'),
  ('crm.score.hotMin', '80', 'Lowest score shown as Hot'),
  ('crm.score.warmMin', '40', 'Lowest score shown as Warm')
on conflict (key) do nothing;
