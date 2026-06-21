// @ts-check
/**
 * Shared helper for e2e global-setup files.
 *
 * Shared workspace libs (lib/db, lib/dates, lib/api-zod,
 * lib/integrations-gemini-ai) are TypeScript composite projects whose dist/
 * must exist before esbuild can bundle the API server.  On a clean checkout
 * none of the dist/ directories are present, so we pre-build them here with
 * `tsc -b` (which is incremental and is a no-op when dist/ is already fresh).
 *
 * Both e2e global-setup files (web and mobile) import this module so that
 * adding or removing a shared lib only requires one change here.
 */
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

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

module.exports = { buildSharedLibs };
