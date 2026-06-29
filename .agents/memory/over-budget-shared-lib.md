---
name: Over-budget rule single source
description: Where the over-budget tolerance + helpers live and why there is no longer a per-artifact copy
---

The over-budget rule (`OVER_BUDGET_TOLERANCE`, `isOverBudget`) plus the
`computeBudgetWarning` / `computeBudgetSummary` helpers and their types live in
the shared workspace lib `@workspace/budget` (`lib/budget/src/index.ts`). Both
the API server and the web client import from `@workspace/budget`.

**Why:** The tolerance + helper used to be copied into both
`artifacts/api-server/src/lib/budgetOverage.ts` and
`artifacts/expense-tracker/src/lib/budgetOverage.ts`, kept aligned only by a
parity test. Drift would let a category read "over budget" (ເກີນງົບ) in the UI
but not the report (or vice versa). A single shared module makes divergence
structurally impossible, so the parity test was deleted.

**How to apply:** Never re-add a local `budgetOverage.ts` in an artifact. Change
the rule in `lib/budget/src/index.ts` only. Artifacts read lib src directly (no
rebuild). The lib owns its unit tests at `lib/budget/src/__tests__/`. The stale
`artifacts/api-server/dist/` bundle still contains the old inlined copy but is
regenerated on build and is not read at dev/runtime.
