import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { toIso, checkMetroAvailable } from "./helpers";

/**
 * E2E coverage for the per-expense "ເກີນງົບ" over-budget badge in the mobile
 * trip-detail screen (artifacts/expense-tracker-mobile/app/(home)/trip/[id].tsx).
 *
 * The badge is rendered by ExpenseRow when:
 *   exp.categoryId != null && overBudgetCategoryIds.has(exp.categoryId)
 *
 * overBudgetCategoryIds is derived from trip.categories where:
 *   cat.spentAmount > cat.allocatedAmountLak
 *
 * Test cases:
 *   1. Badge appears when the category is over budget.
 *   2. Badge does not appear when the category is under budget.
 *   3. Badge does not appear when the expense has no category assigned.
 *
 * testIDs:
 *   expense-row-${id}              — the Pressable row itself
 *   expense-over-budget-badge-${id} — the badge View (only rendered when over-budget)
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const STORAGE_STATE_PATH = "/tmp/mobile-over-budget-badge-storageState.json";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

interface SeededTrip {
  tripId: number;
  categoryId: number;
}

async function seedTripWithCategory(
  page: Page,
  token: string,
  allocatedAmount: number,
): Promise<SeededTrip> {
  const tripName = `Over-Budget Badge E2E ${Date.now()}`;
  const today = toIso(0);

  return page.evaluate(
    async ({ token, apiOrigin, tripName, today, allocatedAmount }) => {
      const res = await fetch(`${apiOrigin}/api/trips`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tripName,
          destination: "Vientiane",
          startDate: today,
          endDate: today,
          baseCurrency: "LAK",
          exchangeRates: [],
          categories: [
            {
              categoryName: "ອາຫານ",
              allocatedAmount,
              currency: "LAK",
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`POST /api/trips failed: ${res.status}`);
      const json = (await res.json()) as {
        id: number;
        categories: Array<{ id: number }>;
      };
      return { tripId: json.id, categoryId: json.categories[0].id };
    },
    { token, apiOrigin: API_ORIGIN, tripName, today, allocatedAmount },
  );
}

async function seedTripWithoutCategory(
  page: Page,
  token: string,
): Promise<number> {
  const tripName = `No-Category Badge E2E ${Date.now()}`;
  const today = toIso(0);

  const tripId = await page.evaluate(
    async ({ token, apiOrigin, tripName, today }) => {
      const res = await fetch(`${apiOrigin}/api/trips`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tripName,
          destination: "Vientiane",
          startDate: today,
          endDate: today,
          baseCurrency: "LAK",
          exchangeRates: [],
          categories: [],
        }),
      });
      if (!res.ok) throw new Error(`POST /api/trips failed: ${res.status}`);
      const json = (await res.json()) as { id: number };
      return json.id;
    },
    { token, apiOrigin: API_ORIGIN, tripName, today },
  );

  return tripId;
}

async function seedExpense(
  page: Page,
  token: string,
  tripId: number,
  amountPaid: number,
  categoryId: number | null,
): Promise<number> {
  return page.evaluate(
    async ({ token, apiOrigin, tripId, amountPaid, categoryId, expenseDate }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/expenses`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description: "Badge test expense",
          expenseDate,
          amountPaid,
          currency: "LAK",
          exchangeRate: 1,
          isNoBill: false,
          categoryId,
        }),
      });
      if (!res.ok)
        throw new Error(
          `POST /api/trips/${tripId}/expenses failed: ${res.status}`,
        );
      const json = (await res.json()) as { id: number };
      return json.id;
    },
    {
      token,
      apiOrigin: API_ORIGIN,
      tripId,
      amountPaid,
      categoryId,
      expenseDate: toIso(0),
    },
  );
}

async function deleteTrip(
  page: Page,
  token: string,
  tripId: number,
): Promise<void> {
  await page.evaluate(
    async ({ token, apiOrigin, tripId }) => {
      await fetch(`${apiOrigin}/api/trips/${tripId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
    },
    { token, apiOrigin: API_ORIGIN, tripId },
  );
}

// ---------------------------------------------------------------------------
// Shared session
// ---------------------------------------------------------------------------

let sharedToken = "";
let metroAvailable = false;

test.describe("Over-Budget Badge", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async () => {
    metroAvailable = await checkMetroAvailable();
  });

  test.beforeEach(async ({}, testInfo) => {
    testInfo.skip(
      !metroAvailable,
      "Expo Metro dev server not running — start Metro or set E2E_BASE_URL=http://localhost:8082",
    );
  });

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: undefined });
    const p = await ctx.newPage();
    await signInAs(p, EMPLOYEE_EMAIL);
    sharedToken = await getClerkToken(p);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  // ---------------------------------------------------------------------------
  // Scenario 1 — Over budget: badge visible
  // ---------------------------------------------------------------------------

  test(
    "shows the over-budget badge on an expense row when its category exceeds the allocated budget",
    async ({ page }) => {
      const { tripId, categoryId } = await seedTripWithCategory(
        page,
        sharedToken,
        100_000,
      );

      try {
        // 120 000 LAK exceeds the 100 000 LAK budget → category is over-budget.
        const expenseId = await seedExpense(
          page,
          sharedToken,
          tripId,
          120_000,
          categoryId,
        );

        await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

        const row = page.getByTestId(`expense-row-${expenseId}`);
        await expect(row).toBeVisible({ timeout: 20_000 });

        const badge = page.getByTestId(`expense-over-budget-badge-${expenseId}`);
        await expect(badge).toBeVisible({ timeout: 5_000 });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Scenario 2 — Under budget: badge absent
  // ---------------------------------------------------------------------------

  test(
    "does not show the over-budget badge when the category is within its allocated budget",
    async ({ page }) => {
      const { tripId, categoryId } = await seedTripWithCategory(
        page,
        sharedToken,
        100_000,
      );

      try {
        // 50 000 LAK is 50 % of the 100 000 LAK budget — well within limit.
        const expenseId = await seedExpense(
          page,
          sharedToken,
          tripId,
          50_000,
          categoryId,
        );

        await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

        const row = page.getByTestId(`expense-row-${expenseId}`);
        await expect(row).toBeVisible({ timeout: 20_000 });

        const badge = page.getByTestId(`expense-over-budget-badge-${expenseId}`);
        await expect(badge).toBeHidden({ timeout: 5_000 });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Scenario 3 — No category: badge absent even with high spend
  // ---------------------------------------------------------------------------

  test(
    "does not show the over-budget badge when the expense has no category assigned",
    async ({ page }) => {
      const tripId = await seedTripWithoutCategory(page, sharedToken);

      try {
        // Large amount but no category to compare against.
        const expenseId = await seedExpense(
          page,
          sharedToken,
          tripId,
          500_000,
          null,
        );

        await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

        const row = page.getByTestId(`expense-row-${expenseId}`);
        await expect(row).toBeVisible({ timeout: 20_000 });

        const badge = page.getByTestId(`expense-over-budget-badge-${expenseId}`);
        await expect(badge).toBeHidden({ timeout: 5_000 });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );
});
