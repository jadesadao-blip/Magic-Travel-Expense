---
name: Web e2e stale external specs
description: Resolution status of the once-stale external Playwright specs (Jul 2026) + the static drift guard that now catches selector drift
---

# Web e2e stale external specs (now resolved)

As of mid-July 2026, a full `e2e-expense-tracker` run failed on three external
specs for reasons that predated then-current work. All three are resolved:

- `external-budget-total.spec.ts` — DELETED (Jul 13 2026). Tested activity-row
  UI (`input-activity-amount-*`, `budget-total-row`, `toggle-split-by-day`)
  that an upstream "Simplify trip creation form by removing activity planning"
  commit (Jul 6 2026) deleted from `src/pages/external/new.tsx`.
- `external-exchange-rates.spec.ts` — REWRITTEN (mid-Jul 2026): the standalone
  rates dialog it tested was merged into `dialog-edit-plan`; the spec now
  drives rate editing inline in the edit-plan dialog (`input-rate-*`,
  `button-add-rate`, `button-save-plan`) with current mock payload shapes.
  A failure here is a real regression.
- `external-edit-plan.spec.ts` — FIXED (mid-Jul 2026): its mocks now derive
  strictly from `cashAmounts` (no lenient `totalCash` fallback) and all 4
  tests pass solo; a failure here is a real regression.

The web artifact now has its own static drift guard
(`artifacts/expense-tracker/e2e/lint-testid-drift.mjs`, wired into its `check`
script) that fails on spec testids missing from `src/`; it also indexes the
custom `testId="..."` prop convention (components like MoneyStacked forward it
to `data-testid`).

**Why:** these specs were verified stale by isolated runs + testid greps after
a full e2e validation run showed 66 failures; the other ~60 were a cascade
(dev server died mid-run → `ERR_CONNECTION_REFUSED`, 0ms failures in unrelated
specs), likely aggravated by the 2-minute timeouts piling up.

**How to apply:** when the full web e2e suite fails, first separate
connection-refused cascades from real regressions by re-running the suspicious
spec solo (start the api-server + web workflows, then
`timeout 100 npx playwright test <spec>:<line>` — reuseExistingServer is true).
Selector drift is now caught statically by the guard; mock-payload drift is
not, so check mock shapes against current API payloads before blaming the app.
