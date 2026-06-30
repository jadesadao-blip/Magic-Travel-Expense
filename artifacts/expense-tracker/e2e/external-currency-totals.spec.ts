import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";

/**
 * E2E coverage for the per-currency breakdown chips on the external trip
 * list card and detail summary page.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The currencyTotals field was added to the external trip API responses and
 * the list/detail pages render foreign-currency chips from it.  Without
 * automated tests a regression could silently revert to LAK-only display.
 *
 * Strategy
 * --------
 * We sign in as a regular employee once (beforeAll, saved to storageState),
 * then per-test we:
 *   1. Intercept GET /api/me to return isExternal:true so the web app renders
 *      the external shell.
 *   2. Intercept GET /api/external/trips to return a controlled list payload
 *      that includes currencyTotals.
 *   3. Intercept GET /api/external/trips/:id to return a controlled detail
 *      payload that includes summary.currencyTotals.
 *   4. Navigate to the list or detail page and assert chip visibility.
 *
 * Covered
 *   ✓ foreign-currency chips appear on the list card when currencyTotals has
 *     non-LAK entries
 *   ✓ multiple foreign currencies each render as a separate chip on the list
 *   ✓ LAK is excluded from chips on the list (API may include it, client strips
 *     it)
 *   ✓ no chip strip appears on the list card when all expenses are LAK
 *   ✓ foreign-currency chips appear in the detail summary section
 *   ✓ multiple foreign currencies each render as a separate chip on the detail
 *   ✓ LAK is excluded from chips on the detail page
 *   ✓ no chip strip appears on the detail page when currencyTotals is empty
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "ext-currency-chips-clerk-state.json",
);

const TRIP_ID = 66_666;

const EXTERNAL_USER = {
  id: 1,
  fullName: "External Currency E2E",
  department: "ບຸກຄົນພາຍນອກ",
  isExternal: true,
  status: "ACTIVE",
  needsProfileUpdate: false,
  role: "EMPLOYEE",
};

/** Build a list API response item with the given currencyTotals. */
function makeListItem(currencyTotals: Array<{ currency: string; amount: number }>) {
  return {
    id: TRIP_ID,
    tripName: "Currency Chip Test Trip",
    destination: "Bangkok",
    startDate: "2026-06-01",
    endDate: "2026-06-05",
    baseCurrency: "LAK",
    plannedTotal: 5_000_000,
    actualTotalLak: 3_200_000,
    expenseCount: currencyTotals.length,
    currencyTotals,
    permission: "EDIT",
    isOwner: true,
  };
}

/** Build a detail API response with the given summary.currencyTotals. */
function makeDetailPayload(currencyTotals: Array<{ currency: string; amount: number }>) {
  return {
    trip: {
      id: TRIP_ID,
      tripName: "Currency Chip Test Trip",
      destination: "Bangkok",
      startDate: "2026-06-01",
      endDate: "2026-06-05",
      baseCurrency: "LAK",
      exchangeRates: [{ currency: "USD", rate: 20_000 }, { currency: "THB", rate: 600 }],
      permission: "EDIT",
      isOwner: true,
    },
    activities: [],
    expenses: [],
    summary: {
      plannedTotal: 5_000_000,
      actualTotal: 3_200_000,
      byActivity: [],
      byCategory: [],
      currencyTotals,
    },
  };
}

/** Wire the standard API mocks for the external shell + list + detail. */
async function setupMocks(
  page: Parameters<typeof signInAs>[0],
  listCurrencyTotals: Array<{ currency: string; amount: number }>,
  detailCurrencyTotals: Array<{ currency: string; amount: number }>,
) {
  await page.route("**/api/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(EXTERNAL_USER),
    }),
  );

  await page.route("**/api/external/trips", (route) => {
    if (route.request().method() !== "GET") { route.continue(); return; }
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([makeListItem(listCurrencyTotals)]),
    });
  });

  await page.route(`**/api/external/trips/${TRIP_ID}`, (route) => {
    if (route.request().method() !== "GET") { route.continue(); return; }
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(makeDetailPayload(detailCurrencyTotals)),
    });
  });
}

/** Navigate to the external list and wait for the trip card to appear. */
async function openListPage(page: Parameters<typeof signInAs>[0]) {
  await page.goto("/external", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Currency Chip Test Trip")).toBeVisible({
    timeout: 20_000,
  });
}

/** Navigate to the external trip detail and wait for the trip name. */
async function openDetailPage(page: Parameters<typeof signInAs>[0]) {
  await page.goto(`/external/trips/${TRIP_ID}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Currency Chip Test Trip")).toBeVisible({
    timeout: 20_000,
  });
}

test.describe("External trip: currency totals chips (web)", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const page = await ctx.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  // ── List page ─────────────────────────────────────────────────────────────

  test("list card shows a USD chip when the trip has USD expenses", async ({
    page,
  }) => {
    await setupMocks(page, [{ currency: "USD", amount: 150 }], []);
    await openListPage(page);

    await expect(page.getByText("USD 150")).toBeVisible({ timeout: 5_000 });
  });

  test("list card shows separate chips for each foreign currency", async ({
    page,
  }) => {
    await setupMocks(
      page,
      [
        { currency: "THB", amount: 800 },
        { currency: "USD", amount: 42.5 },
      ],
      [],
    );
    await openListPage(page);

    await expect(page.getByText("THB 800")).toBeVisible({ timeout: 5_000 });
    await expect(page.getByText(/USD 42\.5/)).toBeVisible();
  });

  test("list card excludes LAK from the chip strip", async ({ page }) => {
    // API includes LAK in currencyTotals; the list page must filter it out.
    await setupMocks(
      page,
      [
        { currency: "LAK", amount: 3_000_000 },
        { currency: "USD", amount: 60 },
      ],
      [],
    );
    await openListPage(page);

    // USD chip must appear …
    await expect(page.getByText(/USD 60/)).toBeVisible({ timeout: 5_000 });
    // … but the LAK entry must not render as a chip (LAK is the base currency)
    // We check that no chip-style span contains "LAK 3" which would be the
    // formatted string for the LAK entry.
    const chipSpans = page.locator(
      "span.rounded-full.bg-muted",
      { hasText: /LAK 3/ },
    );
    await expect(chipSpans).toHaveCount(0);
  });

  test("list card shows no chip strip when currencyTotals is empty", async ({
    page,
  }) => {
    await setupMocks(page, [], []);
    await openListPage(page);

    // The trip card renders but the chip container should be absent
    await expect(page.getByText("Currency Chip Test Trip")).toBeVisible({
      timeout: 5_000,
    });
    // There must be no chip-style span with currency content
    const chips = page.locator("span.rounded-full.bg-muted");
    await expect(chips).toHaveCount(0);
  });

  test("list card shows no chip strip when only LAK expenses exist", async ({
    page,
  }) => {
    // All LAK — the list page filters them out, so no chips render.
    await setupMocks(page, [{ currency: "LAK", amount: 2_000_000 }], []);
    await openListPage(page);

    await expect(page.getByText("Currency Chip Test Trip")).toBeVisible({
      timeout: 5_000,
    });
    const chips = page.locator("span.rounded-full.bg-muted");
    await expect(chips).toHaveCount(0);
  });

  // ── Detail page ───────────────────────────────────────────────────────────

  test("detail summary shows a USD chip when the trip has USD expenses", async ({
    page,
  }) => {
    await setupMocks(page, [], [{ currency: "USD", amount: 250 }]);
    await openDetailPage(page);

    await expect(page.getByText("USD 250")).toBeVisible({ timeout: 5_000 });
  });

  test("detail summary shows separate chips for each foreign currency", async ({
    page,
  }) => {
    await setupMocks(
      page,
      [],
      [
        { currency: "THB", amount: 1200 },
        { currency: "USD", amount: 75 },
      ],
    );
    await openDetailPage(page);

    await expect(page.getByText("THB 1,200")).toBeVisible({ timeout: 5_000 });
    await expect(page.getByText("USD 75")).toBeVisible();
  });

  test("detail summary excludes LAK from the chip strip", async ({ page }) => {
    await setupMocks(
      page,
      [],
      [
        { currency: "LAK", amount: 500_000 },
        { currency: "USD", amount: 30 },
      ],
    );
    await openDetailPage(page);

    await expect(page.getByText("USD 30")).toBeVisible({ timeout: 5_000 });
    const lakChips = page.locator("span.rounded-full.bg-muted", {
      hasText: /LAK 500/,
    });
    await expect(lakChips).toHaveCount(0);
  });

  test("detail summary shows no chip strip when currencyTotals is empty", async ({
    page,
  }) => {
    await setupMocks(page, [], []);
    await openDetailPage(page);

    await expect(page.getByText("Currency Chip Test Trip")).toBeVisible({
      timeout: 5_000,
    });
    // The detail chip strip uses bg-muted rounded-full spans (same selector
    // as exchange-rate chips, so check for currency-pattern content instead)
    await expect(page.getByText(/USD \d/)).not.toBeVisible();
    await expect(page.getByText(/THB \d/)).not.toBeVisible();
  });
});
