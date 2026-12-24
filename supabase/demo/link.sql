-- The private link that opens the three sample accounts without a code (/sample/open/…).
-- Run logins.sql first. Make the link on your own computer, and never commit it:
--   node -e "const c=require('crypto'),t=c.randomBytes(32).toString('base64url');console.log(t, c.createHash('sha256').update(t).digest('hex'))"
-- The first part goes at the end of the link, the second part goes below. A new link ends the old one.
begin;
delete from public.sample_links;
insert into public.sample_links (token_hash, expires_at) values ('PUT-THE-SECOND-PART-HERE', now() + interval '30 days');
-- Made-up people, so there is nobody to ask for consent; without it every visit starts with that question.
update public.profiles set privacy_consent_at = coalesce(privacy_consent_at, now())
  where id in ('de000000-0000-4000-8000-000000000001', 'de000000-0000-4000-8000-000000000002', 'de000000-0000-4000-8000-000000000005');
commit;

-- To end the link before its day, and sign everyone out of the sample accounts:
--   delete from public.sample_links;
--   update auth.users set encrypted_password = null where id::text like 'de000000-0000-4000-8000-%';
--   delete from auth.sessions where user_id::text like 'de000000-0000-4000-8000-%';
