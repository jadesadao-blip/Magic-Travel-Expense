---
name: Exchange rate display orientation
description: Why the currency-exchange form/ledger always show "1 strong = X weak" and how the rate is edited.
---

# Exchange rate orientation & editing (expense-tracker web)

In the currency-exchange form (`ExchangeLogCard.tsx`), the rate is always
displayed as "1 [stronger currency] = X [weaker currency]" using a static
per-unit strength ranking (`CURRENCY_STRENGTH` / `orientRate`), NOT the live
from→to direction.

**Why:** the canonical stored rate is `toAmount/fromAmount`. For pairs like
VND→USD that value is ~0.00004, so formatting it to 2 USD decimals rounded to
"0" ("1 VND = 0 USD"). Orienting to the stronger unit keeps the number readable
and editable while the stored canonical rate is unchanged.

**How to apply:** when touching rate display anywhere (form, ledger row, reports),
convert via `orientRate(fromCur, toCur, canonRate)`; don't print the raw
canonical ratio in the weak→strong direction. The editable rate input shows the
oriented (big) number; convert back with `1/displayRate` when the pair is flipped.

The received amount (`toAmount`) is derived (amount × rate) and written
synchronously inside the input handlers — not via a post-render effect — so save
never reads a stale value. Edit mode seeds the rate from the existing saved
amounts (`didInitRef`) to avoid the live-market autofill overwriting it.
