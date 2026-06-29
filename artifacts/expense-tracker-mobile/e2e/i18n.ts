import { strings, DEFAULT_LOCALE } from "../constants/strings";

/**
 * Shared i18n catalog for the mobile e2e suite.
 *
 * Specs reference `t.*` (the resolved string tree) instead of hardcoding raw
 * Lao copy in selectors/assertions.  This keeps the Playwright assertions in
 * lockstep with the Expo app:
 *
 *   - A wording change in `constants/strings/*` updates both the rendered UI and
 *     the test selector at once, so the suite never silently asserts stale copy.
 *   - The locale resolves through `DEFAULT_LOCALE`, the same constant the
 *     runtime `LanguageProvider` uses for a first-load session with no persisted
 *     preference.  The e2e environment never persists an explicit language, so
 *     the app under test always renders this locale — switching the default
 *     updates the app and these tests together.
 *
 * Prefer `data-testid` selectors where one exists; use `t.*` only when an
 * assertion genuinely needs to match visible copy.  Seeded fixture DATA
 * (trip/category names, user display names, payment notes) stays literal — it is
 * test data, not UI copy, even when a name coincides with a label string.
 *
 * Mirrors the web suite's `artifacts/expense-tracker/e2e/i18n.ts`.
 */
export const t = strings[DEFAULT_LOCALE];

export { strings, DEFAULT_LOCALE };
