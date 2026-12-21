# SMS provider (Philippine sender ID)

Used for: reminders, and phone sign-in once it is added. Sign-in uses email one-time codes for now (docs/decisions.md).

Phase: 1. Only the interface and a fake exist now; nothing calls the real service.

## Check before building the real client

- [ ] Sender name registration
- [ ] Which providers Supabase Auth supports for PH numbers

The real client runs server-side only (Edge Function or server action), reads its key from env, logs request ids and latency but never personal data, and has a usage alert.

## Built for later

SMS rows are queued in the `notifications` outbox only when the `notify.sms.enabled` setting is on. To switch SMS on: add an adapter implementing `SmsProvider` in `supabase/functions/_shared/notify.ts`, return it from `smsProviderFor()` for its `SMS_PROVIDER` name, set its secrets, then turn the setting on.
