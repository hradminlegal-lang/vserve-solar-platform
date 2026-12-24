# Maintenance bookings (phase 4)

Condensed from "Solar Maintenance Marketplace — Developer Spec v2". Adapted to Supabase (the original targeted Firebase); the rules are unchanged. Owner decisions since then are in `docs/decisions.md` (2026-12-23).

## Services and prices (server-computed, stored per booking with pricing version)
Cleaning: above 0 to 3.0 kWp ₱1,500 (tech ₱1,425); above 3.0 to 5.0 ₱2,500 (₱2,375); above 5.0 to 10.0 ₱4,000 (₱3,800); above 10 = quote request. General inspection and inverter diagnostics: quote request, priced by VServe by hand. Platform fee = 5% of the total on every service job (owner, 2026-12-24).

## Booking statuses
`pending_payment` → (verified PayMongo webhook) `broadcasted` → (first verified technician accepts, transactional) `accepted` → `en_route` → (≥ 2 before photos) `in_progress` → (≥ 2 after photos + checklist) `awaiting_approval` → (customer approves or 48 h) `completed` (payout row created).
Exits: `payment_expired` (60 min unpaid), `no_technician` (24 h, full refund; radius widens 20 → 40 km at 12 h), `cancelled` (refund per policy), `disputed` (no-show, unable to perform, issue reported; admin resolves to completed, re-broadcast or cancelled with refund).
Every transition through one server function `transition_booking` that checks current status and actor role; history row per change.

## Technician verification
`not_submitted` → `pending_review` → `approved` / `rejected` (reason) → `suspended` (expired licence, 3 strikes, admin). Only approved technicians can list or accept jobs (enforced in the function, not just the UI). Job board shows barangay/city, kWp, date window, roof photo and net payout; never exact address or phone before acceptance.

## Edge cases to test
Duplicate webhook; double payment; missed webhook (15-min reconciliation); two technicians accept at once; technician no-show; rain reschedule once free; unsafe roof; system bigger than declared; weak signal photo upload retry; customer never approves; licence expiry; price change after booking; account deletion.

## Notifications
Paid, accepted (with tech name/phone), day-before reminder, en route, awaiting approval, completed (tech), no technician + refund, cancelled/refunded, disputed, application approved/rejected. SMS only where missing it causes a failed visit; no emoji in SMS.
