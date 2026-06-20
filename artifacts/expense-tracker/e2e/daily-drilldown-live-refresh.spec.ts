import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, createTrip, addExpenseViaFab } from "./helpers";

/**
 * E2E regression for Task #878: trip-summary invalidation after EditExpenseModal
 * closes so the BalanceSummaryCard day accordion live-refreshes.
 *
 * The key path under test (ExchangeLogCard.tsx, BalanceSummaryCard):
 *
 *   onOpenChange={(open) => {
 *     if (!open) {
 *       setEditingExpense(null);
 *       queryClient.invalidateQueries({ queryKey: getGetTripSummaryQueryKey(tripId) });
 *     }
 *   }}
 *
 * Without that invalidation the summary query stays stale and the accordion
 * shows the old amount even after a successful save.
 *
 * Structure under test:
 *   data-testid="daily-breakdown"
 *     button[aria-expanded]               ← day toggle (shows day total)
 *     data-testid="daily-row-panel-{n}"   ← expanded expense list
 *       button[aria-label="ແກ້ໄຂ: {desc}"] ← expense row (shows amountLak)
 *
 * NOTE: ExchangeLogCard only renders when the trip has at least one
 * "advance cash" category (name "ເງິນແຮ" or starts with "V.").  A reload
 * after addExpenseViaFab is required so useGetTripSummary re-fetches with the
 * newly created expense data before the daily-breakdown card appears.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "daily-drilldown-live-refresh-clerk-state.json",
);

const TRIP_CATEGORIES = [
  { categoryName: "ເງິນແຮ", allocatedAmount: 2_000_000 },
  { categoryName: "ອາຫານ", allocatedAmount: 5_000_000 },
];

test.describe("Daily drill-down live-refresh after edit", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: undefined });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test("editing an expense amount from the accordion panel updates the panel amount without a page reload", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    const { tripId } = await createTrip(page, {
      prefix: "E2E Drilldown Refresh",
      categories: TRIP_CATEGORIES,
    });

    const description = `Live refresh test ${Date.now()}`;

    try {
      // Add a 60,000 LAK expense (will display as ₭60,000 in the panel).
      await addExpenseViaFab(page, description, "60000", "ອາຫານ");

      await expect(page.getByText(description).first()).toBeVisible({
        timeout: 15_000,
      });

      // Reload so useGetTripSummary picks up the new expense and the
      // daily-breakdown accordion card renders.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await expect(page.getByText(description).first()).toBeVisible({
        timeout: 15_000,
      });

      const dailyBreakdown = page.getByTestId("daily-breakdown");
      await expect(dailyBreakdown).toBeVisible({ timeout: 15_000 });

      // Expand the first day row.
      const toggleBtn = dailyBreakdown
        .locator("button[aria-expanded]")
        .first();
      await expect(toggleBtn).toBeVisible({ timeout: 10_000 });
      await toggleBtn.click();
      await expect(toggleBtn).toHaveAttribute("aria-expanded", "true");

      const panel = page
        .locator("[data-testid^='daily-row-panel-']")
        .first();
      await expect(panel).toBeVisible({ timeout: 10_000 });

      // The panel must show the original amount before the edit.
      await expect(panel.getByText(/60,000/)).toBeVisible({ timeout: 5_000 });

      // Click the expense row inside the panel to open EditExpenseModal.
      const expenseBtn = panel.getByRole("button", {
        name: `ແກ້ໄຂ: ${description}`,
      });
      await expect(expenseBtn).toBeVisible({ timeout: 5_000 });
      await expenseBtn.click();

      // EditExpenseModal must open in edit mode.
      await expect(page.getByText("ແກ້ໄຂລາຍຈ່າຍ")).toBeVisible({
        timeout: 10_000,
      });

      const saveButton = page.getByTestId("button-save-expense");
      await expect(saveButton).toBeVisible();

      // Change the amount from 60,000 to 90,000 (large enough delta to be
      // visually distinct; same category so no sub-picker is triggered).
      const amountInput = page.getByTestId("input-amount");
      await amountInput.clear();
      await amountInput.fill("90000");

      await saveButton.click();

      // Modal must close on success.
      await expect(saveButton).toBeHidden({ timeout: 20_000 });

      // KEY ASSERTION: the panel must now show the new amount WITHOUT a page
      // reload.  This passes only if the getGetTripSummaryQueryKey invalidation
      // in BalanceSummaryCard.onOpenChange triggers a re-fetch.
      await expect(panel.getByText(/90,000/)).toBeVisible({ timeout: 15_000 });

      // The old amount must no longer appear in the panel.
      await expect(panel.getByText(/60,000/)).toBeHidden({ timeout: 5_000 });

      // The day-row toggle button total must also reflect the updated amount.
      await expect(toggleBtn).toContainText("90,000", { timeout: 10_000 });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("editing an expense description from the accordion panel updates the panel without a page reload", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    const { tripId } = await createTrip(page, {
      prefix: "E2E Drilldown Refresh Desc",
      categories: TRIP_CATEGORIES,
    });

    const originalDesc = `Original desc ${Date.now()}`;
    const updatedDesc = `Updated desc ${Date.now()}`;

    try {
      await addExpenseViaFab(page, originalDesc, "45000", "ອາຫານ");

      await expect(page.getByText(originalDesc).first()).toBeVisible({
        timeout: 15_000,
      });

      // Reload so the daily-breakdown card appears.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await expect(page.getByText(originalDesc).first()).toBeVisible({
        timeout: 15_000,
      });

      const dailyBreakdown = page.getByTestId("daily-breakdown");
      await expect(dailyBreakdown).toBeVisible({ timeout: 15_000 });

      // Expand the first day row.
      const toggleBtn = dailyBreakdown
        .locator("button[aria-expanded]")
        .first();
      await toggleBtn.click();
      await expect(toggleBtn).toHaveAttribute("aria-expanded", "true");

      const panel = page
        .locator("[data-testid^='daily-row-panel-']")
        .first();
      await expect(panel).toBeVisible({ timeout: 10_000 });

      // Original description must be visible inside the accordion panel.
      await expect(panel.getByText(originalDesc)).toBeVisible({
        timeout: 5_000,
      });

      // Open EditExpenseModal from the panel.
      await panel
        .getByRole("button", { name: `ແກ້ໄຂ: ${originalDesc}` })
        .click();

      await expect(page.getByText("ແກ້ໄຂລາຍຈ່າຍ")).toBeVisible({
        timeout: 10_000,
      });

      const saveButton = page.getByTestId("button-save-expense");
      await expect(saveButton).toBeVisible();

      await page.getByTestId("input-description").fill(updatedDesc);
      await saveButton.click();

      // Modal closes on success.
      await expect(saveButton).toBeHidden({ timeout: 20_000 });

      // KEY ASSERTION: updated description appears in the accordion panel
      // without a page reload.
      await expect(panel.getByText(updatedDesc)).toBeVisible({
        timeout: 15_000,
      });
      await expect(panel.getByText(originalDesc)).toBeHidden({
        timeout: 5_000,
      });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});
