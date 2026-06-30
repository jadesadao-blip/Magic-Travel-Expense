// @ts-check
const path = require("path");
const fs = require("fs");
const { execSync } = require("child_process");

/**
 * Playwright globalTeardown — runs once after all tests finish.
 *
 * 1. Kills any process still holding the Vite dev-server port so the Replit
 *    workflow can restart cleanly without hitting "port already in use".
 * 2. Removes the storage-state snapshot files that globalSetup seeds.
 */
const WEB_PORT = process.env.E2E_WEB_PORT ?? "25762";

const STORAGE_STATE_PATHS = [
  path.join(require("os").tmpdir(), "exchange-log-clerk-state.json"),
];

function globalTeardown() {
  // Release the Vite port so the persistent workflow can rebind on next start.
  try {
    execSync(`fuser -k "${WEB_PORT}/tcp" 2>/dev/null`, { stdio: "ignore" });
    console.log(`[global-teardown] Released port ${WEB_PORT}`);
  } catch {
    // fuser exits non-zero when nothing is using the port — ignore.
  }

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
