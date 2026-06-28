---
name: per-diem read-time attribution
description: How auto per-diem spend is re-attributed per traveller at read time, shared by summary + report models
---

Auto-generated per-diem expenses carry only `participant_user_id` — no
`split_details`, no `room_occupants`. Legacy rows were also mis-stamped onto
the first per-diem budget row (president's), so naive per-categoryId summing
shows false over-budget.

The fix lives in `attributeSpendByCategory(tripId, expenses, cats,
participantNameById)` in `artifacts/api-server/src/lib/tripData.ts`. It
re-attributes each per-diem expense to the budget row whose `subItem` matches
the traveller's name (per-diem budget rows share one `categoryName` like
"II. ອັດຕາກິນ" and use `subItem` = traveller name, possibly with " · 70%" /
"(...)" suffixes that `normName` strips). Each per-diem budget row is consumed
once via a per-category used-set; unmatched rows fall back to the stored
`categoryId` plus a `logger.warn`.

**Why:** matching by `participant_user_id → name` is the only signal auto
per-diem rows carry; without it everyone's per-diem lands on the first row.

**How to apply:** this helper is the single source of truth — both
`spentByCategories` (summary, in tripData.ts) and `reportModel.ts`'s
`actualByCategory` call it, so they never diverge. `spentByCategories` must
load the trip's participant snapshot (extra `tripsTable` query) and select
`participantUserId`. settlementCalculator is category-level only and needs no
change. Any test that drives a route through `spentByCategories` must add a
trips-participant lookup to its db mock (returns `[{ participants }]` via
`.where().limit(1)`); counter-based mocks must insert one extra select slot
between the budget-rows query and the individual-expense-rows query.
