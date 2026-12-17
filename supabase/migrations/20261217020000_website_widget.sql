-- Prompt 08 part 3: embeddable calculator widget for company websites.
-- The widget is an iframe served by the platform. It only works when the page embedding it is on
-- one of the company's allowed origins (checked on load from the Referer, then carried in a signed
-- token to the form). Leads arrive with source 'website_embed'.

-- Exact origins such as https://www.example.ph: scheme, host, optional port; no path.
create or replace function public.valid_origins(p text[]) returns boolean
language sql immutable set search_path = '' as $$
  select cardinality(p) <= 10 and not exists (
    select 1 from unnest(p) o where o !~ '^https?://[a-z0-9.-]+(:[0-9]{1,5})?$'
  );
$$;

create table public.widget_settings (
  company_id uuid primary key references public.companies (id) on delete cascade,
  enabled boolean not null default false,
  allowed_origins text[] not null default '{}' check (public.valid_origins(allowed_origins)),
  updated_at timestamptz not null default now()
);
create trigger widget_settings_touch before update on public.widget_settings for each row execute function public.touch_updated_at();
alter table public.widget_settings enable row level security;
create policy widget_select on public.widget_settings for select to authenticated using (public.is_member(company_id));
create policy widget_write on public.widget_settings for all to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_role(company_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.widget_settings from anon, authenticated;
grant select, insert, update on public.widget_settings to authenticated;

-- What the widget page needs: the company's name and where it may be embedded.
create or replace function public.get_widget(p_slug text)
returns table (company_name text, allowed_origins text[])
language sql stable security definer set search_path = '' as $$
  select coalesce(c.trade_name, c.legal_name), w.allowed_origins
  from public.widget_settings w join public.companies c on c.id = w.company_id
  where c.slug = p_slug and w.enabled;
$$;
revoke execute on function public.get_widget(text) from public;
grant execute on function public.get_widget(text) to anon, authenticated;

-- Widget leads need the widget switched on (landing page leads need a published page).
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
    and case p_source
      when 'landing_page' then exists (select 1 from public.landing_pages l where l.company_id = c.id and l.published)
      else exists (select 1 from public.widget_settings w where w.company_id = c.id and w.enabled)
    end;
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
