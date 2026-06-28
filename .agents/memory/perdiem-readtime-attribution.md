---
name: per-diem read-time attribution
description: How auto per-diem spend is re-attributed per traveller at read time, shared by summary + report models
---

Auto-generated per-diem expenses carry only `participant_user_id` — no
`split_details`, no `room_occupants`. Legacy rows were also mis-stamped onto
the first per-diem budget row (president's), so naive per-categoryId summing
shows false over-budget.

The fix lives in `attributeSpendByCategory(tripId, expenses, cats,
participantNameById)` in `artifacts/api-server/src/lib/tripData.ts`. Matching is
two-tier per per-diem expense (same `categoryName` like "II. ອັດຕາກິນ", one
budget row per traveller):
1. **Stable key (preferred):** budget rows now carry `participant_user_id`
   (`budget_categories.participant_user_id`, nullable FK → users, set null).
   Match the expense's `participant_user_id` directly against the budget row's —
   a traveller RENAME no longer breaks attribution (the `subItem` name snapshot
   can drift, the id cannot), so renamed/mis-stamped per-diem still lands on the
   right row with no false over-budget and no warn.
2. **Name fallback (legacy rows where the column is null):** match the
   traveller's current name (resolved via `participant_user_id → participantNameById`)
   against `subItem`, stripping " · 70%" / "(...)" via `normalizeParticipantName`.
Each per-diem budget row is consumed once via a per-category used-set; truly
unmatched expenses fall back to the stored `categoryId` plus a `logger.warn`.

The column is stamped at PLAN time, not read time: budget-row inserts in
`routes/trips.ts` (create + update `replaceCategories`) call
`buildParticipantUserIdResolver(participants)` (exported from tripData) which
maps a `subItem` name to the owning participant's userId (null for shared rows
like accommodation "A, B", section headers, guests, or ambiguous duplicate
names). The perDiemExpenseGenerator writes EXPENSES, not budget rows, so it was
unchanged.

**Why:** `participant_user_id → name` was the only signal before, but the name
snapshot diverges on rename; a stable id on the budget row itself is rename-proof.

**How to apply:** this helper is the single source of truth — both
`spentByCategories` (summary, in tripData.ts) and `reportModel.ts`'s
`actualByCategory` call it, so they never diverge. `spentByCategories` must
load the trip's participant snapshot (extra `tripsTable` query) and select
`participantUserId`. settlementCalculator is category-level only and needs no
change. Any test that drives a route through `spentByCategories` must add a
trips-participant lookup to its db mock (returns `[{ participants }]` via
`.where().limit(1)`); counter-based mocks must insert one extra select slot
between the budget-rows query and the individual-expense-rows query.
