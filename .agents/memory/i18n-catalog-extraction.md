---
name: i18n catalog extraction preserves original copy
description: When extracting hardcoded UI strings into an i18n catalog, keep the default-locale text byte-identical or existing tests/e2e break.
---

# Extracting hardcoded strings into the i18n catalog

When moving inline UI copy into `artifacts/expense-tracker/src/i18n/strings/*`, the
default-locale (`lo`) value MUST stay byte-identical to the original literal.

**Why:** Unit tests and Playwright e2e specs assert raw Lao strings against the
rendered app (default locale is `lo`). A subagent "improving" wording (e.g. adding
`ອີກຄັ້ງ` to `common.offlineHint`) silently breaks those assertions even though
typecheck and the conversion look correct. Sibling keys that share identical copy
(networkErrorHint / errorHintNetwork / previewOfflineHint) are a tell that the
text is canonical and must not drift.

**How to apply:**
- After string extraction, diff the new `lo` catalog values against the original
  literals; do not reword.
- When a shared page/component adds a new import from a module that test files
  `vi.mock`, every test mocking that module must add the new export (e.g.
  `localizeDestination` added to `@/constants/destinations` broke list.* +
  detail.error tests with "No X export is defined on the mock"). Same lesson as
  mobile-test-mock-completeness, but for web.
- Authoritative verification is the `test-expense-tracker` vitest workflow (850
  tests). The e2e suites are infra-flaky (parallel 429/401, build races) and are
  not a reliable gate for i18n text changes.

## Mobile bilingual catalog (expense-tracker-mobile)
- Bilingual module pattern mirrors web: `xLo` + `type XStrings = typeof xLo` +
  `xEn: XStrings`, master `strings = {lo,en}` in index.ts, `useI18n()` provider
  (AsyncStorage key `mte_language`, default `lo`, default ctx = `strings.lo` so
  components render without the provider in tests).
- **Do NOT put `as const` on the `xLo` (or `xEn`) object** — it narrows props to
  literal Lao types, so the English object fails to assign (`'"Trips"' not
  assignable to '"ການເດີນທາງ"'`). Plain object literal widens to `string`. The
  master `strings` tree in index.ts CAN keep `as const` (inner consts already
  widened). Web modules never used `as const`; only mobile originals did.
- Jest (jest-expo preset) crashes on `i18n/LanguageProvider` importing
  `@react-native-async-storage/async-storage` (native module). Fix is a root
  manual mock `__mocks__/@react-native-async-storage/async-storage.js` re-exporting
  the package's `jest/async-storage-mock` — auto-applied for node_modules without
  `jest.mock()`, avoids clobbering jest-expo's own `setupFiles`.
