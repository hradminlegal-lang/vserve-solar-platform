-- Fixes from the Supabase security advisor on the first hosted project.

-- Trigger helper: fixed search_path.
alter function public.touch_updated_at() set search_path = '';

-- Trigger functions are never called over the API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.record_settings_history() from public, anon, authenticated;

-- Policy helpers answer questions about the caller only. Signed-in users need them (policies run as
-- the caller); visitors who are not signed in do not.
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.is_member(uuid) from public, anon;
revoke execute on function public.has_role(uuid, public.member_role[]) from public, anon;
revoke execute on function public.can_read_shared_profile(uuid) from public, anon;
revoke execute on function public.owns_customer_profile(uuid) from public, anon;
grant execute on function public.is_admin(), public.is_member(uuid), public.has_role(uuid, public.member_role[]),
  public.can_read_shared_profile(uuid), public.owns_customer_profile(uuid) to authenticated;

-- Kept on purpose (advisor findings accepted):
-- * companies_public runs with its owner's rights so visitors see only the listed columns of
--   verified companies, without any grant on the companies table itself.
-- * get_calc_config() is public: calculator defaults are public information.
-- * create_company() and set_setting() are callable by signed-in users and check rights inside.
