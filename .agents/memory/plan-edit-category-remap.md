---
name: Plan-edit category remap
description: replaceCategories must remap daily_expenses before deleting old budget rows; orphan backfill + legacy destination select fallback
---

**Rule:** The PATCH /trips/:id `replaceCategories` branch must insert replacement budget rows FIRST, remap `daily_expenses.categoryId` old→new inside the same transaction (precedence: name+subItem → name+participantUserId → unique-name-only; ambiguous skipped), and only then delete the old rows.

**Why:** `daily_expenses.category_id` is FK ON DELETE SET NULL. The old delete-first order orphaned every recorded expense on each plan edit — reserve reconciliation (ສະສາງເງິນແຮ) went empty and category "spent" reset to 0. Guarded by e2e tests in `pre-trip-deductions-plan-edit.e2e.test.ts`.

**How to apply:** Any future code that deletes/replaces budget_categories rows must remap dependent expenses before deleting, or use the same snapshot-insert-remap-delete pattern.

Related:
- `scripts/src/backfill-orphaned-expense-category.ts` (seed-all Step 9, runs at publish) heals PAST orphans: manual null-category expenses → the trip's single top-level ເງິນແຮ category only; zero/multiple reserve rows are skipped+reported, never guessed.
- Edit-form destination "loss" was a separate UI issue: legacy free-text destinations (mobile input, pre-list trips like "Bangkok") aren't in LAO_PROVINCES/DESTINATION_LIST, so the web Select rendered blank. Fix: offer the stored value as an extra SelectItem so it stays visible and round-trips.
