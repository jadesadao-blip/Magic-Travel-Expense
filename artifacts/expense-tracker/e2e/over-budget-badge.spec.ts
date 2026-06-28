import { test, expect, type Page } from "@playwright/test";
import { signInAs } from "./session";
import { apiFetch, toIso } from "./helpers";
import { todayString } from "@workspace/dates";
import { t } from "./i18n";

/**
 * E2E coverage for the "ເກີນງົບ" (over-budget) badge on expense rows.
 *
 * The badge is rendered at:
 *   data-testid="expense-over-budget-badge-{expenseId}"
 *
 * It appears only when the expense belongs to a category whose total
 * spentAmount exceeds its allocatedAmountLak.
 *
 * Strategy
 * --------
 * A trip is created with two categories:
 *
 *   Cat A (SAFE)  — budget 1,000,000 LAK, seeded with  400,000 LAK →  40 %  → badge absent
 *   Cat B (OVER)  — budget 1,000,000 LAK, seeded with 1,300,000 LAK → 130 % → badge present
 *
 * After seeding we navigate to the trip detail page and assert:
 *   - The expense in Cat B carries the "ເກີນງົບ" badge.
 *   - The expense in Cat A does NOT carry the badge.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const CAT_BUDGET = 1_000_000;
const SAFE_AMOUNT = 400_000;
const OVER_AMOUNT = 1_300_000;

function toDateOnly(daysFromToday: number): string {
  const [y, m, d] = todayString().split("-").map(Number);
  const dt = new Date(y, m - 1, d + daysFromToday);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

interface TripResponse {
  categories: Array<{ id: number }>;
}

interface ExpenseResponse {
  id: number;
}

async function setupTrip(page: Page): Promise<{
  tripId: number;
  safeExpenseId: number;
  overExpenseId: number;
}> {
  const tripName = `Over-Budget Badge E2E ${Date.now()}`;
  const tripRes = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Vientiane",
    startDate: toIso(0),
    endDate: toIso(2),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [
      { categoryName: "ໝວດ SAFE", allocatedAmount: CAT_BUDGET },
      { categoryName: "ໝວດ OVER", allocatedAmount: CAT_BUDGET },
    ],
  });
  expect(tripRes.status).toBe(201);
  const tripId = tripRes.json!.id;

  const detailRes = await apiFetch<TripResponse>(page, "GET", `/trips/${tripId}`);
  expect(detailRes.status).toBe(200);
  const [safeCatId, overCatId] = detailRes.json!.categories.map((c) => c.id);

  const safeExpRes = await apiFetch<ExpenseResponse>(
    page,
    "POST",
    `/trips/${tripId}/expenses`,
    {
      expenseDate: toDateOnly(0),
      description: "Safe expense",
      amountPaid: SAFE_AMOUNT,
      currency: "LAK",
      exchangeRate: 1,
      categoryId: safeCatId,
    },
  );
  expect(safeExpRes.status).toBe(201);
  const safeExpenseId = safeExpRes.json!.id;

  const overExpRes = await apiFetch<ExpenseResponse>(
    page,
    "POST",
    `/trips/${tripId}/expenses`,
    {
      expenseDate: toDateOnly(1),
      description: "Over-budget expense",
      amountPaid: OVER_AMOUNT,
      currency: "LAK",
      exchangeRate: 1,
      categoryId: overCatId,
    },
  );
  expect(overExpRes.status).toBe(201);
  const overExpenseId = overExpRes.json!.id;

  return { tripId, safeExpenseId, overExpenseId };
}

test(
  "over-budget badge appears on an expense row whose category exceeds its budget",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);

    const { tripId, overExpenseId } = await setupTrip(page);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await expect(
        page.getByTestId(`expense-over-budget-badge-${overExpenseId}`),
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        page.getByTestId(`expense-over-budget-badge-${overExpenseId}`),
      ).toContainText(t.tripDetail.overBudgetBadge);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  },
);

test(
  "over-budget badge is absent on an expense row whose category is within budget",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);

    const { tripId, safeExpenseId, overExpenseId } = await setupTrip(page);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await expect(
        page.getByTestId(`expense-over-budget-badge-${overExpenseId}`),
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        page.getByTestId(`expense-over-budget-badge-${safeExpenseId}`),
      ).not.toBeVisible();
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  },
);

test(
  "over-budget badge present on over-budget row and absent on safe row in the same trip",
  async ({ page }) => {
    test.setTimeout(120_000);

    await signInAs(page, EMPLOYEE_EMAIL);

    const { tripId, safeExpenseId, overExpenseId } = await setupTrip(page);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await expect(
        page.getByTestId(`expense-over-budget-badge-${overExpenseId}`),
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        page.getByTestId(`expense-over-budget-badge-${overExpenseId}`),
      ).toContainText(t.tripDetail.overBudgetBadge);

      await expect(
        page.getByTestId(`expense-over-budget-badge-${safeExpenseId}`),
      ).not.toBeVisible();
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  },
);
