import { test, expect } from "@playwright/test";
import { checkMetroAvailable } from "./helpers";
import { installExpoMetroProxy } from "./metro-proxy";

/**
 * E2E coverage for the DEV login error path on the landing screen.
 *
 * The landing screen (app/index.tsx) renders a DEV section when __DEV__ is
 * true (Expo Metro dev mode).  Each role button calls
 * POST /api/dev/sign-in-ticket; if the response is not-ok or the fetch throws,
 * `showDevError` displays a red error banner and a 4 000 ms timer clears it.
 *
 * These tests intercept the ticket endpoint at the Playwright layer and verify:
 *   1. Non-ok response (HTTP 500) → "Login failed — run seed-test-users"
 *   2. Network error (route abort) → "Login failed — check API connection"
 *
 * Both banners must appear within 5 s and auto-clear within 8 s (the component
 * timer fires at 4 000 ms; we allow 8 000 ms for test-environment jitter).
 *
 * Runs against the Expo Metro dev server only.
 * Run with:
 *   E2E_BASE_URL=http://localhost:8082 pnpm test:e2e:dev-login-error
 *
 * Excluded from test:e2e:all: requires the Expo Metro dev server (__DEV__
 * section only renders via Metro, not the Vite web app).
 */

const metroPort = process.env.METRO_PORT ?? "8082";
const metroBaseUrl = `http://localhost:${metroPort}`;

test.describe("landing screen sign-in button", () => {
  test.use({
    baseURL: metroBaseUrl,
    storageState: { cookies: [], origins: [] },
  });

  let metroAvailable = false;

  test.beforeAll(async () => {
    metroAvailable = await checkMetroAvailable();
  });

  test.beforeEach(({}, testInfo) => {
    testInfo.skip(
      !metroAvailable,
      "Expo Metro dev server not running — start Metro or set E2E_BASE_URL=http://localhost:8082",
    );
  });

  test("sign-in button is visible on the unauthenticated landing screen", async ({
    page,
  }) => {
    await installExpoMetroProxy(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const signInBtn = page.getByTestId("sign-in-button");
    await expect(signInBtn).toBeVisible({ timeout: 20_000 });
  });

  test("logo, title, and subtitle are visible on the unauthenticated landing screen", async ({
    page,
  }) => {
    await installExpoMetroProxy(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const logo = page.getByTestId("landing-logo");
    const title = page.getByTestId("landing-title");
    const subtitle = page.getByTestId("landing-subtitle");

    await expect(logo).toBeVisible({ timeout: 20_000 });
    await expect(title).toBeVisible();
    await expect(subtitle).toBeVisible();
  });

  // NOTE: the old "tapping sign-in opens the browser with the domain URL" /
  // "does nothing without EXPO_PUBLIC_DOMAIN" / "shows inline sign-in-hint"
  // tests were removed: the landing screen now uses Clerk's native in-app
  // email/password form (app/index.tsx), so there is no browser redirect and
  // no `sign-in-hint` element any more. The native form's error path is
  // covered by the `sign-in-error` testID assertions elsewhere.
});

test.describe("DEV login error banner", () => {
  test.use({
    baseURL: metroBaseUrl,
    storageState: { cookies: [], origins: [] },
  });

  let metroAvailable = false;

  test.beforeAll(async () => {
    metroAvailable = await checkMetroAvailable();
  });

  test.beforeEach(({}, testInfo) => {
    testInfo.skip(
      !metroAvailable,
      "Expo Metro dev server not running — start Metro or set E2E_BASE_URL=http://localhost:8082",
    );
  });

  test(
    "shows error banner when ticket API returns non-ok and clears after ~4 s",
    async ({ page }) => {
      await installExpoMetroProxy(page);

      await page.route("**/api/dev/sign-in-ticket", (route) =>
        route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "no test users seeded" }),
        }),
      );

      await page.goto("/", { waitUntil: "domcontentloaded" });

      const employeeBtn = page.getByTestId("dev-login-employee");
      await expect(employeeBtn).toBeVisible({ timeout: 20_000 });

      await employeeBtn.click();

      const errorBanner = page.getByTestId("dev-login-error");
      await expect(errorBanner).toBeVisible({ timeout: 5_000 });
      await expect(errorBanner).toContainText("Login failed — run seed-test-users");

      await expect(errorBanner).toBeHidden({ timeout: 8_000 });
    },
  );

  test(
    "shows error banner when ticket API is unreachable and clears after ~4 s",
    async ({ page }) => {
      await installExpoMetroProxy(page);

      await page.route("**/api/dev/sign-in-ticket", (route) => route.abort());

      await page.goto("/", { waitUntil: "domcontentloaded" });

      const employeeBtn = page.getByTestId("dev-login-employee");
      await expect(employeeBtn).toBeVisible({ timeout: 20_000 });

      await employeeBtn.click();

      const errorBanner = page.getByTestId("dev-login-error");
      await expect(errorBanner).toBeVisible({ timeout: 5_000 });
      await expect(errorBanner).toContainText("Login failed — check API connection");

      await expect(errorBanner).toBeHidden({ timeout: 8_000 });
    },
  );
});
