---
name: Weighted average exchange rate
description: How USD↔FCY conversion uses a per-trip volume-weighted rate (display-only), and the constraints around it.
---

# Weighted average exchange rate

For USD↔FCY display conversion the app uses ONE volume-weighted rate per trip, not
the rate from any single exchange.

- **weightedRate (FCY per USD)** = SUM(toAmount) / SUM(fromAmount) over all OUT
  exchange logs = `advance_fcy / exchanged_usd` (fallback `1` when exchanged_usd is 0).
- Server returns it on the settlement-preview object as `weightedExchangeRate`
  (camelCase, unlike the snake_case money fields). It is NOT persisted; for a
  CLEARED/stored settlement the UI re-derives it from stored advanceFcy/exchangedUsd.
- USD equivalent of an FCY expense is **display only**: `amountPaid / weightedRate`.
  Never stored. Gated on `currency === fcy_code && weightedRate > 0`.

**Why:** a trip can have several exchanges at different rates across days; a single
log's rate misrepresents the blended cost. daily_expenses schema must stay untouched,
LAK calculation and settlement totals (advance/spent/remaining) are unchanged — only
the USD↔FCY conversion rate became weighted.

**How to apply:**
- `buildCurrencyRates` (client) does a final pass: aggregate Σfrom/Σto per directed
  currency pair, then derive the unknown side's LAK rate from the known side using the
  summed amounts (= weighted average). Configured "1 cur = X LAK" rates (tracked in a
  `configured` set, incl. LAK=1) are authoritative and must never be overwritten by a
  log-derived rate.
- `TripSettlementPreview` is hand-maintained in api-client-react src AND dist; add new
  fields to both (or run tsc to regenerate dist from src).
