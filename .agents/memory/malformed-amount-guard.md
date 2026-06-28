---
name: Malformed expense amount guard
description: How the employee trip summary/report aggregation defends against NaN/Infinity expense amounts
---

Expense amount columns (`amount_lak`, `amount_paid`, split `allocatedAmountLak`)
are `doublePrecision` (float8). Postgres float8 can legitimately store `'NaN'`
and `'Infinity'`, so a single bad row can come back non-finite and poison every
total it feeds (summary `totalSpent`/`balance`, the report's `actualLak`,
running cash-clearing ledger, per-currency deltas).

**Rule:** coerce any stored numeric/SQL-summed amount with `toFiniteNumber`
(exported from `lib/tripData.ts`) — `Number(x)` then `Number.isFinite ? n : 0`.

**Why:** `Number(x) || 0` only catches NaN; `Infinity` is truthy and slips
through. Both the external (activities) path (`routes/external.ts`, has its own
private `toFiniteNumber`) and the employee path now share this defence.

**How to apply:** any new place that reads an amount column JS-side and sums it
(new aggregation helper, new report section) must run it through
`toFiniteNumber`, not a bare `Number()` or `Number(x) || 0`.
