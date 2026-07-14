#!/usr/bin/env node
// @ts-check
/**
 * Guard against hardcoded Lao UI wording in the mobile Playwright e2e suite.
 *
 * Thin config wrapper — the shared scanning engine (comment stripping,
 * `// i18n-data` allow-marker support, selector/assertion triggers) lives in
 * scripts/lint-no-hardcoded-lao-lib.mjs at the repo root, so parser fixes
 * automatically reach both the web and mobile guards. Only paths and
 * catalog-location wording below are mobile-specific.
 *
 * Exit code 0 = clean, 1 = violations found (or a usage error).
 */
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { runGuard } from "../../../scripts/lint-no-hardcoded-lao-lib.mjs";

const E2E_DIR = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = join(E2E_DIR, "..");

runGuard({
  e2eDir: E2E_DIR,
  appRoot: APP_ROOT,
  catalogLabel: "constants/strings/*",
}).catch((err) => {
  console.error("e2e i18n guard: unexpected error", err);
  process.exitCode = 1;
});
