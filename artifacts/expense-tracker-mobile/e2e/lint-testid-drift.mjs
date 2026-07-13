#!/usr/bin/env node
// @ts-check
/**
 * Guard against testID drift between the mobile Playwright e2e suite and the
 * app.
 *
 * Thin config wrapper — the shared parsing/matching engine lives in
 * scripts/lint-testid-drift-lib.mjs at the repo root (see its docblock for
 * what counts as a USE/DEFINITION and how matching works), so parser
 * improvements automatically reach both the web and mobile guards. Only the
 * source roots, allow-list, and definition prop names below are
 * mobile-specific.
 *
 * This suite covers BOTH surfaces: Expo screens (app/ + components/) and the
 * Vite web app — in Replit, REPLIT_DEV_DOMAIN resolves to the web app, so many
 * specs drive /trips/:id, EditExpenseModal, etc. Index both codebases.
 *
 * Allow-listing: add an entry to ALLOWLIST with a comment explaining why the
 * id can't be statically verified (dynamic composition, third-party DOM, ...).
 * Entries ending in "-" are treated as prefixes.
 *
 * Exit code 0 = clean, 1 = unknown testIds found (or a usage error).
 */
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { runGuard } from "../../../scripts/lint-testid-drift-lib.mjs";

const E2E_DIR = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = join(E2E_DIR, "..");

/**
 * Known-dynamic testIds the static scan cannot resolve. Keep each entry
 * commented with the reason. Entries ending in "-" match as prefixes.
 * @type {string[]}
 */
const ALLOWLIST = [
  // ExternalExchangeCard builds currency chips as `${testIDPrefix}-${c}`
  // (testIDPrefix="external-exchange-from"/"external-exchange-to"), so the
  // template has no literal prefix the scanner can index.
  "external-exchange-from-",
  "external-exchange-to-",
];

runGuard({
  e2eDir: E2E_DIR,
  appRoot: APP_ROOT,
  sourceDirs: [
    join(APP_ROOT, "app"),
    join(APP_ROOT, "components"),
    join(APP_ROOT, "..", "expense-tracker", "src"),
  ],
  allowlist: ALLOWLIST,
  definitionProps: ["testID", "data-testid"],
  sourceLabel:
    "the indexed source roots (mobile app/ + components/, web expense-tracker/src)",
}).catch((err) => {
  console.error("e2e testid guard: unexpected error", err);
  process.exitCode = 1;
});
