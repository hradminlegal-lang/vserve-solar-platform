-- Sunny, the AI helper: how often it is used, never what was said or shown. The Edge Function counts a
-- use before it calls the AI, so the free limit or the bill cannot run away.
insert into public.settings (key, value, description) values
  ('sunny.limits', '{"chat_person": 30, "chat_site": 800, "photo_person": 2, "photo_site": 100}', 'Sunny, uses in a day: for one connection and for the whole site. Photos: 2 a day per connection (owner, 2026-12-24).')
on conflict (key) do nothing;

create table public.sunny_uses (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('chat', 'photo')),
  conn_hash text not null check (conn_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create index sunny_uses_day_idx on public.sunny_uses (kind, created_at);
alter table public.sunny_uses enable row level security;
-- No policy on purpose: only the Edge Function (service role) goes in, through sunny_use().
revoke all on public.sunny_uses from anon, authenticated;

-- Counts one use and returns how many are left today for this connection.
create or replace function public.sunny_use(p_kind text, p_conn text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila';
  v_limits jsonb := (select value from public.settings where key = 'sunny.limits');
  v_person integer := (v_limits ->> (p_kind || '_person'))::integer;
  v_site integer := (v_limits ->> (p_kind || '_site'))::integer;
  v_mine integer;
begin
  if v_person is null or v_site is null then raise exception 'bad kind' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('sunny_uses'));
  delete from public.sunny_uses where created_at < v_day - interval '1 day';
  select count(*) into v_mine from public.sunny_uses where kind = p_kind and conn_hash = p_conn and created_at >= v_day;
  if v_mine >= v_person then raise exception 'daily limit' using errcode = '54000'; end if;
  if (select count(*) from public.sunny_uses where kind = p_kind and created_at >= v_day) >= v_site then
    raise exception 'site limit' using errcode = '54000';
  end if;
  insert into public.sunny_uses (kind, conn_hash) values (p_kind, p_conn);
  return v_person - v_mine - 1;
end $$;
revoke execute on function public.sunny_use(text, text) from public, anon, authenticated;
grant execute on function public.sunny_use(text, text) to service_role;
