import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, createTrip, addExpenseViaFab } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage for the delete-expense flow.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * needs_client_trust guard in headless automation.  A single sign-in is
 * performed in beforeAll and saved as a Playwright storageState snapshot; all
 * tests in this suite reuse that snapshot so the Clerk ticket exchange only
 * happens once.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const EXPENSE_AMOUNT = 180000;
const EXPENSE_AMOUNT_TEXT = "180,000";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "delete-expense-clerk-state.json",
);

test.describe("Delete expense", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test("delete an expense removes it from the timeline and resets the budget total", async ({
    page,
  }) => {
    const { tripId } = await createTrip(page, { prefix: "Delete E2E Trip" });

    try {
      const description = `Delete Me ${Date.now()}`;
      await addExpenseViaFab(page, description, String(EXPENSE_AMOUNT));

      await expect(page.getByText(description).first()).toBeVisible({ timeout: 45_000 });
      await expect(
        page.getByText(new RegExp(EXPENSE_AMOUNT_TEXT)).first(),
      ).toBeVisible();

      await page.locator("button").filter({ hasText: description }).click();

      // The modal is view-first: the read-only detail opens on row click and
      // the delete button only exists in edit mode, so enter edit mode first.
      await expect(page.getByTestId("button-edit-expense")).toBeVisible({
        timeout: 10_000,
      });
      await page.getByTestId("button-edit-expense").click();

      await expect(page.getByTestId("button-delete-expense")).toBeVisible({
        timeout: 10_000,
      });
      await page.getByTestId("button-delete-expense").click();

      await expect(page.getByTestId("button-delete-confirm")).toBeVisible({
        timeout: 10_000,
      });
      await page.getByTestId("button-delete-confirm").click();

      await expect(page.getByTestId("button-delete-confirm")).toBeHidden({
        timeout: 45_000,
      });

      await expect(page.getByText(description).first()).toBeHidden({ timeout: 45_000 });

      await expect(page.getByText(t.tripDetail.noExpensesYet)).toBeVisible({
        timeout: 45_000,
      });

      await expect(
        page.getByText(new RegExp(EXPENSE_AMOUNT_TEXT)).first(),
      ).toBeHidden({ timeout: 10_000 });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});
