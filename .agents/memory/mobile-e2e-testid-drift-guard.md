---
name: Mobile e2e testid drift guard
description: Static guard cross-referencing e2e testId literals against app source; why Metro-gated specs accumulate drift silently.
---

Rule: `pnpm check` in expense-tracker-mobile runs `e2e/lint-testid-drift.mjs`, which fails if any `getByTestId(...)` / `[data-testid=...]` literal (or template prefix) in `e2e/*.spec.ts` has no matching `testID=`/`data-testid=` in the app source.

**Why:** Metro-gated specs (`checkMetroAvailable` / `describeMetroOnly`) silently skip when Metro isn't running, so specs referencing removed/renamed elements kept "passing" for weeks (e.g. the old `external-edit-plan-btn`, `sign-in-hint` after the native sign-in rewrite, the whole advance-cash-footer spec after that feature was removed).

**How to apply:**
- The definition index spans BOTH `artifacts/expense-tracker-mobile/{app,components}` AND `artifacts/expense-tracker/src` — many "mobile" specs legitimately drive the Vite web app (`/trips/:id`). Don't "tighten" it to mobile-only; it will false-flag.
- Genuinely dynamic ids (e.g. `${testIDPrefix}-${c}` chips with no literal prefix) go in the ALLOWLIST at the top of the script with a comment.
- When removing/renaming a testID in either app, run `node e2e/lint-testid-drift.mjs` (or `pnpm check`) in the mobile artifact — fix or delete the spec in the same change.
- Removing a whole feature? Delete its spec file too (the advance-cash disbursement removal left a dead spec behind).
- The web artifact has its own guard (`artifacts/expense-tracker/e2e/lint-testid-drift.mjs`, in its `check` script, src-only index). It additionally indexes the custom `testId="..."` prop convention (components forward it to `data-testid`).
- The parsing/matching engine is SHARED: `scripts/lint-testid-drift-lib.mjs` at the repo root. Both artifact files are thin config wrappers (source dirs, allow-list, definition prop names). Improve the parser in the shared lib, never fork it back into the wrappers; the built-in parser self-test runs from the shared module on every invocation.
