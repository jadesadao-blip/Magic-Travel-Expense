---
name: EditExpenseModal is view-first
description: Web expense row click opens a read-only detail dialog; e2e must click the pencil before edit-mode selectors exist.
---

Clicking an expense row on the web trip detail page opens EditExpenseModal in a
**read-only detail view** (title `t.modalEdit.detailTitle`). The edit form
(title `t.modalEdit.editTitle`, `button-save-expense`, inputs) only renders
after clicking `button-edit-expense` (the pencil).

**Why:** the component initializes `editing=false` and resets it to false on
every open and expense change — there is no direct-to-edit path.

**How to apply:** any e2e flow editing an expense must do
`expense-row-{id}` click → `button-edit-expense` click → then use edit-mode
selectors. `e2e/edit-expense.spec.ts` now routes every test through its
`openEditForm(page, expenseId)` helper (row click → pencil → wait for
editTitle); reuse that helper for new tests in that spec. The delete button
(`button-delete-expense`) is also edit-mode-only; `e2e/delete-expense.spec.ts`
was updated to click the pencil first (July 2026) — all known specs conform
now.

Stable dialog testids: view/edit dialog content = `edit-expense-modal` (edit
mode), add-expense = `add-expense-sheet`, create-trip chooser =
`create-trip-modal`, exchange = `exchange-log-dialog`.
