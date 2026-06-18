---
name: Trip settlement persistence
description: How CLEARED settlement records are populated and why preview and stored record must agree
---

# Trip settlement persistence (CLEARED transition)

When a trip moves APPROVED → CLEARED, the inserted `trip_settlements` row must store
the full multi-currency breakdown, not just the LAK total.

**Rule:** the clearing path and the `settlement-preview` path must both derive their
numbers from `calculateTripSettlement(tripId)` (services/settlementCalculator.ts).
Never recompute the breakdown inline in the route — call the calculator so the
previewed figures equal the stored figures.

**Why:** previously the CLEARED block only stored `settlementAmount = actualTotalLak −
advanceAmountLak` and left all USD/FCY columns null, so Finance's previewed total
could differ from what was permanently saved for currency-exchange trips.

**How to apply:**
- The `trip_settlements` multi-currency columns are Postgres `numeric` → they are
  *strings* on both insert and select. Insert fixed-precision strings
  (`v.toFixed(2)`, closingRate `toFixed(4)`); in `GetTripSettlementResponse`
  (lib/api-zod/src/manual.ts `TripSettlementRecord`) read them with
  `zod.coerce.number().nullish()`.
- `returnedUsd` ← calculator `total_returned_usd`; `returnedFcy` ← `returned_fcy_amount`.
- `closingRate` is derived (not in calculator output): `returned_fcy_as_usd /
  returned_fcy_amount`, null when no FCY was returned (no IN exchange).
- Keep the single-currency `actualTotalLak`/`advanceAmountLak`/`settlementAmount`
  fields populated as before for backward compatibility.
- The GET `/trips/:id/settlement` route is NOT in the orval openapi spec, so adding
  fields to the manual zod schema needs no client regen; the summary endpoint's
  nested settlement object IS in openapi.yaml (~line 1418) if you want it typed.
