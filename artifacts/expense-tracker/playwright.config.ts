import { defineConfig } from "@playwright/test";
import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

/**
 * Playwright config for the expense-tracker e2e suite.
 *
 * The suite targets a *running dev server*. By default it points at the Replit
 * dev domain (where both the web app and the API server are served behind the
 * same origin), but `E2E_BASE_URL` can override it for local/CI runs.
 *
 * The tests themselves self-skip when the DEV-only quick-login panel is absent
 * (i.e. a production build), so this suite never exercises production.
 *
 * NixOS note: Playwright's downloaded Chromium crashes immediately on NixOS
 * due to missing shared libraries. We detect and use the Nix-installed system
 * Chromium instead, which has all its deps properly linked in the Nix store.
 *
 * webServer: Playwright starts the API server (port 8080) and the Vite web
 * app (port 25762) automatically if they are not already listening.
 * reuseExistingServer:true means already-running workflows are reused as-is,
 * so the suite works whether or not the Replit workflows have been started
 * manually.
 *
 * globalSetup pre-builds the API server (esbuild) before Playwright starts
 * the webServer processes.  This separates the build phase from the serve
 * phase so that build failures surface as a clear setup error rather than a
 * timeout inside webServer, and ensures dist/ is always present on
 * cold-start (clean checkout / no pre-built dist).
 */

// Ports used by the Replit artifact system for these two services.
// The [[ports]] entries in .replit lock these in: localPort 8080 (API) and
// localPort 25762 (web). Both values must match the PORT env var that the
// artifact workflows use; see artifacts/api-server/src/index.ts and
// artifacts/expense-tracker/vite.config.ts.
const API_PORT = process.env.E2E_API_PORT ?? "8080";
const WEB_PORT = process.env.E2E_WEB_PORT ?? "25762";

// Always use localhost so module requests go directly to Vite (no Replit proxy
// hop). The Replit proxy adds per-request latency that exceeds Clerk's 90-s
// initialisation window when dozens of ESM modules are fetched in sequence.
// API calls are handled by Vite's built-in /api proxy (VITE_API_PROXY_TARGET
// below). Override with E2E_BASE_URL for CI or custom environments.
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${WEB_PORT}`;

const playwrightCacheDir = path.join(import.meta.dirname, "../../.cache/ms-playwright");

function findChromiumExecutable(): string | undefined {
  // Prefer an explicit env override (set by CI or the user).
  const envPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (envPath) return envPath;

  // Try the Playwright cache dir first (the full chromium build works on NixOS;
  // headless-shell crashes with SIGSEGV, so we skip entries with "headless").
  try {
    const entries = fs.readdirSync(playwrightCacheDir);
    const sorted = entries
      .filter((e) => e.startsWith("chromium-") && !e.includes("headless"))
      .sort();
    const chromiumDir = sorted[sorted.length - 1];
    if (chromiumDir) {
      return path.join(
        playwrightCacheDir,
        chromiumDir,
        "chrome-linux64",
        "chrome",
      );
    }
  } catch {
    // Cache dir not found — fall through.
  }

  // Fall back to system Chromium on PATH (NixOS ships "chromium-browser";
  // other distros ship "chromium").
  for (const name of ["chromium-browser", "chromium"]) {
    try {
      const p = execSync(`which ${name} 2>/dev/null`, {
        encoding: "utf8",
      }).trim();
      if (p) return p;
    } catch {
      // not on PATH, try next
    }
  }

  return undefined;
}

const chromiumExecutablePath = findChromiumExecutable();

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  globalTimeout: 5_400_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  // server-health-reporter: watchdog that aborts the run (SIGINT) with a
  // clear "SERVER DIED" verdict when a connection-refused failure coincides
  // with the web/API server actually being down — one mid-run server crash
  // must not produce dozens of cascading ERR_CONNECTION_REFUSED failures.
  // The json reporter persists full results to a file so a run's verdict
  // survives console-log truncation in long workflow runs.
  reporter: [
    ["list"],
    ["json", { outputFile: "/tmp/e2e-expense-tracker-results.json" }],
    ["./e2e/server-health-reporter.cjs"],
  ],
  // globalSetup pre-builds the API server (esbuild) before Playwright starts
  // the webServer processes.  This separates the build phase from the serve
  // phase so that build failures surface as a clear setup error rather than a
  // timeout inside webServer, and ensures dist/ is always present on
  // cold-start (clean checkout / no pre-built dist).
  globalSetup: "./e2e/global-setup.cjs",
  globalTeardown: "./e2e/global-teardown.cjs",
  use: {
    baseURL,
    ignoreHTTPSErrors: true,
    trace: "on-first-retry",
  },
  // Start the API server and Vite web app before any tests run.
  // reuseExistingServer:true makes this a no-op when the Replit workflows are
  // already running, so the suite works in both "workflows started" and
  // "fresh environment" states.
  webServer: [
    {
      // API server: use `dev` (build && start) rather than `start` alone.
      // Playwright launches webServer processes BEFORE the user globalSetup
      // function resolves, so relying on globalSetup to pre-build dist/ races
      // on a cold checkout (no committed dist/) and fails with
      // "Cannot find module dist/index.mjs". Building here (esbuild, ~3 s, and a
      // near no-op when dist/ is already warm) guarantees the entry exists
      // before `node dist/index.mjs` runs.
      // The command is wrapped in a small restart loop: if the server process
      // dies mid-run (OOM, unhandled crash), it is relaunched up to 3 times so
      // one crash doesn't turn every remaining spec into an
      // ERR_CONNECTION_REFUSED cascade. Playwright kills the whole process
      // group at teardown, which terminates the loop as well.
      // Preflight (ensure-port-free.cjs): this command only runs when the
      // health URL is NOT responding, so any process still holding the port
      // is a stale leftover from an interrupted run — kill it (and its
      // restart-loop parent) before booting, or the new server fails to bind
      // and the whole run aborts with "SERVER DIED MID-RUN" on test #1.
      command:
        `bash -c 'node e2e/ensure-port-free.cjs ${API_PORT} api-server && ` +
        `for attempt in 1 2 3; do ` +
        `NODE_ENV=development PORT=${API_PORT} pnpm --filter @workspace/api-server run dev; ` +
        `code=$?; echo "[webServer] api-server exited (code $code, attempt $attempt) — restarting in 2s"; sleep 2; ` +
        `done'`,
      url: `http://localhost:${API_PORT}/api/healthz`,
      reuseExistingServer: true,
      timeout: 60_000,
      stdout: "pipe",
      stderr: "pipe",
    },
    {
      // Vite web app: fast start (~1 s).
      // VITE_API_PROXY_TARGET makes Vite forward /api and /storage requests to
      // the API server, so page.request.fetch('/api/...') works without needing
      // the Replit reverse-proxy (baseURL is http://localhost:PORT).
      // Same restart-loop wrapper as the API server entry above.
      // Same stale-listener preflight as the API server entry above.
      command:
        `bash -c 'node e2e/ensure-port-free.cjs ${WEB_PORT} vite-web && ` +
        `for attempt in 1 2 3; do ` +
        `PORT=${WEB_PORT} pnpm --filter @workspace/expense-tracker run dev; ` +
        `code=$?; echo "[webServer] vite exited (code $code, attempt $attempt) — restarting in 2s"; sleep 2; ` +
        `done'`,
      url: `http://localhost:${WEB_PORT}/`,
      reuseExistingServer: true,
      timeout: 60_000,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        VITE_API_PROXY_TARGET: `http://localhost:${API_PORT}`,
      },
    },
  ],
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        viewport: { width: 1280, height: 720 },
        launchOptions: {
          ...(chromiumExecutablePath
            ? { executablePath: chromiumExecutablePath }
            : {}),
          args: [
            "--no-sandbox",
            "--disable-setuid-sandbox",
            "--disable-dev-shm-usage",
          ],
        },
      },
    },
  ],
});
