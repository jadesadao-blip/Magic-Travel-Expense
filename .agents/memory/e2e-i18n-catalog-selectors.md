---
name: e2e specs source UI copy from the i18n catalog
description: How expense-tracker web Playwright specs reference Lao UI strings without hardcoding them
---

Web e2e specs (`artifacts/expense-tracker/e2e/*.spec.ts`) must NOT hardcode raw
Lao UI literals in assertions/selectors. Import `t` from `./i18n` (which re-exports
`strings[DEFAULT_LOCALE]`) and reference `t.<catalog>.<key>` instead.

**Why:** hardcoded literals silently drift — the export-history spec was asserting
stale CLEARED/ACTIVE/SUBMITTED wording while the component renders
`t.status.badge[s]`; a wording change or default-locale switch breaks the suite
without warning.

**How to apply:**
- `DEFAULT_LOCALE` is exported from `src/i18n/strings/index.ts` and consumed by
  both `LanguageProvider` (default + unprovided-context fallback) and `e2e/i18n.ts`,
  so the app and tests follow a default-locale change in lockstep.
- Map each literal to the SAME accessor the component uses (verify by reading the
  component, not grep) — two label sets exist: `t.status.badge.*` (full wording,
  used by finance/export filter buttons) vs `t.status.filterTabs.*` (short).
- For template helpers, build matchers from the catalog: e.g. `marketRate("").trim()`
  for a prefix, or `secondsAgo(0).slice(1)` + regex-escape for the "Xs ago" suffix.
- Seeded test DATA (user display names like `ການເງິນ`, `ຜູ້ດູແລ`) stays literal —
  it is fixture data, not UI copy, even when a name coincides with a role label.
- Prefer `data-testid` over text selectors whenever one exists.
