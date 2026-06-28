import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, toIso, openAddExpenseModal, addExpenseViaFab } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage for receipt thumbnails on the trip summary page
 * (`/trips/:id/summary`).
 *
 * The summary page renders every expense as a row with a small icon area:
 *
 *   - Image receipt present: renders an <img data-testid="summary-receipt-thumbnail-{id}">
 *     overlaid on a fallback Receipt icon (absolute, behind the img).
 *     onError sets the img opacity to 0 so the fallback icon shows through.
 *   - No attachment: renders a muted Receipt icon container with
 *     data-testid="summary-receipt-fallback-{id}".
 *
 * Three behaviours are covered in the two tests below:
 *   1. Positive path — image receipt shows thumbnail, no-receipt row shows fallback icon.
 *   2. Error path    — when the image URL fails (storage returns 404), the thumbnail
 *      img hides (CSS opacity → 0) while the expense row stays intact.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.  A single sign-in is
 * performed in beforeAll and saved as a Playwright storageState snapshot; all
 * tests in this suite reuse that snapshot so the Clerk ticket exchange only
 * happens once.  The DEV quick-login guard is also checked in beforeAll — the
 * suite is skipped entirely if the DEV panel is absent (non-dev build).
 *
 * Profile guard: the employee user must have a `department` set or the app
 * redirects to /onboarding before reaching any trip page.  A PATCH /me call
 * after sign-in handles this idempotently.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "summary-thumbnails-clerk-state.json",
);

// Minimal valid 1×1 PNG — identical to the one used in receipt-upload.spec.ts.
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

// ─────────────────────────────────────────────────────────────────────────────
// Shared setup helper (called per-test; creates a fresh trip each time)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Stub the AI scan, create a fresh trip with one image-receipt expense and one
 * no-receipt expense, and return the trip ID and the resolved expense objects.
 * Sign-in is already handled by the shared storageState from beforeAll.
 */
async function setupTripWithExpenses(page: Parameters<Parameters<typeof test>[1]>[0]) {
  // Ensure the employee profile is complete so the app does not redirect to
  // /onboarding before reaching the trip page.  Idempotent.
  await apiFetch(page, "PATCH", "/me", { department: "Finance" });

  // Stub the AI scan so the test never calls the real Gemini service.
  await page.route("**/api/ai/scan-receipt", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({}),
    }),
  );

  // Create a fresh trip.
  const tripName = `Summary Thumbnails E2E ${Date.now()}`;
  const created = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Vientiane",
    startDate: toIso(-15),
    endDate: toIso(15),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [{ categoryName: "ອາຫານ", allocatedAmount: 2_000_000 }],
  });
  expect(created.status).toBe(201);
  const tripId = created.json!.id;

  await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

  // ── Expense 1: with image receipt ──────────────────────────────────────────
  await openAddExpenseModal(page);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(t.modalExpense.title)).toBeVisible({ timeout: 15_000 });

  await page.getByTestId("input-receipt-file").setInputFiles({
    name: "receipt.png",
    mimeType: "image/png",
    buffer: PNG_1X1,
  });
  await expect(dialog.getByAltText("receipt")).toBeVisible();
  await expect(page.getByTestId("button-save-expense")).toBeEnabled({ timeout: 45_000 });
  await page.getByTestId("input-description").fill("ຄ່າອາຫານ (ມີໃບບິນ)");
  await page.getByTestId("input-amount").fill("50000");
  await page.getByTestId("button-save-expense").click();
  await expect(dialog.getByText(t.modalExpense.title)).toBeHidden({ timeout: 45_000 });

  // ── Expense 2: no receipt ──────────────────────────────────────────────────
  await addExpenseViaFab(page, "ຄ່າອາຫານ (ບໍ່ມີໃບບິນ)", "30000");

  // ── Resolve IDs from the summary endpoint ─────────────────────────────────
  const summaryRes = await apiFetch<{
    days: Array<{
      expenses: Array<{
        id: number;
        attachments: Array<{ id: number; fileType: string; fileUrl: string }>;
      }>;
    }>;
  }>(page, "GET", `/trips/${tripId}/summary`);
  expect(summaryRes.status).toBe(200);

  const allExpenses = summaryRes.json!.days.flatMap((d) => d.expenses);
  const expenseWithReceipt = allExpenses.find((e) => e.attachments.length > 0);
  const expenseNoReceipt = allExpenses.find((e) => e.attachments.length === 0);
  expect(expenseWithReceipt, "expense with image receipt should exist").toBeTruthy();
  expect(expenseNoReceipt, "expense without receipt should exist").toBeTruthy();

  return { tripId, expenseWithReceipt: expenseWithReceipt!, expenseNoReceipt: expenseNoReceipt! };
}

// ─────────────────────────────────────────────────────────────────────────────
// Suite
// ─────────────────────────────────────────────────────────────────────────────

test.describe("Summary receipt thumbnails", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    // DEV-only guard — skip on production bundles.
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

  // ─────────────────────────────────────────────────────────────────────────
  // Test 1: positive path — thumbnail visible; fallback icon visible
  // ─────────────────────────────────────────────────────────────────────────

  test("summary page shows receipt thumbnail for image attachment and fallback icon when no receipt", async ({
    page,
  }) => {
    const { tripId, expenseWithReceipt, expenseNoReceipt } =
      await setupTripWithExpenses(page);

    try {
      await page.goto(`/trips/${tripId}/summary`, { waitUntil: "domcontentloaded" });

      // Both row containers must be present.
      await expect(
        page.getByTestId(`summary-expense-row-${expenseWithReceipt.id}`),
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        page.getByTestId(`summary-expense-row-${expenseNoReceipt.id}`),
      ).toBeVisible();

      // Expense WITH image receipt → the <img> thumbnail renders visibly.
      await expect(
        page.getByTestId(`summary-receipt-thumbnail-${expenseWithReceipt.id}`),
      ).toBeVisible();

      // Expense WITHOUT receipt → no img thumbnail, but the fallback icon container
      // is present and visible (bg-muted Receipt icon, data-testid=summary-receipt-fallback-*).
      await expect(
        page.getByTestId(`summary-receipt-thumbnail-${expenseNoReceipt.id}`),
      ).toHaveCount(0);
      await expect(
        page.getByTestId(`summary-receipt-fallback-${expenseNoReceipt.id}`),
      ).toBeVisible();
    } finally {
      try {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      } catch {
        // context may already be closed
      }
    }
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Test 2: onError path — broken image URL hides the thumbnail
  // ─────────────────────────────────────────────────────────────────────────

  test("summary page hides thumbnail and shows fallback icon when receipt image fails to load", async ({
    page,
  }) => {
    const { tripId, expenseWithReceipt } = await setupTripWithExpenses(page);

    try {
      // Intercept all object-storage requests to simulate a broken image URL.
      // The route is registered before navigation so every image request during
      // the page load gets a 404 response.
      await page.route("**/api/storage/**", (route) =>
        route.fulfill({ status: 404, body: "not found" }),
      );

      await page.goto(`/trips/${tripId}/summary`, { waitUntil: "domcontentloaded" });

      // The expense row must still render (no crash from a failed image).
      await expect(
        page.getByTestId(`summary-expense-row-${expenseWithReceipt.id}`),
      ).toBeVisible({ timeout: 15_000 });

      // The onError handler sets opacity: 0 on the failed <img>.
      // `toHaveCSS` checks the computed style, catching both inline and applied styles.
      const thumbnail = page.getByTestId(
        `summary-receipt-thumbnail-${expenseWithReceipt.id}`,
      );
      await expect(thumbnail).toHaveCSS("opacity", "0");
    } finally {
      try {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      } catch {
        // context may already be closed
      }
    }
  });
});
