import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { toIso, checkMetroAvailable } from "./helpers";

/**
 * E2E coverage for the double-submit guard on AddExpenseSheet — both the
 * create path (POST /api/trips/:id/expenses) and the edit path
 * (PATCH /api/expenses/:id).
 *
 * The withInFlightGuard wrapper on handleSubmit sets `inFlight = true`
 * synchronously on the first invocation. Any subsequent call while the first
 * is still awaiting the network returns immediately (no-op), even though React
 * has not yet re-rendered with `disabled={isSubmitting}`.
 *
 * Each test fires two synchronous JS clicks from within page.evaluate while an
 * 800 ms route delay is active, then asserts that exactly one request reached
 * the server.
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

async function seedExpense(
  page: Page,
  token: string,
  tripId: number,
): Promise<{ expenseId: number }> {
  const expenseId = await page.evaluate(
    async ({ token, apiOrigin, tripId, expenseDate }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/expenses`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description: "Double Submit Edit Test",
          amountPaid: 75_000,
          currency: "LAK",
          exchangeRate: 1,
          expenseDate,
          isNoBill: false,
        }),
      });
      if (!res.ok) throw new Error(`POST /api/trips/${tripId}/expenses failed: ${res.status}`);
      const json = (await res.json()) as { id: number };
      return json.id;
    },
    { token, apiOrigin: API_ORIGIN, tripId, expenseDate: toIso(0) },
  );
  return { expenseId };
}

// ---------------------------------------------------------------------------
// Shared session
// ---------------------------------------------------------------------------

const STORAGE_STATE_PATH = "/tmp/mobile-add-expense-double-submit-storageState.json";

let sharedToken = "";
let metroAvailable = false;

test.describe("Add Expense Double Submit Guard", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async () => {
    metroAvailable = await checkMetroAvailable();
  });

  test.beforeEach(async ({}, testInfo) => {
    testInfo.skip(
      !metroAvailable,
      "Expo Metro dev server not running — start Metro or set E2E_BASE_URL=http://localhost:8082",
    );
  });

  test.beforeAll(async ({ browser }) => {
    if (!metroAvailable) return;
    const ctx = await browser.newContext({ storageState: undefined });
    const p = await ctx.newPage();
    await signInAs(p, EMPLOYEE_EMAIL);
    sharedToken = await getClerkToken(p);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  // ---------------------------------------------------------------------------
  // Double-submit guard test — create path
  // ---------------------------------------------------------------------------

  test(
    "submitting the add-expense form twice in quick succession only creates one expense",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);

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
        const count = await countExpensesViaApi(page, sharedToken, tripId);
        expect(count).toBe(1);
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Double-submit guard test — edit path
  // ---------------------------------------------------------------------------

  test(
    "submitting the edit-expense form twice in quick succession only patches once",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);

      try {
        // Seed one expense so the edit sheet has something to load.
        const { expenseId } = await seedExpense(page, sharedToken, tripId);

        await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

        // Wait for the expense row to appear in the timeline.
        const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
        await expect(expenseRow).toBeVisible({ timeout: 20_000 });

        // Intercept PATCH requests and add an 800 ms delay so withInFlightGuard
        // has time to block the second click before the first resolves.
        let patchCount = 0;
        await page.route(`**/api/expenses/${expenseId}`, async (route) => {
          if (route.request().method() === "PATCH") {
            patchCount++;
            await new Promise<void>((resolve) => setTimeout(resolve, 800));
          }
          await route.continue();
        });

        // Tap the expense row — onPress calls setEditingExpense which opens
        // AddExpenseSheet in edit mode (MANUAL mode, no SELECT step).
        await expenseRow.click();

        const sheet = page.getByTestId("add-expense-sheet");
        await expect(sheet).toBeVisible({ timeout: 10_000 });

        // In edit mode the sheet starts in MANUAL mode, so the submit button
        // is immediately visible without any mode-selection step.
        const submitBtn = page.getByTestId("add-expense-submit");
        await expect(submitBtn).toBeVisible({ timeout: 5_000 });

        // Mutate the description so the PATCH body passes server validation.
        await page.getByTestId("expense-description-input").fill("Updated via double-submit test");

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

        // Wait for the sheet to close (first PATCH succeeded).
        await expect(sheet).toBeHidden({ timeout: 15_000 });

        // Despite two rapid clicks, exactly one PATCH must have reached the server.
        expect(patchCount).toBe(1);

        // The expense still exists and was not duplicated.
        const count = await countExpensesViaApi(page, sharedToken, tripId);
        expect(count).toBe(1);
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );
});
