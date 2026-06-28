---
name: Per-diem regen tests must use non-Vientiane domestic destination
description: Why update-trip-active-*-perdiem api-server fixtures must avoid Vientiane Capital
---
The api-server per-diem regeneration tests (update-trip-active-date-change-perdiem,
update-trip-active-mixed-perdiem, update-trip-perdiem-guest-rate) assert that a
PATCH changing an ACTIVE trip's dates/participants fires delete THEN insert on
dailyExpensesTable.

**Constraint:** `generatePerDiemExpenses` short-circuits and returns 0 (no insert)
for Vientiane Capital domestic trips (`isVientianeCapital`, dest
`"ນະຄອນຫຼວງວຽງຈັນ"`). So any fixture that expects regeneration to insert rows must
use a non-Vientiane domestic destination — these suites use Luang Prabang
`"ຫຼວງພະບາງ"` (and `"ໄທ (Thailand)"` for overseas). Vientiane Capital appears only
in the intentional "edit destination TO Vientiane → deletes stale, generates none"
case.

**Why:** historically the fixtures used Vientiane Capital and every "delete then
insert" assertion failed with only `delete:dailyExpensesTable` (insert never fired),
because generator + fixtures had drifted after the Vientiane skip was added.

**How to apply:** if these suites ever go red with insert-never-fires, check the
fixture destination first — it must not be Vientiane Capital unless the test's
intent is the no-generation case.
