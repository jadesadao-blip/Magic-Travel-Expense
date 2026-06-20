import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { toIso } from './helpers';

/**
 * E2E coverage for the expense deletion flow on the web app (/trips/:id).
 *
 * In the Replit environment REPLIT_DEV_DOMAIN resolves to the Vite web app.
 * Tests target /trips/:id (web route) and use EditExpenseModal for deletion.
 *
 * The delete flow is:
 *   1. Click an expense row → EditExpenseModal opens.
 *   2. Click button-delete-expense → in-modal confirm buttons appear.
 *   3. Click button-delete-confirm → DELETE /api/expenses/:id fires.
 *   4. On success the query cache is invalidated and the row disappears.
 *   5. On failure the row remains.
 *
 * Auth uses the same backend-ticket strategy (signInAs + getClerkToken) as
 * the rest of the e2e suite. API seeding uses an absolute API_ORIGIN +
 * Bearer token.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

// ---------------------------------------------------------------------------
// Seed helpers (Node-side Bearer-token fetches, same pattern as other specs)
// ---------------------------------------------------------------------------

async function seedTrip(
  page: Page,
  token: string,
): Promise<{ tripId: number }> {
  const tripName = `Web Delete E2E ${Date.now()}`;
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

async function seedExpense(
  page: Page,
  token: string,
  tripId: number,
  description?: string,
): Promise<{ expenseId: number; description: string }> {
  const desc = description ?? `Test Expense ${Date.now()}`;
  const { expenseId } = await page.evaluate(
    async ({ token, apiOrigin, tripId, desc, expenseDate }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/expenses`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description: desc,
          expenseDate,
          amountPaid: 50_000,
          currency: "LAK",
          exchangeRate: 1,
          isNoBill: false,
        }),
      });
      if (!res.ok)
        throw new Error(`POST /trips/${tripId}/expenses failed: ${res.status}`);
      const json = (await res.json()) as { id: number };
      return { expenseId: json.id };
    },
    { token, apiOrigin: API_ORIGIN, tripId, desc, expenseDate: toIso(0) },
  );
  return { expenseId, description: desc };
}

async function deleteTrip(
  page: Page,
  token: string,
  tripId: number,
): Promise<void> {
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

// ---------------------------------------------------------------------------
// Shared session
// ---------------------------------------------------------------------------

const STORAGE_STATE_PATH = "/tmp/mobile-delete-expense-storageState.json";

let sharedToken = "";

test.describe("Delete Expense", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: undefined });
    const p = await ctx.newPage();
    await signInAs(p, EMPLOYEE_EMAIL);
    sharedToken = await getClerkToken(p);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  // ---------------------------------------------------------------------------
  // Happy path
  // ---------------------------------------------------------------------------

  test(
    "clicking an expense row opens EditExpenseModal and confirming delete removes the expense",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);

      try {
        const { expenseId, description } = await seedExpense(page, sharedToken, tripId);

        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
        await expect(expenseRow).toBeVisible({ timeout: 20_000 });

        await expenseRow.click();

        const deleteBtn = page.getByTestId("button-delete-expense");
        await expect(deleteBtn).toBeVisible({ timeout: 10_000 });
        await deleteBtn.click();

        const confirmBtn = page.getByTestId("button-delete-confirm");
        await expect(confirmBtn).toBeVisible({ timeout: 5_000 });
        await confirmBtn.click();

        await expect(expenseRow).toBeHidden({ timeout: 20_000 });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Cancelling the delete dialog leaves the row intact
  // ---------------------------------------------------------------------------

  test(
    "cancelling the delete confirmation inside EditExpenseModal leaves the expense row on the timeline",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);

      try {
        const { expenseId, description } = await seedExpense(page, sharedToken, tripId);

        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
        await expect(expenseRow).toBeVisible({ timeout: 20_000 });

        await expenseRow.click();

        const deleteBtn = page.getByTestId("button-delete-expense");
        await expect(deleteBtn).toBeVisible({ timeout: 10_000 });
        await deleteBtn.click();

        const cancelBtn = page.getByTestId("button-delete-cancel");
        await expect(cancelBtn).toBeVisible({ timeout: 5_000 });
        await cancelBtn.click();

        await page.keyboard.press("Escape");
        await page.waitForTimeout(800);

        await expect(expenseRow).toBeVisible();
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Error path
  // ---------------------------------------------------------------------------

  test(
    "when the delete API call fails the expense row remains visible",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);

      try {
        const { expenseId, description } = await seedExpense(page, sharedToken, tripId);

        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
        await expect(expenseRow).toBeVisible({ timeout: 20_000 });

        await page.route(`**\/api\/expenses\/${expenseId}`, async (route) => {
          if (route.request().method() === "DELETE") {
            await route.fulfill({
              status: 500,
              contentType: "application/json",
              body: JSON.stringify({ error: "Internal Server Error" }),
            });
          } else {
            await route.continue();
          }
        });

        await expenseRow.click();

        const deleteBtn = page.getByTestId("button-delete-expense");
        await expect(deleteBtn).toBeVisible({ timeout: 10_000 });
        await deleteBtn.click();

        const confirmBtn = page.getByTestId("button-delete-confirm");
        await expect(confirmBtn).toBeVisible({ timeout: 5_000 });
        await confirmBtn.click();

        await page.waitForTimeout(3_000);
        await page.keyboard.press("Escape");
        await page.waitForTimeout(500);

        await expect(expenseRow).toBeVisible({ timeout: 5_000 });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Other rows and FAB remain interactive while delete is in-flight
  // ---------------------------------------------------------------------------

  test(
    "the FAB and sibling expense rows remain interactive while a delete is in-flight",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);

      try {
        const { expenseId: expenseId1 } = await seedExpense(
          page, sharedToken, tripId, `First Expense ${Date.now()}`,
        );
        const { expenseId: expenseId2 } = await seedExpense(
          page, sharedToken, tripId, `Second Expense ${Date.now()}`,
        );

        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        const row1 = page.getByTestId(`expense-row-${expenseId1}`);
        const row2 = page.getByTestId(`expense-row-${expenseId2}`);
        const fab = page.getByTestId("add-expense-fab");

        await expect(row1).toBeVisible({ timeout: 20_000 });
        await expect(row2).toBeVisible({ timeout: 10_000 });
        await expect(fab).toBeVisible({ timeout: 5_000 });

        // Intercept the DELETE and add a delay so the in-flight state persists
        // long enough for us to interact with the FAB and sibling row.
        await page.route(`**\/api\/expenses\/${expenseId1}`, async (route) => {
          if (route.request().method() === "DELETE") {
            await new Promise<void>((resolve) => setTimeout(resolve, 2_000));
            await route.continue();
          } else {
            await route.continue();
          }
        });

        await row1.click();
        const deleteBtn = page.getByTestId("button-delete-expense");
        await expect(deleteBtn).toBeVisible({ timeout: 10_000 });
        await deleteBtn.click();
        const confirmBtn = page.getByTestId("button-delete-confirm");
        await expect(confirmBtn).toBeVisible({ timeout: 5_000 });
        await confirmBtn.click();

        // Give the modal a moment to close after confirming.
        await page.waitForTimeout(300);

        // FAB must still be visible and clickable.
        await expect(fab).toBeVisible({ timeout: 3_000 });
        await fab.click();
        const expenseSheet = page.getByTestId("add-expense-sheet");
        await expect(expenseSheet).toBeVisible({ timeout: 5_000 });
        await page.keyboard.press("Escape");
        await expect(expenseSheet).toBeHidden({ timeout: 3_000 });

        // Sibling row must still be clickable.
        await row2.click();
        const editModal = page.getByTestId("button-delete-expense");
        await expect(editModal).toBeVisible({ timeout: 10_000 });
        await page.keyboard.press("Escape");

        // After the delayed DELETE resolves, row1 must disappear.
        await expect(row1).toBeHidden({ timeout: 10_000 });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );
});
