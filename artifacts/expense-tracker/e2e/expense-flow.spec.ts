import { test, expect, type Page } from "@playwright/test";
import { signInAs } from "./session";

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
 * Each run creates a fresh, uniquely-named trip so the assertions don't collide
 * with data left behind by previous runs against the same seeded account.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

// A LAK amount with thousands separators we can match exactly in the rendered
// money formatting, chosen so it is not a substring of the budget figures.
const EXPENSE_AMOUNT = 250000;
const EXPENSE_AMOUNT_TEXT = "250,000";
const CATEGORY_BUDGET = "5000000";

/** Create a trip via the manual form and return its name and detail URL. */
async function createTrip(page: Page): Promise<{ name: string; url: string }> {
  const tripName = `E2E Trip ${Date.now()}`;

  await page.goto("/trips/new", { waitUntil: "domcontentloaded" });
  await page.waitForURL("**/trips/new", { timeout: 20_000 });

  await page.getByPlaceholder("ເຊັ່ນ: ໄປວຽກຫຼວງພະບາງ").fill(tripName);

  // Give the first default budget category a non-zero allocation so the trip has
  // a meaningful budget to spend against.
  await page.getByPlaceholder("ງົບປະມານ").first().fill(CATEGORY_BUDGET);

  await page.getByRole("button", { name: "ບັນທຶກການເດີນທາງ" }).click();

  // On success the app redirects to the new trip's detail page (/trips/:id).
  await page.waitForURL(/\/trips\/\d+$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: tripName })).toBeVisible();

  return { name: tripName, url: page.url() };
}

/** Add a manual (no-receipt) expense to the currently-open trip detail page. */
async function addExpense(page: Page, description: string) {
  await page.getByTestId("fab-add-expense-global").click();

  // The entry modal opens for the active trip; scan tab is the default and an
  // attachment is optional, so this is a pure manual entry.
  const saveButton = page.getByTestId("button-save-expense");
  await expect(saveButton).toBeVisible();

  await page.getByTestId("input-description").fill(description);
  await page.getByTestId("input-amount").fill(String(EXPENSE_AMOUNT));

  // Assign the expense to the trip's first budget category.
  await page.getByTestId("select-category").click();
  await page.getByRole("option").first().click();

  await saveButton.click();

  // The modal closes once the create mutation succeeds.
  await expect(saveButton).toBeHidden({ timeout: 20_000 });
}

test("create a trip, add an expense, and see it on detail, summary, and dashboard", async ({
  page,
}) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  const { name: tripName, url: tripUrl } = await createTrip(page);
  const tripId = tripUrl.match(/\/trips\/(\d+)$/)?.[1];
  expect(tripId).toBeTruthy();

  const description = `Lunch ${Date.now()}`;
  await addExpense(page, description);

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
});
