import { test, expect } from "@playwright/test";
import { signInAs } from "./session";
import { apiFetch, toIso } from "./helpers";

/**
 * E2E coverage for the text search box and destination dropdown filter on the
 * web trips list page (/trips).
 *
 * Controls under test (list.tsx):
 *   data-testid="input-trip-search"   — debounced free-text search (350 ms)
 *   data-testid="select-dest-filter"  — destination <select> from DESTINATION_LIST
 *
 * The server-side `q` parameter is matched with `ilike` against tripName,
 * destination, and projectCode columns.  When the destination dropdown is set
 * to anything other than "all", its label becomes the `q` value.
 *
 * Seeding strategy
 * ----------------
 *   Search spec  — two trips with distinct name prefixes; type one prefix and
 *                  assert only the matching card is visible.
 *   Dest spec    — one trip with destination "ໄທ (Thailand)" (a DESTINATION_LIST
 *                  label), one with destination "Vientiane"; select "ໄທ (Thailand)"
 *                  from the dropdown and assert only the Thailand trip is shown.
 *
 * All mutations go through apiFetch (same-origin, inherits browser session).
 * Each test cleans up its trips in a `finally` block.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

interface TripJson {
  id: number;
}

async function seedTrip(
  page: Parameters<typeof apiFetch>[0],
  name: string,
  destination = "Vientiane",
): Promise<number> {
  const today = toIso(0);
  const res = await apiFetch<TripJson>(page, "POST", "/trips", {
    tripName: name,
    destination,
    startDate: today,
    endDate: today,
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [],
  });
  if (res.status !== 201)
    throw new Error(`POST /api/trips failed (${res.status}): ${JSON.stringify(res.json)}`);
  return res.json!.id;
}

async function deleteTrip(
  page: Parameters<typeof apiFetch>[0],
  tripId: number,
): Promise<void> {
  await apiFetch(page, "DELETE", `/trips/${tripId}`);
}

async function gotoTrips(page: Parameters<typeof apiFetch>[0]): Promise<void> {
  await page.goto("/trips", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("filter-chip-all")).toBeVisible({ timeout: 20_000 });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe("Trip list — search and destination filter", () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
  });

  // --------------------------------------------------------------------------
  // Search box — typing a name prefix shows only the matching trip
  // --------------------------------------------------------------------------

  test("search box shows only the trip whose name matches the typed query", async ({ page }) => {
    const suffix = Date.now();
    const alphaName = `SearchAlpha-${suffix}`;
    const betaName  = `SearchBeta-${suffix}`;

    const alphaId = await seedTrip(page, alphaName);
    const betaId  = await seedTrip(page, betaName);

    try {
      await gotoTrips(page);

      const searchInput = page.getByTestId("input-trip-search");
      await expect(searchInput).toBeVisible({ timeout: 10_000 });

      await searchInput.fill(`SearchAlpha-${suffix}`);

      await expect(page.getByTestId(`trip-card-${alphaId}`)).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId(`trip-card-${betaId}`)).toBeHidden({ timeout: 5_000 });
    } finally {
      await deleteTrip(page, alphaId);
      await deleteTrip(page, betaId);
    }
  });

  // --------------------------------------------------------------------------
  // Search X button — clearing the query restores the full unfiltered list
  // --------------------------------------------------------------------------

  test("X clear button resets the search and shows all trips again", async ({ page }) => {
    const suffix = Date.now();
    const alphaName = `ClearAlpha-${suffix}`;
    const betaName  = `ClearBeta-${suffix}`;

    const alphaId = await seedTrip(page, alphaName);
    const betaId  = await seedTrip(page, betaName);

    try {
      await gotoTrips(page);

      const searchInput = page.getByTestId("input-trip-search");
      await expect(searchInput).toBeVisible({ timeout: 10_000 });

      // Filter to show only the alpha trip
      await searchInput.fill(`ClearAlpha-${suffix}`);
      await expect(page.getByTestId(`trip-card-${alphaId}`)).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId(`trip-card-${betaId}`)).toBeHidden({ timeout: 5_000 });

      // Click the X clear button
      const clearBtn = page.getByTestId("btn-search-clear");
      await expect(clearBtn).toBeVisible({ timeout: 5_000 });
      await clearBtn.click();

      // Both trips should be visible again
      await expect(page.getByTestId(`trip-card-${alphaId}`)).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId(`trip-card-${betaId}`)).toBeVisible({ timeout: 10_000 });

      // Search input should be empty
      await expect(searchInput).toHaveValue("");
    } finally {
      await deleteTrip(page, alphaId);
      await deleteTrip(page, betaId);
    }
  });

  // --------------------------------------------------------------------------
  // Destination dropdown — selecting a destination hides the non-matching trip
  // --------------------------------------------------------------------------

  test("destination filter shows only trips matching the selected destination", async ({ page }) => {
    const suffix = Date.now();
    const thaiName = `SearchDestThai-${suffix}`;
    const vientName = `SearchDestVient-${suffix}`;

    const thaiId  = await seedTrip(page, thaiName,  "ໄທ (Thailand)");
    const vientId = await seedTrip(page, vientName, "Vientiane");

    try {
      await gotoTrips(page);

      const destSelect = page.getByTestId("select-dest-filter");
      await expect(destSelect).toBeVisible({ timeout: 10_000 });

      await destSelect.selectOption({ value: "ໄທ (Thailand)" });

      await expect(page.getByTestId(`trip-card-${thaiId}`)).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId(`trip-card-${vientId}`)).toBeHidden({ timeout: 5_000 });
    } finally {
      await deleteTrip(page, thaiId);
      await deleteTrip(page, vientId);
    }
  });

  // --------------------------------------------------------------------------
  // Destination dropdown — resetting to "all" restores the full unfiltered list
  // --------------------------------------------------------------------------

  test("resetting destination dropdown to all restores both trips", async ({ page }) => {
    const suffix = Date.now();
    const thaiName  = `ResetDestThai-${suffix}`;
    const vientName = `ResetDestVient-${suffix}`;

    const thaiId  = await seedTrip(page, thaiName,  "ໄທ (Thailand)");
    const vientId = await seedTrip(page, vientName, "Vientiane");

    try {
      await gotoTrips(page);

      const destSelect = page.getByTestId("select-dest-filter");
      await expect(destSelect).toBeVisible({ timeout: 10_000 });

      // Filter to show only the Thailand trip
      await destSelect.selectOption({ value: "ໄທ (Thailand)" });
      await expect(page.getByTestId(`trip-card-${thaiId}`)).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId(`trip-card-${vientId}`)).toBeHidden({ timeout: 5_000 });

      // Reset to "all" (ທຸກປາຍທາງ)
      await destSelect.selectOption({ value: "all" });

      // Both trips should be visible again
      await expect(page.getByTestId(`trip-card-${thaiId}`)).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId(`trip-card-${vientId}`)).toBeVisible({ timeout: 10_000 });
    } finally {
      await deleteTrip(page, thaiId);
      await deleteTrip(page, vientId);
    }
  });
});
