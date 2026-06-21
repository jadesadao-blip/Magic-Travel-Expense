// @ts-check
const path = require("path");
const fs = require("fs");

/**
 * Playwright globalTeardown — runs once after all tests finish.
 *
 * Removes the storage-state snapshot files that globalSetup seeds and that
 * individual suites overwrite with real Clerk sessions.  Without this,
 * stale snapshots from a previous run (potentially carrying an expired token)
 * accumulate in /tmp and can be silently reused by the next run, causing
 * hard-to-reproduce auth failures.
 */
const STORAGE_STATE_PATHS = [
  path.join(require("os").tmpdir(), "exchange-log-clerk-state.json"),
];

function globalTeardown() {
  for (const p of STORAGE_STATE_PATHS) {
    try {
      fs.rmSync(p, { force: true });
      console.log(`[global-teardown] Removed storage state: ${p}`);
    } catch (err) {
      console.warn(`[global-teardown] Could not remove ${p}:`, err.message);
    }
  }
}

module.exports = globalTeardown;
