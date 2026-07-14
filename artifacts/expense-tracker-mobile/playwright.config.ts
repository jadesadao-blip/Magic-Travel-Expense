import { defineConfig } from "@playwright/test";
import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

/**
 * Playwright config for the expense-tracker-mobile e2e suite.
 *
 * Runtime target: In this Replit environment these e2e specs run against the
 * Vite web app (expense-tracker) rather than the Expo Metro dev server.
 *
 * URL resolution priority:
 *   1. E2E_BASE_URL env var — explicit override (e.g. http://localhost:8082
 *      for local Metro runs)
 *   2. REPLIT_DEV_DOMAIN — the main pike domain that serves the Vite web app
 *      directly, bypassing the Expo metro proxy
 *   3. REPLIT_EXPO_DEV_DOMAIN — the expo subdomain; the installExpoMetroProxy
 *      helper routes expo-subdomain requests to localhost:8082 (Metro), so
 *      this only works when Metro is actually running
 *   4. http://localhost:8082 — fallback for Metro on local machine
 *
 * Note: REPLIT_DEV_DOMAIN is preferred over REPLIT_EXPO_DEV_DOMAIN in Replit
 * because the metro proxy intercepts expo-subdomain requests and forwards them
 * to localhost:8082; when Metro is not running this causes ERR_FAILED on
 * every navigation. The main pike domain passes through the proxy untouched
 * (route.continue) and reaches the Vite web app correctly.
 *
 * API seeding inside page.evaluate must use relative /api paths (same-
 * origin, Vite proxy) so the Clerk session cookie is forwarded
 * automatically. Absolute API_ORIGIN URLs cause CORS failures.
 *
 * Browser: Playwright's headless-shell crashes with SIGSEGV on this NixOS
 * host.  The full chromium build (chromium-NNNN/chrome-linux64/chrome) works
 * fine once libudev / system-d libs are present (installed via Nix). We
 * discover the chromium directory at runtime so the config does not need
 * updating every time `playwright install` downloads a new revision.
 *
 * webServer: Playwright starts the API server (port 8080) and the Vite web
 * app (port 25762) automatically if they are not already listening.
 * reuseExistingServer:true means already-running workflows are reused as-is,
 * so the suite works whether or not the Replit workflows have been started
 * manually.
 */

// Load .env.local from the artifact directory (gitignored; holds METRO_PORT
// and EXPO_PUBLIC_* vars for Replit-specific e2e configuration).
try {
  const envLocal = fs.readFileSync(path.join(__dirname, ".env.local"), "utf8");
  for (const line of envLocal.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
} catch {
  // .env.local is optional; missing file is fine.
}

const devDomain = process.env.REPLIT_DEV_DOMAIN;
const expoDomain = process.env.REPLIT_EXPO_DEV_DOMAIN;
const baseURL =
  process.env.E2E_BASE_URL ??
  (devDomain
    ? `https://${devDomain}`
    : expoDomain
    ? `https://${expoDomain}`
    : "http://localhost:8082");

const playwrightCacheDir = path.join(__dirname, "../../.cache/ms-playwright");

// Ports used by the Replit artifact system for these two services.
// The [[ports]] entries in .replit lock these in: localPort 8080 (API) and
// localPort 25762 (web). Both values must match the PORT env var that the
// artifact workflows use; see artifacts/api-server/src/index.ts and
// artifacts/expense-tracker/vite.config.ts.
const API_PORT = process.env.E2E_API_PORT ?? "8080";
const WEB_PORT = process.env.E2E_WEB_PORT ?? "25762";

// Metro port resolution: an explicit METRO_PORT env var always wins. When it
// is unset, probe localhost 8081-8099 for a live Metro (/status returning
// "packager-status:running") because the Expo workflow starts Metro on the
// platform-assigned PORT (e.g. 8099), not the historical default 8082. Without
// discovery, every Metro-gated spec silently skips whenever the assigned port
// drifts from the default — a green-but-empty run. Falls back to 8082 when no
// Metro is running (e.g. PLAYWRIGHT_WITH_METRO=true will start one there).
//
// Discovery runs synchronously (execSync of a small probe script, ~1.5 s worst
// case) because this config is evaluated before globalSetup and webServer, and
// the resolved value must be baked into both. The result is written back to
// process.env.METRO_PORT so test workers (which re-evaluate this config with
// the env var already set) and e2e helpers/specs all agree on one port.
function discoverMetroPort(): string {
  if (process.env.METRO_PORT) return process.env.METRO_PORT;
  try {
    const out = execSync(
      `node "${path.join(__dirname, "scripts", "find-metro-port.js")}"`,
      { timeout: 20_000 },
    )
      .toString()
      .trim();
    if (/^\d+$/.test(out)) {
      console.log(
        `[playwright.config] Discovered running Metro dev server on port ${out}`,
      );
      return out;
    }
  } catch {
    // Best-effort: discovery failure falls through to the default.
  }
  return "8082";
}

const METRO_PORT = discoverMetroPort();
process.env.METRO_PORT = METRO_PORT;

// When PLAYWRIGHT_WITH_METRO=true, Playwright will start the Expo Metro dev
// server automatically before running tests.  This is used by the
// `test:e2e:metro` script so that filter-chips and long-press-android tests
// can run against a live Metro bundle in CI.  reuseExistingServer:true means
// an already-running Metro workflow is reused without a redundant restart.
const withMetro = process.env.PLAYWRIGHT_WITH_METRO === "true";

function findChromiumExecutable(): string {
  try {
    const entries = fs.readdirSync(playwrightCacheDir);
    const chromiumDir = entries
      .filter((e) => e.startsWith("chromium-") && !e.includes("headless"))
      .sort()
      .at(-1);
    if (chromiumDir) {
      return path.join(
        playwrightCacheDir,
        chromiumDir,
        "chrome-linux64",
        "chrome",
      );
    }
  } catch {
    // Cache dir not found — fall through to empty string; Playwright will use
    // its default resolution which may also fail, surfacing a clear error.
  }
  return "";
}

const chromiumExecutable = findChromiumExecutable();

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  globalTimeout: 600_000,
  expect: { timeout: 15_000 },
  workers: 4,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  // globalSetup pre-builds the API server (esbuild) before Playwright starts
  // the webServer processes.  This separates the build phase from the serve
  // phase so that build failures surface as a clear setup error rather than a
  // timeout inside webServer, and ensures dist/ is always present on
  // cold-start (clean checkout / no pre-built dist).
  globalSetup: "./e2e/global-setup.js",
  use: {
    baseURL,
    ignoreHTTPSErrors: true,
    trace: "on-first-retry",
  },
  // Start the API server and Vite web app before any tests run.
  // reuseExistingServer:true makes this a no-op when the Replit workflows are
  // already running, so the suite works in both "workflows started" and
  // "fresh environment" states.
  //
  // When PLAYWRIGHT_WITH_METRO=true a third entry starts the Expo Metro dev
  // server on METRO_PORT (default 8082) so that filter-chips.spec.ts and
  // long-press-android.spec.ts can run against the Expo web bundle in CI.
  webServer: [
    {
      // API server: globalSetup has already compiled dist/, so we only need to
      // run `start` here (node dist/index.mjs + DB migrations, ~2 s).
      // Using `start` instead of `dev` avoids a redundant esbuild invocation
      // inside the webServer process and makes cold-start port-ready faster.
      command: `NODE_ENV=development PORT=${API_PORT} pnpm --filter @workspace/api-server run start`,
      url: `http://localhost:${API_PORT}/api/healthz`,
      reuseExistingServer: true,
      timeout: 60_000,
      stdout: "pipe",
      stderr: "pipe",
    },
    {
      // Vite web app: fast start (~1 s). The artifact system assigns port 25762
      // (see [[ports]] localPort=25762 in .replit). In the Replit environment
      // the artifact router proxies REPLIT_DEV_DOMAIN requests to this port, so
      // tests using baseURL=https://<devDomain> will reach this server.
      command: `PORT=${WEB_PORT} pnpm --filter @workspace/expense-tracker run dev`,
      url: `http://localhost:${WEB_PORT}/`,
      reuseExistingServer: true,
      timeout: 60_000,
      stdout: "pipe",
      stderr: "pipe",
    },
    // Metro Expo dev server — only started when PLAYWRIGHT_WITH_METRO=true.
    // start.sh reads CLERK_PUBLISHABLE_KEY, REPLIT_DEV_DOMAIN, and REPL_ID
    // from the environment and exports them as EXPO_PUBLIC_* vars before
    // calling `expo start --port $PORT`.  Metro can take 60–120 s on first
    // boot, so the timeout is generous; reuseExistingServer:true reuses an
    // already-running instance (e.g. the Expo Metro Dev workflow in Replit).
    ...(withMetro
      ? [
          {
            command: `PORT=${METRO_PORT} pnpm --filter @workspace/expense-tracker-mobile run dev`,
            url: `http://localhost:${METRO_PORT}/`,
            reuseExistingServer: true,
            timeout: 180_000,
            stdout: "pipe" as const,
            stderr: "pipe" as const,
          },
        ]
      : []),
  ],
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        viewport: { width: 390, height: 844 },
        launchOptions: {
          executablePath: chromiumExecutable || undefined,
          args: ["--disable-gpu", "--disable-software-rasterizer", "--disable-dev-shm-usage"],
        },
      },
    },
  ],
});
