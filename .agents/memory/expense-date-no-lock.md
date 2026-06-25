---
name: Expense date is intentionally not locked to trip range
description: Why the expense-entry date picker allows any date and the server never rejects out-of-range dates
---

# Expense date is intentionally NOT locked to the trip range

The expense-entry date may be any date — before, during, or after the trip's
`[startDate, endDate]` — for BOTH billed and no-bill expenses. Nothing clamps or
rejects it.

- CLIENT (`ExpenseEntryModal.tsx`, `EditExpenseModal.tsx`): the date `<Input>`
  has no `min`/`max` and no clamp-on-change. New-expense default = today
  (`toDateInput(new Date())`); edit keeps the existing expense date.
- SERVER (`dateValidation.ts`): `validateExpenseDate` ALWAYS returns
  `{ valid: true, outsideRange: !inRange }`. The `outsideRange` flag is purely
  informational — `isExpenseDateOutsideRange` (→ `serializeExpense.isOutsideTripRange`)
  flags any date outside the range so the UI can show a badge, but never blocks.

**Why:** Users record expenses on early-travel / late-settlement days that fall
outside the planned window; the prior lock (client clamp + server
`DATE_OUT_OF_RANGE` with only a ±1-day grace) blocked legitimate entries and
also surfaced an off-by-one in the picker bounds. The product owner explicitly
asked for no date lock at all.

**How to apply:** Do NOT "fix" the missing min/max or the always-valid
`validateExpenseDate` as if it were a bug, and do not re-introduce clamping. If a
range constraint is ever wanted again, make it an opt-in warning, not a hard
block. The dead `if (!dateValidation.valid)` guards in `expenses.ts` are
harmless leftovers.
