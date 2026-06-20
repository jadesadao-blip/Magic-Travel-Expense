import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, createTrip, addExpenseViaFab } from "./helpers";

/**
 * E2E coverage for the daily expense drill-down accordion in ExchangeLogCard.
 *
 * DOM structure inside `daily-breakdown`:
 *   <div data-testid="daily-row-{n}">          ← wrapper (no aria-expanded)
 *     <button aria-expanded={bool}>            ← toggle button (aria-expanded HERE)
 *       ...
 *     </button>
 *     {isExpanded && (
 *       <div data-testid="daily-row-panel-{n}"> ← expense list panel
 *
 * Tests therefore target `button[aria-expanded]` for expand/collapse interactions
 * and assertions, NOT the wrapper div.
 *
 * IMPORTANT: ExchangeLogCard (which contains the daily breakdown) only renders
 * when the trip has at least one "advance cash" category — a category whose
 * name is "ເງິນແຮ" or starts with "V." (`isAdvanceCash()` in detail.tsx).
 * Tests must include such a category or the `daily-breakdown` element will
 * never appear in the DOM.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.  A single sign-in is
 * performed in beforeAll and reused across tests via storageState.
 *
 * NOTE on `storageState: undefined` in beforeAll:
 *   `test.use({ storageState })` is inherited by `browser.newContext()` even
 *   inside beforeAll.  Passing `{ storageState: undefined }` overrides it so
 *   the context is created without trying to read a file that doesn't exist
 *   yet on the first run.
 *
 * NOTE on page reload after addExpenseViaFab:
 *   The FAB modal does not invalidate `useGetTripSummary`, so BalanceSummaryCard
 *   would otherwise see `days: []` from its initial mount and return null.
 *   A full page reload forces React Query to re-fetch with the new expense data.
 *   (A follow-up task exists to fix this cache coherence issue at source.)
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "daily-drilldown-clerk-state.json",
);

const TRIP_CATEGORIES = [
  { categoryName: "ເງິນແຮ", allocatedAmount: 2_000_000 },
  { categoryName: "ອາຫານ", allocatedAmount: 5_000_000 },
];

test.describe("Daily expense drill-down", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: undefined });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test("clicking a day row expands its expense list and clicking again collapses it", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    const { tripId } = await createTrip(page, {
      prefix: "E2E Daily Drilldown",
      categories: TRIP_CATEGORIES,
    });

    try {
      const description = `Daily drill-down ${Date.now()}`;
      await addExpenseViaFab(page, description, "75000", "ອາຫານ");

      await expect(page.getByText(description).first()).toBeVisible({
        timeout: 15_000,
      });

      // Reload so useGetTripSummary re-fetches with the newly created expense.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      // Wait for the expense list to confirm data is loaded.
      await expect(page.getByText(description).first()).toBeVisible({
        timeout: 15_000,
      });

      const dailyBreakdown = page.getByTestId("daily-breakdown");
      await expect(dailyBreakdown).toBeVisible({ timeout: 15_000 });

      // The toggle button is the <button aria-expanded={...}> inside the row
      // wrapper div. The wrapper div itself does NOT carry aria-expanded.
      const toggleBtn = dailyBreakdown
        .locator("button[aria-expanded]")
        .first();
      await expect(toggleBtn).toBeVisible({ timeout: 10_000 });
      await expect(toggleBtn).toHaveAttribute("aria-expanded", "false");

      await toggleBtn.click();

      await expect(toggleBtn).toHaveAttribute("aria-expanded", "true");

      const panel = page
        .locator("[data-testid^='daily-row-panel-']")
        .first();
      await expect(panel).toBeVisible({ timeout: 10_000 });

      await expect(panel.getByText(description)).toBeVisible();
      await expect(panel.getByText(/₭/).first()).toBeVisible();

      await toggleBtn.click();

      await expect(toggleBtn).toHaveAttribute("aria-expanded", "false");
      await expect(panel).toBeHidden({ timeout: 5_000 });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("multiple expenses on the same day all appear inside the expanded panel", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    const { tripId } = await createTrip(page, {
      prefix: "E2E Daily Drilldown Multi",
      categories: TRIP_CATEGORIES,
    });

    try {
      const ts = Date.now();
      const descA = `Expense A ${ts}`;
      const descB = `Expense B ${ts}`;

      await addExpenseViaFab(page, descA, "100000", "ອາຫານ");
      await expect(page.getByText(descA).first()).toBeVisible({
        timeout: 15_000,
      });

      await addExpenseViaFab(page, descB, "200000", "ອາຫານ");
      await expect(page.getByText(descB).first()).toBeVisible({
        timeout: 15_000,
      });

      // Reload so useGetTripSummary re-fetches with both expenses.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await expect(page.getByText(descA).first()).toBeVisible({
        timeout: 15_000,
      });

      const dailyBreakdown = page.getByTestId("daily-breakdown");
      await expect(dailyBreakdown).toBeVisible({ timeout: 15_000 });

      const toggleBtn = dailyBreakdown
        .locator("button[aria-expanded]")
        .first();
      await expect(toggleBtn).toHaveAttribute("aria-expanded", "false");

      await toggleBtn.click();

      await expect(toggleBtn).toHaveAttribute("aria-expanded", "true");

      const panel = page
        .locator("[data-testid^='daily-row-panel-']")
        .first();
      await expect(panel).toBeVisible({ timeout: 10_000 });

      await expect(panel.getByText(descA)).toBeVisible();
      await expect(panel.getByText(descB)).toBeVisible();
      await expect(panel.getByText(/₭/).first()).toBeVisible();
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});
