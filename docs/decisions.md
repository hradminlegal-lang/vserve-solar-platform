# Decisions

Changes to the original plan, newest first. If a doc and this file disagree, this file wins until the doc is updated.

## 2026-11-30 — Email sign-in instead of phone OTP (for now)
- Customers and company staff sign in with a 6-digit code sent by email (Supabase Auth email OTP). No passwords.
- No SMS provider yet. Phone sign-in can be added later; accounts keep working because a user can have both an email and a phone.
- A mobile number (+639 format) is still collected on the profile for contact.
- Team invites go by email.
- Before launch: set up a custom SMTP sender in Supabase (the built-in sender is rate-limited and meant for testing).

## 2026-11-30 — Supabase project in Singapore
- Hosted project `dnirjmyloisuccuqfmwn` ("Vserve Solar App (SG)", ap-southeast-1) replaces the first project, which was in Mumbai. The Mumbai project is paused.
- Before sign-in works, the Supabase dashboard needs: Authentication → Email Templates → Magic Link showing `{{ .Token }}`, and Authentication → URL Configuration → Site URL set to the deployment address.

## 2026-11-30 — Demo deployment
- The Vercel project `vserve-solar-platform` deploys `main` and is open to anyone.
- `SITE_NOINDEX=1` keeps search engines from indexing it until launch.
