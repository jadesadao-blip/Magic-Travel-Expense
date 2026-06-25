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

**The trap:** the client query hits `GET /api/advance-cash-sub-categories`
= `listActive`, which returns ONLY active sub-categories. An expense whose
`advanceCashSubCategoryId` points to a deactivated sub-category is in
`subCatSpending` but absent from the active list — it would be neither
listed nor counted as uncategorized, silently vanishing and making the
breakdown under-total.

**Rule:** fold spend for any subcat id NOT in the active list into the
ບໍ່ລະບຸໝວດໝູ່ (uncategorized) line, and show subcats that are active OR have
spend. Then listed spend + uncategorized == g.spent for everyone.

**Access levels:** the row/breakdown never reads advance-cash disbursement
data (`advanceCashData` / `advanceCashSuccess`); those feed only the separate
ເງິນແຮ summary card. `listActive` is `requireAuth`-only, so the sub-category
list is identical for every authenticated user regardless of finance access.
