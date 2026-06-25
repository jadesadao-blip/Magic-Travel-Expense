---
name: Per-diem auto-generation triggers
description: Why an ACTIVE per-diem trip can have zero auto rows, and where generation must fire.
---

# Per-diem auto-generation trigger gap

Auto per-diem (ອັດຕາກິນ) rows are created by `generatePerDiemExpenses(tripId)`, which is
idempotent and a no-op when per-diem is disabled / no participants. It was wired ONLY to:
- the `DRAFT → ACTIVE` status transition (inside the status-change tx), and
- a plan edit while already ACTIVE (delete + regenerate).

**Bug:** trips can be created *directly* in ACTIVE status (`POST /trips` honors
`status: data.status ?? "DRAFT"`), which skips both triggers. Such a trip shows ZERO
auto per-diem rows and an EMPTY `trip_status_history` (a reliable tell — it never went
through the status-change endpoint).

**Why:** generation was treated as a transition side-effect, but ACTIVE is reachable
without a transition.

**How to apply:**
- Generation must fire on every path that lands a trip in ACTIVE, including create. The
  create-endpoint call must run AFTER categories are inserted (the generator looks up the
  `%ອັດຕາກິນ%` budget category to link `category_id`) and be wrapped in try/catch — the
  trip row is already committed (not in a tx), so a generation throw must not 500 the create.
- To backfill legacy ACTIVE/SUBMITTED per-diem trips, run the existing idempotent
  `@workspace/scripts` `backfill-perdiem-lumpsum` (deletes old auto rows, regenerates).
