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
const os = require("os");

const EMPTY_STORAGE_STATE = JSON.stringify({ cookies: [], origins: [] });

/**
 * Scans every spec file in the e2e/ directory and extracts all
 * `"*-clerk-state.json"` filename literals, then maps them to full /tmp paths.
 *
 * This replaces the old hand-written STORAGE_STATE_PATHS array so that new
 * test suites never require a manual global-setup edit to run cleanly on a
 * fresh /tmp (which would otherwise trigger an ENOENT crash before any
 * beforeAll hook has a chance to write the real session).
 */
function discoverStorageStatePaths() {
  const e2eDir = __dirname;
  const specFiles = fs
    .readdirSync(e2eDir)
    .filter((f) => f.endsWith(".spec.ts") || f.endsWith(".spec.js"));

  const clerkStatePattern = /"([^"]*-clerk-state\.json)"/g;
  const seen = new Set();

  for (const file of specFiles) {
    const content = fs.readFileSync(path.join(e2eDir, file), "utf8");
    let m;
    while ((m = clerkStatePattern.exec(content)) !== null) {
      seen.add(m[1]);
    }
    clerkStatePattern.lastIndex = 0;
  }

  return Array.from(seen).map((filename) =>
    path.join(os.tmpdir(), filename),
  );
}

function ensureStorageStateFiles() {
  const paths = discoverStorageStatePaths();
  for (const p of paths) {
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
