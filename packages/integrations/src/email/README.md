# Email (Resend or similar)

Used for: Proposals and notifications.

Phase: 1. Only the interface and a fake exist now; nothing calls the real service.

## Check before building the real client

- [ ] SPF and DKIM per sending domain

The real client runs server-side only (Edge Function or server action), reads its key from env, logs request ids and latency but never personal data, and has a usage alert.

## Built

The Resend client lives in `supabase/functions/_shared/notify.ts` and is used by the `send-notifications` Edge Function, which sends the `notifications` outbox. Secrets: `EMAIL_API_KEY`, `EMAIL_FROM`, `SITE_URL`.
