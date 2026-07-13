#!/usr/bin/env node
// @ts-check
/**
 * Guard against testId drift between the web Playwright e2e suite and the app.
 *
 * Thin config wrapper — the shared parsing/matching engine lives in
 * scripts/lint-testid-drift-lib.mjs at the repo root (see its docblock for
 * what counts as a USE/DEFINITION and how matching works), so parser
 * improvements automatically reach both the web and mobile guards. Only the
 * source roots, allow-list, and definition prop names below are web-specific.
 *
 * Definition props: besides data-testid, the web app has a custom `testId`
 * prop convention for components that forward it to data-testid internally
 * (e.g. MoneyStacked in pages/external/detail.tsx renders
 * data-testid={testId}).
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
const ALLOWLIST = [];

runGuard({
  e2eDir: E2E_DIR,
  appRoot: APP_ROOT,
  sourceDirs: [join(APP_ROOT, "src")],
  allowlist: ALLOWLIST,
  definitionProps: ["testId", "testID", "data-testid"],
  sourceLabel: "src/",
}).catch((err) => {
  console.error("e2e testid guard: unexpected error", err);
  process.exitCode = 1;
});
