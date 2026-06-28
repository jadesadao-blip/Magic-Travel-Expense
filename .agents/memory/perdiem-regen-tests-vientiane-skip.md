---
name: Per-diem regen tests fail on Vientiane skip
description: Why update-trip-active-*-perdiem api-server tests fail with "insert never fires"
---
The api-server per-diem regeneration tests (update-trip-active-date-change-perdiem,
update-trip-active-mixed-perdiem, update-trip-perdiem-guest-rate) assert that a
PATCH that changes an ACTIVE trip's dates fires delete THEN insert on
dailyExpensesTable. They fail with only `delete:dailyExpensesTable` (insert never
fires).

**Cause:** their trip fixtures use destination `"ນະຄອນຫຼວງວຽງຈັນ"` (Vientiane
Capital). `generatePerDiemExpenses` short-circuits (`isVientianeCapital`) and
returns 0 for Vientiane Capital domestic trips, so no rows are inserted. The
fixtures predate that skip — generator + test fixtures drifted.

**Why this matters:** these failures look like they might be caused by unrelated
budget/ledger edits but are NOT — the tests fully mock `../lib/tripData` and assert
only on inserts. To actually fix, either change the fixtures to a non-Vientiane
domestic destination or reconcile the generator's Vientiane skip with the tests.
That is its own task, separate from money-accuracy fixes.
