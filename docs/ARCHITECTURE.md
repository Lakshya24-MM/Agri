# Architecture

**Stack:** Node 22 (built-in `http`, `node:sqlite`, `crypto`) · SQLite · vanilla JS single-page app.
Chosen so the team can run it with no installs and read all of it in an afternoon. Upgrade path: Express/Fastify +
PostgreSQL + React — route handlers are plain `(ctx) => data` functions and the schema is standard SQL.

## Roles
- **farmer** – browses, compares, books, pays, reviews
- **owner** – lists machines, accepts bookings, hands over / receives machines, records inspections
- **admin** – verifies IDs, manages fleet partners, resolves geofence alerts, sees unit economics

## Booking lifecycle
```
requested ─owner confirm→ confirmed ─farmer pay→ paid ─owner handover→ in_use ─owner return→ completed
    └─ reject / cancel (before payment) → rejected | cancelled
```
- Farmer pays upfront: rent + refundable deposit + platform fee (₹150 flat).
- Return settlement: `late_fee = late_days × rent_per_day × 1.5`; late fee + damage are deducted from the deposit;
  any excess becomes `extra_due`; owner payout = rent + amount taken from the deposit. The platform keeps the fee.
- Date overlaps are rejected for confirmed/paid/in-use bookings (checked at request time and again at confirmation).

## Security notes
Passwords: scrypt + salt. Sessions: HMAC-signed expiring tokens. Full government ID numbers are never stored.
Login throttling, request-size limit, static path-traversal guard, CSP + security headers, and an `html` template tag
that escapes all interpolated values by default.

## Data model
`users, fpos, equipment, bookings, tracking_pings, alerts` — see `server/schema.sql`.
