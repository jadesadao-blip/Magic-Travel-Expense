import { test, expect, type Page } from "@playwright/test";
import { signInAs } from "./session";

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

async function createTrip(
  page: Page,
): Promise<{ name: string; url: string; tripId: number }> {
  const tripName = `Delete E2E Trip ${Date.now()}`;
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

async function addExpense(page: Page, description: string) {
  await page.getByTestId("fab-add-expense-global").click();

  const saveButton = page.getByTestId("button-save-expense");
  await expect(saveButton).toBeVisible({ timeout: 15_000 });

  await page.getByTestId("input-description").fill(description);
  await page.getByTestId("input-amount").fill(String(EXPENSE_AMOUNT));

  await page.getByTestId("select-category").click();
  await page.getByRole("option").first().click();

  await saveButton.click();

  // Modal closes once the create mutation succeeds.
  await expect(saveButton).toBeHidden({ timeout: 20_000 });
}

test("delete an expense removes it from the timeline and resets the budget total", async ({
  page,
}) => {
  test.setTimeout(120_000);

  await signInAs(page, EMPLOYEE_EMAIL);

  const { tripId } = await createTrip(page);

  try {
    const description = `Delete Me ${Date.now()}`;
    await addExpense(page, description);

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
