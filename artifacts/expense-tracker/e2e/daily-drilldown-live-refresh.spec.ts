import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, createTrip, addExpenseViaFab, toIso } from "./helpers";

/**
 * Intercept GET /api/live-rate and return an instant fake rate of 16 500 so
 * the exchange form auto-fills predictably without any real network call.
 */
async function mockLiveRateAt16500(page: Parameters<typeof createTrip>[0]) {
  await page.route("**/api/live-rate**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ rate: 16_500, fetchedAt: Date.now() }),
    }),
  );
}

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
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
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
      await expect(saveButton).toBeHidden({ timeout: 45_000 });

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
      await expect(saveButton).toBeHidden({ timeout: 45_000 });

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

/**
 * E2E regression: settlement preview (ຍອດຄົງເຫຼືອ) live-refresh after an expense
 * edit closes EditExpenseModal.
 *
 * The path under test (ExchangeLogCard.tsx, BalanceSummaryCard):
 *
 *   onOpenChange={(open) => {
 *     if (!open) {
 *       setEditingExpense(null);
 *       queryClient.invalidateQueries({ queryKey: getGetTripSummaryQueryKey(tripId) });
 *       queryClient.invalidateQueries({ queryKey: getGetSettlementPreviewQueryKey(tripId) });
 *     }
 *   }}
 *
 * Without the getGetSettlementPreviewQueryKey invalidation the settlement preview
 * stays stale after an edit and the spent/remaining FCY figures show the old values
 * until the user reloads the page.
 *
 * Setup:
 *   1. Create a trip (DRAFT) with "ເງິນແຮ" + "ອາຫານ" categories so ExchangeLogCard renders.
 *   2. ACTIVE-ify the trip (exchange-log endpoint requires ACTIVE status).
 *   3. Create an OUT exchange log (USD → LAK) via API so the settlement preview has
 *      non-zero advance_fcy, making the FCY settlement row visible.
 *   4. Add a LAK expense (60 000) so spent_fcy = 60 000, remaining_fcy = 1 590 000.
 *   5. Reload so the settlement card appears.
 *   6. Open EditExpenseModal from the accordion, change 60 000 → 90 000.
 *   7. Assert spent_fcy and remaining_fcy update (90 000 / 1 560 000) WITHOUT a reload.
 */

const SETTLEMENT_STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "settlement-live-refresh-clerk-state.json",
);

const SETTLEMENT_TRIP_CATEGORIES = [
  { categoryName: "ເງິນແຮ", allocatedAmount: 2_000_000 },
  { categoryName: "ອາຫານ", allocatedAmount: 5_000_000 },
];

// Exchange log: 100 USD → 1 650 000 LAK  (rate = 16 500)
const EXCHANGE_LOG_BODY = {
  direction: "OUT",
  exchangeDate: toIso(0).split("T")[0],
  fromCurrency: "USD",
  fromAmount: 100,
  toCurrency: "LAK",
  toAmount: 1_650_000,
  exchangeRate: 16_500,
};

test.describe("Settlement preview live-refresh after expense edit", () => {
  test.use({ storageState: SETTLEMENT_STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: SETTLEMENT_STORAGE_STATE_PATH });
    await context.close();
  });

  test("editing an expense updates settlement-spent-fcy and settlement-remaining-fcy without a page reload", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    const { tripId } = await createTrip(page, {
      prefix: "E2E Settlement Refresh",
      categories: SETTLEMENT_TRIP_CATEGORIES,
    });

    const description = `Settlement refresh test ${Date.now()}`;

    try {
      // Activate the trip so exchange-log creation is permitted.
      const activateRes = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
        status: "ACTIVE",
      });
      expect(activateRes.status).toBe(200);

      // Create an OUT exchange log (USD → LAK) so the FCY settlement row appears.
      const logRes = await apiFetch(page, "POST", `/trips/${tripId}/exchange-logs`, EXCHANGE_LOG_BODY);
      expect(logRes.status).toBe(201);

      // Add a 60 000 LAK expense (spent_fcy starts at 60 000).
      await addExpenseViaFab(page, description, "60000", "ອາຫານ");

      await expect(page.getByText(description).first()).toBeVisible({
        timeout: 15_000,
      });

      // Reload so useGetTripSummary and useGetSettlementPreview pick up the new
      // expense and the settlement card appears.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await expect(page.getByText(description).first()).toBeVisible({
        timeout: 15_000,
      });

      // Settlement card (ຍອດຄົງເຫຼືອ) must be visible — it renders because
      // advance_fcy = 1 650 000 > 0 from the OUT exchange log.
      const settlementCard = page.getByTestId("settlement-card");
      await expect(settlementCard).toBeVisible({ timeout: 15_000 });

      // FCY settlement row: confirm initial spent and remaining figures.
      const spentEl = page.getByTestId("settlement-spent-fcy");
      const remainingEl = page.getByTestId("settlement-remaining-fcy");

      await expect(spentEl).toBeVisible({ timeout: 10_000 });
      await expect(spentEl).toContainText("60,000");
      await expect(remainingEl).toContainText("1,590,000");

      // Expand the daily-breakdown accordion so we can open the expense edit modal.
      const dailyBreakdown = page.getByTestId("daily-breakdown");
      await expect(dailyBreakdown).toBeVisible({ timeout: 10_000 });

      const toggleBtn = dailyBreakdown
        .locator("button[aria-expanded]")
        .first();
      await expect(toggleBtn).toBeVisible({ timeout: 10_000 });
      await toggleBtn.click();
      await expect(toggleBtn).toHaveAttribute("aria-expanded", "true");

      const panel = page.locator("[data-testid^='daily-row-panel-']").first();
      await expect(panel).toBeVisible({ timeout: 10_000 });

      // Open EditExpenseModal via the accordion expense button.
      const expenseBtn = panel.getByRole("button", {
        name: `ແກ້ໄຂ: ${description}`,
      });
      await expect(expenseBtn).toBeVisible({ timeout: 5_000 });
      await expenseBtn.click();

      await expect(page.getByText("ແກ້ໄຂລາຍຈ່າຍ")).toBeVisible({
        timeout: 10_000,
      });

      const saveButton = page.getByTestId("button-save-expense");
      await expect(saveButton).toBeVisible();

      // Change the amount from 60 000 to 90 000.
      const amountInput = page.getByTestId("input-amount");
      await amountInput.clear();
      await amountInput.fill("90000");

      await saveButton.click();

      // Modal must close on success.
      await expect(saveButton).toBeHidden({ timeout: 45_000 });

      // KEY ASSERTION: settlement-spent-fcy must update to 90 000 and
      // settlement-remaining-fcy must update to 1 560 000 WITHOUT a page reload.
      // This passes only if getGetSettlementPreviewQueryKey is invalidated in
      // BalanceSummaryCard.onOpenChange alongside getGetTripSummaryQueryKey.
      await expect(spentEl).toContainText("90,000", { timeout: 15_000 });
      await expect(remainingEl).toContainText("1,560,000", { timeout: 15_000 });

      // Sanity: old spent figure must no longer appear.
      await expect(spentEl).not.toContainText("60,000");
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});

/**
 * E2E regression: settlement preview (ຍອດຄົງເຫຼືອ) live-refresh when an
 * exchange log entry is CREATED or DELETED via the ExchangeLogCard UI.
 *
 * Path under test (ExchangeLogCard.tsx):
 *
 *   const invalidate = () => {
 *     queryClient.invalidateQueries({ queryKey: getListExchangeLogsQueryKey(tripId) });
 *     queryClient.invalidateQueries({ queryKey: getGetSettlementPreviewQueryKey(tripId) });
 *   };
 *   // called after onSave() (AddExchangeForm) and onDeleted() (ExchangeLogEntry)
 *
 * Without the getGetSettlementPreviewQueryKey invalidation the settlement card
 * stays stale (advance_fcy = 0) after a log is created, and remains visible
 * (advance_fcy > 0) after a log is deleted — until the user manually reloads.
 *
 * Setup:
 *   1. Create a DRAFT trip with "ເງິນແຮ" + "ອາຫານ" categories and activate it
 *      (exchange-log endpoint requires ACTIVE status).
 *   2. Navigate to the trip detail page.
 *   3. Open the add-exchange dialog and create an OUT log (100 USD → 1 650 000 LAK
 *      at a mocked live rate of 16 500).
 *   4. Assert settlement-advance-fcy = 1 650 000 WITHOUT a page reload.
 *   5. Delete the log entry via the two-click confirm flow in ExchangeLogEntry.
 *   6. Assert the FCY settlement row (settlement-fcy-code) disappears WITHOUT
 *      a page reload.
 */

const EXCHANGE_LOG_REFRESH_STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "exchange-log-refresh-clerk-state.json",
);

const EXCHANGE_LOG_REFRESH_TRIP_CATEGORIES = [
  { categoryName: "ເງິນແຮ", allocatedAmount: 2_000_000 },
  { categoryName: "ອາຫານ", allocatedAmount: 5_000_000 },
];

test.describe("Settlement preview live-refresh when exchange log is added or deleted", () => {
  test.use({ storageState: EXCHANGE_LOG_REFRESH_STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: EXCHANGE_LOG_REFRESH_STORAGE_STATE_PATH });
    await context.close();
  });

  test("creating an OUT exchange log shows advance_fcy in settlement card; deleting it removes the FCY row — both without a page reload", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    // Mock the live rate before any navigation so the form gets an instant
    // predictable rate of 16 500 (100 USD × 16 500 = 1 650 000 LAK).
    await mockLiveRateAt16500(page);

    const { tripId, tripName } = await createTrip(page, {
      prefix: "E2E ExchLog Refresh",
      categories: EXCHANGE_LOG_REFRESH_TRIP_CATEGORIES,
      navigate: false,
    });

    try {
      // Activate the trip so the exchange-log endpoint accepts requests.
      const activateRes = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
        status: "ACTIVE",
      });
      expect(activateRes.status).toBe(200);

      // Navigate to the trip detail page. ExchangeLogCard renders because the
      // trip has an "ເງິນແຮ" (advance cash) category.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: tripName })).toBeVisible({
        timeout: 15_000,
      });

      // Before any exchange log exists, the FCY settlement row must be absent
      // (advance_fcy = 0 → the conditional `{view.advanceFcy > 0}` block hides it).
      await expect(page.getByTestId("settlement-fcy-code")).toBeHidden();

      // ── STEP 1: Create an OUT exchange log via the UI ─────────────────────

      await page.getByTestId("btn-add-exchange").click();
      await expect(page.getByTestId("exchange-log-dialog")).toBeVisible({
        timeout: 5_000,
      });

      const dialog = page.getByTestId("exchange-log-dialog");

      // The form defaults to OUT direction (USD → VND). Change toCurrency to
      // LAK. The dialog contains: 3 date selects, fromCurrency select, toCurrency
      // select — indices 0–4.
      await dialog.locator("select").nth(4).selectOption("LAK");

      // Fill the from-amount (100 USD).
      await dialog.getByTestId("input-exchange-from-amount").fill("100");

      // Wait for the mocked live-rate hint to appear, confirming the rate field
      // has been auto-filled with 16 500 by the mock.
      await expect(dialog.getByTestId("exchange-rate-hint")).toBeVisible({
        timeout: 10_000,
      });

      // Submit the exchange log.
      await dialog.getByTestId("exchange-log-submit").click();

      // The dialog must close after a successful save.
      await expect(page.getByTestId("exchange-log-dialog")).toBeHidden({
        timeout: 15_000,
      });

      // KEY ASSERTION (create): settlement-fcy-code row must now appear and
      // settlement-advance-fcy must show 1 650 000 WITHOUT a page reload.
      // This passes only if invalidate() in onSave() triggers a
      // getGetSettlementPreviewQueryKey refetch that BalanceSummaryCard picks up.
      const fcyRow = page.getByTestId("settlement-fcy-code");
      await expect(fcyRow).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("settlement-advance-fcy")).toContainText(
        "1,650,000",
        { timeout: 15_000 },
      );

      // ── STEP 2: Delete the exchange log via the UI ────────────────────────

      // Find the first exchange-log row to locate its id-suffixed delete button.
      const logRow = page.locator("[data-testid^='exchange-log-row-']").first();
      await expect(logRow).toBeVisible({ timeout: 10_000 });

      // Hover over the row to reveal the opacity-0 delete button via
      // the CSS `group-hover:opacity-100` rule, then click normally.
      await logRow.hover();
      const deleteBtn = page.locator("[data-testid^='exchange-log-delete-btn-']").first();
      await expect(deleteBtn).toBeVisible({ timeout: 5_000 });

      // First click: sets confirming=true (button turns red / "ຄລິກອີກຄັ້ງ…").
      await deleteBtn.click();

      // After the first click React sets confirming=true, which makes the cancel
      // button (exchange-log-cancel-delete-*) appear. Wait for it so we know the
      // state update has been flushed before the second click.
      await expect(
        page.locator("[data-testid^='exchange-log-cancel-delete-']").first(),
      ).toBeVisible({ timeout: 5_000 });

      // Second click on the delete button: executes the actual delete mutation.
      await deleteBtn.click();

      // The log row must disappear from the list.
      await expect(logRow).toBeHidden({ timeout: 15_000 });

      // KEY ASSERTION (delete): settlement-fcy-code row must disappear WITHOUT
      // a page reload. advance_fcy returns to 0 after the log is removed, so
      // BalanceSummaryCard's `{view.advanceFcy > 0}` conditional unmounts the row.
      // This passes only if invalidate() in onDeleted() triggers the refetch.
      await expect(fcyRow).toBeHidden({ timeout: 15_000 });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});

/**
 * E2E regression: settlement preview (ຍອດຄົງເຫຼືອ) live-refresh when an
 * existing exchange log entry is EDITED via the ExchangeLogEntry pencil button.
 *
 * Path under test (ExchangeLogCard.tsx):
 *
 *   const invalidate = () => {
 *     queryClient.invalidateQueries({ queryKey: getListExchangeLogsQueryKey(tripId) });
 *     queryClient.invalidateQueries({ queryKey: getGetSettlementPreviewQueryKey(tripId) });
 *   };
 *   // called in ExchangeLogEntry.onEdited() which EditExchangeForm invokes after
 *   // a successful PATCH /trips/:id/exchange-logs/:logId
 *
 * Without the getGetSettlementPreviewQueryKey invalidation after an edit, the
 * settlement card shows stale advance_fcy until the user manually reloads the
 * page.
 *
 * Setup:
 *   1. Create a DRAFT trip with "ເງິນແຮ" + "ອາຫານ" categories and activate it.
 *   2. Seed an OUT exchange log via API: 100 USD → 1 650 000 LAK at 16 500.
 *   3. Navigate to the trip detail page.
 *   4. Assert settlement-advance-fcy = 1 650 000 (initial state).
 *   5. Open the edit dialog by hovering the log row and clicking the pencil.
 *   6. Change fromAmount 100 → 200 USD (keep rate = 16 500 → toAmount = 3 300 000 LAK).
 *   7. Save and assert settlement-advance-fcy = 3 300 000 WITHOUT a page reload.
 */

const EXCHANGE_LOG_EDIT_REFRESH_STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "exchange-log-edit-refresh-clerk-state.json",
);

const EXCHANGE_LOG_EDIT_REFRESH_TRIP_CATEGORIES = [
  { categoryName: "ເງິນແຮ", allocatedAmount: 2_000_000 },
  { categoryName: "ອາຫານ", allocatedAmount: 5_000_000 },
];

test.describe("Settlement preview live-refresh when exchange log is edited", () => {
  test.use({ storageState: EXCHANGE_LOG_EDIT_REFRESH_STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: EXCHANGE_LOG_EDIT_REFRESH_STORAGE_STATE_PATH });
    await context.close();
  });

  test("editing an exchange log fromAmount updates settlement-advance-fcy without a page reload", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    // Mock the live rate so the edit form auto-fills deterministically at 16 500.
    await mockLiveRateAt16500(page);

    const { tripId, tripName } = await createTrip(page, {
      prefix: "E2E ExchLog Edit Refresh",
      categories: EXCHANGE_LOG_EDIT_REFRESH_TRIP_CATEGORIES,
      navigate: false,
    });

    try {
      // Activate the trip so the exchange-log endpoint accepts requests.
      const activateRes = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
        status: "ACTIVE",
      });
      expect(activateRes.status).toBe(200);

      // Seed an OUT exchange log: 100 USD → 1 650 000 LAK at 16 500.
      const logRes = await apiFetch<{ id: number }>(
        page,
        "POST",
        `/trips/${tripId}/exchange-logs`,
        {
          direction: "OUT",
          exchangeDate: toIso(0).split("T")[0],
          fromCurrency: "USD",
          fromAmount: 100,
          toCurrency: "LAK",
          toAmount: 1_650_000,
          exchangeRate: 16_500,
        },
      );
      expect(logRes.status).toBe(201);

      // Navigate to the trip detail page.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: tripName })).toBeVisible({
        timeout: 15_000,
      });

      // The FCY settlement row must be visible and show the seeded advance amount.
      const fcyRow = page.getByTestId("settlement-fcy-code");
      await expect(fcyRow).toBeVisible({ timeout: 15_000 });
      const advanceFcyEl = page.getByTestId("settlement-advance-fcy");
      await expect(advanceFcyEl).toContainText("1,650,000", { timeout: 15_000 });

      // ── EDIT the exchange log via the UI ─────────────────────────────────

      // Hover over the log row to reveal the opacity-0 edit pencil button.
      const logRow = page.locator("[data-testid^='exchange-log-row-']").first();
      await expect(logRow).toBeVisible({ timeout: 10_000 });
      await logRow.hover();

      const editBtn = page.locator("[data-testid^='exchange-log-edit-btn-']").first();
      await expect(editBtn).toBeVisible({ timeout: 5_000 });
      await editBtn.click();

      // The edit dialog must open.
      const editDialog = page.getByTestId("exchange-log-edit-dialog");
      await expect(editDialog).toBeVisible({ timeout: 10_000 });

      // Change fromAmount from 100 to 200 USD.
      // At rate 16 500 the new toAmount = 200 × 16 500 = 3 300 000 LAK.
      const fromInput = editDialog.getByTestId("input-exchange-from-amount");
      await fromInput.clear();
      await fromInput.fill("200");

      // Keep the rate at 16 500 (the mock returns this, and the field is pre-filled).
      // Override explicitly so the test is not sensitive to autofill timing.
      await editDialog.getByTestId("input-exchange-rate").fill("16500");

      // Confirm the derived received amount reflects the new values before saving.
      await expect(editDialog.getByTestId("exchange-received-amount")).toContainText(
        "3,300,000",
        { timeout: 5_000 },
      );

      // Save the edit.
      await editDialog.getByTestId("exchange-log-submit").click();

      // The edit dialog must close on success.
      await expect(editDialog).toBeHidden({ timeout: 15_000 });

      // KEY ASSERTION: settlement-advance-fcy must update to 3 300 000 WITHOUT
      // a page reload.  This passes only if onEdited() → invalidate() triggers
      // a getGetSettlementPreviewQueryKey refetch that BalanceSummaryCard picks up.
      await expect(advanceFcyEl).toContainText("3,300,000", { timeout: 15_000 });

      // Sanity: the old advance amount must no longer appear.
      await expect(advanceFcyEl).not.toContainText("1,650,000");
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});
