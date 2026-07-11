import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, createTrip, openAddExpenseModal, addExpenseViaFab } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage for the no-rate guard in ExpenseEntryModal and EditExpenseModal.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The no-rate guard prevents saving an expense in a foreign currency when the
 * trip has no configured exchange rate for that currency.  Without a rate, the
 * modal falls back to a 1:1 conversion and silently corrupts trip totals.
 *
 * The guard is triggered via the receipt-scan path: when the AI scanner returns
 * a currency that is absent from the trip's exchange rates, `applyCurrency` is
 * called with that value, the currency state is set to it (bypassing the
 * filtered dropdown), and `noRateForCurrency` becomes true.  This is the only
 * normal-flow path that can set a no-rate currency — the dropdown itself only
 * offers currencies with resolvable rates.
 *
 * Strategy
 * ─────────
 * For each modal we:
 *   1. Intercept `POST /api/ai/scan-receipt` with page.route() to return a
 *      currency (JPY) that has no rate in the LAK-only test trip.
 *   2. Upload a receipt image, which triggers upload → scan → currency = JPY.
 *   3. Assert that data-testid="no-rate-warning" becomes visible.
 *   4. Click Save and assert the modal does NOT close (Save button stays visible).
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "no-rate-block-clerk-state.json",
);

// Minimal valid 1×1 PNG — just enough to pass the file-type check in the
// upload handler and trigger the subsequent scan call.
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * Intercept the AI scan endpoint so it returns a currency (JPY) that is not
 * configured in the test trip.  The scan result also carries an amount and
 * merchant so the modal pre-fills those fields — but the unknown currency is
 * all that matters for the no-rate guard.
 */
async function stubScanWithUnknownCurrency(page: Parameters<typeof apiFetch>[0]): Promise<void> {
  await page.route("**/api/ai/scan-receipt", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ amount: 5000, currency: "jpy", merchant: "Tokyo Store" }),
    }),
  );
}

test.describe("No-rate block", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test("ExpenseEntryModal shows inline no-rate warning and blocks Save when scan returns an unrated currency", async ({
    page,
  }) => {
    await stubScanWithUnknownCurrency(page);

    // Create a LAK-only trip — no exchange rates, so JPY returned by the scan
    // will have no rate and trigger the guard.
    const { tripId } = await createTrip(page, {
      prefix: "No-Rate Entry E2E",
      categories: [{ categoryName: "ອາຫານ", allocatedAmount: 5_000_000 }],
      navigate: true,
    });

    try {
      await openAddExpenseModal(page);

      // Upload a receipt image through the hidden file input.  This triggers
      // the presigned-URL request, the file upload, and then the stubbed scan
      // which returns { currency: "jpy" }.  applyCurrency("JPY") is called
      // internally, setting currency to a value absent from the trip's rates.
      await page.getByTestId("input-receipt-file").setInputFiles({
        name: "receipt.png",
        mimeType: "image/png",
        buffer: PNG_1X1,
      });

      const dialog = page.getByRole("dialog");

      // The inline warning must appear once the scan resolves and sets
      // currency to JPY (which has no rate in this trip).
      await expect(dialog.getByTestId("no-rate-warning")).toBeVisible({
        timeout: 45_000,
      });

      // Pick a category so the form would otherwise be ready to submit.
      await page.getByTestId("select-category").click();
      await page.getByRole("option").first().click();

      // Click Save — the guard must fire and keep the modal open.
      const saveButton = page.getByTestId("button-save-expense");
      await saveButton.click();

      // If Save were allowed, the button would be hidden (modal closed).
      // Asserting it is still visible confirms the guard blocked the submit.
      await expect(saveButton).toBeVisible({ timeout: 5_000 });

      // The inline warning must still be present (guard did not clear it).
      await expect(dialog.getByTestId("no-rate-warning")).toBeVisible();

      await page.keyboard.press("Escape");
    } finally {
      try {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      } catch {
        // context may be closed after a test failure — ignore cleanup error
      }
    }
  });

  test("EditExpenseModal shows inline no-rate warning and blocks Save when scan returns an unrated currency", async ({
    page,
  }) => {
    const { tripId } = await createTrip(page, {
      prefix: "No-Rate Edit E2E",
      categories: [{ categoryName: "ອາຫານ", allocatedAmount: 5_000_000 }],
      navigate: true,
    });

    try {
      // Create an initial expense (LAK) so there is a row to click in the timeline.
      await addExpenseViaFab(page, `No-rate edit test ${Date.now()}`, "100000");

      const timeline = await apiFetch<
        Array<{ expenses: Array<{ id: number }> }>
      >(page, "GET", `/trips/${tripId}/timeline`);
      expect(timeline.status).toBe(200);
      const expenses = timeline.json!.flatMap((d) => d.expenses);
      expect(expenses.length).toBeGreaterThan(0);
      const expenseId = expenses[0].id;

      // Stub the scan AFTER creating the expense so the creation FAB flow is
      // unaffected.  The stub applies to subsequent route matches on this page.
      await stubScanWithUnknownCurrency(page);

      // Navigate to the trip detail page and open the edit modal.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await page.getByTestId(`expense-row-${expenseId}`).click();

      // Row click opens the read-only detail view first; click the pencil
      // button to switch into edit mode.
      const editButton = page.getByTestId("button-edit-expense");
      await expect(editButton).toBeVisible();
      await editButton.click();

      await expect(page.getByText(t.modalEdit.editTitle)).toBeVisible();

      // Upload a receipt inside the edit modal — triggers scan → currency = JPY.
      await page.getByTestId("input-receipt-file").setInputFiles({
        name: "receipt.png",
        mimeType: "image/png",
        buffer: PNG_1X1,
      });

      const dialog = page.getByRole("dialog");

      // Inline no-rate warning must appear once the scan sets currency to JPY.
      await expect(dialog.getByTestId("no-rate-warning")).toBeVisible({
        timeout: 45_000,
      });

      // Click Save — must NOT close the edit modal.
      const saveButton = page.getByTestId("button-save-expense");
      await saveButton.click();

      await expect(saveButton).toBeVisible({ timeout: 5_000 });
      await expect(dialog.getByTestId("no-rate-warning")).toBeVisible();

      await page.keyboard.press("Escape");
    } finally {
      try {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      } catch {
        // context may be closed after a test failure — ignore cleanup error
      }
    }
  });
});
