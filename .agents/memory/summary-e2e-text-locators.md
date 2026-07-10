---
name: Summary-page e2e text locators
description: Pitfalls when asserting money/label text on the trip summary page in Playwright specs.
---

Two locator traps on `/trips/:id/summary` web e2e specs:

1. **Hidden PrintableReport duplicates visible copy.** The page renders a
   print-only `PrintableReport` containing the same labels (e.g. total budget
   "ງົບປະມານລວມ (Total Budget)"). `page.getByText(label).first()` can resolve to
   that *hidden* node and fail `toBeVisible()`. Assert page-load via a stable
   testid (e.g. `withdrawal-summary-card`) instead of label text, or scope
   text assertions to `data-testid="trip-summary-content"` (the visible page
   wrapper). PrintableReport stays always-mounted on purpose — receipt images
   must be pre-loaded for the print snapshot — so hidden duplicate text will
   never go away; scoping is the permanent rule.

2. **getByText is substring-matching.** A kip amount like "500,000 ₭" also
   matches inside the FCY approximation line "≈ 1,500,000 ₭". Always pass
   `{ exact: true }` when asserting formatted money strings inside the
   reserve-remaining card (or any card with an ≈ line).

**How to apply:** any new summary-page Playwright assertion on money strings or
shared labels — prefer testids, and use `exact: true` on `getByText` amounts.

Trap 1 is now lint-enforced: `e2e/lint-summary-gettext-scope.mjs` (part of the
web `check` script, after `lint-no-hardcoded-lao.mjs`) flags unscoped
`page.getByText(` lexically between a `.goto(".../summary")` and the next
other-goto/test boundary. Scoped chains (`card.getByText`,
`page.getByTestId(...).getByText`) pass; genuinely safe lines can carry a
`// summary-print-safe: why` marker (same line or line above). Shared
comment-stripping/spec-walking helpers live in `e2e/lint-utils.mjs`.

Also: long Playwright runs must go through a workflow (`configureWorkflow` with
`outputType: "console"` + tee to a logfile); both plain `nohup &` and
`setsid nohup &` background jobs are reaped by the bash tool session.
