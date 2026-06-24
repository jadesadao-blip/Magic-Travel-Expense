import { test, expect, type Page } from "@playwright/test";
import { checkMetroAvailable } from "./helpers";
import { installExpoMetroProxy } from "./metro-proxy";

/**
 * E2E coverage for the landing screen (`app/index.tsx`).
 *
 * ## What & Why
 * The landing screen is the first thing an unauthenticated user sees. It
 * renders a logo, an English title, a Lao subtitle, and a Sign In button. In
 * `__DEV__` mode it also renders five role-switcher buttons that use the
 * backend `/api/dev/sign-in-ticket` endpoint to create a Clerk ticket and
 * sign in without going through the Clerk UI (which is blocked by Turnstile
 * in headless automation).
 *
 * Without automated coverage, a regression in the dev-login API, the Clerk
 * ticket flow, or the landing UI would go undetected until someone manually
 * tested the screen.
 *
 * ## Assertions
 * 1. UI — logo, English title, Lao subtitle, and Sign In button are visible.
 * 2. DEV buttons — all five role buttons (EMPLOYEE, PRESIDENT, FINANCE, ADMIN,
 *    SUPER_ADMIN) are visible in `__DEV__` mode.
 * 3. DEV login — tapping each role button calls the backend ticket endpoint,
 *    completes the Clerk sign-in, and redirects to the home tab (confirmed by
 *    the `filter-chip-all` testID that mounts once the TripsScreen is ready).
 *
 * ## Metro guard
 * Every test is skipped when the Expo Metro dev server is not reachable at
 * `METRO_PORT` (default 8082). `installExpoMetroProxy` is called on each page
 * to route `*.pike.replit.dev` API calls to the local API server so that the
 * `/api/dev/sign-in-ticket` POST succeeds from the Playwright browser context.
 *
 * Run locally:
 *   METRO_PORT=8082 pnpm --filter @workspace/expense-tracker-mobile test:e2e \
 *     --grep "Landing screen"
 */

const METRO_PORT = process.env.METRO_PORT ?? "8082";
const METRO_BASE = `http://localhost:${METRO_PORT}`;

const DEV_ROLES: Array<{ role: string; label: string }> = [
  { role: "EMPLOYEE", label: "EMPLOYEE" },
  { role: "MANAGER", label: "PRESIDENT" },
  { role: "FINANCE", label: "FINANCE" },
  { role: "ADMIN", label: "ADMIN" },
  { role: "SUPER_ADMIN", label: "SUPER_ADMIN" },
];

test.describe("Landing screen", () => {
  // Each test starts unauthenticated — no Clerk session, no cookies.
  test.use({ baseURL: METRO_BASE, storageState: { cookies: [], origins: [] } });

  let metroAvailable = false;

  test.beforeAll(async () => {
    metroAvailable = await checkMetroAvailable();
  });

  test.beforeEach(async ({}, testInfo) => {
    testInfo.skip(
      !metroAvailable,
      "Expo Metro dev server not running — start Metro or set METRO_PORT=8082",
    );
  });

  /**
   * Navigate to the Expo root and wait until the landing screen title is
   * visible, confirming the app has rendered and the user is not signed in.
   */
  async function gotoLanding(page: Page): Promise<void> {
    await installExpoMetroProxy(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Magic Travel Expense Manager")).toBeVisible({
      timeout: 30_000,
    });
  }

  // ---------------------------------------------------------------------------
  // UI elements
  // ---------------------------------------------------------------------------

  test("shows title, Lao subtitle, and Sign In button", async ({ page }) => {
    await gotoLanding(page);

    // English title
    await expect(page.getByText("Magic Travel Expense Manager")).toBeVisible();

    // Lao subtitle (first few characters are unique enough)
    await expect(page.getByText(/ແຈ້ງບັນທຶກ/)).toBeVisible();

    // Sign In button (bilingual label)
    await expect(page.getByText(/ເລີ້ນສູ່ລະບົບ/)).toBeVisible();
  });

  // ---------------------------------------------------------------------------
  // DEV role buttons visibility
  // ---------------------------------------------------------------------------

  test("shows all five DEV role buttons in __DEV__ mode", async ({ page }) => {
    await gotoLanding(page);

    for (const { label } of DEV_ROLES) {
      await expect(page.getByText(label).first()).toBeVisible({
        timeout: 10_000,
      });
    }
  });

  // ---------------------------------------------------------------------------
  // DEV login — one test per role
  // ---------------------------------------------------------------------------

  for (const { role, label } of DEV_ROLES) {
    test(`DEV ${role} button logs in and redirects to home tab`, async ({
      page,
    }) => {
      await gotoLanding(page);

      // The button label text uniquely identifies the Pressable in the DOM.
      await page.getByText(label).first().click();

      // After a successful ticket sign-in the app redirects to /(home)/(tabs).
      // The TripsScreen mounts filter-chip-all once the trips list has loaded.
      await expect(page.getByTestId("filter-chip-all")).toBeVisible({
        timeout: 30_000,
      });
    });
  }

  // ---------------------------------------------------------------------------
  // DEV login error — ticket API failure shows visible feedback
  // ---------------------------------------------------------------------------

  test("shows error message when ticket API returns 500", async ({ page }) => {
    await gotoLanding(page);

    // Intercept the ticket endpoint and force a server-error response.
    await page.route("**/api/dev/sign-in-ticket", (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "internal server error" }),
      }),
    );

    // Tap any DEV role button — the first one (EMPLOYEE) is sufficient.
    await page.getByText("EMPLOYEE").first().click();

    // The error banner must appear with the expected text.
    await expect(page.getByTestId("dev-login-error")).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByTestId("dev-login-error")).toHaveText(
      "Login failed — run seed-test-users",
    );
  });
});
