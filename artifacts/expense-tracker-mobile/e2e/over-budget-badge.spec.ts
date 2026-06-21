import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { toIso } from "./helpers";
import { signInAs, getClerkToken } from "./session";

/**
 * E2E coverage for the per-expense "ເກີນງົບ" over-budget badge in the web
 * trip-detail screen (artifacts/expense-tracker/src/pages/trips/detail.tsx).
 *
 * These tests target /trips/:id (Vite web app route). In Replit,
 * REPLIT_DEV_DOMAIN resolves to the Vite web app, so no E2E_BASE_URL
 * override or Expo Metro server is needed.
 *
 * The badge is rendered when:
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
 * testIDs (data-testid in detail.tsx):
 *   expense-row-${id}               — the clickable row
 *   expense-over-budget-badge-${id} — the badge (only rendered when over-budget)
 *
 * Auth: Uses backend-ticket Clerk sign-in (no Metro required).
 * Seeding: Node.js fetch (no CORS constraints, no Metro required).
 */

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:8080");

async function apiPost<T>(token: string, urlPath: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_ORIGIN}${urlPath}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`POST ${urlPath} failed: ${res.status} ${text}`);
  }
  return res.json() as Promise<T>;
}

async function apiDelete(token: string, urlPath: string): Promise<void> {
  await fetch(`${API_ORIGIN}${urlPath}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

interface SeededTrip {
  tripId: number;
  categoryId: number;
}

async function seedTripWithCategory(
  token: string,
  allocatedAmount: number,
): Promise<SeededTrip> {
  const tripName = `Over-Budget Badge E2E ${Date.now()}`;
  const today = toIso(0);

  const json = await apiPost<{ id: number; categories: Array<{ id: number }> }>(
    token,
    "/api/trips",
    {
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
    },
  );
  return { tripId: json.id, categoryId: json.categories[0].id };
}

async function seedTripWithoutCategory(token: string): Promise<number> {
  const tripName = `No-Category Badge E2E ${Date.now()}`;
  const today = toIso(0);

  const json = await apiPost<{ id: number }>(token, "/api/trips", {
    tripName,
    destination: "Vientiane",
    startDate: today,
    endDate: today,
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [],
  });
  return json.id;
}

async function seedExpense(
  token: string,
  tripId: number,
  amountPaid: number,
  categoryId: number | null,
): Promise<number> {
  const json = await apiPost<{ id: number }>(
    token,
    `/api/trips/${tripId}/expenses`,
    {
      description: "Badge test expense",
      expenseDate: toIso(0),
      amountPaid,
      currency: "LAK",
      exchangeRate: 1,
      isNoBill: false,
      categoryId,
    },
  );
  return json.id;
}

async function deleteTrip(token: string, tripId: number): Promise<void> {
  await apiDelete(token, `/api/trips/${tripId}`);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

const storageStatePath = path.join(
  os.tmpdir(),
  "over-budget-badge-storageState.json",
);

test.describe("Over-Budget Badge", () => {
  const ctx = { token: "" };

  test.use({ storageState: storageStatePath });

  test.beforeAll(async ({ browser }) => {
    const bCtx = await browser.newContext({ storageState: undefined });
    const p = await bCtx.newPage();
    await signInAs(p, "magic.employee@example.com");
    ctx.token = await getClerkToken(p);
    await bCtx.storageState({ path: storageStatePath });
    await bCtx.close();
  });

  // ---------------------------------------------------------------------------
  // Scenario 1 — Over budget: badge visible
  // ---------------------------------------------------------------------------

  test(
    "shows the over-budget badge on an expense row when its category exceeds the allocated budget",
    async ({ page }) => {
      const { tripId, categoryId } = await seedTripWithCategory(ctx.token, 100_000);

      try {
        // 120 000 LAK exceeds the 100 000 LAK budget → category is over-budget.
        const expenseId = await seedExpense(ctx.token, tripId, 120_000, categoryId);

        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        const row = page.getByTestId(`expense-row-${expenseId}`);
        await expect(row).toBeVisible({ timeout: 20_000 });

        const badge = page.getByTestId(`expense-over-budget-badge-${expenseId}`);
        await expect(badge).toBeVisible({ timeout: 5_000 });
      } finally {
        await deleteTrip(ctx.token, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Scenario 2 — Under budget: badge absent
  // ---------------------------------------------------------------------------

  test(
    "does not show the over-budget badge when the category is within its allocated budget",
    async ({ page }) => {
      const { tripId, categoryId } = await seedTripWithCategory(ctx.token, 100_000);

      try {
        // 50 000 LAK is 50 % of the 100 000 LAK budget — well within limit.
        const expenseId = await seedExpense(ctx.token, tripId, 50_000, categoryId);

        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        const row = page.getByTestId(`expense-row-${expenseId}`);
        await expect(row).toBeVisible({ timeout: 20_000 });

        const badge = page.getByTestId(`expense-over-budget-badge-${expenseId}`);
        await expect(badge).toBeHidden({ timeout: 5_000 });
      } finally {
        await deleteTrip(ctx.token, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Scenario 3 — No category: badge absent even with high spend
  // ---------------------------------------------------------------------------

  test(
    "does not show the over-budget badge when the expense has no category assigned",
    async ({ page }) => {
      const tripId = await seedTripWithoutCategory(ctx.token);

      try {
        // Large amount but no category to compare against.
        const expenseId = await seedExpense(ctx.token, tripId, 500_000, null);

        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        const row = page.getByTestId(`expense-row-${expenseId}`);
        await expect(row).toBeVisible({ timeout: 20_000 });

        const badge = page.getByTestId(`expense-over-budget-badge-${expenseId}`);
        await expect(badge).toBeHidden({ timeout: 5_000 });
      } finally {
        await deleteTrip(ctx.token, tripId);
      }
    },
  );
});
