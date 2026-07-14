---
name: Shared e2e lint engines
description: Where the Lao-literal and testid-drift e2e guard engines live and how to change them
---
Rule: the hardcoded-Lao-literal guard engine lives in `scripts/lint-no-hardcoded-lao-lib.mjs` and the testid-drift engine in `scripts/lint-testid-drift-lib.mjs`. Each artifact's `e2e/lint-*.mjs` is only a thin config wrapper (paths, allow-lists, catalog wording). The web-only `e2e/lint-utils.mjs` re-exports stripComments/findSpecs from the Lao lib for `lint-summary-gettext-scope.mjs`.

**Why:** the two per-artifact copies of the Lao guard diverged (mobile gained comment-stripping + `// i18n-data` markers, web lagged); a fix landing in only one app silently weakened the other.

**How to apply:** any parser/behavior fix goes in the scripts/ lib so both apps improve at once; both libs run a built-in selfTest() on every invocation, so a regression fails loudly.
