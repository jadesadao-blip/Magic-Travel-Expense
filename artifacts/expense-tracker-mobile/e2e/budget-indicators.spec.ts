import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";

/**
 * E2E coverage for the budget-indicator row in the mobile trip-detail timeline.
 *
 * Each day header shows three indicators when a daily budget is set:
 *   • A coloured status dot (green / amber / red)
 *   • A mini progress bar whose fill width mirrors budget consumption
 *   • A remaining / over-budget label ("ເຫຼືອ …" or "ເກີນ …")
 *
 * The daily budget is derived from the trip's category allocations:
 *   dailyBudget = sum(allocatedAmountLak) / tripDurationDays
 *
 * For each scenario we create a fresh 1-day trip (today→today) with a single
 * category allocating 100 000 LAK, so dailyBudget = 100 000.  We then seed
 * expenses that put the day into one of the three status zones and assert
 * that every indicator reacts correctly.
 *
 * Status thresholds (from [id].tsx):
 *   spent > budget            → over   (red,   #E81A1A → rgb(232, 26, 26))
 *   spent / budget > 0.8      → warn   (amber, #FF7A1A → rgb(255, 122, 26))
 *   otherwise                 → good   (green, #00F072 → rgb(0, 240, 114))
 *
 * ─── Runtime note ────────────────────────────────────────────────────────────
 * These tests target /trip/:id on the Expo Metro dev server.  In the Replit
 * environment REPLIT_EXPO_DEV_DOMAIN resolves to the Vite web app, so Metro
 * must be reachable via E2E_BASE_URL=http://localhost:8082 (see package.json
 * test:e2e:budget-indicators script and the e2e-mobile-budget-indicators
 * workflow).
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Auth uses the backend-ticket strategy (signInAs) — the same approach used by
 * delete-expense.spec.ts and edit-expense.spec.ts.  API seeding uses an
 * absolute API_ORIGIN + Bearer token so it works from the Metro origin.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

/** ISO date for a day relative to today (0 = today, -1 = yesterday, …). */
function toIso(daysFromToday: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

/**
 * Read an element's inline backgroundColor (set by React Native Web) and
 * return it as the string the browser normalises it to, e.g. "rgb(0, 240, 114)".
 */
async function getBackgroundColor(
  page: Page,
  testId: string,
): Promise<string> {
  return page
    .getByTestId(testId)
    .evaluate((el) => (el as HTMLElement).style.backgroundColor);
}

/**
 * Read an element's inline width string (e.g. "50%", "100%").
 */
async function getWidth(page: Page, testId: string): Promise<string> {
  return page
    .getByTestId(testId)
    .evaluate((el) => (el as HTMLElement).style.width);
}

/**
 * Seed a 1-day trip (today → today) with a single 100 000-LAK budget category.
 * Returns the tripId and the computed dailyBudget (100 000).
 */
async function seedBudgetTrip(
  page: Page,
  token: string,
): Promise<{ tripId: number; dailyBudget: number }> {
  const tripName = `Budget Indicators E2E ${Date.now()}`;
  const today = toIso(0);

  const { tripId } = await page.evaluate(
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
          categories: [
            {
              categoryName: "Daily Budget",
              allocatedAmount: 100_000,
              currency: "LAK",
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`POST /api/trips failed: ${res.status}`);
      const json = (await res.json()) as { id: number };
      return { tripId: json.id };
    },
    { token, apiOrigin: API_ORIGIN, tripName, today },
  );

  return { tripId, dailyBudget: 100_000 };
}

/**
 * Seed a single expense on today's date for an existing trip.
 */
async function seedExpense(
  page: Page,
  token: string,
  tripId: number,
  amountPaid: number,
): Promise<{ expenseId: number }> {
  const { expenseId } = await page.evaluate(
    async ({ token, apiOrigin, tripId, amountPaid, expenseDate }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/expenses`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description: `Budget test expense ${Date.now()}`,
          expenseDate,
          amountPaid,
          currency: "LAK",
          exchangeRate: 1,
          isNoBill: false,
        }),
      });
      if (!res.ok)
        throw new Error(
          `POST /api/trips/${tripId}/expenses failed: ${res.status}`,
        );
      const json = (await res.json()) as { id: number };
      return { expenseId: json.id };
    },
    { token, apiOrigin: API_ORIGIN, tripId, amountPaid, expenseDate: toIso(0) },
  );
  return { expenseId };
}

/**
 * Delete a trip by ID (cleanup in finally blocks).
 */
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
// Scenario 1 — Under 80 %: green dot, full remaining label, narrow bar
// ---------------------------------------------------------------------------

test(
  "shows a green status dot and remaining-budget label when spending is under 80% of the daily budget",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId } = await seedBudgetTrip(page, token);

    try {
      // Spend 50 000 of 100 000 → 50 % → green
      await seedExpense(page, token, tripId, 50_000);

      await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

      // Day 1 indicators must be visible (the budget is set).
      const dot = page.getByTestId("budget-dot-day-1");
      const fill = page.getByTestId("budget-bar-fill-day-1");
      const label = page.getByTestId("budget-label-day-1");

      await expect(dot).toBeVisible({ timeout: 20_000 });
      await expect(fill).toBeVisible({ timeout: 5_000 });
      await expect(label).toBeVisible({ timeout: 5_000 });

      // Status dot must be green (#00F072 → rgb(0, 240, 114)).
      const dotColor = await getBackgroundColor(page, "budget-dot-day-1");
      expect(dotColor).toBe("rgb(0, 240, 114)");

      // Progress bar fill must reflect 50 % consumption.
      const barWidth = await getWidth(page, "budget-bar-fill-day-1");
      expect(barWidth).toBe("50%");

      // Fill color must also be green.
      const fillColor = await getBackgroundColor(page, "budget-bar-fill-day-1");
      expect(fillColor).toBe("rgb(0, 240, 114)");

      // Label must say "remaining ₭50K".
      await expect(label).toContainText("ເຫຼືອ");
      await expect(label).toContainText("₭50K");
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);

// ---------------------------------------------------------------------------
// Scenario 2 — 80–100 %: amber/warning dot, remaining label, wide bar
// ---------------------------------------------------------------------------

test(
  "shows an amber warning dot and remaining-budget label when spending is between 80% and 100% of the daily budget",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId } = await seedBudgetTrip(page, token);

    try {
      // Spend 85 000 of 100 000 → 85 % → warning (> 0.8, not over)
      await seedExpense(page, token, tripId, 85_000);

      await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

      const dot = page.getByTestId("budget-dot-day-1");
      const fill = page.getByTestId("budget-bar-fill-day-1");
      const label = page.getByTestId("budget-label-day-1");

      await expect(dot).toBeVisible({ timeout: 20_000 });
      await expect(fill).toBeVisible({ timeout: 5_000 });
      await expect(label).toBeVisible({ timeout: 5_000 });

      // Status dot must be amber (#FF7A1A → rgb(255, 122, 26)).
      const dotColor = await getBackgroundColor(page, "budget-dot-day-1");
      expect(dotColor).toBe("rgb(255, 122, 26)");

      // Progress bar fill must reflect 85 % consumption.
      const barWidth = await getWidth(page, "budget-bar-fill-day-1");
      expect(barWidth).toBe("85%");

      // Fill color must also be amber.
      const fillColor = await getBackgroundColor(page, "budget-bar-fill-day-1");
      expect(fillColor).toBe("rgb(255, 122, 26)");

      // Label must show remaining 15 000 → "ເຫຼືອ ₭15K".
      await expect(label).toContainText("ເຫຼືອ");
      await expect(label).toContainText("₭15K");
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);

// ---------------------------------------------------------------------------
// Scenario 3 — Over budget: red dot, over-budget label, full bar
// ---------------------------------------------------------------------------

test(
  "shows a red status dot and over-budget label when spending exceeds the daily budget",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId } = await seedBudgetTrip(page, token);

    try {
      // Spend 120 000 of 100 000 → 120 % → over budget
      await seedExpense(page, token, tripId, 120_000);

      await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

      const dot = page.getByTestId("budget-dot-day-1");
      const fill = page.getByTestId("budget-bar-fill-day-1");
      const label = page.getByTestId("budget-label-day-1");

      await expect(dot).toBeVisible({ timeout: 20_000 });
      await expect(fill).toBeVisible({ timeout: 5_000 });
      await expect(label).toBeVisible({ timeout: 5_000 });

      // Status dot must be red (#E81A1A → rgb(232, 26, 26)).
      const dotColor = await getBackgroundColor(page, "budget-dot-day-1");
      expect(dotColor).toBe("rgb(232, 26, 26)");

      // Progress bar fill must be capped at 100 % (pctUsed = Math.min(1.2, 1)).
      const barWidth = await getWidth(page, "budget-bar-fill-day-1");
      expect(barWidth).toBe("100%");

      // Fill color must also be red.
      const fillColor = await getBackgroundColor(page, "budget-bar-fill-day-1");
      expect(fillColor).toBe("rgb(232, 26, 26)");

      // Label must say "over ₭20K" (120 000 − 100 000 = 20 000 → ₭20K).
      await expect(label).toContainText("ເກີນ");
      await expect(label).toContainText("₭20K");
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);

// ---------------------------------------------------------------------------
// Scenario 4 — No budget set: no indicators rendered
// ---------------------------------------------------------------------------

test(
  "does not render budget indicators when the trip has no category budget",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);

    const tripName = `No Budget E2E ${Date.now()}`;
    const today = toIso(0);

    const { tripId } = await page.evaluate(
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
        return { tripId: json.id };
      },
      { token, apiOrigin: API_ORIGIN, tripName, today },
    );

    try {
      const { expenseId } = await seedExpense(page, token, tripId, 50_000);

      await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

      // The expense row must be visible so we know the timeline has loaded.
      await expect(
        page.getByTestId(`expense-row-${expenseId}`),
      ).toBeVisible({ timeout: 20_000 });

      // Budget-specific indicators must NOT be present.
      await expect(
        page.getByTestId("budget-dot-day-1"),
      ).toBeHidden({ timeout: 5_000 });
      await expect(
        page.getByTestId("budget-bar-fill-day-1"),
      ).toBeHidden({ timeout: 5_000 });
      await expect(
        page.getByTestId("budget-label-day-1"),
      ).toBeHidden({ timeout: 5_000 });
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);
