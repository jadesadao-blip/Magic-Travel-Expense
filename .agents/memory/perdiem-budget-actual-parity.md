---
name: Per-diem budget vs actual female-detection parity
description: Why auto per-diem gets falsely flagged "over budget" and the invariant that prevents it
---

# Per-diem auto-calc must satisfy: actual == budget

Auto-calculated per-diem (ອັດຕາກິນ) must never be flagged "over budget" — the
system computes both the plan and the spend, and the planned amount is what is
handed to the employee (deducted immediately). So the over-budget check
(`budgetOverage.ts`: actualLak > allocatedLak) only flags it when the two
calculations DISAGREE.

**Why it disagreed (the bug):** the 70% reduction (overseas: female when an L8
president is on the trip) was decided by DIFFERENT female-detection on each side:
- Budget (web, `getAutoSubItems`): female = stored gender OR a courtesy-title
  prefix (`/^\s*(ms|mrs|miss)\b\.?/i`) on the name.
- Actual (server, `perDiemExpenseGenerator`): female = stored DB gender ONLY.

When a female employee's DB gender is unset, the budget reduced to 70% but the
actual billed 100% → actual > budget → false over-budget warning.

**Rule / fix:** both sides MUST use identical female detection. Shared helper
`isFemaleParticipant(gender, name)` lives in `perDiem.ts`; the server generator
passes effective gender through it before `calculatePerDiem`.

**How to apply:** any change to the per-diem reduction rule (the 70% multiplier,
gender detection, or president detection) has to land on BOTH the web budget
allocation AND the server actual generator in lockstep, or the over-budget
warning resurfaces. They live in separate packages with no shared code path, so
this parity is maintained by convention, not by the type system.

**Domestic president reduction (fixed):** for domestic trips the web budget
reduces EVERY non-president to 70% when an L8 president is present
(`hasPresident && !isPresident`, gender-independent — NOT the overseas female
rule). `calculatePerDiem`'s domestic branch deliberately still returns the full
rate (multiplier 1.0); the 70% is applied at the `perDiemExpenseGenerator`
domestic call site instead, because `calculatePerDiem` is shared with
`perDiemGenerator` (per_diem_records), `reportModel`, and `allowances` — all of
which must keep the un-reduced domestic rate (perDiemGenerator tests assert full
rates). So the domestic president reduction lives only in the daily_expenses
generator, mirroring the web budget so actual == allocation.

**Watch out:** the task framing called this a "female-detection" divergence, but
domestic reduction does not use gender at all. Adding `isFemaleParticipant` to
the domestic server path would CREATE a divergence (web domestic ignores gender).
Keep the domestic rule president-only.
