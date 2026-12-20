-- Prompt 12 part 3: engineer sign-off. Only a team member holding their own, unexpired
-- PRC REE licence (owner's decision, 2026-12-21) signs, and only a design marked Ready.
-- A signed version can never change; saving again starts a new draft version.

-- A licence can only be linked to a member of the same company.
create or replace function public.licence_member_same_company() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.member_id is not null and not exists (
    select 1 from public.company_members where id = new.member_id and company_id = new.company_id
  ) then
    raise exception 'licence holder must be on the team' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger company_licences_member before insert or update of member_id, company_id on public.company_licences
  for each row execute function public.licence_member_same_company();

create or replace function public.sign_off_design(p_design uuid, p_licence uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v public.designs;
  l public.company_licences;
begin
  select * into v from public.designs where id = p_design;
  if v.id is null or not public.is_member(v.company_id) then
    raise exception 'design not found' using errcode = 'P0002';
  end if;
  select cl.* into l from public.company_licences cl
    join public.company_members m on m.id = cl.member_id
  where cl.id = p_licence and cl.company_id = v.company_id and m.company_id = v.company_id
    and m.profile_id = auth.uid();
  if l.id is null or l.licence_type <> 'PRC REE' then
    raise exception 'only a PRC REE on the team can sign off, with their own licence' using errcode = '42501';
  end if;
  if l.expiry is null or l.expiry < (now() at time zone 'Asia/Manila')::date then
    raise exception 'licence has no valid expiry date' using errcode = '42501';
  end if;
  if v.status <> 'ready' then
    raise exception 'mark the design ready for quote first' using errcode = '55000';
  end if;
  update public.design_versions
    set signed_off_by = auth.uid(), signed_off_at = now(), prc_no = l.licence_no
  where design_id = p_design and version = v.current_version;
  update public.designs set status = 'signed_off' where id = p_design;
  return v.current_version;
end $$;
revoke execute on function public.sign_off_design(uuid, uuid) from public, anon;
grant execute on function public.sign_off_design(uuid, uuid) to authenticated;

-- Signed versions are locked for everyone, including server functions. They go only when the
-- whole design (or company) is deleted.
create or replace function public.lock_signed_versions() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.signed_off_at is not null then
    raise exception 'signed-off versions cannot change' using errcode = '55000';
  end if;
  if tg_op = 'DELETE' and old.signed_off_at is not null
    and exists (select 1 from public.designs where id = old.design_id) then
    raise exception 'signed-off versions cannot change' using errcode = '55000';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger design_versions_lock before update or delete on public.design_versions
  for each row execute function public.lock_signed_versions();

-- Ready for quote cannot be set on a signed design (already in mark_design_ready); saving a new
-- version after sign-off makes a new draft (save_design_version sets status = 'draft').
