import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { toIso } from './helpers';

/**
 * E2E coverage for the budget-indicator row in the web trip-detail timeline.
 *
 * These tests target /trips/:id (Vite web app route) rather than the Expo
 * Metro /trip/:id route. In Replit, REPLIT_DEV_DOMAIN resolves to the Vite
 * web app, so no E2E_BASE_URL override is needed.
 *
 * Web-app testids used (detail.tsx):
 *   day-status-dot-${N}       — coloured status dot
 *   day-budget-bar-fill-${N}  — progress bar fill (inline style width)
 *   day-remaining-${N}        — remaining / over-budget label
 *
 * Status thresholds (from detail.tsx):
 *   spent > budget          → "over"    (bg-destructive)
 *   spent / budget > 0.8   → "warning" (bg-amber-500)
 *   otherwise              → "good"    (bg-emerald-500)
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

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

const STORAGE_STATE_PATH = "/tmp/mobile-budget-indicators-storageState.json";

let sharedToken = "";

test.describe("Budget Indicators", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: undefined });
    const p = await ctx.newPage();
    await signInAs(p, EMPLOYEE_EMAIL);
    sharedToken = await getClerkToken(p);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  // ---------------------------------------------------------------------------
  // Scenario 1 — Under 80 %: good status, remaining label, narrow bar
  // ---------------------------------------------------------------------------

  test(
    "shows a good-status dot and remaining-budget label when spending is under 80% of the daily budget",
    async ({ page }) => {
      const { tripId } = await seedBudgetTrip(page, sharedToken);

      try {
        await seedExpense(page, sharedToken, tripId, 50_000);

        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        const dot = page.getByTestId("day-status-dot-1");
        const fill = page.getByTestId("day-budget-bar-fill-1");
        const label = page.getByTestId("day-remaining-1");

        await expect(dot).toBeVisible({ timeout: 20_000 });
        await expect(fill).toBeVisible({ timeout: 5_000 });
        await expect(label).toBeVisible({ timeout: 5_000 });

        // Status dot must carry the good-state class (emerald/green).
        const dotClass = await dot.evaluate((el) => el.className);
        expect(dotClass).toContain("emerald");

        // Progress bar fill width must reflect 50% consumption.
        const barWidth = await fill.evaluate(
          (el) => (el as HTMLElement).style.width,
        );
        expect(barWidth).toBe("50%");

        // Bar fill must also be the good-state class.
        const fillClass = await fill.evaluate((el) => el.className);
        expect(fillClass).toContain("emerald");

        // Label must be visible — it shows remaining compact money.
        await expect(label).toBeVisible();
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Scenario 2 — 80–100 %: warning status, remaining label, wide bar
  // ---------------------------------------------------------------------------

  test(
    "shows a warning-status dot when spending is between 80% and 100% of the daily budget",
    async ({ page }) => {
      const { tripId } = await seedBudgetTrip(page, sharedToken);

      try {
        await seedExpense(page, sharedToken, tripId, 85_000);

        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        const dot = page.getByTestId("day-status-dot-1");
        const fill = page.getByTestId("day-budget-bar-fill-1");
        const label = page.getByTestId("day-remaining-1");

        await expect(dot).toBeVisible({ timeout: 20_000 });
        await expect(fill).toBeVisible({ timeout: 5_000 });
        await expect(label).toBeVisible({ timeout: 5_000 });

        // Status dot must carry the warning-state class (amber).
        const dotClass = await dot.evaluate((el) => el.className);
        expect(dotClass).toContain("amber");

        // Progress bar fill width must reflect 85% consumption.
        const barWidth = await fill.evaluate(
          (el) => (el as HTMLElement).style.width,
        );
        expect(barWidth).toBe("85%");

        // Bar fill must also be the warning-state class.
        const fillClass = await fill.evaluate((el) => el.className);
        expect(fillClass).toContain("amber");

        await expect(label).toBeVisible();
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Scenario 3 — Over budget: over-budget status, full bar
  // ---------------------------------------------------------------------------

  test(
    "shows an over-budget-status dot when spending exceeds the daily budget",
    async ({ page }) => {
      const { tripId } = await seedBudgetTrip(page, sharedToken);

      try {
        await seedExpense(page, sharedToken, tripId, 120_000);

        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        const dot = page.getByTestId("day-status-dot-1");
        const fill = page.getByTestId("day-budget-bar-fill-1");
        const label = page.getByTestId("day-remaining-1");

        await expect(dot).toBeVisible({ timeout: 20_000 });
        await expect(fill).toBeVisible({ timeout: 5_000 });
        await expect(label).toBeVisible({ timeout: 5_000 });

        // Status dot must carry the over-budget class (destructive).
        const dotClass = await dot.evaluate((el) => el.className);
        expect(dotClass).toMatch(/destructive|muted-foreground/);

        // Progress bar fill must be capped at 100%.
        const barWidth = await fill.evaluate(
          (el) => (el as HTMLElement).style.width,
        );
        expect(barWidth).toBe("100%");

        // Bar fill must be destructive class.
        const fillClass = await fill.evaluate((el) => el.className);
        expect(fillClass).toContain("destructive");

        await expect(label).toBeVisible();
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Scenario 4 — No budget set: no indicators rendered
  // ---------------------------------------------------------------------------

  test(
    "does not render budget indicators when the trip has no category budget",
    async ({ page }) => {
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
        { token: sharedToken, apiOrigin: API_ORIGIN, tripName, today },
      );

      try {
        const { expenseId } = await seedExpense(page, sharedToken, tripId, 50_000);

        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        await expect(
          page.getByTestId(`expense-row-${expenseId}`),
        ).toBeVisible({ timeout: 20_000 });

        await expect(
          page.getByTestId("day-status-dot-1"),
        ).toBeHidden({ timeout: 5_000 });
        await expect(
          page.getByTestId("day-budget-bar-fill-1"),
        ).toBeHidden({ timeout: 5_000 });
        await expect(
          page.getByTestId("day-remaining-1"),
        ).toBeHidden({ timeout: 5_000 });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );
});
