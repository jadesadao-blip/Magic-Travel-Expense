---
name: No-bill remark rule was REMOVED (reversed)
description: no-bill expenses no longer require (or even show) a separate remark; the old client+server remark guards were deleted on purpose.
---

# No-bill remark is NOT required (rule reversed — do NOT re-add the guard)

The old rule ("no-bill mode must carry a non-empty remark") has been **reversed
by explicit user request**. No-bill expenses now keep ONLY the
content/description field; the separate `remark` field is dropped for no-bill.

**Why:** the user found the extra required-remark field redundant with the
description and wanted no-bill entry to be as light as scan mode. Re-introducing
the guard would re-break the flow.

**How to apply (keep client + server in lockstep, both now permissive):**
- Web `ExpenseEntryModal.tsx`: the no-bill `!remark.trim()` submit guard is GONE,
  and the remark textarea only renders for scan mode (`mode !== "nobill"`). The
  `remark` value still submits as `remark.trim() || undefined` (empty in no-bill).
- Server `expenses.ts`: the create AND patch 422 rejections for blank no-bill
  remark are GONE; `MSG_NO_BILL_REMARK_REQUIRED` import was removed. `nextRemark`
  is still computed and persisted (a remark provided in scan mode is kept).
- Untouched: `noBillLimitLak` enforcement is a SEPARATE check (still returns 422
  `NO_BILL_LIMIT_EXCEEDED`) — do not confuse it with the removed remark guard.
- Tests updated to the new behavior in `create-expense.test.ts`,
  `update-expense.test.ts`, and `ExpenseEntryModal.test.tsx` (no-bill now creates
  without a remark; remark field absent in no-bill mode).
