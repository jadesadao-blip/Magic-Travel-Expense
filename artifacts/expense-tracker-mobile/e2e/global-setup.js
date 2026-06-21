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
 * Written as plain CJS (.js) to avoid Playwright's TypeScript transform
 * generating conflicting ESM/CJS shims that cause "exports is not defined"
 * errors at runtime.
 */
async function globalSetup() {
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
