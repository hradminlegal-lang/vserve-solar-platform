-- Prompt 04 part 2: company sign-up details, licensed engineers, team invites, role rules.
-- Decisions (docs/decisions.md, 2026-12-03): owner and admin manage the team and the company;
-- other roles can only see the company for now. Exactly one owner, who cannot be demoted or
-- removed. Invites are tied to an email, expire after 7 days, and are used only through functions.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- companies: logo
alter table public.companies add column if not exists logo_path text;
grant update (logo_path) on public.companies to authenticated;

-- ---------------------------------------------------------------- members: owner row is protected
-- The earlier update policy let an admin change the owner's row. Owner rows are now off-limits
-- for update and delete through the API; ownership transfer will be a separate function.
drop policy if exists members_update on public.company_members;
create policy members_update on public.company_members for update to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]) and role <> 'owner')
  with check (public.has_role(company_id, array['owner', 'admin']::public.member_role[]) and role <> 'owner');

-- Members join through invites only; direct inserts are no longer allowed.
drop policy if exists members_insert on public.company_members;
revoke insert on public.company_members from authenticated;

-- ---------------------------------------------------------------- licensed engineers
create table public.company_licences (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  full_name text not null check (length(full_name) between 2 and 120),
  licence_type text not null check (licence_type in ('PRC REE', 'PRC RME', 'TESDA')),
  licence_no text not null check (length(licence_no) between 3 and 40),
  expiry date,
  member_id uuid references public.company_members (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index company_licences_company_idx on public.company_licences (company_id);
create trigger company_licences_touch before update on public.company_licences
  for each row execute function public.touch_updated_at();

alter table public.company_licences enable row level security;
create policy licences_select on public.company_licences for select to authenticated
  using (public.is_member(company_id) or public.is_admin());
create policy licences_insert on public.company_licences for insert to authenticated
  with check (public.has_role(company_id, array['owner', 'admin']::public.member_role[]));
create policy licences_update on public.company_licences for update to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_role(company_id, array['owner', 'admin']::public.member_role[]));
create policy licences_delete on public.company_licences for delete to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.company_licences from anon, authenticated;
grant select, insert, update, delete on public.company_licences to authenticated;

-- ---------------------------------------------------------------- invites
create table public.company_invites (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  email text not null check (email = lower(email) and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  role public.member_role not null check (role <> 'owner'),
  token_hash text not null unique,
  invited_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid references public.profiles (id),
  revoked_at timestamptz
);
create index company_invites_company_idx on public.company_invites (company_id, created_at desc);

alter table public.company_invites enable row level security;
-- Owners and admins see their company's invites (never the token: only its hash is stored).
create policy invites_select on public.company_invites for select to authenticated
  using (public.has_role(company_id, array['owner', 'admin']::public.member_role[]) or public.is_admin());
revoke all on public.company_invites from anon, authenticated;
grant select (id, company_id, email, role, invited_by, created_at, expires_at, accepted_at, revoked_at)
  on public.company_invites to authenticated;

create or replace function public.hash_invite_token(p_token text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(p_token, 'sha256'), 'hex');
$$;
revoke execute on function public.hash_invite_token(text) from public, anon, authenticated;

-- Creates an invite and returns the one-time token for the link. Replaces a pending invite for
-- the same email.
create or replace function public.create_invite(p_company uuid, p_email text, p_role public.member_role)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(trim(p_email));
  v_token text;
begin
  if not public.has_role(p_company, array['owner', 'admin']::public.member_role[]) then
    raise exception 'only the owner or an admin can invite' using errcode = '42501';
  end if;
  if p_role = 'owner' then
    raise exception 'there can be only one owner' using errcode = '22023';
  end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'invalid email' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.company_members m join auth.users u on u.id = m.profile_id
    where m.company_id = p_company and lower(u.email) = v_email
  ) then
    raise exception 'already a member' using errcode = '23505';
  end if;

  update public.company_invites set revoked_at = now()
  where company_id = p_company and email = v_email and accepted_at is null and revoked_at is null;

  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.company_invites (company_id, email, role, token_hash, invited_by)
  values (p_company, v_email, p_role, public.hash_invite_token(v_token), auth.uid());
  perform public.log_audit('invite.create', 'company', p_company::text, jsonb_build_object('email', v_email, 'role', p_role));
  return v_token;
end $$;

-- Accepts an invite for the signed-in person, whose email must match. Returns the company id.
create or replace function public.accept_invite(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.company_invites;
  v_email text;
begin
  if auth.uid() is null then
    raise exception 'sign in to accept an invite' using errcode = '42501';
  end if;
  select * into v_inv from public.company_invites where token_hash = public.hash_invite_token(p_token) for update;
  if not found then
    raise exception 'invite not found' using errcode = 'P0002';
  end if;
  if v_inv.accepted_at is not null then
    raise exception 'invite already used' using errcode = '22023';
  end if;
  if v_inv.revoked_at is not null then
    raise exception 'invite cancelled' using errcode = '22023';
  end if;
  if v_inv.expires_at <= now() then
    raise exception 'invite expired' using errcode = '22023';
  end if;
  select lower(email) into v_email from auth.users where id = auth.uid();
  if v_email is distinct from v_inv.email then
    raise exception 'invite is for another email' using errcode = '42501';
  end if;
  if exists (select 1 from public.company_members where company_id = v_inv.company_id and profile_id = auth.uid()) then
    raise exception 'already a member' using errcode = '23505';
  end if;

  insert into public.company_members (company_id, profile_id, role) values (v_inv.company_id, auth.uid(), v_inv.role);
  update public.company_invites set accepted_at = now(), accepted_by = auth.uid() where id = v_inv.id;
  perform public.log_audit('invite.accept', 'company', v_inv.company_id::text, jsonb_build_object('role', v_inv.role));
  return v_inv.company_id;
end $$;

create or replace function public.revoke_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid;
begin
  select company_id into v_company from public.company_invites where id = p_invite;
  if v_company is null or not public.has_role(v_company, array['owner', 'admin']::public.member_role[]) then
    raise exception 'only the owner or an admin can cancel invites' using errcode = '42501';
  end if;
  update public.company_invites set revoked_at = now()
  where id = p_invite and accepted_at is null and revoked_at is null;
  perform public.log_audit('invite.revoke', 'company', v_company::text, jsonb_build_object('invite', p_invite));
end $$;

revoke execute on function public.create_invite(uuid, text, public.member_role) from public, anon;
revoke execute on function public.accept_invite(text) from public, anon;
revoke execute on function public.revoke_invite(uuid) from public, anon;
grant execute on function public.create_invite(uuid, text, public.member_role), public.accept_invite(text),
  public.revoke_invite(uuid) to authenticated;

-- Team list with emails, for members of the company only (profiles are otherwise private).
create or replace function public.company_team(p_company uuid)
returns table (member_id uuid, profile_id uuid, full_name text, email text, role public.member_role, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.id, m.profile_id, p.full_name, u.email::text, m.role, m.created_at
  from public.company_members m
  join public.profiles p on p.id = m.profile_id
  join auth.users u on u.id = m.profile_id
  where m.company_id = p_company and public.is_member(p_company)
  order by (m.role = 'owner') desc, m.created_at;
$$;
revoke execute on function public.company_team(uuid) from public, anon;
grant execute on function public.company_team(uuid) to authenticated;
