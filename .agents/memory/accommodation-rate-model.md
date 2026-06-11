---
name: Accommodation (ຄ່າທີ່ພັກ) rate model
description: Where the budget-plan room rate comes from, and the room auto-assignment rules.
---

# Accommodation room rate + auto-assignment

**Rate source:** A room's amount = highest-level occupant's `employee_levels.accommodationRate` × tripDays.
The SAME rate value is used for both domestic (currency LAK) and overseas (currency USD) — only the
currency differs. `overseas_allowances` stores ONLY a meal rate (no hotel/room column), so there is no
DB-backed overseas hotel rate to look up. Do NOT route overseas room rates through
`allowanceMatrix.getOverseasRates` (that hardcoded matrix is meal/hotel fallback for per-diem-style use,
fallback-only, and covers ~3 countries). When no rate is available the manual amount is preserved.

**Why:** A prior attempt (and a code-review architect) wrongly assumed a DB overseas hotel rate existed and
tried to source overseas rooms from `getOverseasRates`, which returns null for most DB countries → blank
amounts. The product spec is explicit: room_rate = `employee_levels[level].accommodationRate`, LAK domestic
/ USD overseas.

**Auto-assignment rules (autoAssignRooms in trips/new.tsx):**
- L7 & L8 → PRIVATE room (`roomType:"single"`), one person each.
- L1-L6 (and unknown level) → SHARED (`roomType:"shared"`), grouped by gender, max 2 per room; odd person
  out stays alone but still marked shared.
- Rooms auto-create on accommodation-block add / category-switch. Deterministic room ids
  (`room-<type>-<occupantIds>`) keep the recompute effect stable (no render loop).
- The recompute `useEffect` regenerates rooms ONLY when the participant id SET changes (add/remove);
  otherwise it just recomputes amounts so manual overrides (room moves, type changes) survive.

**How to apply:** Any change to budget-plan accommodation amounts must keep `accommodationRate` as the rate
source for both destinations. If a real overseas hotel rate is ever needed, add a column to
`overseas_allowances` first — don't resurrect the hardcoded matrix.
