-- Prompt 04 part 3: verification documents, admin review, level changes, daily expiry job,
-- public company data. Spec: docs/trust.md (verification levels).
-- Levels are changed only by platform admins through set_verification_level(), and only up to
-- what the approved, unexpired documents support. The daily job drops a level when a required
-- document expires and tells the company why.

-- ---------------------------------------------------------------- storage buckets
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('company-docs', 'company-docs', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png']),
  ('company-logos', 'company-logos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- The company id is the first folder of every object path: "<company uuid>/<file>".
create or replace function public.company_from_path(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select case
    when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and position('/' in p_name) > 0
    then split_part(p_name, '/', 1)::uuid
  end;
$$;

-- Documents: owners and admins of the company upload; the company's members and platform admins
-- read. Nobody overwrites or deletes through the API.
create policy company_docs_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'company-docs'
    and public.has_role(public.company_from_path(name), array['owner', 'admin']::public.member_role[])
  );
create policy company_docs_select on storage.objects for select to authenticated
  using (
    bucket_id = 'company-docs'
    and (public.is_member(public.company_from_path(name)) or public.is_admin())
  );

-- Logos: public bucket (anyone can view by URL); owners and admins manage their own folder.
create policy company_logos_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'company-logos'
    and public.has_role(public.company_from_path(name), array['owner', 'admin']::public.member_role[])
  );
create policy company_logos_update on storage.objects for update to authenticated
  using (bucket_id = 'company-logos' and public.has_role(public.company_from_path(name), array['owner', 'admin']::public.member_role[]))
  with check (bucket_id = 'company-logos' and public.has_role(public.company_from_path(name), array['owner', 'admin']::public.member_role[]));
create policy company_logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'company-logos' and public.has_role(public.company_from_path(name), array['owner', 'admin']::public.member_role[]));

-- A document row must point at a file in its own company's folder.
alter table public.verifications
  add constraint verifications_file_in_company_folder
  check (public.company_from_path(file_path) = company_id) not valid;

-- ---------------------------------------------------------------- notices to companies
create table public.company_notices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  kind text not null check (kind in ('expiry_30', 'expiry_7', 'doc_expired', 'level_dropped', 'level_set', 'doc_approved', 'doc_rejected')),
  ref text not null default '',
  message text not null,
  created_at timestamptz not null default now(),
  unique (company_id, kind, ref)
);
create index company_notices_company_idx on public.company_notices (company_id, created_at desc);
alter table public.company_notices enable row level security;
create policy notices_select on public.company_notices for select to authenticated
  using (public.is_member(company_id) or public.is_admin());
revoke all on public.company_notices from anon, authenticated;
grant select on public.company_notices to authenticated;

-- ---------------------------------------------------------------- what the documents support
-- Highest level the company's approved, unexpired documents allow (docs/trust.md). Admins still
-- check the other requirements (jobs, ratings) before choosing a level.
create or replace function public.document_level(p_company uuid, p_on date default current_date)
returns public.verification_level
language sql stable security definer set search_path = '' as $$
  with ok as (
    select distinct doc_type from public.verifications
    where company_id = p_company and status = 'approved' and (expires_at is null or expires_at >= p_on)
  )
  select case
    when (select count(*) from ok where doc_type in ('owner_id', 'dti_sec', 'business_permit', 'prc_licence', 'insurance')) = 5 then 'pro'
    when (select count(*) from ok where doc_type in ('owner_id', 'dti_sec', 'business_permit', 'prc_licence')) = 4 then 'verified'
    when (select count(*) from ok where doc_type in ('owner_id', 'dti_sec')) = 2 then 'basic'
    else 'unverified'
  end::public.verification_level;
$$;

-- ---------------------------------------------------------------- admin actions
create or replace function public.review_verification(p_id uuid, p_status public.verification_status, p_reason text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.verifications;
begin
  if not public.is_admin() then
    raise exception 'only VServe admins can review documents' using errcode = '42501';
  end if;
  if p_status not in ('approved', 'rejected') then
    raise exception 'choose approve or reject' using errcode = '22023';
  end if;
  if p_status = 'rejected' and length(coalesce(trim(p_reason), '')) < 5 then
    raise exception 'give the company a reason' using errcode = '22023';
  end if;
  update public.verifications
  set status = p_status, reviewer_id = auth.uid(), reason = nullif(trim(p_reason), '')
  where id = p_id
  returning * into v;
  if not found then
    raise exception 'document not found' using errcode = 'P0002';
  end if;
  insert into public.company_notices (company_id, kind, ref, message)
  values (
    v.company_id,
    case p_status when 'approved' then 'doc_approved' else 'doc_rejected' end,
    v.id::text || ':' || now()::text,
    case p_status
      when 'approved' then 'Document approved: ' || replace(v.doc_type, '_', ' ') || '.'
      else 'Document rejected: ' || replace(v.doc_type, '_', ' ') || '. Reason: ' || trim(p_reason)
    end
  );
  perform public.log_audit('verification.' || p_status::text, 'verifications', v.id::text,
    jsonb_build_object('company_id', v.company_id, 'doc_type', v.doc_type, 'reason', p_reason));
end $$;

create or replace function public.set_verification_level(p_company uuid, p_level public.verification_level, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.verification_level;
  v_max public.verification_level;
begin
  if not public.is_admin() then
    raise exception 'only VServe admins can change levels' using errcode = '42501';
  end if;
  if length(coalesce(trim(p_reason), '')) < 5 then
    raise exception 'give a reason' using errcode = '22023';
  end if;
  select verification_level into v_old from public.companies where id = p_company for update;
  if not found then
    raise exception 'company not found' using errcode = 'P0002';
  end if;
  v_max := public.document_level(p_company);
  if p_level > v_max then
    raise exception 'documents missing for this level (documents support %)', v_max using errcode = '22023';
  end if;
  update public.companies set verification_level = p_level where id = p_company;
  insert into public.company_notices (company_id, kind, ref, message)
  values (p_company, 'level_set', now()::text,
    'Your verification level is now ' || p_level::text || '. ' || trim(p_reason));
  perform public.log_audit('company.level', 'companies', p_company::text,
    jsonb_build_object('from', v_old, 'to', p_level, 'reason', p_reason));
end $$;

revoke execute on function public.review_verification(uuid, public.verification_status, text) from public, anon;
revoke execute on function public.set_verification_level(uuid, public.verification_level, text) from public, anon;
grant execute on function public.review_verification(uuid, public.verification_status, text),
  public.set_verification_level(uuid, public.verification_level, text) to authenticated;
revoke execute on function public.document_level(uuid, date) from public, anon;
grant execute on function public.document_level(uuid, date) to authenticated;
revoke execute on function public.company_from_path(text) from public, anon;
grant execute on function public.company_from_path(text) to authenticated;

-- ---------------------------------------------------------------- daily job
-- Reminders 30 and 7 days before an approved document expires; on expiry the document is marked
-- expired and the level drops to what the remaining documents support. Safe to run more than once
-- a day (notices are unique per document and date). Returns the number of notices written.
create or replace function public.run_verification_maintenance(p_today date default (now() at time zone 'Asia/Manila')::date)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer := 0;
  k integer;
  r record;
  v_new public.verification_level;
begin
  insert into public.company_notices (company_id, kind, ref, message)
  select v.company_id,
    case when v.expires_at = p_today + 30 then 'expiry_30' else 'expiry_7' end,
    v.id::text || ':' || v.expires_at::text,
    'Your ' || replace(v.doc_type, '_', ' ') || ' expires on ' || to_char(v.expires_at, 'Mon DD, YYYY') ||
      '. Upload the renewed document to keep your level.'
  from public.verifications v
  where v.status = 'approved' and v.expires_at in (p_today + 30, p_today + 7)
  on conflict (company_id, kind, ref) do nothing;
  get diagnostics k = row_count;
  n := n + k;

  with expired as (
    update public.verifications set status = 'expired'
    where status = 'approved' and expires_at < p_today
    returning id, company_id, doc_type, expires_at
  )
  insert into public.company_notices (company_id, kind, ref, message)
  select company_id, 'doc_expired', id::text,
    'Your ' || replace(doc_type, '_', ' ') || ' expired on ' || to_char(expires_at, 'Mon DD, YYYY') || '.'
  from expired
  on conflict (company_id, kind, ref) do nothing;
  get diagnostics k = row_count;
  n := n + k;

  for r in select id, verification_level from public.companies where verification_level <> 'unverified' loop
    v_new := least(r.verification_level, public.document_level(r.id, p_today));
    if v_new < r.verification_level then
      update public.companies set verification_level = v_new where id = r.id;
      insert into public.company_notices (company_id, kind, ref, message)
      values (r.id, 'level_dropped', p_today::text,
        'Your level dropped from ' || r.verification_level::text || ' to ' || v_new::text ||
        ' because a required document expired. Upload the renewed document to get it back.')
      on conflict (company_id, kind, ref) do nothing;
      perform public.log_audit('company.level_drop', 'companies', r.id::text,
        jsonb_build_object('from', r.verification_level, 'to', v_new, 'on', p_today));
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.run_verification_maintenance(date) from public, anon, authenticated;
grant execute on function public.run_verification_maintenance(date) to service_role;

-- ---------------------------------------------------------------- public company data
-- Same rows as before (companies past "unverified"), now with the logo.
create or replace view public.companies_public with (security_invoker = false) as
select id, type, trade_name, legal_name, slug, cities, verification_level, rating_avg, rating_count,
  median_response_hours, logo_path
from public.companies
where verification_level <> 'unverified';
grant select on public.companies_public to anon, authenticated;

-- Licence types only (no names or numbers), counted per public company, unexpired.
create view public.company_public_licences with (security_invoker = false) as
select l.company_id, l.licence_type, count(*)::int as people
from public.company_licences l
join public.companies c on c.id = l.company_id and c.verification_level <> 'unverified'
where l.expiry is null or l.expiry >= current_date
group by l.company_id, l.licence_type;
grant select on public.company_public_licences to anon, authenticated;

-- ---------------------------------------------------------------- schedule (hosted Supabase)
-- Runs every day at 00:15 Manila time (16:15 UTC). Skipped where pg_cron is not installed
-- (local test databases).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $s$select cron.schedule('verification-maintenance', '15 16 * * *', 'select public.run_verification_maintenance()')$s$;
  end if;
end $$;
