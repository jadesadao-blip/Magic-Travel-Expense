---
name: External expense form = activity
description: External record-expense is the same act as recording an activity; the bare-minimum external form and the planBaseline fallback that must stay in web+mobile parity.
---

For EXTERNAL (EXTERNAL_DEPT) users, **recording an activity and recording an
expense are the same action**, so the external record-expense form is stripped to
the bare minimum. Employee expense forms are unrelated and must NOT be touched.

External record-expense form keeps ONLY: optional attach photo/file; Day; Time
slot; Type chips; Description; Amount (currency **defaults to the trip's base
currency**, still changeable); Save. There is NO activity dropdown, NO remark
field, and NO separate calendar date field — the date is derived from the selected
Day number (`addDaysISO(tripStart, day-1)`). The create payload always sends
`activityId: null` and `remark: null`.

**Why:** external users think in "what happened today", not in planned activities
vs. actual expenses; forcing activity selection / remarks / re-picking currency
each time was pure friction.

## planBaseline fallback (must stay web+mobile parity)

The external Summary "Plan" figure falls back to `trip.totalCash` when
`summary.plannedTotal` is 0 (no planned activities). Rule:

    planBaseline = plannedTotal > 0 ? plannedTotal
                 : (totalCash != null && totalCash > 0) ? totalCash : 0

`remaining`, `overallPct`, `overallOver`, and the budget-bar visibility gate all
use `planBaseline`, NOT `plannedTotal`. **Why:** since expenses no longer imply
planned activity budgets, plannedTotal is usually 0; without the fallback the plan
shows ₭0 and remaining goes negative immediately.

**How to apply:** this logic exists on BOTH `expense-tracker/src/pages/external/detail.tsx`
(web) and `expense-tracker-mobile/app/(home)/external/[id].tsx` (mobile). A change
to one must be mirrored in the other — the architect flags divergence.
