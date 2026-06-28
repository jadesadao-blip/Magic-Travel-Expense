import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, toIso, openAddExpenseModal } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage for the user-facing receipt flow in the expense-tracker web app:
 * open a trip, attach a receipt image to a new expense, see it render,
 * then delete the attachment and confirm the receipt indicator disappears.
 *
 * The API-level suite (`api-server/src/tests/attachments.e2e.test.ts`) already
 * exercises the attachment endpoints against the real DB + auth. This test fills
 * the remaining gap: it drives the *actual browser UI* end-to-end against the
 * running app + API, catching UI/API wiring regressions the server tests can't.
 *
 * Notes on the flow:
 *  - The receipt upload happens inside the "add expense" modal (`ExpenseEntryModal`)
 *    via a hidden file input → presigned upload → linked when the expense is saved.
 *    There is no UI to delete a single attachment, so the deletion is exercised
 *    through the dedicated DELETE endpoint using the *same authenticated browser
 *    session*, then the UI is reloaded to confirm the indicator is gone.
 *  - The AI receipt-scan call is stubbed so the test stays fast and deterministic
 *    and never hits the real Gemini service. The attachment is set independently
 *    of the scan result, so stubbing it does not affect the upload itself.
 *  - Auth uses a backend-minted Clerk sign-in ticket (same approach as
 *    `dev-login.spec.ts`): the front-end password flow returns
 *    `needs_client_trust` in a headless browser and cannot complete in CI.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.  A single sign-in is
 * performed in beforeAll and saved as a Playwright storageState snapshot; all
 * tests in this suite reuse that snapshot so the Clerk ticket exchange only
 * happens once.  The DEV quick-login guard is also checked in beforeAll — the
 * suite is skipped entirely if the DEV panel is absent (non-dev build).
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "receipt-upload-clerk-state.json",
);

// A minimal valid 1x1 PNG used as the "receipt" image to upload.
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test.describe("Receipt upload", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    // The DEV quick-login panel (and thus this whole flow) only exists in a dev
    // build — skip on a production bundle so the suite stays dev/CI-only.
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await page.goto("/sign-in", { waitUntil: "domcontentloaded" });
    const devPanelVisible = await page
      .getByText(/DEV ·/)
      .waitFor({ state: "visible", timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    if (!devPanelVisible) {
      await context.close();
      test.skip(true, "DEV quick-login panel not rendered — non-dev build.");
      return;
    }
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test("a receipt can be uploaded to an expense and then deleted in the browser", async ({
    page,
  }) => {
    // Stub the AI scan so the test never calls the real Gemini service. The
    // attachment is set before/independently of the scan, so this is purely to
    // keep the test fast and deterministic.
    await page.route("**/api/ai/scan-receipt", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({}),
      }),
    );

    // Create a trip whose date range includes today (the modal defaults the
    // expense date to today, clamped to the trip range).
    const tripName = `Receipt E2E ${Date.now()}`;
    const created = await apiFetch<{ id: number }>(page, "POST", "/trips", {
      tripName,
      destination: "Vientiane",
      startDate: toIso(-15),
      endDate: toIso(15),
      baseCurrency: "LAK",
      exchangeRates: [],
      categories: [{ categoryName: "ອາຫານ", allocatedAmount: 1_000_000 }],
    });
    expect(created.status).toBe(201);
    const tripId = created.json!.id;

    try {
      // Open the trip and launch the add-expense modal via the global FAB.
      // openAddExpenseModal uses fab-add-expense-global (always visible, regardless
      // of trip status) — see helpers.ts for the full explanation.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await openAddExpenseModal(page);

      const dialog = page.getByRole("dialog");
      await expect(dialog.getByText(t.modalExpense.title)).toBeVisible({ timeout: 15_000 });

      // Upload the receipt image through the hidden file input.
      await page.getByTestId("input-receipt-file").setInputFiles({
        name: "receipt.png",
        mimeType: "image/png",
        buffer: PNG_1X1,
      });

      // The image preview renders, and once the upload finishes the Save button
      // (disabled while uploading) becomes enabled — i.e. the attachment is set.
      await expect(dialog.getByAltText("receipt")).toBeVisible();
      await expect(page.getByTestId("button-save-expense")).toBeEnabled({
        timeout: 45_000,
      });

      // Fill the required fields and save.
      await page.getByTestId("input-description").fill("ຄ່າອາຫານທ່ຽງ");
      await page.getByTestId("input-amount").fill("50000");
      await page.getByTestId("button-save-expense").click();

      // Modal closes on success.
      await expect(dialog.getByText(t.modalExpense.title)).toBeHidden({
        timeout: 45_000,
      });

      // Resolve the created expense + attachment ids from the timeline API.
      const timeline = await apiFetch<
        Array<{
          expenses: Array<{
            id: number;
            attachments: Array<{ id: number }>;
          }>;
        }>
      >(page, "GET", `/trips/${tripId}/timeline`);
      expect(timeline.status).toBe(200);
      const expenseWithReceipt = timeline
        .json!.flatMap((d) => d.expenses)
        .find((e) => e.attachments.length > 0);
      expect(expenseWithReceipt, "expense with an attachment exists").toBeTruthy();
      const expenseId = expenseWithReceipt!.id;
      const attachmentId = expenseWithReceipt!.attachments[0].id;

      // The receipt indicator renders for that expense in the timeline UI.
      await expect(
        page.getByTestId(`receipt-indicator-${expenseId}`),
      ).toBeVisible();

      // Delete the attachment via the dedicated endpoint (no UI exists for this),
      // using the signed-in browser session, then confirm it returns 204.
      const del = await apiFetch(
        page,
        "DELETE",
        `/expenses/${expenseId}/attachments/${attachmentId}`,
      );
      expect(del.status).toBe(204);

      // Reload the trip: the expense still exists but its receipt indicator is gone.
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.getByTestId(`expense-row-${expenseId}`)).toBeVisible();
      await expect(
        page.getByTestId(`receipt-indicator-${expenseId}`),
      ).toHaveCount(0);
    } finally {
      // Clean up the trip (and its expenses/attachments) from the shared dev DB.
      // Wrapped in try/catch: if the browser context was already closed by
      // Playwright when a test failure is reported, the page.evaluate inside
      // apiFetch would throw a "Target closed" error that would mask the real
      // failure. We still want the cleanup to run when it can.
      try {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      } catch {
        // context may already be closed — ignore cleanup error
      }
    }
  });
});
