import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { toIso } from "./helpers";

/**
 * E2E coverage for the double-submit guard on AddExpenseSheet.
 *
 * The withInFlightGuard wrapper on handleSubmit sets `inFlight = true`
 * synchronously on the first invocation. Any subsequent call while the first
 * is still awaiting the network returns immediately (no-op), even though React
 * has not yet re-rendered with `disabled={isSubmitting}`.
 *
 * The test fires two synchronous JS clicks from within page.evaluate while an
 * 800 ms route delay is active, then asserts that exactly one POST reached the
 * server and exactly one expense row appears in the timeline.
 *
 * These tests target the Expo Metro dev server (/trip/:id route).
 * Run with:
 *   E2E_BASE_URL=http://localhost:8082 pnpm test:e2e:add-expense-double-submit
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

// ---------------------------------------------------------------------------
// Seed helpers (use Bearer token so they work from any base URL)
// ---------------------------------------------------------------------------

async function seedTrip(page: Page, token: string): Promise<{ tripId: number }> {
  const tripName = `AddExpense DoubleSubmit E2E ${Date.now()}`;
  const { tripId } = await page.evaluate(
    async ({ token, apiOrigin, tripName, startDate, endDate }) => {
      const res = await fetch(`${apiOrigin}/api/trips`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tripName,
          destination: "Vientiane",
          startDate,
          endDate,
          baseCurrency: "LAK",
          exchangeRates: [],
          categories: [],
        }),
      });
      if (!res.ok) throw new Error(`POST /api/trips failed: ${res.status}`);
      const json = (await res.json()) as { id: number };
      return { tripId: json.id };
    },
    { token, apiOrigin: API_ORIGIN, tripName, startDate: toIso(-5), endDate: toIso(5) },
  );
  return { tripId };
}

async function deleteTrip(page: Page, token: string, tripId: number): Promise<void> {
  await page.evaluate(
    async ({ token, apiOrigin, tripId }) => {
      await fetch(`${apiOrigin}/api/trips/${tripId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
    },
    { token, apiOrigin: API_ORIGIN, tripId },
  );
}

async function countExpensesViaApi(
  page: Page,
  token: string,
  tripId: number,
): Promise<number> {
  return page.evaluate(
    async ({ token, apiOrigin, tripId }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/timeline`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return -1;
      const days = (await res.json()) as Array<{ expenses: unknown[] }>;
      return days.reduce((sum, d) => sum + d.expenses.length, 0);
    },
    { token, apiOrigin: API_ORIGIN, tripId },
  );
}

// ---------------------------------------------------------------------------
// Double-submit guard test — create path
// ---------------------------------------------------------------------------

test(
  "submitting the add-expense form twice in quick succession only creates one expense",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId } = await seedTrip(page, token);

    try {
      await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

      // Intercept POST requests to count how many reach the server and add a
      // delay so withInFlightGuard has time to block the second click before
      // the first request resolves.
      let postCount = 0;
      await page.route(`**/api/trips/${tripId}/expenses`, async (route) => {
        if (route.request().method() === "POST") {
          postCount++;
          await new Promise<void>((resolve) => setTimeout(resolve, 800));
        }
        await route.continue();
      });

      // Open the AddExpenseSheet via the FAB.
      const fab = page.getByTestId("add-expense-fab");
      await expect(fab).toBeVisible({ timeout: 20_000 });
      await fab.click();

      const sheet = page.getByTestId("add-expense-sheet");
      await expect(sheet).toBeVisible({ timeout: 10_000 });

      // The sheet opens in SELECT mode — switch to MANUAL via "ບໍ່ມີໃບບິນ".
      const noBillBtn = page.getByTestId("mode-no-bill");
      await expect(noBillBtn).toBeVisible({ timeout: 5_000 });
      await noBillBtn.click();

      // The submit button must now be visible (MANUAL mode).
      const submitBtn = page.getByTestId("add-expense-submit");
      await expect(submitBtn).toBeVisible({ timeout: 5_000 });

      // Fill in required fields.
      await page.getByTestId("expense-description-input").fill("Double Submit Test");
      await page.getByTestId("expense-amount-input").fill("50000");

      // Fire two synchronous clicks from within the browser JS context.
      // React has not yet re-rendered with `disabled={isSubmitting}`, so both
      // clicks reach the Pressable's onPress handler — but withInFlightGuard
      // sets `inFlight = true` synchronously on the first invocation, making
      // the second a no-op.
      await page.evaluate(() => {
        const btn = document.querySelector(
          '[data-testid="add-expense-submit"]',
        ) as HTMLElement | null;
        if (!btn) throw new Error("add-expense-submit button not found");
        btn.click();
        btn.click();
      });

      // Wait for the sheet to close (first request succeeded).
      await expect(sheet).toBeHidden({ timeout: 15_000 });

      // Despite two rapid clicks, exactly one POST must have reached the server.
      expect(postCount).toBe(1);

      // Confirm via the API that exactly one expense was created.
      const count = await countExpensesViaApi(page, token, tripId);
      expect(count).toBe(1);
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);
