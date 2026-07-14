// @ts-check
/**
 * Shared helpers for the web-only e2e lint scripts
 * (`lint-summary-gettext-scope.mjs`).
 *
 * `stripComments` and `findSpecs` are re-exported from the repo-root shared
 * Lao-guard engine so there is a single implementation of the comment-aware
 * line scanner; see scripts/lint-no-hardcoded-lao-lib.mjs.
 */
export {
  stripComments,
  findSpecs,
} from "../../../scripts/lint-no-hardcoded-lao-lib.mjs";
