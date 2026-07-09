---
name: Advance-cash disbursement feature removed
description: The "advance payment / advance cash disbursements" feature was removed; how advance/settlement/reserve now works across web+mobile+api and reports.
---

The "ການຈ່າຍເງິນລ່ວງໜ້າ" (advance payment / advance cash disbursements) feature
was removed entirely from expense-tracker (web + mobile + api-server) and
replaced by a single auto-derived "reserve remaining" figure.

**Rule:**
- Summary/settlement "advance given" is now the one-time reserve BUDGET category
  allocation (`ເງິນແຮ` or `V.`-prefixed, matched by `isAdvanceCashCategory` in
  `src/lib/advanceCash.ts`), NOT summed `advance_cash_records`.
- `reserveRemaining = reserve budget (allocated) − reserve actual spent`, computed
  only from reserve categories. Positive = ສົ່ງຄືນ (return); negative = ເງິນບໍ່ພໍ
  (shortfall). `computeReserveRemaining` returns `null` when there is no reserve
  category (callers hide the figure rather than show a misleading ₭0).
- In the CLEARED status route, `advanceAmountLak` is derived from a
  `select().from(budgetCategoriesTable).where(...)` filtered by
  `isAdvanceCashCategory`, summing `allocatedAmount * (rateSnapshot ?? 1)`;
  `settlementAmount = actualTotalLak − advanceAmountLak`.
- PDF/Excel reports dropped the multi-currency advance/disbursement sections AND
  the entire Section VI multi-currency cash-clearing ledger.

**Deliberately KEPT (out of scope to remove):**
- `advance_cash_records` table and `trips.advance_amount` column.
- The `/advances` manager-dashboard route (`advances.ts`) — it derives from
  reserve BUDGET categories, not disbursement records, so it stays.

**Why:** the disbursement-tracking UI was unused/confusing; the reserve budget vs
actual spend already carries the "how much cash to return" signal.

**Retention reaffirmed:** a later dedicated "retire the vestigial storage" decision
was made WITH the user — they chose to KEEP `advance_cash_records` +
`trips.advance_amount` in place (no drop migration). Do not propose dropping them
again without a fresh user decision. `/advances` dashboard stays (reserve-derived).

**Test-mock gotcha:** api-server test files with multiple top-level `describe`
blocks (e.g. `trip-status-history.test.ts`) each have their OWN `beforeEach`;
any new mock-state field (e.g. `reserveCategories`) must be reset in EVERY one of
them or state leaks between describe blocks (a prior test's reserve rows make a
later CLEARED test's `settlementAmount` non-zero → unexpected 400). The db mock
branches the direct-await `.where()` on `table.__table === "budgetCategories"`
to serve reserve rows only to the reserve-category query.
