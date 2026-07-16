---
name: Summary per-currency footer reconciliation
description: Category table footer subtotals must mirror the row-level rate fallback or zero-budget categories drop from the grand total
---

The trip Summary category table (summary.tsx) renders settlement-style per-currency
column groups: each currency shows Budget/Spent/Remaining in original units via
`fmtOrig`, derived from `rate = allocatedAmount > 0 ? allocatedAmountLak / allocatedAmount : 0`.

**Rule:** the `currencySubtotals` footer accumulation and the per-row cell computation
must use the SAME zero-rate fallback. When `allocatedAmount === 0` (real case: an
over-drawn reserve/per-diem category with spend but no budget), `rate` is 0, so both
row and footer must fall back to the raw kip amount:
`spentOrig += rate > 0 ? spentAmount / rate : spentAmount` (same for remaining).

**Why:** a divergence shipped once where rows fell back to the raw amount but the
footer used `: 0`, so zero-budget categories showed spend in the body yet the
grand-total column read 0 — the footer silently disagreed with the visible rows.

**How to apply:** if you touch either the row cell math or the footer subtotal math,
change both together and keep a reconciliation test (body-column sum === grand-row cell)
covering a zero-allocation category.

**Mobile parity (Jul 2026):** the mobile summary screen mirrors the same rule — its
`currencySubtotals` uses the raw-kip zero-rate fallback, its overview card shows
per-currency budget/spent lines (+ ≈ kip) whenever any non-LAK category exists, and
the subtotal footer renders for single-foreign-currency trips too. Keep web and
mobile in lockstep when touching either.
