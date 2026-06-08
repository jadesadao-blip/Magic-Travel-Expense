import { test, expect } from "@playwright/test";
import { signInAs } from "./session";
import { apiFetch, createTrip, addExpenseViaFab } from "./helpers";

/**
 * E2E coverage for the delete-expense flow:
 *
 *   trip detail page -> click expense row -> "ລຶບລາຍຈ່າຍນີ້" -> confirm ->
 *   row gone from timeline + empty-state shows + expense amount gone from page.
 *
 * Authentication uses the same backend-ticket path as the other e2e specs
 * (signInAs -> Clerk sign-in ticket -> setActive) to bypass Clerk's
 * needs_client_trust guard in headless mode.
 *
 * A fresh, uniquely-named trip is created each run via the API (not the UI
 * form) so assertions don't collide with data left by previous runs and the
 * flaky /trips/new budget-input wait is avoided entirely.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const EXPENSE_AMOUNT = 180000;
const EXPENSE_AMOUNT_TEXT = "180,000";


test("delete an expense removes it from the timeline and resets the budget total", async ({
  page,
}) => {
  test.setTimeout(120_000);

  await signInAs(page, EMPLOYEE_EMAIL);

  const { tripId } = await createTrip(page, { prefix: "Delete E2E Trip" });

  try {
    const description = `Delete Me ${Date.now()}`;
    await addExpenseViaFab(page, description, String(EXPENSE_AMOUNT));

    // The expense appears on the timeline with the correct amount.
    await expect(page.getByText(description)).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByText(new RegExp(EXPENSE_AMOUNT_TEXT)).first(),
    ).toBeVisible();

    // --- Delete flow ---

    // Click the expense row to open the ReassignCategoryModal.
    await page.locator("button").filter({ hasText: description }).click();

    // Modal opens: click the delete button.
    await expect(page.getByTestId("button-delete-expense")).toBeVisible({
      timeout: 10_000,
    });
    await page.getByTestId("button-delete-expense").click();

    // Confirm dialog appears: click the confirm action.
    await expect(page.getByTestId("button-delete-confirm")).toBeVisible({
      timeout: 10_000,
    });
    await page.getByTestId("button-delete-confirm").click();

    // Both dialogs close after the delete mutation succeeds.
    await expect(page.getByTestId("button-delete-confirm")).toBeHidden({
      timeout: 20_000,
    });

    // The expense row disappears from the timeline.
    await expect(page.getByText(description)).toBeHidden({ timeout: 20_000 });

    // The timeline shows the empty state (trip now has no expenses).
    await expect(page.getByText("ຍັງບໍ່ມີຄ່າໃຊ້ຈ່າຍ")).toBeVisible({
      timeout: 20_000,
    });

    // The budget total card no longer shows the deleted expense's amount.
    await expect(
      page.getByText(new RegExp(EXPENSE_AMOUNT_TEXT)).first(),
    ).toBeHidden({ timeout: 10_000 });
  } finally {
    await apiFetch(page, "DELETE", `/trips/${tripId}`);
  }
});
