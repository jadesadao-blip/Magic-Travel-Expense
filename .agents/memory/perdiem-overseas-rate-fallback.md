---
name: Per-diem overseas rate fallback
description: Why a missing overseas meal rate must never fall back to the domestic LAK rate in getAutoSubItems
---

# Per-diem overseas rate fallback

**Rule:** In `getAutoSubItems` (trips/new.tsx), an OVERSEAS trip line must only
auto-calc per-diem from a real overseas meal rate (overseas_allowances DB row or
the hardcoded matrix). When that lookup returns null — country/level missing,
allowances not yet loaded, or participant has no level — leave the row editable
(`autoCalc:false`, preserve existing amount). This applies to BOTH the employee
branch and the external-guest branch.

**Why:** Falling back to the participant's domestic `perDiemRate` (a LAK value)
while the overseas line currency is USD renders e.g. 800,000 LAK/day × 3 as
"2,400,000 USD". This was the visible symptom when a saved overseas trip was
edited and the destination/rate context was momentarily unresolved — per-diem
amounts exploded and rows that should stay manual got bogus values.

**How to apply:** Any time you touch overseas per-diem amount logic, never mix a
LAK-denominated rate with the USD label. If no USD rate is available, the amount
stays blank/manual rather than auto-calculated. Domestic path (LAK) is unchanged.

**Related:** The destination-wipe / date-shift symptoms reported alongside this
were stale-production artifacts — dev already restores destination via
`LAO_PROVINCES`/`DESTINATION_LIST` membership and guards dates via
`parseLocalDate` on save + pure string-split `isoToDdMmYyyy` on display (no tz
shift). The edit prefill in detail.tsx now also carries `perDiemRate` and
`isExternalGuest` so guest rows recompute deterministically in edit mode.
