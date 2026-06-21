// @ts-check
const { execSync, spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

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

/**
 * Shared workspace libs (lib/db, lib/dates, lib/api-zod,
 * lib/integrations-gemini-ai) are TypeScript composite projects whose dist/
 * must exist before esbuild can bundle the API server.  On a clean checkout
 * none of the dist/ directories are present, so we pre-build them here with
 * `tsc -b` (which is incremental and is a no-op when dist/ is already fresh).
 */
const SHARED_LIBS = ["lib/db", "lib/dates", "lib/api-zod", "lib/integrations-gemini-ai"];

function buildOneLib(workspaceRoot, lib) {
  const libDir = path.resolve(workspaceRoot, lib);
  const libDist = path.join(libDir, "dist");
  console.log(`[global-setup] Building shared lib: ${lib}…`);
  return new Promise((resolve, reject) => {
    const proc = spawn("npx", ["tsc", "-b", "tsconfig.json"], {
      cwd: libDir,
      stdio: "inherit",
      env: { ...process.env, NODE_ENV: "development" },
    });
    proc.on("close", (code) => {
      if (code === 0) {
        console.log(`[global-setup] Done: ${lib}`);
        resolve();
      } else if (fs.existsSync(libDist)) {
        console.warn(
          `[global-setup] tsc -b failed for ${lib} but dist/ exists — ` +
            "continuing with stale build.",
        );
        resolve();
      } else {
        reject(
          new Error(
            `[global-setup] tsc -b failed for ${lib} and no dist/ found. ` +
              "Cannot build the API server.",
          ),
        );
      }
    });
    proc.on("error", (err) => {
      if (fs.existsSync(libDist)) {
        console.warn(
          `[global-setup] tsc -b errored for ${lib} but dist/ exists — ` +
            "continuing with stale build. Error: " +
            err.message,
        );
        resolve();
      } else {
        reject(
          new Error(
            `[global-setup] tsc -b errored for ${lib} and no dist/ found. ` +
              "Original error: " +
              err.message,
          ),
        );
      }
    });
  });
}

async function buildSharedLibs(workspaceRoot) {
  await Promise.all(SHARED_LIBS.map((lib) => buildOneLib(workspaceRoot, lib)));
  console.log("[global-setup] Shared lib builds complete.");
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
