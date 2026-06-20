import { test, expect } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { installExpoMetroProxy } from "./metro-proxy";
import { todayString } from "@workspace/dates";
import { toIso, checkMetroAvailable } from "./helpers";

/**
 * E2E coverage: the daily spending breakdown on the Expo mobile summary screen.
 *
 * Surface under test:
 *   artifacts/expense-tracker-mobile/app/(home)/trip/summary.tsx
 *   Expo Metro route: /trip/summary?tripId=…
 *
 * The test opens a browser context whose baseURL is the EXPO origin
 * (REPLIT_EXPO_DEV_DOMAIN / localhost:8082). installExpoMetroProxy routes
 * all *.expo.pike.replit.dev requests to the Metro dev server (localhost:8082),
 * so relative navigations go directly to the Expo app.
 *
 * Seeding:
 *   - 2-day trip (today → tomorrow), "ອາຫານ" category allocated 200,000 LAK
 *   - dailyBudget = 200,000 / 2 = 100,000 LAK
 *   - Day 1 expense: 150,000 LAK → over the daily budget → shows "ເກີນງົບ" badge
 *
 * Assertions:
 *   1. testID="daily-breakdown" container is visible
 *   2. At least one testID="daily-row-*" row is present
 *   3. The over-budget badge text "ເກີນງົບ" (mobile label) is visible
 *
 * Auth: magic.employee@example.com — can create trips and add expenses.
 * The seeded trip is deleted in a finally block to keep the database clean.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const STORAGE_STATE_PATH = "/tmp/mobile-daily-breakdown-storageState.json";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

/**
 * The Metro dev server origin, accessed directly (not via the expo subdomain
 * which maps to the Vite web app instead). In Replit, Metro runs on the port
 * given by METRO_PORT (.env.local) which defaults to 8082 locally.
 */
const METRO_PORT = process.env.METRO_PORT ?? "8082";
const METRO_ORIGIN = `http://localhost:${METRO_PORT}`;

// ---------------------------------------------------------------------------
// API helpers (Node-side; no CORS constraints)
// ---------------------------------------------------------------------------

async function apiPost<T>(token: string, path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_ORIGIN}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`POST ${path} failed: ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

async function deleteTrip(token: string, tripId: number): Promise<void> {
  await fetch(`${API_ORIGIN}/api/trips/${tripId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

async function seedTripWithOverBudgetDay(
  token: string,
): Promise<{ tripId: number }> {
  const trip = await apiPost<{ id: number }>(token, "/api/trips", {
    tripName: `Daily Breakdown Mobile E2E ${Date.now()}`,
    destination: "Vientiane",
    startDate: toIso(0),
    endDate: toIso(1),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [
      { categoryName: "ອາຫານ", allocatedAmount: 200_000, currency: "LAK" },
    ],
  });
  const tripId = trip.id;
  expect(tripId, "Created trip should have a numeric id").toBeTruthy();

  // Day 1 expense: 150,000 LAK — exceeds the 100,000 daily budget.
  await apiPost(token, `/api/trips/${tripId}/expenses`, {
    expenseDate: todayString(),
    description: "Daily breakdown mobile e2e over-budget expense",
    amountPaid: 150_000,
    currency: "LAK",
    exchangeRate: 1,
    categoryId: null,
  });

  return { tripId };
}

// ---------------------------------------------------------------------------
// Shared session
// ---------------------------------------------------------------------------

let sharedToken = "";
let metroAvailable = false;

test.describe("Daily Breakdown", () => {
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
    if (!metroAvailable) return;
    // Sign in on the Metro surface so the Clerk session is on the same origin
    // (localhost:${METRO_PORT}) as the summary page.
    const ctx = await browser.newContext({
      storageState: undefined,
      ignoreHTTPSErrors: true,
    });
    const p = await ctx.newPage();
    await installExpoMetroProxy(p);
    await signInAs(p, EMPLOYEE_EMAIL, `${METRO_ORIGIN}/sign-in`);
    sharedToken = await getClerkToken(p);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  // ---------------------------------------------------------------------------
  // Test
  // ---------------------------------------------------------------------------

  test(
    "mobile summary: daily-breakdown shows over-budget day with ເກີນງົບ badge",
    async ({ browser }) => {
      // Access Metro directly on localhost so navigation isn't subject to the
      // expo subdomain routing to the Vite web app. installExpoMetroProxy is
      // still needed to proxy API calls from the Metro page to pike.replit.dev
      // (adds CORS headers required by Chrome).
      const mobileContext = await browser.newContext({
        storageState: STORAGE_STATE_PATH,
        ignoreHTTPSErrors: true,
      });
      const mobilePage = await mobileContext.newPage();
      await installExpoMetroProxy(mobilePage);

      const { tripId } = await seedTripWithOverBudgetDay(sharedToken);

      try {
        // Navigate to the Expo summary screen on Metro directly.
        await mobilePage.goto(`${METRO_ORIGIN}/trip/summary?tripId=${tripId}`, {
          waitUntil: "domcontentloaded",
        });

        // -----------------------------------------------------------------------
        // 1. The daily-breakdown container must be visible.
        //    React Native Web converts testID="daily-breakdown" → data-testid.
        // -----------------------------------------------------------------------
        const breakdown = mobilePage.getByTestId("daily-breakdown");
        await expect(
          breakdown,
          "daily-breakdown card should be visible on the mobile summary screen",
        ).toBeVisible({ timeout: 30_000 });

        // -----------------------------------------------------------------------
        // 2. At least one daily-row-* row must be present.
        // -----------------------------------------------------------------------
        const firstRow = mobilePage
          .locator('[data-testid^="daily-row-"]')
          .first();
        await expect(
          firstRow,
          "at least one daily-row-* row should be visible",
        ).toBeVisible({ timeout: 10_000 });

        // -----------------------------------------------------------------------
        // 3. The mobile over-budget badge "ເກີນງົບ" must be visible.
        // -----------------------------------------------------------------------
        await expect(
          breakdown.getByText("ເກີນງົບ"),
          'over-budget badge "ເກີນງົບ" should be visible for the over-budget day',
        ).toBeVisible({ timeout: 10_000 });
      } finally {
        await deleteTrip(sharedToken, tripId);
        await mobileContext.close();
      }
    },
  );
});
