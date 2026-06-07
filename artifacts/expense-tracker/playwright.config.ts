import { defineConfig } from "@playwright/test";

/**
 * Playwright config for the expense-tracker e2e suite.
 *
 * The suite targets a *running dev server*. By default it points at the Replit
 * dev domain (where both the web app and the API server are served behind the
 * same origin), but `E2E_BASE_URL` can override it for local/CI runs.
 *
 * The tests themselves self-skip when the DEV-only quick-login panel is absent
 * (i.e. a production build), so this suite never exercises production.
 */
const devDomain = process.env.REPLIT_DEV_DOMAIN;
const baseURL =
  process.env.E2E_BASE_URL ??
  (devDomain ? `https://${devDomain}` : "http://localhost:5000");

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
      use: { browserName: "chromium", viewport: { width: 1280, height: 720 } },
    },
  ],
});
