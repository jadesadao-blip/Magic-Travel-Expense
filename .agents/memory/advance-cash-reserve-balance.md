---
name: Advance-cash reserve balance is category-scoped
description: How the Add/Edit Expense reserve balance row must compute spend now that reserve deduction is category-based
---

# Advance-cash reserve balance must subtract reserve-only spend

Reserve (advance-cash, category name `ເງິນແຮ` or starts with `V.`) is reduced
ONLY by expenses attributed to an advance-cash category and never by
auto-generated rows. Flight (`ຄ່າປີ້ຍົນ`), accommodation (`ຄ່າທີ່ພັກ`), visa
(`ຄ່າວິຊາ`) and every other category charge their OWN budget.

**Rule:** The Add/Edit Expense reserve balance row (`ExpenseEntryModal`) must
compute `currentAdvanceBalance = sum(reserve categories' allocatedAmountLak) -
sum(reserve categories' spentAmount)`. Do NOT subtract `trip.totalSpent` — that
is all-category spend and would wrongly draw non-reserve spending out of the
reserve.

**Why:** Once reserve deduction became category-based (server: `ledgerBuilder`
+ `settlementCalculator` filter on advance-cash category ids), using
`trip.totalSpent` for the UI balance diverged from the backend — the displayed
reserve would shrink whenever any non-reserve expense was added.

**How to apply:** The per-category `spentAmount` field (present on each
`trip.categories[]` entry, see openapi `spentAmount`) is the source of truth for
reserve spend on the client. The reserve balance row + "exceeds reserve" warning
are also gated on `isAdvanceCashSelected` so they never appear for non-reserve
categories.
