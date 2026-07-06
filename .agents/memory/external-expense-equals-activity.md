---
name: External expense form = activity
description: External record-expense is the same act as recording an activity; the bare-minimum external form and the planBaseline fallback that must stay in web+mobile parity.
---

For EXTERNAL (EXTERNAL_DEPT) users, **recording an activity and recording an
expense are the same action**, so the external record-expense form is stripped to
the bare minimum. Employee expense forms are unrelated and must NOT be touched.

External record-expense form is EXACTLY 7 items in order: (1) photo/file upload
(up to 5, plain — no scan); (2) Day; (3) Time slot; (4) Type chips; (5)
Description; (6) Amount; (7) Save. Currency is **fixed to the trip's base
currency** (no picker) and the exchange rate is applied silently from the trip's
rate map — there is NO currency re-select and NO manual-rate field. There is also
NO scan-receipt button, NO activity dropdown, NO with/without-bill toggle, NO
separate remark field, and NO separate calendar date field — the date is derived
from the selected Day number (`addDaysISO(tripStart, day-1)`).

**Field→column mapping (non-obvious):** the "Type" chip writes `category`; the
"Description" text writes `remark`. The create payload sends `activityId: null`
and `remark: <description or null>` (NOT always null). The server maps
`category`→description column and `remark`→remark column.

**Missing-rate guard:** because there is no manual-rate field to recover, if the
trip currency has no configured rate the form BLOCKS save (a warning) rather than
silently storing a corrupt 1:1 conversion — enforced on init AND on live
rate-map changes while the modal is open. LAK is always rate 1.

The external trip DETAIL page has NO inline "add activity" block — only existing
activities can be edited/deleted; recording an expense IS the activity.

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
