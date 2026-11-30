begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

select ok(not has_function_privilege('anon', 'public.is_admin()', 'execute'), 'visitors cannot call is_admin');
select ok(not has_function_privilege('anon', 'public.is_member(uuid)', 'execute'), 'visitors cannot call is_member');
select ok(not has_function_privilege('anon', 'public.owns_customer_profile(uuid)', 'execute'), 'visitors cannot call owns_customer_profile');
select ok(has_function_privilege('authenticated', 'public.is_member(uuid)', 'execute'), 'signed-in users can call is_member (used by policies)');
select ok(not has_function_privilege('authenticated', 'public.handle_new_user()', 'execute'), 'nobody calls the new-user trigger over the API');
select ok(not has_function_privilege('anon', 'public.record_settings_history()', 'execute'), 'nobody calls the settings-history trigger over the API');
select ok(has_function_privilege('anon', 'public.get_calc_config()', 'execute'), 'calculator defaults stay public');
select is(
  (select proconfig from pg_proc where oid = 'public.touch_updated_at()'::regprocedure),
  array['search_path=""'],
  'touch_updated_at has a fixed search_path'
);

select * from finish();
rollback;
