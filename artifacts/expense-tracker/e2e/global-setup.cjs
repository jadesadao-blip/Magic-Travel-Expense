// @ts-check
const { execSync } = require("child_process");
const path = require("path");
const fs = require("fs");
const { buildSharedLibs } = require("../../../e2e/shared/buildSharedLibs");

/**
 * Playwright globalSetup — runs once before any webServer or test starts.
 *
 * Responsibility: ensure the API server dist/ is compiled so that the
 * webServer entry (which runs `pnpm run start`) can launch immediately without
 * needing to run esbuild itself.  This makes cold-start reliable:
 *
 *   1. globalSetup  → `pnpm run build`  (esbuild, ~2–3 s, fails fast & clearly)
 *   2. webServer    → `pnpm run start`  (node dist/index.mjs + migrations, ~2 s)
 *
 * When the API server workflow is already running (reuseExistingServer:true),
 * Playwright skips the webServer command entirely, so the redundant rebuild
 * here is the only overhead — acceptable for correctness.
 *
 * Written as plain CJS (.cjs) to avoid Playwright's TypeScript transform
 * generating conflicting ESM/CJS shims that cause "exports is not defined"
 * errors at runtime (the expense-tracker package has "type": "module").
 */
/**
 * Paths for storageState snapshots used by individual test suites.
 * Each file must exist (even if empty) before Playwright validates
 * `test.use({ storageState })` at context-creation time — which happens
 * before any `beforeAll` hook can write the real session.
 *
 * We initialise them here with a valid empty state so a clean /tmp never
 * triggers an ENOENT inside Playwright's context setup code.
 */
const STORAGE_STATE_PATHS = [
  path.join(require("os").tmpdir(), "exchange-log-clerk-state.json"),
  path.join(require("os").tmpdir(), "undo-approval-clerk-state.json"),
];

const EMPTY_STORAGE_STATE = JSON.stringify({ cookies: [], origins: [] });

function ensureStorageStateFiles() {
  for (const p of STORAGE_STATE_PATHS) {
    if (!fs.existsSync(p)) {
      fs.writeFileSync(p, EMPTY_STORAGE_STATE, "utf8");
      console.log(`[global-setup] Initialised empty storage state: ${p}`);
    }
  }
}

async function globalSetup() {
  ensureStorageStateFiles();

  const workspaceRoot = path.resolve(__dirname, "../../..");
  const apiServerDir = path.resolve(workspaceRoot, "artifacts/api-server");

  await buildSharedLibs(workspaceRoot);

  console.log("[global-setup] Building API server…");

  try {
    execSync("pnpm --filter @workspace/api-server run build", {
      cwd: workspaceRoot,
      stdio: "inherit",
      env: { ...process.env, NODE_ENV: "development" },
    });
    console.log("[global-setup] API server build complete.");
  } catch (err) {
    const distIndex = path.join(apiServerDir, "dist", "index.mjs");
    if (fs.existsSync(distIndex)) {
      console.warn(
        "[global-setup] Build failed but a previous dist/ exists — " +
          "continuing with stale build. Error:",
        err.message,
      );
    } else {
      throw new Error(
        "[global-setup] API server build failed and no dist/ found. " +
          "Cannot start the test suite. Original error: " +
          err.message,
      );
    }
  }
}

module.exports = globalSetup;
