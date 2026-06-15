---
name: Per-diem days vs accommodation nights
description: Trip duration is counted two different ways; keep them decoupled in the budget plan.
---

Trip duration is counted **two different ways** in the budget plan (`artifacts/expense-tracker/src/pages/trips/new.tsx`):

- **Per-diem (ອັດຕາກິນ) + trip-duration display** = **inclusive days** = `differenceInCalendarDays(end,start) + 1` (07/06→09/06 = 3). Use `computeTripDays`.
- **Accommodation (ຫ້ອງພັກ) room cost** = **hotel nights** = `differenceInCalendarDays(end,start)` (07/06→09/06 = 2). Use `computeTripNights`.

**Why:** a 3-day trip has only 2 hotel nights. An earlier global day-count fix made both inclusive, which silently overcharged accommodation by one night. They must stay decoupled.

**How to apply:** any new code multiplying a rate by trip length must pick the right helper — `computeTripDays` for meals/allowances, `computeTripNights` for lodging. `detail.tsx` `tripDays` is the inclusive (days) version for display.

## 70% president rule (overseas)
When an L8 president is on an overseas trip, every FEMALE participant's per-diem ×0.70. Female detection: `p.gender === "FEMALE"` OR userName matches `/^\s*(ms|mrs|miss)\b\.?/i` (title fallback, because gender is often UNSPECIFIED or dropped on edit-restore). Edit-mode participant restore must re-attach `gender: emp?.gender` or the rule silently stops applying after re-opening a trip.

## External participants
External/non-employee participants (`isExternalGuest === true || userId === null`) have no level → their per-diem row is **manually editable** (`autoCalc: false`, no lock, no 70%). `getAutoSubItems` must preserve their typed `rawAmount`/`currency` from `existingSubItems`, since the auto-calc effect re-runs on participant/date changes and would otherwise wipe the entry.
