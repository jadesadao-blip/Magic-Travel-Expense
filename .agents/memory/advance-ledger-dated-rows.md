---
name: Advance ledger dated rows (report Section VI)
description: How mid-trip advance top-ups render in the multi-currency cash-clearing ledger
---

# Advance top-ups render on their own date in report Section VI

The report's multi-currency ledger (Section VI, `reportModel.ts` mcEvents advances loop)
emits advance IN rows grouped by **(currency, givenAt date)** — not collapsed to
`trip.startDate`. Advances of the same currency on the same date fold into one opening
row; a later top-up on a different date becomes its own dated IN row that lifts the
running balance from that date forward.

**Why:** A trip can receive additional advances mid-trip; collapsing them all to the
start date mis-states the dated running balance. Each advance carries `givenAt`
(advanceRows are ordered by it), so the date is available.

**How to apply:** When touching the advances loop, iterate raw `advanceRows` (which have
`givenAt`), not `advancesByCurrency` (which drops the date). Fall back to `trip.startDate`
when `givenAt` is null. Note `advancesByCurrency` is still used elsewhere (reserve/budget
section), so keep it.

**Divergence:** The web `tripLedger.ts` / TripLedgerCard still collapses advances to
`tripStartDate`. If consistency is needed later, the web builder would need the same
date-aware grouping.
