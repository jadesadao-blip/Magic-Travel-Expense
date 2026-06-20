import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { todayString } from "@workspace/dates";
import { toIso } from './helpers';

/**
 * E2E coverage for the exchange log flow on the web trip detail page.
 *
 * These tests target /trips/:id (Vite web app route). In Replit,
 * REPLIT_DEV_DOMAIN resolves to the Vite web app, so no E2E_BASE_URL
 * override is needed.
 *
 * The exchange log section is embedded on the trip detail page (not a
 * separate screen). Interactions use:
 *   btn-add-exchange      — opens the create dialog
 *   exchange-log-dialog   — the create dialog (data-testid on DialogContent)
 *   exchange-log-submit   — save button in both create and edit dialogs
 *   exchange-log-row-${id}        — each row in the log list
 *   exchange-log-edit-btn-${id}   — pencil button (visible on hover)
 *   exchange-log-delete-btn-${id} — trash button (visible on hover)
 *   exchange-log-edit-dialog      — edit dialog (data-testid on DialogContent)
 *
 * Delete uses a two-click confirm approach (no window.confirm dialogs):
 *   click #1 → sets confirming=true (button changes to destructive style)
 *   click #2 → fires the DELETE mutation → row disappears
 *
 * Auth uses the same backend-ticket strategy (signInAs) as the rest of the
 * e2e suite. API seeding uses an absolute API_ORIGIN + Bearer token.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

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
): Promise<{ tripId: number }> {
  const tripName = `Exchange Log E2E ${Date.now()}`;
  const { tripId } = await page.evaluate(
    async ({ token, apiOrigin, tripName, startDate, endDate }) => {
      // Create trip with an advance-cash category so ExchangeLogCard renders
      const res = await fetch(`${apiOrigin}/api/trips`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tripName,
          destination: "Vientiane",
          startDate,
          endDate,
          baseCurrency: "LAK",
          status: "ACTIVE",
          exchangeRates: [{ currency: "USD", rate: 18500 }],
          categories: [{ categoryName: "ເງິນແຮ", allocatedAmount: 500, currency: "USD" }],
        }),
      });
      if (!res.ok) throw new Error(`POST /api/trips failed: ${res.status}`);
      const json = (await res.json()) as { id: number };
      return { tripId: json.id };
    },
    { token, apiOrigin: API_ORIGIN, tripName, startDate: toIso(-5), endDate: toIso(5) },
  );
  return { tripId };
}

async function seedExchangeLog(
  page: Page,
  token: string,
  tripId: number,
  overrides: { fromCurrency?: string; toCurrency?: string } = {},
): Promise<{ logId: number }> {
  const { logId } = await page.evaluate(
    async ({ token, apiOrigin, tripId, exchangeDate, fromCurrency, toCurrency }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/exchange-logs`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          exchangeDate,
          fromCurrency,
          fromAmount: 100,
          toCurrency,
          toAmount: 1_850_000,
          exchangeRate: 18_500,
          notes: null,
        }),
      });
      if (!res.ok)
        throw new Error(
          `POST /api/trips/${tripId}/exchange-logs failed: ${res.status}`,
        );
      const json = (await res.json()) as { id: number };
      return { logId: json.id };
    },
    {
      token,
      apiOrigin: API_ORIGIN,
      tripId,
      exchangeDate: todayString(),
      fromCurrency: overrides.fromCurrency ?? "USD",
      toCurrency: overrides.toCurrency ?? "LAK",
    },
  );
  return { logId };
}

async function deleteTrip(page: Page, token: string, tripId: number): Promise<void> {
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

const STORAGE_STATE_PATH = "/tmp/mobile-exchange-log-storageState.json";

let sharedToken = "";

test.describe("Exchange Log", () => {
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
  // 1. Navigation — the exchange log section is visible on the detail page
  // ---------------------------------------------------------------------------

  test(
    "the exchange log section is visible on the trip detail page and shows the add button",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);

      try {
        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        // The btn-add-exchange button opens the create dialog.
        const addBtn = page.getByTestId("btn-add-exchange");
        await expect(addBtn).toBeVisible({ timeout: 20_000 });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 2. Create — open the dialog, fill amounts, save, row appears
  // ---------------------------------------------------------------------------

  test(
    "opening the add dialog, filling in amounts, and saving creates a new exchange log row",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);

      try {
        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        const addBtn = page.getByTestId("btn-add-exchange");
        await expect(addBtn).toBeVisible({ timeout: 20_000 });
        await addBtn.click();

        // The create dialog should open.
        const dialog = page.getByTestId("exchange-log-dialog");
        await expect(dialog).toBeVisible({ timeout: 10_000 });

        // Fill in the from-amount (USD → LAK defaults are pre-selected).
        await page.getByTestId("input-exchange-from-amount").fill("50");

        // Fill in the exchange rate manually.
        await page.getByTestId("input-exchange-rate").fill("18500");

        // Submit.
        await page.getByTestId("exchange-log-submit").click();

        // Dialog should close after a successful save.
        await expect(dialog).toBeHidden({ timeout: 15_000 });

        // A new exchange log row must appear in the list.
        await expect(page.locator('[data-testid^="exchange-log-row-"]').first()).toBeVisible({ timeout: 15_000 });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 3. Edit — hover to reveal the pencil button, click it, verify edit dialog
  // ---------------------------------------------------------------------------

  test(
    "hovering an exchange log row reveals the edit button; clicking it opens the edit dialog pre-filled",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);
      const { logId } = await seedExchangeLog(page, sharedToken, tripId);

      try {
        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        const logRow = page.getByTestId(`exchange-log-row-${logId}`);
        await expect(logRow).toBeVisible({ timeout: 20_000 });

        // Hover to reveal the action buttons (opacity-0 group-hover:opacity-100).
        await logRow.hover();

        const editBtn = page.getByTestId(`exchange-log-edit-btn-${logId}`);
        await expect(editBtn).toBeVisible({ timeout: 5_000 });
        await editBtn.click();

        // The edit dialog should open.
        const editDialog = page.getByTestId("exchange-log-edit-dialog");
        await expect(editDialog).toBeVisible({ timeout: 10_000 });

        // The from-amount field must be pre-filled with the seeded value.
        await expect(
          page.getByTestId("input-exchange-from-amount"),
        ).toHaveValue("100", { timeout: 5_000 });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 4. Delete — two-click confirm
  // ---------------------------------------------------------------------------

  test(
    "clicking the delete button twice (two-click confirm) removes the exchange log row",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);
      const { logId } = await seedExchangeLog(page, sharedToken, tripId);

      try {
        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        const logRow = page.getByTestId(`exchange-log-row-${logId}`);
        await expect(logRow).toBeVisible({ timeout: 20_000 });

        // Hover to reveal the delete button.
        await logRow.hover();

        const deleteBtn = page.getByTestId(`exchange-log-delete-btn-${logId}`);
        await expect(deleteBtn).toBeVisible({ timeout: 5_000 });

        // First click sets confirming=true (button turns destructive).
        await deleteBtn.click();

        // Second click confirms the delete.
        await deleteBtn.click();

        // Row must disappear after the DELETE resolves.
        await expect(logRow).toBeHidden({ timeout: 15_000 });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 5. Double-submit guard — submit button is disabled while mutation is pending
  // ---------------------------------------------------------------------------

  test(
    "the submit button becomes disabled while a create mutation is in-flight, preventing duplicate POSTs",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);

      try {
        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        // Intercept POST requests to add a delay so we can inspect the button state.
        let postCount = 0;
        await page.route(`**/api/trips/${tripId}/exchange-logs`, async (route) => {
          if (route.request().method() === "POST") {
            postCount++;
            await new Promise<void>((resolve) => setTimeout(resolve, 800));
          }
          await route.continue();
        });

        const addBtn = page.getByTestId("btn-add-exchange");
        await expect(addBtn).toBeVisible({ timeout: 20_000 });
        await addBtn.click();

        const dialog = page.getByTestId("exchange-log-dialog");
        await expect(dialog).toBeVisible({ timeout: 10_000 });

        await page.getByTestId("input-exchange-from-amount").fill("50");
        await page.getByTestId("input-exchange-rate").fill("18500");

        const submitBtn = page.getByTestId("exchange-log-submit");
        await submitBtn.click();

        // Immediately after the first click (while the 800 ms delay is active),
        // the button should be disabled (createMutation.isPending = true).
        await expect(submitBtn).toBeDisabled({ timeout: 2_000 });

        // Wait for the dialog to close (mutation completes).
        await expect(dialog).toBeHidden({ timeout: 15_000 });

        // Only one POST should have reached the server.
        expect(postCount).toBe(1);

        // Exactly one exchange log row appears.
        await expect(page.locator('[data-testid^="exchange-log-row-"]')).toHaveCount(1, { timeout: 10_000 });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 6. Cancel editing — clicking cancel closes the dialog; row stays
  // ---------------------------------------------------------------------------

  test(
    "cancelling the edit dialog leaves the exchange log row intact",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);
      const { logId } = await seedExchangeLog(page, sharedToken, tripId);

      try {
        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        const logRow = page.getByTestId(`exchange-log-row-${logId}`);
        await expect(logRow).toBeVisible({ timeout: 20_000 });

        await logRow.hover();
        const editBtn = page.getByTestId(`exchange-log-edit-btn-${logId}`);
        await expect(editBtn).toBeVisible({ timeout: 5_000 });
        await editBtn.click();

        const editDialog = page.getByTestId("exchange-log-edit-dialog");
        await expect(editDialog).toBeVisible({ timeout: 10_000 });

        // Click the cancel button inside the edit dialog.
        await editDialog.getByText("ຍົກເລີກ").click();

        // Dialog closes; no action taken.
        await expect(editDialog).toBeHidden({ timeout: 5_000 });

        // The row must still be visible.
        await expect(logRow).toBeVisible({ timeout: 5_000 });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );
});
