---
name: Exchange-log-derived expense currencies
description: How the Add/Edit Expense currency dropdown gets currencies that only exist in the exchange log, and why non-derivable ones must be excluded.
---

The expense currency picker offers LAK, the trip base currency, configured trip exchangeRates, AND any currency that appears only in the trip's exchange log (e.g. VND after a USD→VND exchange).

LAK-per-unit for a log-only currency is derived from its counterpart's known LAK rate:
`lakRate(to) = (fromAmount * lakRate(from)) / toAmount` (and the inverse). A few passes resolve chained derivations; most-recent log wins.

**Rule:** a currency is selectable ONLY if a LAK rate is actually derivable. `availableCurrencies()` filters against `buildCurrencyRates()`; both the dropdown and the per-currency rate the modal seeds come from that same map, so they never disagree.

**Why:** if a log currency is exposed without a derivable rate (e.g. its anchor/base rate is missing), `applyCurrency()` would fall back to exchangeRate "1" and silently record the expense at a bogus 1:1 LAK rate, corrupting trip totals. Excluding non-derivable currencies is the guard.

**How to apply:** keep `availableCurrencies` and the modal's `currencyRates` memo both sourced from `buildCurrencyRates(trip.exchangeRates, exchangeLogs)`. Never add a currency to the picker from a raw log list without confirming it has a rate. Helper lives at `artifacts/expense-tracker/src/lib/exchangeRates.ts`.
