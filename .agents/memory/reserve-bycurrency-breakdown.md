---
name: Reserve per-currency breakdown
description: Report ເງິນແຮ settlement footer shows advance/spent/return per disbursed currency
---

**Rule:** The reserve settlement footer (Excel plan sheet + PDF section 4) renders one advance/spent/return block PER disbursed currency (`ReserveRemaining.byCurrency` from `computeReserveRemaining`), never collapsed to LAK-only.

**Why:** User requirement (Jul 2026): amounts must show in the currency the advance was actually given; if several currencies remain, all must appear. Legacy LAK/USD/etc figures were being lumped into a misleading single LAK number.

**How to apply:** Group reserve budget categories by category currency; spentAmount is tracked in LAK, so native spent = spentLak ÷ (groupBudgetLak/groupBudgetNative). Order is LAK first then alphabetical (explicit sort). API zod schema strips `byCurrency` (clients unchanged, report-only) — if clients ever need it, add it to openapi + both generated outputs by hand (never run codegen).
