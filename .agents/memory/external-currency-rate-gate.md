---
name: External plan currency + rate gate
description: How external (non-employee) trips handle foreign currency, the built-in rate table, total cash, and the mandatory foreign-rate submit gate.
---

# External plan currency, built-in rate table & foreign-rate submit gate

External (EXTERNAL_DEPT) trips use their OWN currency model, entirely separate
from the employee per-diem/exchange-rate machinery. Do NOT wire live FX into it.

- Rates come from a **built-in default table** in the shared `@workspace/currency`
  lib (`getCurrencyOptions`, `getDefaultRate`, `getCurrencySymbol`). There is
  intentionally **no live FX API** — the task spec forbids it.
- Do NOT confuse `@workspace/currency` (external) with
  `@/constants/exchangeRates` (employee trips/new.tsx). The latter is STALE but
  must stay; employee flows depend on it.
- The create-trip currency picker offers base LAK/USD/CNY/THB PLUS the chosen
  destination country's currency (destination-only currencies like VND/SGD/JPY
  appear only after the destination is selected).
- "Total cash brought" (ຈຳນວນເງິນທັງໝົດທີ່ເອົາໄປ) is entered in the selected
  budget currency but **stored in LAK** (`trips.total_cash`), so it stays
  comparable to expenses.

## Foreign-rate submit gate (both web + mobile create-trip)

**Rule:** when a foreign budget currency is selected AND any amount would be
converted to kip — an activity budget OR the total-cash field — the estimated
rate must be `> 0` or submit is blocked with a user-facing error
(`rateMustBePositive` on web, `errorRate` on mobile).

**Why:** an early version gated only on activity budgets, so a total-cash-only
plan with a blank/zero rate silently dropped the cash figure (`x * rateNum`
where rateNum is 0/NaN). Gate on `(hasBudgets || hasCash)`, not `hasBudgets`
alone.

**How to apply:** if you touch either `external/new.tsx` (web or mobile
`app/(home)/external/new.tsx`), keep the `hasBudgets || hasCash` condition and
the `sendRate` guard in lockstep — `baseCurrency`/`exchangeRates` are only sent
when the rate is valid.
