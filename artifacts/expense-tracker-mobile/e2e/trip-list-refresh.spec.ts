import { test, expect, type Page } from "@playwright/test";
import { toIso, describeMetroOnly } from "./helpers";

/**
 * E2E coverage for trip-list auto-refresh after an expense is added.
 *
 * Verifies that after adding an expense via AddExpenseSheet on the trip-detail
 * screen, navigating back to the trips-list screen (using in-app back navigation)
 * shows an updated totalSpent on the trip card — without any manual pull-to-refresh
 * and without a full-page reload.
 *
 * This guards against query-key drift between the AddExpenseSheet invalidation
 * call (`getInfiniteListTripsQueryKey`) and the actual `useInfiniteListTrips`
 * consumer on the trips-list screen.
 *
 * A full-page reload (page.goto) after the expense save would fetch fresh data
 * regardless of React Query invalidation, so it would not detect a broken
 * invalidation key.  Instead, this test navigates entirely within the running
 * SPA session:
 *
 *   page.goto("/")             — cold load of trips-list (seeds the cache)
 *   tripCard.click()           — in-app push to /trip/:id (keeps same SPA instance)
 *   add expense via sheet      — triggers invalidateQueries on the list key
 *   page.goBack()              — in-app back to trips-list (no reload)
 *   assert spent label changed — only passes if invalidation fired with the right key
 *
 * Targets the Expo Metro dev server (/trip/:id route).
 * Run with:
 *   E2E_BASE_URL=http://localhost:8082 pnpm test:e2e:trip-list-refresh
 *
 * Excluded from test:e2e:all: navigates to /trip/:id (Expo Router) and
 * interacts with AddExpenseSheet (add-expense-fab / add-expense-sheet /
 * mode-no-bill / add-expense-submit testIDs) and the Expo tabs root "/" to
 * assert trip-card-spent-{id} updates — all of which are Expo web rendering
 * elements only available via Metro. Run this suite only when Metro is running
 * at localhost:8082.
 */

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

// ---------------------------------------------------------------------------
// Seed helpers
// ---------------------------------------------------------------------------

async function seedTrip(
  page: Page,
  token: string,
): Promise<{ tripId: number; categoryId: number }> {
  const tripName = `Trip List Refresh E2E ${Date.now()}`;
  const today = toIso(0);

  return page.evaluate(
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
              categoryName: "ອາຫານ",
              allocatedAmount: 500_000,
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
    { token, apiOrigin: API_ORIGIN, tripName, today },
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
// Suite
// ---------------------------------------------------------------------------

describeMetroOnly("Trip list auto-refresh after expense added", (ctx) => {
  test(
    "trip card totalSpent updates after adding an expense — no pull-to-refresh needed",
    async ({ page }) => {
      const { tripId, categoryId } = await seedTrip(page, ctx.token);

      try {
        // ── Step 1: Cold load the trips-list screen ─────────────────────────
        // This seeds the React Query cache for useInfiniteListTrips.
        await page.goto("/", { waitUntil: "domcontentloaded" });

        // Wait until the seeded trip card appears in the list.
        const tripCard = page.getByTestId(`trip-card-${tripId}`);
        await expect(tripCard).toBeVisible({ timeout: 20_000 });

        // Record the initial totalSpent — the trip has no expenses so it must
        // start at ₭ 0.
        const spentLabel = page.getByTestId(`trip-card-spent-${tripId}`);
        await expect(spentLabel).toBeVisible({ timeout: 10_000 });
        const initialSpentText = await spentLabel.textContent();
        // Sanity-check the baseline: a freshly seeded trip with no expenses.
        expect(initialSpentText).toContain("0");

        // ── Step 2: Navigate to trip-detail via in-app tap ──────────────────
        // Using tripCard.click() keeps the same SPA instance running so the
        // React Query cache persists.  page.goto would blow it away.
        await tripCard.click();

        // FAB visibility confirms the trip-detail screen has rendered.
        const fab = page.getByTestId("add-expense-fab");
        await expect(fab).toBeVisible({ timeout: 20_000 });

        // ── Step 3: Add an expense via AddExpenseSheet ──────────────────────
        await fab.click();
        await expect(page.getByTestId("add-expense-sheet")).toBeVisible({
          timeout: 10_000,
        });

        // Switch to MANUAL mode ("ບໍ່ມີໃບບິນ" — no-bill / manual entry).
        await page.getByTestId("mode-no-bill").click();

        const descInput = page.getByTestId("expense-description-input");
        await expect(descInput).toBeVisible({ timeout: 5_000 });

        // Fill required fields.
        await descInput.fill("Lunch — trip list refresh test");
        await page.getByTestId("expense-amount-input").fill("35000");

        // Fill remark (required when isNoBill=true).
        await page
          .locator('[placeholder="ລະບຸເຫດຜົນທີ່ບໍ່ມີໃບບິນ"]')
          .fill("e2e test — no receipt");

        // Select the category chip so the form passes validation.
        await page.getByTestId(`category-chip-${categoryId}`).click();

        // Submit the form.
        await page.getByTestId("add-expense-submit").click();

        // Wait for the sheet to close — confirms the POST succeeded and React
        // Query's invalidateQueries has been called for the list key.
        await expect(page.getByTestId("add-expense-sheet")).toBeHidden({
          timeout: 15_000,
        });

        // ── Step 4: Navigate back in-app (no reload) ────────────────────────
        // page.goBack() keeps the same SPA instance; the trips-list screen
        // re-renders from the now-stale (invalidated) React Query cache and
        // fires a background re-fetch.  If the invalidation key was wrong the
        // cache would still be fresh and the card would still show ₭ 0.
        await page.goBack();

        // Wait for the trip card to reappear.
        await expect(tripCard).toBeVisible({ timeout: 20_000 });

        // ── Step 5: Assert totalSpent updated without pull-to-refresh ────────
        //
        // After AddExpenseSheet closes it calls:
        //   queryClient.invalidateQueries({ queryKey: getInfiniteListTripsQueryKey() })
        //
        // If that key matches the one used by useInfiniteListTrips on the
        // trips-list screen, the cache entry is marked stale and a re-fetch is
        // triggered automatically.  The card should then show 35,000 LAK.
        //
        // formatLak(35_000) → "₭ 35,000"
        await expect(spentLabel).toContainText("35,000", { timeout: 15_000 });
        // Also confirm the displayed value actually changed from the initial.
        await expect(spentLabel).not.toHaveText(initialSpentText ?? "", {
          timeout: 5_000,
        });
      } finally {
        await deleteTrip(page, ctx.token, tripId);
      }
    },
  );
});
