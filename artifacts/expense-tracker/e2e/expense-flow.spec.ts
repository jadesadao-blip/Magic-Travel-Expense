import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, createTrip, addExpenseViaFab } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage for the core expense journey of the expense-tracker app.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.  A single sign-in is
 * performed in beforeAll and saved as a Playwright storageState snapshot; all
 * tests in this suite reuse that snapshot so the Clerk ticket exchange only
 * happens once.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "expense-flow-clerk-state.json",
);

const EXPENSE_AMOUNT = 250000;
const EXPENSE_AMOUNT_TEXT = "250,000";

test.describe("Expense flow", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test("FAB from dashboard opens trip picker when multiple trips exist", async ({ page }) => {
    const { tripId: tripId1, tripName: tripName1 } = await createTrip(page, {
      prefix: "E2E Picker A",
      navigate: false,
    });
    const { tripId: tripId2 } = await createTrip(page, {
      prefix: "E2E Picker B",
      navigate: false,
    });

    try {
      await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
      await page.waitForURL("**/dashboard", { timeout: 45_000 });

      // The FAB reads the shared trips query; clicking before it resolves
      // takes the "loading" toast path and never opens the picker. Wait for
      // the dashboard trip list (same query) to show one of the seeded trips
      // so the cache is guaranteed to be populated before clicking.
      await expect(
        page.getByRole("link", { name: new RegExp(tripName1) }),
      ).toBeVisible({ timeout: 45_000 });

      await page.getByTestId("fab-add-expense-global").click();

      const pickerDialog = page.getByRole("dialog");
      await expect(pickerDialog).toBeVisible({ timeout: 10_000 });
      await expect(pickerDialog.getByTestId(`picker-trip-${tripId1}`)).toBeVisible();
      await expect(pickerDialog.getByTestId(`picker-trip-${tripId2}`)).toBeVisible();

      await pickerDialog.getByTestId(`picker-trip-${tripId1}`).click();

      await expect(page.getByTestId("button-save-expense")).toBeVisible({ timeout: 10_000 });

      const description = `Dashboard FAB ${Date.now()}`;
      await page.getByTestId("input-description").fill(description);
      await page.getByTestId("input-amount").fill(String(EXPENSE_AMOUNT));
      await page.getByTestId("select-category").click();
      await page.getByRole("option").first().click();
      await page.getByTestId("button-save-expense").click();

      await expect(page.getByTestId("button-save-expense")).toBeHidden({ timeout: 45_000 });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId1}`);
      await apiFetch(page, "DELETE", `/trips/${tripId2}`);
    }
  });

  test("create a trip, add an expense, and see it on detail, summary, and dashboard", async ({
    page,
  }) => {
    const { tripName, tripId } = await createTrip(page);

    try {
      const description = `Lunch ${Date.now()}`;
      await addExpenseViaFab(page, description, String(EXPENSE_AMOUNT));

      await expect(page.getByText(description).first()).toBeVisible({ timeout: 45_000 });
      const dayBadgePrefix = t.tripDetail.dayBadge(0).replace(/\s*0$/, "");
      await expect(page.getByText(new RegExp(dayBadgePrefix)).first()).toBeVisible();
      await expect(page.getByText(new RegExp(EXPENSE_AMOUNT_TEXT)).first()).toBeVisible();

      await page.goto(`/trips/${tripId}/summary`, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: t.tripSummary.title })).toBeVisible();
      // Scope to the visible summary content: the page also renders a hidden
      // PrintableReport containing the same amounts, and an unscoped
      // getByText(...).first() can resolve to that hidden node and fail
      // toBeVisible().
      await expect(
        page
          .getByTestId("trip-summary-content")
          .getByText(new RegExp(EXPENSE_AMOUNT_TEXT))
          .first(),
      ).toBeVisible();

      await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
      await page.waitForURL("**/dashboard", { timeout: 45_000 });
      await expect(page.getByText(tripName)).toBeVisible({ timeout: 45_000 });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});
