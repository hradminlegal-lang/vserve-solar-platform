-- Security review 2026-12-23: Supabase gives anon and authenticated every right on new views, and
-- companies_public writes straight through to companies as its owner, past row-level security. Anyone
-- could change or delete listed companies. The public views are read-only from here.
revoke all on public.companies_public, public.company_public_licences from public, anon, authenticated;
grant select on public.companies_public, public.company_public_licences to anon, authenticated;
