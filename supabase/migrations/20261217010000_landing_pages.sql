-- Prompt 08 part 2: company landing pages at /{company}/get-solar and the public lead form.

create table public.landing_pages (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null unique references public.companies (id) on delete cascade,
  template text not null default 'bill' check (template in ('bill', 'roof', 'testimonial')),
  -- headline, subhead, cta, accent, hero_path, seo_title, seo_description, testimonials[] (checked in the app)
  content jsonb not null default '{}' check (jsonb_typeof(content) = 'object' and octet_length(content::text) <= 20000),
  published boolean not null default false,
  published_at timestamptz,
  updated_at timestamptz not null default now()
);
create trigger landing_pages_touch before update on public.landing_pages for each row execute function public.touch_updated_at();
alter table public.landing_pages enable row level security;
create policy landing_select on public.landing_pages for select to authenticated using (public.is_member(company_id));
create policy landing_write on public.landing_pages for all to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_role(company_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.landing_pages from anon, authenticated;
grant select, insert, update on public.landing_pages to authenticated;

-- The published page, for anyone. Unpublished pages are not returned.
create or replace function public.get_landing_page(p_slug text)
returns table (company_id uuid, company_name text, logo_path text, verification_level text, template text, content jsonb)
language sql stable security definer set search_path = '' as $$
  select c.id, coalesce(c.trade_name, c.legal_name), c.logo_path, c.verification_level::text, p.template, p.content
  from public.landing_pages p join public.companies c on c.id = p.company_id
  where c.slug = p_slug and p.published;
$$;
revoke execute on function public.get_landing_page(text) from public;
grant execute on function public.get_landing_page(text) to anon, authenticated;

-- ---------------------------------------------------------------- public lead form
-- Visitors are not signed in. Each submission is limited by a hash of the visitor's IP address
-- (never the address itself): 5 an hour across all companies. The same mobile number sent to the
-- same company within 24 hours adds a note to the existing lead instead of a new lead.
create table public.public_submissions (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  company_id uuid not null references public.companies (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index public_submissions_ip_idx on public.public_submissions (ip_hash, created_at);
alter table public.public_submissions enable row level security;
-- No policies: only the functions below read or write it.
revoke all on public.public_submissions from anon, authenticated;

create or replace function public.submit_public_lead(p_slug text, p_source public.lead_source, p_ip_hash text, p jsonb)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid;
  v_phone text := nullif(p ->> 'phone_e164', '');
  v_existing uuid;
begin
  if p_source not in ('landing_page', 'website_embed') then
    raise exception 'source not allowed' using errcode = '22023';
  end if;
  if p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'bad request' using errcode = '22023';
  end if;
  select c.id into v_company from public.companies c
  where c.slug = p_slug
    and (p_source <> 'landing_page' or exists (select 1 from public.landing_pages l where l.company_id = c.id and l.published));
  if v_company is null then
    raise exception 'company not found' using errcode = 'P0002';
  end if;
  if coalesce((p ->> 'consent')::boolean, false) is not true then
    raise exception 'consent required' using errcode = '22023';
  end if;
  if (select count(*) from public.public_submissions where ip_hash = p_ip_hash and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'too many submissions' using errcode = '54000';
  end if;
  insert into public.public_submissions (ip_hash, company_id) values (p_ip_hash, v_company);

  if v_phone is not null then
    select id into v_existing from public.leads
    where company_id = v_company and phone_e164 = v_phone and created_at > now() - interval '24 hours'
    order by created_at desc limit 1;
  end if;
  if v_existing is not null then
    insert into public.lead_events (company_id, lead_id, kind, body)
    values (v_company, v_existing, 'note', 'Sent the form again from ' || case p_source when 'landing_page' then 'the landing page' else 'the website widget' end || '.');
    return 'duplicate';
  end if;

  insert into public.leads (company_id, full_name, phone_e164, email, city, monthly_bill_centavos, source, utm, consent_at, stage)
  values (
    v_company,
    p ->> 'full_name',
    v_phone,
    nullif(p ->> 'email', ''),
    nullif(p ->> 'city', ''),
    nullif(p ->> 'monthly_bill_centavos', '')::bigint,
    p_source,
    coalesce(p -> 'utm', '{}'::jsonb),
    now(),
    'new'
  );
  return 'created';
end $$;
revoke execute on function public.submit_public_lead(text, public.lead_source, text, jsonb) from public;
grant execute on function public.submit_public_lead(text, public.lead_source, text, jsonb) to anon, authenticated;
