import { defineConfig } from "@playwright/test";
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
  use: {
    baseURL,
    ignoreHTTPSErrors: true,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        viewport: { width: 390, height: 844 },
        launchOptions: {
          executablePath: chromiumExecutable || undefined,
        },
      },
    },
  ],
});
