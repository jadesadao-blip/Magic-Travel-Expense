---
name: Web e2e stale external specs
description: Known pre-existing failures in the web Playwright suite (external specs) as of Jul 2026 — not regressions
---

# Web e2e stale external specs (pre-existing failures)

As of mid-July 2026, a full `e2e-expense-tracker` run fails on these external
specs for reasons that predate current work — do not chase them as fresh
regressions:

- `external-budget-total.spec.ts` — tests activity-row UI (`input-activity-amount-*`,
  `budget-total-row`, `toggle-split-by-day`) that an upstream "Simplify trip
  creation form by removing activity planning" commit (Jul 6 2026) deleted from
  `src/pages/external/new.tsx`. Every test except the trivially-true
  "hidden when empty" one times out 2 minutes waiting for removed testids.
- `external-exchange-rates.spec.ts` — its mocked detail payload lacks
  `summary.currencyTotals`, so the detail page ErrorBoundaries with
  "Cannot read properties of undefined (reading 'filter')" (same class as the
  mobile-external-detail-e2e-mocks memory).
- `external-edit-plan.spec.ts` (the create-then-edit test) — the stateful mock's
  POST handler only reads `body.totalCash`, but the form now submits a
  `cashAmounts` breakdown, so mocked `totalCash` stays null and
  `text-total-cash` never renders.

**Why:** these specs were verified stale by isolated runs + testid greps after
a Task-#130 validation run showed 66 failures; the other ~60 were a cascade
(dev server died mid-run → `ERR_CONNECTION_REFUSED`, 0ms failures in unrelated
specs), likely aggravated by the 2-minute timeouts piling up.

**How to apply:** when the full web e2e suite fails, first separate these
known-stale specs and connection-refused cascades from real regressions by
re-running the suspicious spec solo (start the api-server + web workflows,
then `timeout 100 npx playwright test <spec>:<line>` — reuseExistingServer is
true). Fixing them = update mocks to current payload shapes and rewrite/delete
the budget-total spec; also see follow-up about typechecking the web e2e dir.
