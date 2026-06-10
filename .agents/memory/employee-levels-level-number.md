---
name: employee_levels level_number column
description: How level_number is stored and exposed vs the serial PK in employee_levels
---

## Rule
Always use `employeeLevelsTable.levelNumber` (not `usersTable.employeeLevelId`) when exposing the level number via API.

## Why
`employee_levels` table had serial IDs 1-10 already used (deleted but sequence advanced). When 8 Lao-named levels were seeded, they got IDs 11-18. A dedicated `level_number` INTEGER column (1-8) was added via `ALTER TABLE employee_levels ADD COLUMN level_number INTEGER NOT NULL DEFAULT 0` and backfilled with `UPDATE ... SET level_number = id - 10 WHERE id BETWEEN 11 AND 18`. This makes level_number stable and independent of the PK sequence.

## How to apply
- `Participant.levelNumber` / `EmployeeOption.levelNumber` comes from this column via the API.
- `getLevelGroup(levelNumber)` in `allowanceMatrix.ts` maps 1→"1", 2-3→"2-3", 4-5→"4-5", 6→"6", 7→"7", 8→"8".
- Levels 1-10 in the DB (old ones with generic names "Level 1"…"Level 10") have level_number=0; they don't map to any matrix group.
- The 8 properly-named Lao levels (IDs 11-18) are the active ones (level_number 1-8).
