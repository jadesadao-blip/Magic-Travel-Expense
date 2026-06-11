---
name: Accommodation rate currency
description: The accommodationRate field's currency depends on its source — USD vs LAK — and conflating them inflates LAK totals.
---

Participant/level `accommodationRate` and overseas-allowance `accommodationRate`
are NOT the same currency:

- `overseas_allowances.accommodationRate` is **USD** (per-night).
- `employee_levels.accommodationRate` (copied into the trip `participants` jsonb)
  is **LAK** (domestic per-night hotel rate, e.g. 50000, 200000 kip).

**Why:** the trip report model picked `overseas?.accommodationRate ?? p.accommodationRate`
into one field. The Excel accommodation section then multiplied by the USD rate
unconditionally, which over-inflated domestic accommodation by ~20000x.

**How to apply:** when computing accommodation LAK, branch on the source: if the
value came from the overseas allowance table convert USD→LAK; if it fell back to
the participant/level rate it is already LAK, do not convert. The report model
exposes `accommodationRateNative`, `accommodationCurrency`, and
`accommodationPerNightLak` for exactly this reason.
