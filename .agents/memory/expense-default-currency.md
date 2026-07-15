---
name: Expense default currency rule
description: Web + mobile expense forms default currency from the disbursed reserve; rule must stay in lockstep.
---
Rule: new-expense currency defaults to the reserve (ເງິນແຮ/V.) disbursement currency when exactly ONE distinct currency was disbursed (and it's a selectable currency); else trip.baseCurrency (if selectable); else LAK. Null reserve currency counts as LAK.

**Why:** user request (Jul 2026) — a USD-only reserve trip defaulted to LAK, forcing manual switching on every expense.

**How to apply:** web ExpenseEntryModal and mobile AddExpenseSheet (exported `computeDefaultCurrency`) implement it independently — any change must be mirrored in both. Web open-effect deps deliberately exclude currencyRates so late-arriving exchange logs don't clobber the user's selection.
