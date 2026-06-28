---
name: per-diem backfill scripts
description: Which per-diem / budget-row backfill heals which data at the source, vs the ones that don't
---

There are five participant-link backfills in `scripts/src/` with DIFFERENT jobs — pick the right one:

- `backfill-perdiem-category` — fills only NULL category_id, dumps everything on
  the FIRST per-diem row (no per-person matching). Not a healer.
- `backfill-perdiem-lumpsum` — destructive: deletes per-day rows, regenerates one
  lump-sum row per participant (ACTIVE/SUBMITTED only).
- `backfill-perdiem-traveller-category` — heals each auto per-diem EXPENSE's
  category_id onto its own traveller's per-person budget row (matched
  participant_user_id → name → normalized sub_item); unmatchable reported, never moved.
- `backfill-budget-row-participant-id` — heals each per-person BUDGET ROW's
  `participant_user_id` (the column itself, not the expense), ACROSS ALL
  per-person categories. Stamps null rows by resolving `sub_item` against the
  trip participant snapshot via `buildParticipantUserIdResolver` (the SAME
  resolver plan-time create/update uses). Shared/guest/ambiguous rows correctly
  stay null (counted, not reported). Makes pre-column trips rename-proof so a
  renamed traveller no longer triggers a false over-budget flag.
- `backfill-flight-visa-participant-id` — TARGETED variant of the above for
  flight (sectionIndexOf==1, ຄ່າປີ້ຍົນ) + visa (==4, ວີຊ່າ) per-person rows only,
  using the SAME `buildParticipantUserIdResolver` + canonical `sectionIndexOf`
  (reportModel). Difference: it REPORTS every null row it can't confidently match
  (shared/ambiguous/guest/renamed) instead of silently counting, because a
  flight/visa row staying null is genuinely suspicious (each should map to one
  traveller). This one IS wired into the prod build (seed-all.ts Step 5/5); the
  per-diem healers above still are NOT.

**Why:** legacy auto per-diem expenses were stamped on the president's row AND the
budget rows themselves predate `budget_categories.participant_user_id`, so both
the expense→row link and the row→owner link needed one-time healing.
Read-time `attributeSpendByCategory` (tripData.ts) prefers the row's stable
participant_user_id over the drifting name snapshot, but only once the row has it.

**How to apply:** reuse `normalizePerDiemName` (perDiemExpenseGenerator) for
per-diem name matching and `buildParticipantUserIdResolver` (tripData.ts) for
row-owner resolution so backfill/generation/plan-time never drift. All four are
idempotent standalone npm scripts (NOT wired into the prod build despite prior
notes — they are run manually). On the push-provisioned DEV DB the
participant_user_id column is baselined-not-created, so apply
`ALTER TABLE budget_categories ADD COLUMN IF NOT EXISTS participant_user_id integer`
(+ FK, see drizzle/0014) via executeSql before the budget-row backfill can run.
