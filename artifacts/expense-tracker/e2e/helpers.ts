import { expect, type Page } from "@playwright/test";

/**
 * Opens the add-expense modal by clicking the global FAB (`fab-add-expense-global`).
 *
 * WHY THIS HELPER EXISTS
 * ----------------------
 * The trip detail page also renders a status-gated add button (`btn-add-expense`)
 * that is only present when `trip.status === "ACTIVE"`.  Trips created via the
 * API start in **DRAFT** status, so clicking that button in e2e tests produces a
 * confusing timeout that manifests as a "page.evaluate: Target page, context or
 * browser has been closed" error in the `finally` cleanup block — not at the
 * actual line that failed.  The global FAB (`fab-add-expense-global`) is always
 * rendered on the trip detail page regardless of trip status, making it the safe
 * choice for all automated tests.
 *
 * Always prefer this helper (or `addExpenseViaFab`) over any inline
 * `getByTestId("btn-add-expense")` call in e2e specs.
 */
export async function openAddExpenseModal(page: Page): Promise<void> {
  await page.getByTestId("fab-add-expense-global").click();
  await expect(page.getByTestId("button-save-expense")).toBeVisible();
}

/**
 * Adds a standard (no-receipt) expense via the global FAB on the trip detail
 * page that is already open in `page`.
 *
 * Fills `description` and `amount`, picks the **first** available budget
 * category, saves, and waits for the modal to close.
 *
 * Uses `fab-add-expense-global` (not `btn-add-expense`) so the helper works for
 * trips in any status — see `openAddExpenseModal` for the full explanation.
 */
export async function addExpenseViaFab(
  page: Page,
  description: string,
  amount: string,
): Promise<void> {
  await openAddExpenseModal(page);

  await page.getByTestId("input-description").fill(description);
  await page.getByTestId("input-amount").fill(amount);

  await page.getByTestId("select-category").click();
  await page.getByRole("option").first().click();

  await page.getByTestId("button-save-expense").click();
  await expect(page.getByTestId("button-save-expense")).toBeHidden({
    timeout: 20_000,
  });
}
