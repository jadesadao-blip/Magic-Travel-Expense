import { defineConfig } from "@playwright/test";
import { execSync } from "child_process";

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
 */

const devDomain = process.env.REPLIT_DEV_DOMAIN;
const baseURL =
  process.env.E2E_BASE_URL ??
  (devDomain ? `https://${devDomain}` : "http://localhost:5000");

function systemChromiumPath(): string | undefined {
  const envPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (envPath) return envPath;
  // Try common system-Chromium names on PATH (NixOS ships "chromium-browser";
  // other distros ship "chromium"). Fall back to undefined so Playwright uses
  // its own downloaded binary on environments where neither exists.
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

const chromiumExecutablePath = systemChromiumPath();

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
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
