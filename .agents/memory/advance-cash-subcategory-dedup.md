---
name: Advance-cash sub-category canonical set & dedup
description: Which advance_cash_sub_categories names are canonical, why a duplicate set existed, and how the pre-traffic cleanup must be structured.
---

# Advance-cash sub-categories: canonical set & legacy duplicates

The canonical advance-cash sub-category names are **Lao-only** (`ຄ່າອາຫານ`,
`ຄ່າເດີນທາງ`, `ຄ່າຮັບຮອງ`, `ຄ່າລົງທະບຽນ`, `ຄ່າທິບ`, `ຄ່າອື່ນໆ`). All current
seeders (startup seed + the manual scripts) produce exactly this set; English
appears only in code comments, never in the stored `name`.

A **legacy bilingual set** once existed in dev+prod (`ຄ່າອາຫານ (Meals)`, …,
`ອື່ນໆ (Miscellaneous)`) from an older seed version. Because the rename to
Lao-only changed the `name`, the idempotent SELECT-by-name seed never matched
the old rows, so it inserted a second (canonical) set — leaving the dropdown
showing duplicates.

**Why Lao-only wins:** the running startup seed re-creates the Lao-only set on
every boot, so deleting it would just be re-inserted. The bilingual set is the
disposable one.

## Cleanup pattern (durable rule)
Deleting an FK-referenced reference row whose FK is `ON DELETE SET NULL` will
**silently null** any child rows not repointed first. A startup cleanup that
deletes such rows must:
1. Run **pre-traffic** (before `app.listen`, after migrations) so no concurrent
   insert can reference the about-to-be-deleted row between repoint and delete.
2. Repoint children to the canonical row, then delete the stale row, **inside a
   single transaction**.
3. Ensure the canonical destination exists (insert if missing) before deleting.

**How to apply:** lives in `cleanupLegacyAdvanceCashCategories()` (startupSeed.ts),
invoked from `index.ts` start() before `app.listen`. Idempotent no-op once the
bilingual rows are gone. Prod self-heals on next publish (prod DB is read-only to
the agent, so cleanup can only happen via deploy-time code).
