import { test, expect } from "@playwright/test";
import { signInAs } from "./session";
import { apiFetch, createTrip, addExpenseViaFab } from "./helpers";

/**
 * E2E coverage for the core expense journey of the expense-tracker app:
 *
 *   create a trip -> add a manual expense -> see it on the trip detail timeline,
 *   the trip summary, and the dashboard.
 *
 * Authentication uses the same backend-ticket path as `dev-login.spec.ts`
 * (`signInAs` -> Clerk sign-in ticket -> setActive) because Clerk's front-end
 * password flow returns `needs_client_trust` in a headless browser and cannot
 * complete in CI.
 *
 * Trips are created via the API (not the /trips/new UI form) to avoid the
 * flaky budget-input placeholder wait. Each run creates a fresh, uniquely-named
 * trip so assertions don't collide with data left behind by previous runs.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const EXPENSE_AMOUNT = 250000;
const EXPENSE_AMOUNT_TEXT = "250,000";

test("FAB from dashboard opens trip picker when multiple trips exist", async ({ page }) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  const { tripId: tripId1 } = await createTrip(page, {
    prefix: "E2E Picker A",
    navigate: false,
  });
  const { tripId: tripId2 } = await createTrip(page, {
    prefix: "E2E Picker B",
    navigate: false,
  });

  try {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await page.waitForURL("**/dashboard", { timeout: 20_000 });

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

    await expect(page.getByTestId("button-save-expense")).toBeHidden({ timeout: 20_000 });
  } finally {
    await apiFetch(page, "DELETE", `/trips/${tripId1}`);
    await apiFetch(page, "DELETE", `/trips/${tripId2}`);
  }
});

test("create a trip, add an expense, and see it on detail, summary, and dashboard", async ({
  page,
}) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  const { tripName, tripId } = await createTrip(page);

  try {
    const description = `Lunch ${Date.now()}`;
    await addExpenseViaFab(page, description, String(EXPENSE_AMOUNT));

    // 1) The expense appears on the trip detail timeline, and the spent total
    //    reflects the new amount.
    await expect(page.getByText(description)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/ມື້ທີ/).first()).toBeVisible();
    await expect(page.getByText(new RegExp(EXPENSE_AMOUNT_TEXT)).first()).toBeVisible();

    // 2) The trip summary reflects the spend.
    await page.goto(`/trips/${tripId}/summary`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "ສະຫຼຸບການເດີນທາງ" })).toBeVisible();
    await expect(page.getByText(new RegExp(EXPENSE_AMOUNT_TEXT)).first()).toBeVisible();

    // 3) The dashboard surfaces the new trip among the active trips.
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await page.waitForURL("**/dashboard", { timeout: 20_000 });
    await expect(page.getByText(tripName)).toBeVisible({ timeout: 20_000 });
  } finally {
    await apiFetch(page, "DELETE", `/trips/${tripId}`);
  }
});
