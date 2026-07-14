---
name: Custom expense split validation
description: CUSTOM splitDetails come from the client and must be validated server-side; web and mobile entry forms both build them.
---

Rule: any expense with splitMethod CUSTOM carries client-built splitDetails; the server must never persist them verbatim. `calculateSplit` runs `validateCustomSplit` (1:1 occupant match by userId, else userName for null-userId guests; finite non-negative amounts; sum within max(1, n*0.01) of amountLak) and throws `InvalidCustomSplitError`, which the expense POST/PATCH routes convert to 422 `{error:"INVALID_CUSTOM_SPLIT"}`.

**Why:** splitDetails feed per-person budget attribution; a tampered/buggy payload silently corrupts per-person actuals.

**How to apply:** web ExpenseEntryModal and mobile AddExpenseSheet both have a custom-split UI (testIDs split-method-equal/custom, split-amount-NAME) with a client-side ±0.01 sum guard — keep client guard and server tolerance in lockstep. allocatedAmountLak in the payload is share × selected-currency rate (LAK default rate 1).
