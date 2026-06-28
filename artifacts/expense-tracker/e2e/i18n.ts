import { strings, DEFAULT_LOCALE } from "../src/i18n/strings";

/**
 * Shared i18n catalog for the e2e suite.
 *
 * Specs reference `t.*` (the resolved string tree) instead of hardcoding raw
 * Lao copy.  This keeps the Playwright assertions in lockstep with the app:
 *
 *   - A wording change in `src/i18n/strings/*` updates both the rendered UI and
 *     the test selector at once, so the suite never silently asserts stale copy.
 *   - The locale is resolved through `DEFAULT_LOCALE`, the same constant the
 *     runtime `LanguageProvider` uses for an unauthenticated/first-load session.
 *     The e2e environment never persists an explicit language, so the app under
 *     test always renders this locale — switching the default updates the app
 *     and these tests together.
 *
 * Prefer `data-testid` selectors where one exists; use `t.*` only when an
 * assertion genuinely needs to match visible copy.
 */
export const t = strings[DEFAULT_LOCALE];

export { strings, DEFAULT_LOCALE };
