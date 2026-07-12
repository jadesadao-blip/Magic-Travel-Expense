import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { t } from "./i18n";

/**
 * E2E coverage for the running budget total row on the external create-trip
 * form (artifacts/expense-tracker/src/pages/external/new.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The budget-total-row (`data-testid="budget-total-row"`) was added to give
 * external users live feedback as they enter activity amounts, but it had no
 * automated test coverage.  A regression could silently hide the row, show
 * the wrong sum, or omit the Kip equivalent for foreign currencies.
 *
 * Strategy
 * --------
 * We sign in as a regular employee once (beforeAll, saved to storageState),
 * then per-test we:
 *   1. Intercept GET /api/me → isExternal:true so the app renders the external
 *      shell instead of the employee dashboard.
 *   2. Intercept GET /api/external/trips (list) → empty list; POST → fake trip.
 *   3. Intercept GET /api/exchange-rates/latest → controlled rates so the live
 *      rate fetch does not hit the network.
 *   4. Navigate to /external/trips/new and drive the form via testids.
 *
 * Covered
 *   ✓ total row is hidden when all amounts are empty or zero
 *   ✓ total row appears once at least one positive amount is entered
 *   ✓ LAK total sums multiple activity amounts correctly
 *   ✓ LAK total updates live when a second amount is added
 *   ✓ total row disappears again when all amounts are cleared
 *   ✓ USD mode: shows total in USD alongside the Kip equivalent
 *   ✓ Kip equivalent updates when the exchange rate is changed manually
 *   ✓ no Kip equivalent shown when the rate field is blank
 *   ✓ split-by-day: total sums activities across all day sections
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "ext-budget-total-clerk-state.json",
);

const EXTERNAL_USER = {
  id: 1,
  fullName: "Budget Total E2E",
  department: "ບຸກຄົນພາຍນອກ",
  isExternal: true,
  status: "ACTIVE",
  needsProfileUpdate: false,
  role: "EMPLOYEE",
};

/** Wire standard mocks for the external new-trip page. */
async function setupMocks(
  page: Parameters<typeof signInAs>[0],
  opts: { usdRate?: number } = {},
) {
  await page.route("**/api/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(EXTERNAL_USER),
    }),
  );

  await page.route("**/api/external/trips", (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
    }
    if (route.request().method() === "POST") {
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: 99999 }),
      });
    }
    return route.continue();
  });

  const rates =
    opts.usdRate != null
      ? [{ currency: "USD", rate: opts.usdRate, loggedAt: "2026-06-01" }]
      : [];
  await page.route("**/api/exchange-rates/latest", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(rates),
    }),
  );
}

/** Navigate to the external new-trip form and wait for the name input. */
async function openNewTripForm(page: Parameters<typeof signInAs>[0]) {
  await page.goto("/external/trips/new", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("input-external-trip-name")).toBeVisible({
    timeout: 20_000,
  });
}

test.describe("External new-trip form: budget total row", () => {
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

  // ── Hidden when empty ──────────────────────────────────────────────────────

  test("total row is hidden when all amounts are empty", async ({ page }) => {
    await setupMocks(page);
    await openNewTripForm(page);

    // The default row has an empty amount — no total row should render.
    await expect(page.getByTestId("budget-total-row")).not.toBeVisible();
  });

  // ── LAK mode ──────────────────────────────────────────────────────────────

  test("LAK: total row appears with correct sum once an amount is entered", async ({
    page,
  }) => {
    await setupMocks(page);
    await openNewTripForm(page);

    await page.getByTestId("input-activity-amount-0").fill("500000");

    const row = page.getByTestId("budget-total-row");
    await expect(row).toBeVisible({ timeout: 5_000 });
    await expect(row).toContainText(t.external.totalBudgetLabel);
    // Formatted as ₭500,000
    await expect(row).toContainText("₭500,000");
  });

  test("LAK: total sums multiple activity amounts correctly", async ({
    page,
  }) => {
    await setupMocks(page);
    await openNewTripForm(page);

    await page.getByTestId("input-activity-amount-0").fill("1000000");

    // Add a second activity row
    await page.getByTestId("button-add-activity-row").click();
    await page.getByTestId("input-activity-amount-1").fill("500000");

    const row = page.getByTestId("budget-total-row");
    await expect(row).toBeVisible({ timeout: 5_000 });
    // 1,000,000 + 500,000 = 1,500,000
    await expect(row).toContainText("₭1,500,000");
  });

  test("LAK: total updates live when amounts change", async ({ page }) => {
    await setupMocks(page);
    await openNewTripForm(page);

    await page.getByTestId("input-activity-amount-0").fill("200000");

    const row = page.getByTestId("budget-total-row");
    await expect(row).toContainText("₭200,000", { timeout: 5_000 });

    // Add a second row and enter an amount
    await page.getByTestId("button-add-activity-row").click();
    await page.getByTestId("input-activity-amount-1").fill("300000");

    // Total should update to 500,000
    await expect(row).toContainText("₭500,000");
  });

  test("LAK: total row hides again when all amounts are cleared", async ({
    page,
  }) => {
    await setupMocks(page);
    await openNewTripForm(page);

    await page.getByTestId("input-activity-amount-0").fill("100000");
    await expect(page.getByTestId("budget-total-row")).toBeVisible({
      timeout: 5_000,
    });

    // Clear the only amount — row must disappear
    await page.getByTestId("input-activity-amount-0").fill("");
    await expect(page.getByTestId("budget-total-row")).not.toBeVisible();
  });

  // ── USD / foreign-currency mode ────────────────────────────────────────────

  test("USD: total row shows amount in USD alongside the Kip equivalent", async ({
    page,
  }) => {
    // Provide a live USD rate so the rate field auto-fills to 20,000
    await setupMocks(page, { usdRate: 20_000 });
    await openNewTripForm(page);

    // Switch to USD
    await page.getByTestId("select-budget-currency").click();
    await page.getByRole("option", { name: /USD/ }).click();

    await page.getByTestId("input-activity-amount-0").fill("100");

    const row = page.getByTestId("budget-total-row");
    await expect(row).toBeVisible({ timeout: 5_000 });
    // Foreign-currency display: "{amount} {code}" + "≈ ₭{kip}"
    await expect(row).toContainText("100 USD");
    // 100 × 20,000 = 2,000,000
    await expect(row).toContainText(t.external.approxKip("2,000,000"));
  });

  test("USD: Kip equivalent updates when the exchange rate is changed", async ({
    page,
  }) => {
    await setupMocks(page, { usdRate: 20_000 });
    await openNewTripForm(page);

    await page.getByTestId("select-budget-currency").click();
    await page.getByRole("option", { name: /USD/ }).click();

    await page.getByTestId("input-activity-amount-0").fill("50");

    const row = page.getByTestId("budget-total-row");
    // Initial: 50 × 20,000 = 1,000,000
    await expect(row).toContainText(t.external.approxKip("1,000,000"), {
      timeout: 5_000,
    });

    // Change the rate to 25,000
    await page.getByTestId("input-budget-rate").fill("25000");

    // 50 × 25,000 = 1,250,000
    await expect(row).toContainText(t.external.approxKip("1,250,000"));
  });

  test("USD: Kip equivalent is not shown when the rate field is blank", async ({
    page,
  }) => {
    // No live rates — the USD rate field will be empty after clearing
    await setupMocks(page);
    await openNewTripForm(page);

    await page.getByTestId("select-budget-currency").click();
    await page.getByRole("option", { name: /USD/ }).click();

    // Ensure the rate field is blank
    await page.getByTestId("input-budget-rate").fill("");

    await page.getByTestId("input-activity-amount-0").fill("200");

    const row = page.getByTestId("budget-total-row");
    await expect(row).toBeVisible({ timeout: 5_000 });
    // USD amount must appear
    await expect(row).toContainText("200 USD");
    // No Kip equivalent when rate is zero/blank
    await expect(row).not.toContainText("≈ ₭");
  });

  // ── Split-by-day mode ─────────────────────────────────────────────────────

  test("split-by-day: total sums activities across all day sections", async ({
    page,
  }) => {
    await setupMocks(page);
    await openNewTripForm(page);

    // Set a 3-day trip so the split-by-day toggle appears
    await page.getByTestId("input-external-start-date").fill("2026-08-01");
    await page.getByTestId("input-external-end-date").fill("2026-08-03");

    // Enable split-by-day — the existing row 0 gets dayNumber=1
    const toggle = page.getByTestId("toggle-split-by-day");
    await expect(toggle).toBeVisible({ timeout: 5_000 });
    await toggle.click();

    // Enter an amount for the day-1 activity (row index 0)
    await page.getByTestId("input-activity-amount-0").fill("400000");

    // Add a row for day 2 using the day-specific add button
    await page.getByTestId("button-add-activity-row-day2").click();
    // The new row is pushed to the end of the activities array (index 1)
    await page.getByTestId("input-activity-amount-1").fill("600000");

    const row = page.getByTestId("budget-total-row");
    await expect(row).toBeVisible({ timeout: 5_000 });
    // 400,000 + 600,000 = 1,000,000 — total spans both days
    await expect(row).toContainText("₭1,000,000");
  });
});
