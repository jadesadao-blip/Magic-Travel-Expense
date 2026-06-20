import { test, expect, type Page } from "@playwright/test";
import { signInAs } from "./session";
import { apiFetch, toIso } from "./helpers";
import { todayString } from "@workspace/dates";

/**
 * E2E parity test: the LAK amounts rendered in each daily-row-{N} element on
 * the web trip detail page must equal the `totalLak` the summary API reports
 * for that same day.
 *
 * This test catches rounding bugs and LAK conversion errors by comparing the
 * UI's displayed number against the API's authoritative value — rather than
 * just checking that the section renders.
 *
 * Seeding (2-day trip, total budget 200,000 LAK → daily budget 100,000 LAK):
 *   - Day 1 (today):    expense  80,000 LAK  → UNDER budget  (no ເກີນ badge)
 *   - Day 2 (tomorrow): expense 150,000 LAK  → OVER  budget  (shows ເກີນ badge)
 *
 * Assertions (for each day with expenses):
 *   1. The `daily-row-{dayNumber}` element is visible.
 *   2. The ₭ amount extracted from the row's text is within ±1 of the API's
 *      `totalLak` (±1 covers integer-rounding at the LAK scale).
 *   3. The ເກີນ badge is visible iff `totalLak > dailyBudget`.
 *
 * Auth: magic.employee@example.com (regular employee can create trips and
 * expenses via the API).
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.
 *
 * The seeded trip is deleted in a finally block to keep the database clean.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

// ---------------------------------------------------------------------------
// Local types (subset of the summary API response)
// ---------------------------------------------------------------------------

interface SummaryDay {
  dayNumber: number;
  date: string;
  totalLak: number;
  dailyBudget: number;
}

interface TripSummaryPartial {
  days: SummaryDay[];
}

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

/**
 * Creates a 2-day trip (today → tomorrow) with:
 *   - ເງິນແຮ category (advance-cash marker, 0 LAK) so that ExchangeLogCard
 *     renders the daily-breakdown section.
 *   - ອາຫານ category with 200,000 LAK total budget → 100,000 LAK daily budget.
 *
 * Adds one expense per day:
 *   - Day 1 (today)    :  80,000 LAK  — intentionally under the daily budget.
 *   - Day 2 (tomorrow) : 150,000 LAK  — intentionally over the daily budget.
 *
 * Returns the tripId.
 */
async function seedTripWithTwoDays(page: Page): Promise<{ tripId: number }> {
  const tripName = `Daily Totals Parity Web E2E ${Date.now()}`;
  const todayStr = todayString();
  const tomorrowStr = toIso(1).split("T")[0];

  const createRes = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Vientiane",
    startDate: toIso(0),
    endDate: toIso(1),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [
      // ເງິນແຮ triggers ExchangeLogCard (and therefore the daily-breakdown).
      { categoryName: "ເງິນແຮ", allocatedAmount: 0, currency: "LAK" },
      // 200,000 LAK over 2 days → daily budget = 100,000 LAK.
      { categoryName: "ອາຫານ", allocatedAmount: 200_000 },
    ],
  });
  expect(createRes.status, "Create trip should return 201").toBe(201);
  const tripId = createRes.json!.id;
  expect(tripId, "Created trip should have a numeric id").toBeTruthy();

  // Day 1: 80,000 LAK — under budget.
  const exp1Res = await apiFetch(page, "POST", `/trips/${tripId}/expenses`, {
    expenseDate: todayStr,
    description: "Parity test day-1 expense (under budget)",
    amountPaid: 80_000,
    currency: "LAK",
    exchangeRate: 1,
    categoryId: null,
  });
  expect(exp1Res.status, "Day-1 expense should be created").toBe(201);

  // Day 2: 150,000 LAK — over budget.
  const exp2Res = await apiFetch(page, "POST", `/trips/${tripId}/expenses`, {
    expenseDate: tomorrowStr,
    description: "Parity test day-2 expense (over budget)",
    amountPaid: 150_000,
    currency: "LAK",
    exchangeRate: 1,
    categoryId: null,
  });
  expect(exp2Res.status, "Day-2 expense should be created").toBe(201);

  return { tripId };
}

/**
 * Parse the rendered LAK amount from a daily-row's text content.
 *
 * The component renders: ₭{formatAmount(totalLak, "LAK")}
 * formatAmount("LAK") uses Intl.NumberFormat("en-US") with 0 decimal places,
 * so 80000 → "₭80,000".  We strip the ₭ symbol and commas, then parseInt.
 *
 * Returns NaN if no ₭N,NNN pattern is found.
 */
function parseRenderedLak(text: string): number {
  const match = text.match(/₭([\d,]+)/);
  if (!match) return NaN;
  return parseInt(match[1].replace(/,/g, ""), 10);
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

test.describe("Daily totals — parity with API", () => {
  test(
    "rendered daily-row LAK amounts match API totalLak for under-budget and over-budget days",
    async ({ browser }) => {
      const context = await browser.newContext();
      const page = await context.newPage();

      try {
        await signInAs(page, EMPLOYEE_EMAIL);
        const { tripId } = await seedTripWithTwoDays(page);

        try {
          // ----------------------------------------------------------------
          // Fetch the authoritative per-day totals from the summary API.
          // ----------------------------------------------------------------
          const summaryRes = await apiFetch<TripSummaryPartial>(
            page,
            "GET",
            `/trips/${tripId}/summary`,
          );
          expect(summaryRes.status, "Summary API should return 200").toBe(200);

          const apiDays = (summaryRes.json!.days ?? []).filter(
            (d) => d.totalLak > 0,
          );
          expect(
            apiDays.length,
            "API should report exactly 2 days with expenses",
          ).toBe(2);

          // Sort by dayNumber so we can name each in assertions.
          apiDays.sort((a, b) => a.dayNumber - b.dayNumber);
          const [day1, day2] = apiDays;

          // Sanity-check the API values match what we seeded before we read
          // the UI — if these fail the API itself has a bug unrelated to rendering.
          expect(day1.totalLak, "API day-1 totalLak should be 80,000").toBe(80_000);
          expect(day2.totalLak, "API day-2 totalLak should be 150,000").toBe(150_000);

          // ----------------------------------------------------------------
          // Navigate to the trip detail page.
          // ----------------------------------------------------------------
          await page.goto(`/trips/${tripId}`, {
            waitUntil: "domcontentloaded",
          });

          const breakdown = page.getByTestId("daily-breakdown");
          await expect(
            breakdown,
            "daily-breakdown should be visible",
          ).toBeVisible({ timeout: 25_000 });

          // ----------------------------------------------------------------
          // For each day, verify the rendered amount against the API value.
          // ----------------------------------------------------------------
          for (const apiDay of apiDays) {
            const row = breakdown.locator(
              `[data-testid="daily-row-${apiDay.dayNumber}"]`,
            );
            await expect(
              row,
              `daily-row-${apiDay.dayNumber} should be visible`,
            ).toBeVisible({ timeout: 10_000 });

            const rowText = (await row.textContent()) ?? "";
            const rendered = parseRenderedLak(rowText);

            expect(
              rendered,
              `daily-row-${apiDay.dayNumber} should contain a parseable ₭ amount`,
            ).not.toBeNaN();

            // Within ±1 LAK to accommodate integer rounding at the LAK scale.
            expect(
              Math.abs(rendered - apiDay.totalLak),
              `day ${apiDay.dayNumber}: UI shows ₭${rendered} but API reports totalLak=${apiDay.totalLak}`,
            ).toBeLessThanOrEqual(1);

            // Badge presence must match the over/under status the API reports.
            const isOver =
              apiDay.dailyBudget > 0 && apiDay.totalLak > apiDay.dailyBudget;
            if (isOver) {
              await expect(
                row.getByText("ເກີນ"),
                `day ${apiDay.dayNumber} is over budget — ເກີນ badge should be visible`,
              ).toBeVisible({ timeout: 5_000 });
            } else {
              await expect(
                row.getByText("ເກີນ"),
                `day ${apiDay.dayNumber} is under budget — ເກີນ badge should be hidden`,
              ).toBeHidden();
            }
          }
        } finally {
          await apiFetch(page, "DELETE", `/trips/${tripId}`);
        }
      } finally {
        await context.close();
      }
    },
  );
});
