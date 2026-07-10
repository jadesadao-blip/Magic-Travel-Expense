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
selectors. Several older tests in `e2e/edit-expense.spec.ts` still expect edit
mode immediately after the row click and fail on the detail view (verified
failing 2026-07-10); they predate the view-first change.

Stable dialog testids: view/edit dialog content = `edit-expense-modal` (edit
mode), add-expense = `add-expense-sheet`, create-trip chooser =
`create-trip-modal`, exchange = `exchange-log-dialog`.
