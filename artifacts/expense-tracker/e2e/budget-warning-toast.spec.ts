import { test, expect, type Page } from "@playwright/test";
import { signInAs } from "./session";
import { todayString } from "@workspace/dates";

/**
 * E2E coverage for the over-budget toast notification in the expense entry flow.
 *
 * When an expense pushes a category past its allocated budget, the API returns
 * a `budgetWarning` object in the 201 response. `ExpenseEntryModal` detects this
 * and fires a second "destructive" toast whose title is "⚠️ ເກີນງົບ: {categoryName}".
 *
 * Strategy
 * --------
 * 1. Sign in as a seeded employee.
 * 2. Create a trip via the API with a single category budgeted at 100,000 LAK.
 * 3. Open the global FAB → expense modal on the trip detail page.
 * 4. Submit a 200,000 LAK expense against that category (2× the budget).
 * 5. Assert:
 *    a) The modal closes (save succeeded).
 *    b) The budget warning toast title "⚠️ ເກີນງົບ: ການເດີນທາງ" is visible.
 *    c) The overage percentage (+100%) is shown in the toast description.
 *
 * Note: the toast title text is the specific selector used — the page also shows
 * a small "ເກີນງົບ" badge in the category budget bar, so we target the full
 * "⚠️ ເກີນງົບ: {name}" string which is unique to the toast component.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * needs_client_trust guard in headless automation.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const CATEGORY_NAME = "ການເດີນທາງ";
const CATEGORY_BUDGET = 100_000;
const OVER_BUDGET_AMOUNT = 200_000;

const TOAST_TITLE = `⚠️ ເກີນງົບ: ${CATEGORY_NAME}`;

function toUtcIso(daysFromToday: number): string {
  const [y, m, d] = todayString().split("-").map(Number);
  const dt = new Date(y, m - 1, d + daysFromToday);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}T00:00:00.000Z`;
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

async function createTripWithSmallBudget(
  page: Page,
): Promise<{ tripId: number; categoryId: number }> {
  const tripName = `Budget Warning Toast E2E ${Date.now()}`;
  const res = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Vientiane",
    startDate: toUtcIso(-5),
    endDate: toUtcIso(5),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [
      { categoryName: CATEGORY_NAME, allocatedAmount: CATEGORY_BUDGET },
    ],
  });
  expect(res.status).toBe(201);
  const tripId = res.json!.id;

  const detail = await apiFetch<{
    categories: Array<{ id: number; categoryName: string }>;
  }>(page, "GET", `/trips/${tripId}`);
  expect(detail.status).toBe(200);
  const cat = detail.json!.categories.find((c) => c.categoryName === CATEGORY_NAME);
  expect(cat).toBeDefined();

  return { tripId, categoryId: cat!.id };
}

async function openModalAndSelectCategory(page: Page): Promise<void> {
  await expect(page.getByTestId("fab-add-expense-global")).toBeVisible({
    timeout: 20_000,
  });
  await page.getByTestId("fab-add-expense-global").click();
  await expect(page.getByTestId("button-save-expense")).toBeVisible({
    timeout: 10_000,
  });

  await page.getByTestId("select-category").click();
  const categoryOption = page.getByRole("option", { name: CATEGORY_NAME });
  await expect(categoryOption).toBeVisible({ timeout: 5_000 });
  await categoryOption.click();
}

test(
  "submitting an over-budget expense shows the budget warning toast",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);

    const { tripId } = await createTripWithSmallBudget(page);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await openModalAndSelectCategory(page);

      await page.getByTestId("input-amount").fill(String(OVER_BUDGET_AMOUNT));
      await page.getByTestId("input-description").fill("Over-budget transport expense");
      await page.getByTestId("button-save-expense").click();

      await expect(page.getByTestId("button-save-expense")).toBeHidden({
        timeout: 20_000,
      });

      await expect(page.getByText(TOAST_TITLE, { exact: true }).first()).toBeVisible({
        timeout: 10_000,
      });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  },
);

test(
  "budget warning toast includes the overage percentage in the description",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);

    const { tripId } = await createTripWithSmallBudget(page);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await openModalAndSelectCategory(page);

      await page.getByTestId("input-amount").fill(String(OVER_BUDGET_AMOUNT));
      await page.getByTestId("input-description").fill("Over-budget transport expense 2");
      await page.getByTestId("button-save-expense").click();

      await expect(page.getByTestId("button-save-expense")).toBeHidden({
        timeout: 20_000,
      });

      await expect(page.getByText(TOAST_TITLE, { exact: true }).first()).toBeVisible({
        timeout: 10_000,
      });

      await expect(page.getByText(/\+100%/).first()).toBeVisible({ timeout: 5_000 });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  },
);

test(
  "no budget warning toast when expense is within the category budget",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);

    const { tripId } = await createTripWithSmallBudget(page);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await openModalAndSelectCategory(page);

      await page.getByTestId("input-amount").fill("50000");
      await page.getByTestId("input-description").fill("Under-budget transport expense");
      await page.getByTestId("button-save-expense").click();

      await expect(page.getByTestId("button-save-expense")).toBeHidden({
        timeout: 20_000,
      });

      await expect(page.getByText("ບັນທຶກສຳເລັດ").first()).toBeVisible({
        timeout: 10_000,
      });

      await expect(
        page.getByText(TOAST_TITLE, { exact: true }).first(),
      ).toBeHidden({ timeout: 5_000 });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  },
);
