import { test, expect, type Page } from "@playwright/test";
import { signInAs } from "./session";
import { apiFetch, toIso } from "./helpers";
import { todayString } from "@workspace/dates";

/**
 * E2E coverage: the daily spending breakdown rendered by BalanceSummaryCard
 * (inside ExchangeLogCard) on the web trip detail page (/trips/:id).
 *
 * Seeding:
 *   - 2-day trip (today → tomorrow), total LAK budget 200,000
 *   - dailyBudget = 200,000 / 2 = 100,000 LAK
 *   - Day 1 expense: 150,000 LAK  → over budget  → shows "ເກີນ" badge
 *   - Day 2 has no expense, so only one daily-row row appears
 *
 * The component only renders `daily-breakdown` when the summary API returns
 * at least one day with expenses, so a valid over-budget expense is the
 * minimal seed that satisfies all three assertions:
 *   1. daily-breakdown is visible
 *   2. at least one daily-row-* child is present
 *   3. the over-budget badge text "ເກີນ" is visible
 *
 * Auth: magic.employee@example.com — regular employees can create trips
 * and add expenses via the API.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation. Sign-in is performed
 * inside the test body to avoid requiring a pre-existing storageState file
 * on first run.
 *
 * The seeded trip is deleted in a finally block to keep the database clean.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

async function seedTripWithOverBudgetDay(
  page: Page,
): Promise<{ tripId: number }> {
  const createRes = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName: `Daily Breakdown Web E2E ${Date.now()}`,
    destination: "Vientiane",
    startDate: toIso(0),
    endDate: toIso(1),
    baseCurrency: "LAK",
    exchangeRates: [],
    // "ເງິນແຮ" is the advance-cash category name that causes ExchangeLogCard
    // (which hosts BalanceSummaryCard / daily-breakdown) to render on the
    // trip detail page.  A regular-only category leaves ExchangeLogCard
    // hidden and the daily-breakdown would never appear.
    categories: [
      { categoryName: "ເງິນແຮ", allocatedAmount: 0, currency: "LAK" },
      { categoryName: "ອາຫານ", allocatedAmount: 200_000 },
    ],
  });
  expect(createRes.status, "Create trip should return 201").toBe(201);
  const tripId = createRes.json!.id;
  expect(tripId, "Created trip should have a numeric id").toBeTruthy();

  // Expense on day 1: 150,000 LAK — exceeds the 100,000 daily budget.
  const expRes = await apiFetch(page, "POST", `/trips/${tripId}/expenses`, {
    expenseDate: todayString(),
    description: "Daily breakdown web e2e over-budget expense",
    amountPaid: 150_000,
    currency: "LAK",
    exchangeRate: 1,
    categoryId: null,
  });
  expect(expRes.status, "Expense should be created").toBe(201);

  return { tripId };
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

test.describe("Daily breakdown — web", () => {
  test(
    "daily-breakdown section is visible and over-budget day shows the ເກີນ badge",
    async ({ browser }) => {
      const context = await browser.newContext();
      const page = await context.newPage();

      try {
        await signInAs(page, EMPLOYEE_EMAIL);
        const { tripId } = await seedTripWithOverBudgetDay(page);

        try {
          await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

          // ------------------------------------------------------------------
          // 1. The daily-breakdown container must be visible.
          // ------------------------------------------------------------------
          const breakdown = page.getByTestId("daily-breakdown");
          await expect(
            breakdown,
            "daily-breakdown should be visible",
          ).toBeVisible({ timeout: 25_000 });

          // ------------------------------------------------------------------
          // 2. At least one daily-row-* child must be present.
          // ------------------------------------------------------------------
          const firstRow = breakdown.locator('[data-testid^="daily-row-"]').first();
          await expect(
            firstRow,
            "at least one daily-row-* row should be visible",
          ).toBeVisible({ timeout: 10_000 });

          // ------------------------------------------------------------------
          // 3. The over-budget badge "ເກີນ" must be visible.
          // ------------------------------------------------------------------
          await expect(
            breakdown.getByText("ເກີນ"),
            'over-budget badge "ເກີນ" should be visible for the over-budget day',
          ).toBeVisible({ timeout: 10_000 });
        } finally {
          await apiFetch(page, "DELETE", `/trips/${tripId}`);
        }
      } finally {
        await context.close();
      }
    },
  );
});
