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
 * Trips are created via the API (not the /trips/new UI form) to avoid the
 * flaky budget-input placeholder wait. Each run creates a fresh, uniquely-named
 * trip so assertions don't collide with data left behind by previous runs.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const EXPENSE_AMOUNT = 250000;
const EXPENSE_AMOUNT_TEXT = "250,000";

function toIso(daysFromToday: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

async function apiFetch<T>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: T | null }> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const res = await fetch(`/api${path}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      let json: unknown = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }
      return { status: res.status, json } as { status: number; json: T | null };
    },
    { method, path, body },
  );
}

/** Create a trip via the API and return its id and name. */
async function createTrip(
  page: Page,
): Promise<{ name: string; url: string; tripId: number }> {
  const tripName = `E2E Trip ${Date.now()}`;
  const res = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Vientiane",
    startDate: toIso(-10),
    endDate: toIso(10),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [{ categoryName: "ອາຫານ", allocatedAmount: 5_000_000 }],
  });
  expect(res.status).toBe(201);
  const tripId = res.json!.id;

  await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: tripName })).toBeVisible();

  return { name: tripName, url: page.url(), tripId };
}

/** Add a manual (no-receipt) expense to the currently-open trip detail page. */
async function addExpense(page: Page, description: string) {
  await page.getByTestId("fab-add-expense-global").click();

  const saveButton = page.getByTestId("button-save-expense");
  await expect(saveButton).toBeVisible();

  await page.getByTestId("input-description").fill(description);
  await page.getByTestId("input-amount").fill(String(EXPENSE_AMOUNT));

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

  const { name: tripName, tripId } = await createTrip(page);

  try {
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
  } finally {
    await apiFetch(page, "DELETE", `/trips/${tripId}`);
  }
});
