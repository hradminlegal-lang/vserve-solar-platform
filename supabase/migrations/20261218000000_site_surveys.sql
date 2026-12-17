-- Prompt 09: site survey on a phone, offline (docs/sales-pipeline.md "Site survey").
-- The phone keeps a draft and sends changes when online. Each field carries the time it was
-- changed on the phone; the server keeps the newest value per field (last write wins per field).
-- Photos have ids made on the phone, so a retried upload never makes a second copy.
-- Owner's decisions (2026-12-17): everyone but viewers can survey; core items are required.

create or replace function public.can_survey(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.has_role(p_company, array['owner', 'admin', 'sales', 'engineer', 'installer']::public.member_role[]);
$$;
revoke execute on function public.can_survey(uuid) from public, anon;
grant execute on function public.can_survey(uuid) to authenticated;

-- Field keys a survey may hold (anything else is dropped).
create or replace function public.survey_fields() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'roof_material', 'roof_condition', 'roof_access', 'roof_length_m', 'roof_width_m', 'roof_pitch_deg',
    'rafter_spacing_cm', 'shading', 'main_panel_rating_a', 'main_panel_free_slots', 'meter_type',
    'inverter_location', 'battery_location', 'cable_route_m', 'internet', 'earth_electrode',
    'structure_check', 'notes'
  ];
$$;
-- Must be filled before Complete (owner's "core items").
create or replace function public.survey_required_fields() returns text[]
language sql immutable set search_path = '' as $$
  select array['roof_material', 'roof_condition', 'roof_access', 'roof_length_m', 'roof_width_m',
    'main_panel_rating_a', 'main_panel_free_slots', 'meter_type', 'inverter_location', 'cable_route_m'];
$$;
create or replace function public.survey_photo_items() returns text[]
language sql immutable set search_path = '' as $$
  select array['roof', 'roof_access', 'shading', 'main_breaker', 'meter', 'inverter_location', 'cable_route', 'earth_electrode', 'other'];
$$;
create or replace function public.survey_required_photos() returns text[]
language sql immutable set search_path = '' as $$
  select array['roof', 'main_breaker', 'meter'];
$$;

create table public.site_surveys (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  lead_id uuid not null unique references public.leads (id) on delete cascade,
  "values" jsonb not null default '{}' check (jsonb_typeof("values") = 'object' and octet_length("values"::text) <= 50000),
  -- {"field": "2026-12-18T09:00:00Z"}: when each field was last changed on a phone
  stamps jsonb not null default '{}' check (jsonb_typeof(stamps) = 'object'),
  status text not null default 'draft' check (status in ('draft', 'complete')),
  completed_by uuid references public.profiles (id) on delete set null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger site_surveys_touch before update on public.site_surveys for each row execute function public.touch_updated_at();
alter table public.site_surveys enable row level security;
create policy site_surveys_select on public.site_surveys for select to authenticated using (public.is_member(company_id));
revoke all on public.site_surveys from anon, authenticated;
grant select on public.site_surveys to authenticated;

create table public.survey_photos (
  id uuid primary key, -- made on the phone
  company_id uuid not null references public.companies (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  item text not null check (item = any (public.survey_photo_items())),
  path text not null unique,
  bytes integer not null check (bytes between 1 and 20971520),
  taken_at timestamptz not null,
  uploaded_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint survey_photos_path check (path = company_id || '/surveys/' || lead_id || '/' || id || '.jpg')
);
create index survey_photos_lead_idx on public.survey_photos (lead_id);
alter table public.survey_photos enable row level security;
create policy survey_photos_select on public.survey_photos for select to authenticated using (public.is_member(company_id));
revoke all on public.survey_photos from anon, authenticated;
grant select on public.survey_photos to authenticated;

-- Survey photos go to company-files/<company>/surveys/<lead>/<photo>.jpg.
create policy company_files_survey_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'company-files'
    and (string_to_array(name, '/'))[2] = 'surveys'
    and public.can_survey(public.company_from_path(name))
  );

-- Saves changes from a phone: {"field": {"v": value, "at": "ISO time"}}. For each field the newer
-- change wins; older ones are ignored. Returns the survey's values and stamps after merging.
create or replace function public.save_survey(p_lead uuid, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid;
  v_survey public.site_surveys;
  v_key text;
  v_change jsonb;
  v_at timestamptz;
begin
  select company_id into v_company from public.leads where id = p_lead;
  if v_company is null or not public.is_member(v_company) then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;
  if not public.can_survey(v_company) then
    raise exception 'viewers cannot edit surveys' using errcode = '42501';
  end if;
  if jsonb_typeof(p_changes) <> 'object' then
    raise exception 'bad changes' using errcode = '22023';
  end if;
  insert into public.site_surveys (company_id, lead_id) values (v_company, p_lead)
  on conflict (lead_id) do nothing;
  select * into v_survey from public.site_surveys where lead_id = p_lead for update;

  for v_key, v_change in select * from jsonb_each(p_changes) loop
    continue when not (v_key = any (public.survey_fields())) or jsonb_typeof(v_change) <> 'object';
    begin
      v_at := least((v_change ->> 'at')::timestamptz, now() + interval '5 minutes');
    exception when others then
      continue;
    end;
    continue when v_at is null;
    if v_survey.stamps ->> v_key is null or v_at > (v_survey.stamps ->> v_key)::timestamptz then
      v_survey."values" := case
        when v_change -> 'v' is null or v_change -> 'v' = 'null'::jsonb then v_survey."values" - v_key
        else jsonb_set(v_survey."values", array[v_key], v_change -> 'v')
      end;
      v_survey.stamps := jsonb_set(v_survey.stamps, array[v_key], to_jsonb(v_at));
    end if;
  end loop;

  update public.site_surveys set "values" = v_survey."values", stamps = v_survey.stamps where id = v_survey.id;
  return jsonb_build_object('values', v_survey."values", 'stamps', v_survey.stamps, 'status', v_survey.status);
end $$;
revoke execute on function public.save_survey(uuid, jsonb) from public, anon;
grant execute on function public.save_survey(uuid, jsonb) to authenticated;

-- Records an uploaded photo. Safe to call again with the same id.
create or replace function public.add_survey_photo(p_id uuid, p_lead uuid, p_item text, p_bytes integer, p_taken_at timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid;
begin
  select company_id into v_company from public.leads where id = p_lead;
  if v_company is null or not public.is_member(v_company) then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;
  if not public.can_survey(v_company) then
    raise exception 'viewers cannot edit surveys' using errcode = '42501';
  end if;
  insert into public.survey_photos (id, company_id, lead_id, item, path, bytes, taken_at)
  values (p_id, v_company, p_lead, p_item, v_company || '/surveys/' || p_lead || '/' || p_id || '.jpg', p_bytes, least(p_taken_at, now()))
  on conflict (id) do nothing;
end $$;
revoke execute on function public.add_survey_photo(uuid, uuid, text, integer, timestamptz) from public, anon;
grant execute on function public.add_survey_photo(uuid, uuid, text, integer, timestamptz) to authenticated;

-- What is still missing before Complete.
create or replace function public.survey_missing(p_lead uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(x), '{}') from (
    select f as x from unnest(public.survey_required_fields()) f
    where not exists (
      select 1 from public.site_surveys s
      where s.lead_id = p_lead and s."values" ? f
        and s."values" -> f not in ('""'::jsonb, 'null'::jsonb)
    )
    union all
    select 'photo:' || p from unnest(public.survey_required_photos()) p
    where not exists (select 1 from public.survey_photos sp where sp.lead_id = p_lead and sp.item = p)
  ) m;
$$;
-- Used only inside complete_survey, so nobody can probe other companies' leads with it.
revoke execute on function public.survey_missing(uuid) from public, anon, authenticated;

create or replace function public.complete_survey(p_lead uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid;
  v_missing text[];
begin
  select company_id into v_company from public.leads where id = p_lead;
  if v_company is null or not public.is_member(v_company) then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;
  if not public.can_survey(v_company) then
    raise exception 'viewers cannot edit surveys' using errcode = '42501';
  end if;
  v_missing := public.survey_missing(p_lead);
  if cardinality(v_missing) > 0 then
    raise exception 'survey incomplete: %', array_to_string(v_missing, ',') using errcode = '23514';
  end if;
  update public.site_surveys set status = 'complete', completed_by = auth.uid(), completed_at = now()
  where lead_id = p_lead;
  insert into public.lead_events (company_id, lead_id, kind, body, actor_id)
  values (v_company, p_lead, 'note', 'Site survey completed', auth.uid());
end $$;
revoke execute on function public.complete_survey(uuid) from public, anon;
grant execute on function public.complete_survey(uuid) to authenticated;
