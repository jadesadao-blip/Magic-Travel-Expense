import { test, expect } from "@playwright/test";
import { checkMetroAvailable } from "./helpers";
import { installExpoMetroProxy } from "./metro-proxy";

/**
 * E2E coverage for the DEV login happy path on the landing screen.
 *
 * The landing screen (app/index.tsx) renders a DEV section when __DEV__ is
 * true (Expo Metro dev mode).  Each role button calls
 * POST /api/dev/sign-in-ticket; on success the Clerk ticket is exchanged for
 * a session and the app redirects to /(home)/(tabs).
 *
 * This test lets the real /api/dev/sign-in-ticket call through (no
 * interception) and asserts that:
 *   1. The landing screen is visible before login.
 *   2. Clicking the EMPLOYEE dev button starts the ticket exchange.
 *   3. The app redirects to the home tabs screen, confirmed by the
 *      `filter-chip-all` testID that mounts once the TripsScreen is ready.
 *
 * Runs against the Expo Metro dev server only.
 * Run with:
 *   METRO_PORT=8082 pnpm --filter @workspace/expense-tracker-mobile test:e2e \
 *     --grep "DEV login happy path"
 *
 * Excluded from test:e2e:all: requires the Expo Metro dev server (__DEV__
 * section only renders via Metro, not the Vite web app).
 */

const metroPort = process.env.METRO_PORT ?? "8082";
const metroBaseUrl = `http://localhost:${metroPort}`;

test.describe("DEV login happy path", () => {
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
      "Expo Metro dev server not running — start Metro or set METRO_PORT=8082",
    );
  });

  test(
    "EMPLOYEE dev button completes ticket sign-in and redirects to home tabs",
    async ({ page }) => {
      await installExpoMetroProxy(page);

      // Navigate to the landing screen (no active session).
      await page.goto("/", { waitUntil: "domcontentloaded" });

      // Wait for the landing screen to be visible, confirming the user is
      // not yet signed in.
      const employeeBtn = page.getByTestId("dev-login-employee");
      await expect(employeeBtn).toBeVisible({ timeout: 20_000 });

      // Tap the EMPLOYEE button — lets the real /api/dev/sign-in-ticket
      // call through so the full ticket-exchange path is exercised.
      await employeeBtn.click();

      // After a successful ticket sign-in the Expo Router redirects to
      // /(home)/(tabs).  The TripsScreen renders filter-chip-all once the
      // trip list has loaded, which is the first testID that is only
      // present on the authenticated tabs screen.
      await expect(page.getByTestId("filter-chip-all")).toBeVisible({
        timeout: 30_000,
      });
    },
  );
});
