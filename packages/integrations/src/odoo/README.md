# Odoo

Used for: VServe's own listings, stock and orders.

The real client is `supabase/functions/_shared/odoo.ts`, used by the `odoo-sync` Edge Function (tests: `apps/web/src/lib/market/odoo.test.ts`).

Secrets: `ODOO_URL`, `ODOO_DB`, `ODOO_API_KEY`, and `ODOO_LOGIN` only for Odoo 18 or older. Odoo limits API keys to 3 months, so the key must be renewed.

## Check before switching it on

- [ ] API user with limited rights
- [x] Retry queue for failed syncs (`odoo_jobs`)

The real client runs server-side only (Edge Function or server action), reads its key from env, logs request ids and latency but never personal data, and has a usage alert.
