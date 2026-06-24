import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, createTrip, addExpenseViaFab } from "./helpers";

/**
 * E2E coverage: tapping an expense row inside the daily drill-down accordion
 * in ExchangeLogCard opens EditExpenseModal pre-filled with the correct values.
 *
 * Structure under test (ExchangeLogCard, inside the trip detail page):
 *   data-testid="daily-breakdown"
 *     data-testid="daily-row-{n}"
 *       button[aria-expanded]           ← day toggle
 *     data-testid="daily-row-panel-{n}" ← expanded expense list
 *       button[aria-label="ແກ້ໄຂ: {description}"]  ← expense row (no explicit testid)
 *
 * NOTE: ExchangeLogCard only renders when the trip has at least one
 * "advance cash" category (name "ເງິນແຮ" or starts with "V.").  Tests
 * must include such a category or the `daily-breakdown` element will
 * never appear in the DOM.
 *
 * NOTE: A page reload after addExpenseViaFab is required so useGetTripSummary
 * re-fetches with the new expense data and the daily-breakdown card appears.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.  A single sign-in is
 * performed in beforeAll and reused across tests via storageState.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "daily-drilldown-tap-edit-clerk-state.json",
);

const TRIP_CATEGORIES = [
  { categoryName: "ເງິນແຮ", allocatedAmount: 2_000_000 },
  { categoryName: "ອາຫານ", allocatedAmount: 5_000_000 },
];

test.describe("Daily drill-down tap-to-edit", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test("clicking an expense row in the expanded day panel opens EditExpenseModal pre-filled with the correct description", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    const { tripId } = await createTrip(page, {
      prefix: "E2E Daily Tap Edit",
      categories: TRIP_CATEGORIES,
    });

    const description = `Drill-down tap test ${Date.now()}`;

    try {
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

      // Find the first day's toggle button and expand it.
      const toggleBtn = dailyBreakdown
        .locator("button[aria-expanded]")
        .first();
      await expect(toggleBtn).toBeVisible({ timeout: 10_000 });
      await expect(toggleBtn).toHaveAttribute("aria-expanded", "false");

      await toggleBtn.click();

      await expect(toggleBtn).toHaveAttribute("aria-expanded", "true");

      // The panel should now be visible.
      const panel = page
        .locator("[data-testid^='daily-row-panel-']")
        .first();
      await expect(panel).toBeVisible({ timeout: 10_000 });

      // Click the expense row inside the panel.  The row button carries
      // aria-label="ແກ້ໄຂ: {description}" (no explicit data-testid).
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

      // Description field must be pre-filled with the seeded value.
      await expect(page.getByTestId("input-description")).toHaveValue(
        description,
      );

      // Close without saving.
      await page.keyboard.press("Escape");
      await expect(saveButton).toBeHidden({ timeout: 10_000 });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("EditExpenseModal opened from the drill-down panel saves changes and reflects them in the timeline", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    const { tripId } = await createTrip(page, {
      prefix: "E2E Daily Tap Save",
      categories: TRIP_CATEGORIES,
    });

    const originalDescription = `Original drill-down ${Date.now()}`;
    const updatedDescription = `Updated drill-down ${Date.now()}`;

    try {
      await addExpenseViaFab(page, originalDescription, "50000", "ອາຫານ");

      await expect(page.getByText(originalDescription).first()).toBeVisible({
        timeout: 15_000,
      });

      // Reload so the daily-breakdown card shows the new expense.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await expect(page.getByText(originalDescription).first()).toBeVisible({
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

      // Click the expense row to open the edit modal.
      await panel
        .getByRole("button", { name: `ແກ້ໄຂ: ${originalDescription}` })
        .click();

      await expect(page.getByText("ແກ້ໄຂລາຍຈ່າຍ")).toBeVisible({
        timeout: 10_000,
      });

      const saveButton = page.getByTestId("button-save-expense");
      await expect(saveButton).toBeVisible();

      // Edit the description.
      await page.getByTestId("input-description").fill(updatedDescription);

      await saveButton.click();

      // Modal closes on success.
      await expect(saveButton).toBeHidden({ timeout: 45_000 });

      // The updated description should now appear in the timeline.
      await expect(
        page.getByText(updatedDescription).first(),
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(originalDescription)).toBeHidden();
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});
