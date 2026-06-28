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

**How to apply:** the per-diem reduction rule (70% multiplier, president
detection, female detection) now has ONE source of truth — the shared
`@workspace/perdiem-rules` package — imported by BOTH the web budget allocation
and the server actual generator. Change the rule only there; never re-encode
`=== 8`, `? 0.7 : 1`, or the female-name regex at a call site (the reviewer
specifically blocks that). Invariant: planned budget must equal generated actual
or the over-budget warning resurfaces. Caveat that is NOT obvious: the shared
`calculatePerDiem`'s DOMESTIC branch is deliberately left un-reduced because
perDiemGenerator/per_diem_records/reportModel rely on the full domestic rate; the
domestic 70% is instead applied at the `perDiemExpenseGenerator` call site. Being
a `lib/*` package, its `dist/` must be rebuilt after merge before typechecks pass.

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

**Automated guard (cross-package test):** `perdiem-budget-actual-parity.test.ts`
(in expense-tracker `src/pages/trips/__tests__/`) runs BOTH real functions for
domestic-L8-president, overseas-female+president, and no-president scenarios and
asserts each side equals a rule-derived golden value AND each other. It lives in
the expense-tracker (jsdom) suite because `getAutoSubItems` imports the React UI
tree (importing new.tsx into the api-server node suite HANGS). The server
generator is reached via relative path
(`../../../../../api-server/src/lib/perDiemExpenseGenerator`) and exercised
through its built-in `executor` injection param (a fake in-memory query runner —
NO db/vi.mock). Two non-obvious prerequisites: set `DATABASE_URL` (lib/db throws
at import) and `NODE_ENV=production` (else logger.ts spawns a pino-pretty worker)
BEFORE the dynamic import; the generator is dynamic-imported in beforeAll so those
env assignments take effect. Fake executor mirrors the query order: trip,
categories, users, overseas, levels, existing (getCountryCode always non-null so
the overseas select always fires; return [] for domestic).
