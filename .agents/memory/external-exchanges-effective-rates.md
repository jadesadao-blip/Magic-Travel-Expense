---
name: External cash exchanges + effective rates
description: How external_exchanges derive per-currency rates and cash balances; derived rate always replaces the configured rate; server is the only rate authority.
---

External trips can record cash exchanges (`external_exchanges` table, migration
0019). Server routes live in `artifacts/api-server/src/routes/external.ts`:

- POST `/external/trips/:tripId/exchanges` — 400 same-currency or non-positive
  amounts, 422 when no usable from-currency rate exists, currencies uppercased.
- PATCH/DELETE `/external/exchanges/:id` — 404 for missing row OR no access
  (never reveal existence), 403 for VIEW-only collaborators. PATCH excludes the
  row being edited from the rate-derivation check.

**Rate model (the rule):** the exchange rate is ALWAYS derived server-side as
`received/given` — clients never send a rate. `computeEffectiveRates` builds the
trip's rate map: a volume-weighted derived rate from exchanges REPLACES the
configured rate for that currency (chains resolve in id-ascending order;
exchanges INTO the base currency don't create a rate for the base itself).
`computeCashBalances` returns per-currency cash after exchanges (initial
cashAmounts minus given plus received, minus spend in that currency).

**Why:** letting users type a rate for exchanged cash created corrupt totals and
disagreed with the actual money movement; deriving from the recorded amounts
keeps totals reconcilable with cash on hand.

**How to apply:** detail responses expose `effectiveRates` (trip) and
`cashBalances` (summary); web/mobile detail pages pass
`trip.effectiveRates ?? trip.exchangeRates ?? []` and
`summary.cashBalances ?? []` so older cached payloads don't crash. The expense
currency picker and rate application must read effective rates, never the raw
configured rates. Credit-card expenses (web AND mobile — Cash/Credit chips shown
only when the plan has creditCardAmounts) are locked to the base currency; the
client sends paymentMethod only for credit-card plans. Employee exchange machinery
(exchange_logs/weighted rates) is completely separate — do not mix.
