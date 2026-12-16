-- Prompt 08 part 1: campaigns with monthly spend, and linking leads to campaigns by UTM.
-- docs/sales-pipeline.md: "Ad spend is entered monthly per campaign".

-- The utm_campaign value the company uses in its ad links; leads carrying it join the campaign.
alter table public.campaigns add column utm_campaign text
  check (utm_campaign is null or utm_campaign ~ '^[a-z0-9][a-z0-9._-]{0,79}$');
create unique index campaigns_utm_idx on public.campaigns (company_id, utm_campaign) where utm_campaign is not null;

-- Spend is {"YYYY-MM": centavos, ...} with whole, non-negative centavos.
create or replace function public.valid_monthly_spend(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(p) = 'object' and not exists (
    select 1 from jsonb_each(p) e
    where e.key !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'
      or jsonb_typeof(e.value) <> 'number'
      or (e.value #>> '{}')::numeric < 0
      or (e.value #>> '{}')::numeric <> trunc((e.value #>> '{}')::numeric)
  );
$$;
alter table public.campaigns add constraint campaigns_spend_valid check (public.valid_monthly_spend(spend_centavos));
alter table public.campaigns add constraint campaigns_dates check (ends_on is null or starts_on is null or ends_on >= starts_on);

-- Keep only the UTM keys we use, as short strings.
create or replace function public.clean_utm(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(e.key, left(e.value #>> '{}', 120)), '{}'::jsonb)
  from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) e
  where e.key in ('utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid')
    and jsonb_typeof(e.value) = 'string' and length(e.value #>> '{}') > 0;
$$;

-- On every lead: clean the UTMs, join the campaign named by utm_campaign, and make sure a
-- campaign set by hand belongs to the same company.
create or replace function public.attribute_lead() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.utm := public.clean_utm(new.utm);
  if new.campaign_id is null and new.utm ? 'utm_campaign' then
    select id into new.campaign_id from public.campaigns
    where company_id = new.company_id and utm_campaign = lower(new.utm ->> 'utm_campaign');
  end if;
  if new.campaign_id is not null and not exists (
    select 1 from public.campaigns where id = new.campaign_id and company_id = new.company_id
  ) then
    raise exception 'campaign is not in this company' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger leads_attribute before insert or update of utm, campaign_id on public.leads
  for each row execute function public.attribute_lead();
revoke execute on function public.attribute_lead() from public, anon, authenticated;
