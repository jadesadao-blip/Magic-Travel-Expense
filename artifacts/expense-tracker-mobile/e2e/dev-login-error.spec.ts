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

  test("tapping sign-in button opens the browser with the domain URL", async ({
    page,
  }) => {
    await installExpoMetroProxy(page);

    // Intercept window.open before the Expo bundle executes so we can capture
    // the URL that Linking.openURL (which delegates to window.open on web)
    // passes through.  The original is preserved so the page keeps working.
    await page.addInitScript(() => {
      (window as unknown as Record<string, unknown>).__openURLCalls = [];
      const orig = window.open.bind(window);
      window.open = (...args: Parameters<typeof window.open>) => {
        (
          window as unknown as Record<string, unknown[]>
        ).__openURLCalls.push(String(args[0] ?? ""));
        return orig(...args);
      };
    });

    await page.goto("/", { waitUntil: "domcontentloaded" });

    const signInBtn = page.getByTestId("sign-in-button");
    await expect(signInBtn).toBeVisible({ timeout: 20_000 });

    await signInBtn.click();

    // Give Linking.openURL one JS tick to propagate.
    await page.waitForTimeout(200);

    const openedUrls = await page.evaluate(
      () =>
        (window as unknown as Record<string, string[]>).__openURLCalls ?? [],
    );

    const expectedDomain = process.env.EXPO_PUBLIC_DOMAIN;
    expect(openedUrls.length).toBeGreaterThan(0);
    expect(openedUrls[0]).toMatch(/^https?:\/\//);
    if (expectedDomain) {
      expect(openedUrls[0]).toBe(`https://${expectedDomain}`);
    }
  });

  test("sign-in button does nothing when EXPO_PUBLIC_DOMAIN is not configured", async ({
    page,
  }) => {
    await installExpoMetroProxy(page);

    // Register the spy and clear the domain env var before the Expo bundle
    // executes.  In Expo Metro dev mode the env is accessed via a runtime
    // process.env shim (not fully inlined), so deleting the key here causes
    // handleSignIn's `if (domain)` guard to evaluate false and skip the
    // Linking.openURL call entirely.
    await page.addInitScript(() => {
      // Spy on window.open — Linking.openURL delegates to this on web.
      (window as unknown as Record<string, unknown>).__openURLCalls = [];
      const orig = window.open.bind(window);
      window.open = (...args: Parameters<typeof window.open>) => {
        (
          window as unknown as Record<string, unknown[]>
        ).__openURLCalls.push(String(args[0] ?? ""));
        return orig(...args);
      };

      // Clear the domain so the bundle sees an undefined value.
      if (typeof process !== "undefined" && process.env) {
        delete (process.env as Record<string, unknown>).EXPO_PUBLIC_DOMAIN;
      }
    });

    await page.goto("/", { waitUntil: "domcontentloaded" });

    const signInBtn = page.getByTestId("sign-in-button");
    await expect(signInBtn).toBeVisible({ timeout: 20_000 });

    await signInBtn.click();

    // Allow one JS tick for any async side-effects to settle.
    await page.waitForTimeout(200);

    const openedUrls = await page.evaluate(
      () =>
        (window as unknown as Record<string, string[]>).__openURLCalls ?? [],
    );

    // handleSignIn must not call Linking.openURL when no domain is configured.
    expect(openedUrls).toHaveLength(0);
  });

  test("shows inline hint when EXPO_PUBLIC_DOMAIN is not configured", async ({
    page,
  }) => {
    await installExpoMetroProxy(page);

    // Remove the domain env var before the Expo bundle executes so
    // handleSignIn's `if (domain)` guard evaluates false and shows the hint.
    await page.addInitScript(() => {
      if (typeof process !== "undefined" && process.env) {
        delete (process.env as Record<string, unknown>).EXPO_PUBLIC_DOMAIN;
      }
    });

    await page.goto("/", { waitUntil: "domcontentloaded" });

    const signInBtn = page.getByTestId("sign-in-button");
    await expect(signInBtn).toBeVisible({ timeout: 20_000 });

    await signInBtn.click();

    // The inline hint must appear promptly — it is synchronous state.
    const hint = page.getByTestId("sign-in-hint");
    await expect(hint).toBeVisible({ timeout: 3_000 });
    await expect(hint).toContainText("Not configured — contact your admin");

    // The hint must be visually distinct from the DEV error banner.
    // Verify the testID differs (sign-in-hint vs dev-login-error) — both
    // selectors must not resolve to the same element.
    const devError = page.getByTestId("dev-login-error");
    await expect(devError).toHaveCount(0);

    // The hint signals a configuration problem, so it must NOT auto-clear.
    // It stays visible well past the 4 s DEV-error-banner timeout.
    await page.waitForTimeout(5_000);
    await expect(hint).toBeVisible();

    // Tapping the hint dismisses it.
    await hint.click();
    await expect(hint).toBeHidden({ timeout: 3_000 });
  });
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
