---
name: per-diem backfill scripts
description: Which per-diem backfill heals mis-stamped category_id at the source, vs the two that don't
---

There are three per-diem backfills in `scripts/src/` with DIFFERENT jobs — pick
the right one:

- `backfill-perdiem-category` — fills only NULL category_id, dumps everything on
  the FIRST per-diem row (no per-person matching). Not a healer.
- `backfill-perdiem-lumpsum` — destructive: deletes per-day rows, regenerates one
  lump-sum row per participant (ACTIVE/SUBMITTED only).
- `backfill-perdiem-traveller-category` — the canonical source-of-truth healer:
  non-destructively re-stamps each auto per-diem expense's category_id onto its
  own traveller's per-person budget row, matched via participant_user_id → name →
  normalized sub_item; unmatchable rows are reported, never moved.

**Why:** legacy auto per-diem rows were all stamped on the president's row.
Read-time `attributeSpendByCategory` (tripData.ts) fixes display only — rows with
null/unmatched participant_user_id still mis-report — so the data must be fixed at
the source while read-time stays as the safety net.

**How to apply:** always reuse `normalizePerDiemName` (exported from
perDiemExpenseGenerator) for any per-diem name matching so backfill/generation
never drift. The healer is idempotent; if you ever change where it runs, note it
currently executes on every api-server deploy (not once), so its unmatched output
recurs in build logs.
