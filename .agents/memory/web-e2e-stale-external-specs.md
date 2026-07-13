---
name: Web e2e stale external specs
description: RESOLVED (Jul 2026) — the previously always-failing external web specs were repaired or deleted; how to triage full-suite failures
---

# Web e2e stale external specs — RESOLVED

The three external specs that used to fail permanently were fixed (Jul 2026):

- `external-budget-total.spec.ts` — DELETED. It tested the activity-planning
  UI (`input-activity-amount-*`, `budget-total-row`, `toggle-split-by-day`)
  that an upstream "Simplify trip creation form" commit removed from
  `src/pages/external/new.tsx`; nothing left to cover.
- `external-exchange-rates.spec.ts` — REWRITTEN. Rates are edited inside the
  merged edit-plan dialog (`dialog-edit-plan`, `button-save-plan`), opened via
  header Edit → chooser → `button-edit-plan` (works with 0 rates) or the
  `button-edit-exchange-rates-badge` strip button. Detail mocks must include
  `summary.currencyTotals` or the page ErrorBoundaries.
- `external-edit-plan.spec.ts` — MOCK FIXED (strict variant kept): the mocks
  derive the kip total strictly from `cashAmounts` (LAK 1:1, others via
  exchangeRates; NO lenient `totalCash` fallback on POST/PATCH — a client
  regression back to the legacy key must surface as a failing test). Empty
  array clears stored cash; a rates-only PATCH re-derives the total. All 4
  tests pass solo; a failure here is a real regression.

**Why:** permanently red tests train everyone to ignore failures; keep this
list empty. These specs were verified stale by isolated runs + testid greps
after a full e2e validation run showed a failure cascade.

**How to apply:** when the full web e2e suite fails, separate real regressions
from `ERR_CONNECTION_REFUSED` cascades (dev server died mid-run → 0ms failures
in unrelated specs) by re-running the suspicious spec solo: start the
api-server + web workflows, then `timeout 100 npx playwright test <spec>`
(reuseExistingServer is true). External detail-page mocks must carry
`summary.currencyTotals` (required) — `cashBalances`/`exchanges` are optional.
