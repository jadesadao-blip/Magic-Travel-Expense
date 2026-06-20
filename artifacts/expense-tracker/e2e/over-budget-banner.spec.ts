import { test, expect, type Page } from "@playwright/test";
import { signInAs } from "./session";
import { apiFetch, toIso } from "./helpers";
import { todayString } from "@workspace/dates";

/**
 * E2E coverage for the over-budget warning banner on the trip detail page.
 *
 * The banner is rendered at:
 *   data-testid="over-budget-banner"
 *
 * It appears only when at least one category has spentAmount > allocatedAmountLak.
 * It lists the names of every over-budget category.
 *
 * Strategy
 * --------
 * A trip is created with two categories:
 *
 *   Cat SAFE (ໝວດ SAFE) — budget 1,000,000 LAK, seeded with  400,000 LAK →  40 % → NOT listed
 *   Cat OVER (ໝວດ OVER) — budget 1,000,000 LAK, seeded with 1,300,000 LAK → 130 % → listed in banner
 *
 * Two tests run against this trip:
 *   1. Banner is visible and contains the over-budget category name.
 *   2. Banner is absent on a trip where no category exceeds its budget.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const CAT_BUDGET = 1_000_000;
const SAFE_AMOUNT = 400_000;
const OVER_AMOUNT = 1_300_000;

const SAFE_CAT_NAME = "ໝວດ SAFE";
const OVER_CAT_NAME = "ໝວດ OVER";

function toDateOnly(daysFromToday: number): string {
  const [y, m, d] = todayString().split("-").map(Number);
  const dt = new Date(y, m - 1, d + daysFromToday);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

interface TripCategoryResponse {
  categories: Array<{ id: number }>;
}

async function setupOverBudgetTrip(
  page: Page,
): Promise<{ tripId: number }> {
  const tripName = `Over-Budget Banner E2E ${Date.now()}`;
  const tripRes = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Vientiane",
    startDate: toIso(0),
    endDate: toIso(2),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [
      { categoryName: SAFE_CAT_NAME, allocatedAmount: CAT_BUDGET },
      { categoryName: OVER_CAT_NAME, allocatedAmount: CAT_BUDGET },
    ],
  });
  expect(tripRes.status).toBe(201);
  const tripId = tripRes.json!.id;

  const detailRes = await apiFetch<TripCategoryResponse>(
    page,
    "GET",
    `/trips/${tripId}`,
  );
  expect(detailRes.status).toBe(200);
  const [safeCatId, overCatId] = detailRes.json!.categories.map((c) => c.id);

  const safeRes = await apiFetch(page, "POST", `/trips/${tripId}/expenses`, {
    expenseDate: toDateOnly(0),
    description: "Safe expense",
    amountPaid: SAFE_AMOUNT,
    currency: "LAK",
    exchangeRate: 1,
    categoryId: safeCatId,
  });
  expect(safeRes.status).toBe(201);

  const overRes = await apiFetch(page, "POST", `/trips/${tripId}/expenses`, {
    expenseDate: toDateOnly(1),
    description: "Over-budget expense",
    amountPaid: OVER_AMOUNT,
    currency: "LAK",
    exchangeRate: 1,
    categoryId: overCatId,
  });
  expect(overRes.status).toBe(201);

  return { tripId };
}

async function setupWithinBudgetTrip(
  page: Page,
): Promise<{ tripId: number; tripName: string }> {
  const tripName = `Within-Budget Banner E2E ${Date.now()}`;
  const tripRes = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Luang Prabang",
    startDate: toIso(0),
    endDate: toIso(2),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [
      { categoryName: SAFE_CAT_NAME, allocatedAmount: CAT_BUDGET },
    ],
  });
  expect(tripRes.status).toBe(201);
  const tripId = tripRes.json!.id;

  const detailRes = await apiFetch<TripCategoryResponse>(
    page,
    "GET",
    `/trips/${tripId}`,
  );
  expect(detailRes.status).toBe(200);
  const [safeCatId] = detailRes.json!.categories.map((c) => c.id);

  const expRes = await apiFetch(page, "POST", `/trips/${tripId}/expenses`, {
    expenseDate: toDateOnly(0),
    description: "Well within budget",
    amountPaid: SAFE_AMOUNT,
    currency: "LAK",
    exchangeRate: 1,
    categoryId: safeCatId,
  });
  expect(expRes.status).toBe(201);

  return { tripId, tripName };
}

test(
  "over-budget banner is visible and names the over-budget category",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);

    const { tripId } = await setupOverBudgetTrip(page);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      const banner = page.getByTestId("over-budget-banner");

      await expect(banner).toBeVisible({ timeout: 20_000 });
      await expect(banner).toContainText(OVER_CAT_NAME);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  },
);

test(
  "over-budget banner does not include the within-budget category name",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);

    const { tripId } = await setupOverBudgetTrip(page);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      const banner = page.getByTestId("over-budget-banner");

      await expect(banner).toBeVisible({ timeout: 20_000 });
      await expect(banner).not.toContainText(SAFE_CAT_NAME);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  },
);

test(
  "over-budget banner is absent when all categories are within budget",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);

    const { tripId, tripName } = await setupWithinBudgetTrip(page);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await expect(page.getByRole("heading", { name: tripName })).toBeVisible({
        timeout: 20_000,
      });

      await expect(page.getByTestId("over-budget-banner")).not.toBeVisible();
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  },
);

test(
  "over-budget banner names every over-budget category when multiple categories exceed budget",
  async ({ page }) => {
    test.setTimeout(120_000);

    await signInAs(page, EMPLOYEE_EMAIL);

    const SECOND_OVER_CAT = "ໝວດ OVER2";

    const tripName = `Multi-Over Banner E2E ${Date.now()}`;
    const tripRes = await apiFetch<{ id: number }>(page, "POST", "/trips", {
      tripName,
      destination: "Vientiane",
      startDate: toIso(0),
      endDate: toIso(3),
      baseCurrency: "LAK",
      exchangeRates: [],
      categories: [
        { categoryName: SAFE_CAT_NAME, allocatedAmount: CAT_BUDGET },
        { categoryName: OVER_CAT_NAME, allocatedAmount: CAT_BUDGET },
        { categoryName: SECOND_OVER_CAT, allocatedAmount: CAT_BUDGET },
      ],
    });
    expect(tripRes.status).toBe(201);
    const tripId = tripRes.json!.id;

    try {
      const detailRes = await apiFetch<TripCategoryResponse>(
        page,
        "GET",
        `/trips/${tripId}`,
      );
      expect(detailRes.status).toBe(200);
      const [safeCatId, overCatId, secondOverCatId] =
        detailRes.json!.categories.map((c) => c.id);

      for (const [catId, amount, day] of [
        [safeCatId, SAFE_AMOUNT, 0],
        [overCatId, OVER_AMOUNT, 1],
        [secondOverCatId, OVER_AMOUNT, 2],
      ] as const) {
        const r = await apiFetch(page, "POST", `/trips/${tripId}/expenses`, {
          expenseDate: toDateOnly(day),
          description: `Expense for cat ${catId}`,
          amountPaid: amount,
          currency: "LAK",
          exchangeRate: 1,
          categoryId: catId,
        });
        expect(r.status).toBe(201);
      }

      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      const banner = page.getByTestId("over-budget-banner");

      await expect(banner).toBeVisible({ timeout: 20_000 });
      await expect(banner).toContainText(OVER_CAT_NAME);
      await expect(banner).toContainText(SECOND_OVER_CAT);
      await expect(banner).not.toContainText(SAFE_CAT_NAME);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  },
);
