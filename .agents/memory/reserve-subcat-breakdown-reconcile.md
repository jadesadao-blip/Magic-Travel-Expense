---
name: Reserve sub-category breakdown reconciliation
description: Why the web ເງິນແຮ by-category expanded breakdown must fold inactive-subcat spend into "uncategorized"
---

# Reserve (ເງິນແຮ) sub-category breakdown must reconcile to the row header

The web trip detail by-category breakdown (`artifacts/expense-tracker/src/pages/trips/detail.tsx`)
renders the advance-cash row through the generic category row; its header
"ຈ່າຍຈິງ" total is `g.spent` (sum of category.spentAmount for AC categories).

**Invariant (verified server-side):** sum of `category.spentAmount` for
advance-cash categories == sum of `amountLak` of all AC expenses in the
timeline. Both include auto-generated rows. So the expandable breakdown,
which derives per-subcat spend from the timeline, can and must total to
`g.spent`.

**The fix:** the breakdown query hits `GET /api/advance-cash-sub-categories/names`
(= `listAll`, `requireAuth`-only, returns ALL subcats incl inactive), NOT
`listActive`. So spend against a deactivated subcat is shown under its REAL name
(marked `ປິດໃຊ້ງານ`), and `ບໍ່ລະບຸໝວດໝູ່` (uncategorized) is reserved for
expenses with a null `advanceCashSubCategoryId` only.

**Rule:** rows = subcats that are active OR have spend; `knownIds` = all subcat
ids from `/names` so only null-subcat spend folds into uncategorized. Then
listed spend + uncategorized == g.spent for everyone.

**Query-key split:** detail.tsx breakdown uses key `["advance-cash-sub-categories",
"names"]` → `/names` (all). Expense pickers (ExpenseEntryModal, EditExpenseModal)
keep key `["advance-cash-sub-categories"]` → `listActive` (active only) so pickers
never offer retired subcats. Don't collapse these into one key.

**Access levels:** the row/breakdown never reads advance-cash disbursement
data (`advanceCashData` / `advanceCashSuccess`); those feed only the separate
ເງິນແຮ summary card. `/names` is `requireAuth`-only (admin-gated `/all` is a
separate management endpoint), so the subcat list is identical for every
authenticated user regardless of finance access.

**Test selector trap:** the category-row right block (`.text-right`) now bundles
THREE things — the "ໃຊ້ໄປ" label, the spent figure (`data-testid=cat-spent-<n>`),
and the remaining figure. Reconcile tests must read the spent total via
`getByTestId("cat-spent-<n>")`, NOT by stripping digits from the whole `.text-right`
block (that concatenates spent+remaining) and NOT via `headerSpans[0]` (that's the
label, not the FCY amount). Reserve category is the 2nd row → `cat-spent-2`.
