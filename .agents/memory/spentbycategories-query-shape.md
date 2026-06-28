---
name: spentByCategories per-person redistribution
description: spentByCategories reads budget rows + individual expenses (not a GROUP BY) and redistributes per person/room; test mocks must supply both query shapes.
---

# spentByCategories no longer uses GROUP BY

`spentByCategories(tripId)` in api-server `src/lib/tripData.ts` returns the same
`Map<categoryId, spentLak>` as before, but its query shape changed: it now issues
TWO direct-await `db.select(...).from(...).where(...)` queries with no `.groupBy()`:

1. `budgetCategoriesTable.where(eq(tripId))` → budget rows `{id, categoryName, subItem}`
2. `dailyExpensesTable.where(and(eq(tripId), isNull(deletedAt)))` → individual expense rows `{categoryId, amountLak, roomOccupants, splitDetails}`

It then redistributes each multi-traveller expense to the correct per-person / per-room
budget row instead of dumping the whole amount on one `categoryId`:
- **Accommodation** (`ຄ່າທີ່ພັກ`): match expense `roomOccupants` name-set to the room
  budget row whose `subItem` (comma-separated names) has the same order-independent key.
- **Flight/visa** (per-person): distribute each `splitDetails[].allocatedAmountLak` to the
  budget row whose `subItem` matches the split's `userName` (normalize: strip ` · 70%` and
  trailing `(...)`). Leftover → the expense's own `categoryId`.
- Single-row categories (rows.length <= 1) or no split/occupants → attribute whole amount
  to the expense's own `categoryId` (old behavior preserved).

**Why:** Task fix — single flight/accommodation/auto-per-diem expenses with multiple
travellers were attributing the whole amount to one person/row.

**How to apply:** Any test that mocks `@workspace/db` and exercises a route calling
`spentByCategories` (summary route, expenses POST/PATCH budget-warning) must now serve
BOTH query shapes as direct-await thenables, NOT a single `.groupBy()` call. The
budget-warning path also calls a separate `sameName` `budgetCategoriesTable.where()`
AFTER `spentByCategories`, so selectCallCount-based mocks shift by +1 (one extra budget
query inserted). For flight/visa per-person attribution to work end-to-end, the web modal
(`ExpenseEntryModal.tsx`) must SEND `roomOccupants` + `splitMethod:"EQUAL"` for person-pick
categories (not just accommodation) — the server only builds `splitDetails` via
`calculateSplit` when `data.roomOccupants?.length > 0` (expenses.ts ~238).
