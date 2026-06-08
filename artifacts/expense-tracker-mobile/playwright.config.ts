import { defineConfig } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";

/**
 * Playwright config for the expense-tracker-mobile e2e suite.
 *
 * Runtime target: REPLIT_EXPO_DEV_DOMAIN resolves to the Vite web app
 * (expense-tracker) in this Replit environment — the expo subdomain is
 * proxied to the same port as the web artifact, not to the Expo Metro
 * dev server. As a result these e2e specs exercise the web app's
 * /trips/:id route and EditExpenseModal component rather than Expo
 * Router paths and AddExpenseSheet.
 *
 * E2E_BASE_URL can override the target for local runs pointing at Metro:
 *   E2E_BASE_URL=http://localhost:8082 pnpm test:e2e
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
const expoDomain = process.env.REPLIT_EXPO_DEV_DOMAIN;
const baseURL =
  process.env.E2E_BASE_URL ??
  (expoDomain ? `https://${expoDomain}` : "http://localhost:8082");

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
  expect: { timeout: 15_000 },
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
