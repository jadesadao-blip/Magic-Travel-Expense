import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { toIso, checkMetroAvailable } from "./helpers";

/**
 * E2E coverage for the expense form save flow — end-to-end.
 *
 * Verifies that a user can:
 *  1. Open AddExpenseSheet from the FAB.
 *  2. Switch to MANUAL mode ("ບໍ່ມີໃບບິນ").
 *  3. Fill in description, amount, and remark using standard fill() calls
 *     (no native-setter workaround or __testPlatform hack needed now that
 *     FormFields is called as a plain function and no longer remounts on
 *     every parent state change).
 *  4. Submit — the sheet closes and the new expense appears in the timeline.
 *
 * Two paths are covered:
 *
 * CREATE path
 * -----------
 * Fill description + amount + remark, submit, assert the expense row appears
 * in the timeline with the expected description text.
 *
 * EDIT path
 * ---------
 * Seed an expense, open it via single-tap (edit mode), change the description
 * and amount via fill(), submit, assert the updated description is visible in
 * the timeline.
 *
 * Runs against the Expo Metro dev server:
 *   E2E_BASE_URL=http://localhost:8082 pnpm test:e2e:expense-form-save
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

// ---------------------------------------------------------------------------
// Seed helpers
// ---------------------------------------------------------------------------

async function seedTrip(
  page: Page,
  token: string,
): Promise<{ tripId: number; categoryId: number }> {
  const tripName = `Expense Form Save E2E ${Date.now()}`;
  const today = toIso(0);

  return page.evaluate(
    async ({ token, apiOrigin, tripName, today }) => {
      const res = await fetch(`${apiOrigin}/api/trips`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tripName,
          destination: "Vientiane",
          startDate: today,
          endDate: today,
          baseCurrency: "LAK",
          exchangeRates: [],
          categories: [
            {
              categoryName: "ອາຫານ",
              allocatedAmount: 500_000,
              currency: "LAK",
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`POST /api/trips failed: ${res.status}`);
      const json = (await res.json()) as {
        id: number;
        categories: Array<{ id: number }>;
      };
      return { tripId: json.id, categoryId: json.categories[0].id };
    },
    { token, apiOrigin: API_ORIGIN, tripName, today },
  );
}

async function seedExpense(
  page: Page,
  token: string,
  tripId: number,
  categoryId: number,
): Promise<number> {
  return page.evaluate(
    async ({ token, apiOrigin, tripId, categoryId, expenseDate }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/expenses`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description: "Original description",
          expenseDate,
          amountPaid: 50_000,
          currency: "LAK",
          exchangeRate: 1,
          isNoBill: false,
          categoryId,
        }),
      });
      if (!res.ok)
        throw new Error(
          `POST /api/trips/${tripId}/expenses failed: ${res.status}`,
        );
      const json = (await res.json()) as { id: number };
      return json.id;
    },
    {
      token,
      apiOrigin: API_ORIGIN,
      tripId,
      categoryId,
      expenseDate: toIso(0),
    },
  );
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

const STORAGE_STATE_PATH = "/tmp/mobile-expense-form-save-storageState.json";

let sharedToken = "";
let metroAvailable = false;

test.describe("Expense Form Save", () => {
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

  test(
    "filling in description, amount, and remark then saving creates the expense in the timeline",
    async ({ page }) => {
      const { tripId, categoryId } = await seedTrip(page, sharedToken);

      try {
        await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

        // FAB visibility confirms the timeline has fully rendered.
        const fab = page.getByTestId("add-expense-fab");
        await expect(fab).toBeVisible({ timeout: 20_000 });

        // Open AddExpenseSheet.
        await fab.click();
        await expect(page.getByTestId("add-expense-sheet")).toBeVisible({
          timeout: 10_000,
        });

        // The sheet opens in SELECT mode — switch to MANUAL by tapping
        // "ບໍ່ມີໃບບິນ" (no-bill / manual entry).
        await page.getByTestId("mode-no-bill").click();

        // Wait for MANUAL mode fields to appear.
        const descInput = page.getByTestId("expense-description-input");
        await expect(descInput).toBeVisible({ timeout: 5_000 });

        // Fill description — standard fill() works reliably because FormFields
        // is called as a plain function (not a JSX component), so it no longer
        // remounts on every parent state change.
        await descInput.fill("Lunch at the market");

        // Fill amount.
        const amountInput = page.getByTestId("expense-amount-input");
        await amountInput.fill("35000");

        // Fill remark — required when isNoBill=true.
        await page
          .locator('[placeholder="ລະບຸເຫດຜົນທີ່ບໍ່ມີໃບບິນ"]')
          .fill("no receipt available");

        // Select the category chip so the form passes validation.
        await page.getByTestId(`category-chip-${categoryId}`).click();

        // Submit the expense.
        await page.getByTestId("add-expense-submit").click();

        // The sheet should close after a successful save.
        await expect(page.getByTestId("add-expense-sheet")).toBeHidden({
          timeout: 15_000,
        });

        // The new expense row should appear in the timeline with the description
        // text that was typed — confirming the save actually persisted.
        await expect(
          page.getByText("Lunch at the market", { exact: false }),
        ).toBeVisible({ timeout: 10_000 });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  test(
    "filling in description, amount, and remark then saving an edited expense updates the timeline",
    async ({ page }) => {
      const { tripId, categoryId } = await seedTrip(page, sharedToken);

      try {
        // Seed an expense to edit.
        const expenseId = await seedExpense(page, sharedToken, tripId, categoryId);

        await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

        // Wait for the seeded expense row to be visible.
        const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
        await expect(expenseRow).toBeVisible({ timeout: 20_000 });

        // Tap the expense row — onPress opens AddExpenseSheet in edit mode
        // (MANUAL mode from the start; no SELECT step needed).
        await expenseRow.click();

        const sheet = page.getByTestId("add-expense-sheet");
        await expect(sheet).toBeVisible({ timeout: 10_000 });

        // In edit mode the submit button is immediately present.
        await expect(page.getByTestId("add-expense-submit")).toBeVisible({
          timeout: 5_000,
        });

        // Update the description — standard fill() works because FormFields no
        // longer remounts; no native prototype setter workaround is required.
        const descInput = page.getByTestId("expense-description-input");
        await descInput.fill("Updated dinner expense");

        // Update the amount.
        const amountInput = page.getByTestId("expense-amount-input");
        await amountInput.fill("75000");

        // Update the remark field.
        const remarkLocator = page.locator(
          '[placeholder="ໝາຍເຫດເພີ່ມເຕີມ (ຖ້າມີ)"]',
        );
        await remarkLocator.fill("updated via e2e test");

        // Submit the edited expense.
        await page.getByTestId("add-expense-submit").click();

        // The sheet should close after a successful save.
        await expect(sheet).toBeHidden({ timeout: 15_000 });

        // The timeline should now show the updated description.
        await expect(
          page.getByText("Updated dinner expense", { exact: false }),
        ).toBeVisible({ timeout: 10_000 });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );
});
