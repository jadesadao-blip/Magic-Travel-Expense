import { defineConfig } from "@playwright/test";

/**
 * Playwright config for the expense-tracker-mobile e2e suite.
 *
 * The suite targets the Expo web bundle served by Metro. In Replit the app is
 * reachable via REPLIT_EXPO_DEV_DOMAIN (the Expo-specific tunnel that routes
 * directly to Metro, so expo-router sees clean paths with no /mobile/ prefix).
 *
 * E2E_BASE_URL can override the target for local runs:
 *   E2E_BASE_URL=http://localhost:8082 pnpm test:e2e
 *
 * API calls for seeding go to the main dev domain (REPLIT_DEV_DOMAIN) or
 * API_ORIGIN when overridden.
 */
const expoDomain = process.env.REPLIT_EXPO_DEV_DOMAIN;
const baseURL =
  process.env.E2E_BASE_URL ??
  (expoDomain ? `https://${expoDomain}` : "http://localhost:8082");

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
      },
    },
  ],
});
