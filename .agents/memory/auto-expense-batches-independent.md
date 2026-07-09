---
name: Auto-generated expense batches must stay independent
description: Per-diem and pre-trip auto expense rows are separate batches keyed by remark; any delete/count/update over auto rows must be remark-scoped.
---

The app auto-generates two independent batches of `is_auto_generated = true`
daily expenses per trip, distinguished ONLY by their `remark`:

- **Per-diem** (ອັດຕາກິນ) — `PER_DIEM_REMARK`
- **Pre-trip** (flight ຄ່າປີ້ຍົນ / accommodation ຄ່າທີ່ພັກ / visa ຄ່າວີຊາ) —
  `PRE_TRIP_REMARK`

**Rule:** any delete, idempotency count, or category re-stamp that touches
auto-generated rows MUST filter by the batch's remark. Filtering on
`is_auto_generated` alone silently corrupts the other batch.

**Why:** the per-diem delete originally matched every `is_auto_generated` row.
Because the plan-edit path deletes-then-regenerates per-diem on every edit but
only regenerates pre-trip rows when categories change, a date/destination-only
edit permanently wiped the prepaid flight/visa/accommodation deductions. The
same trap exists in any maintenance job that scans auto rows (a Vientiane
per-diem cleanup delete; a per-diem traveller-category re-stamp) — all of them
must exclude the pre-trip batch. User-visible symptom: flight/visa show ₭0 spent
and their Spend-by-Category bar is empty; the bar itself is correct (it fills to
100% once a deduction exists).

**How to apply:**
- Scope BOTH the delete AND the "who already has a row" idempotency query to the
  batch remark. (Skipping the idempotency scope makes per-diem skip a traveller
  who only has a surviving pre-trip row — flight/visa rows also carry
  participant_user_id.)
- Existing trips missing pre-trip rows (old server code / prior wipe) are healed
  by an idempotent backfill that only touches ACTIVE trips with pre-trip budget
  and zero pre-trip rows, so healthy trips and their attachment links are never
  churned.
- Never auto-deduct the reserve (ເງິນແຮ) — pre-trip keywords exclude it.
