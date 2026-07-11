import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { t } from "./i18n";

/**
 * E2E coverage for the export preview error and retry button on /batch-export.
 *
 * The BatchExportPage fires GET /api/export/excel/preview on mount (and
 * whenever filters change) to show a live trip/expense count.  When that call
 * fails the page renders a classified error block and a "ລອງໃໝ່" retry button.
 *
 * These tests verify three distinct failure scenarios:
 *
 * 1. Network error (aborted connection) — the preview-error block appears and
 *    the hint mentions checking the internet connection (TypeError branch).
 *
 * 2. HTTP 500 — the error block shows the "ເຊີບເວີມີບັນຫາ" server-error hint.
 *
 * 3. Retry button — after an HTTP 500, clicking "ລອງໃໝ່" triggers a second
 *    request to the preview endpoint.
 *
 * Auth: Finance role has access to /batch-export.  A shared storageState from
 * a single beforeAll ticket exchange is reused across all tests in the block.
 */

const FINANCE_EMAIL = "magic.finance@example.com";

const FINANCE_STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "batch-export-preview-error-finance-clerk-state.json",
);

test.describe("Batch export preview error and retry", () => {
  test.use({ storageState: FINANCE_STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await ctx.newPage();
    await signInAs(page, FINANCE_EMAIL);
    await ctx.storageState({ path: FINANCE_STORAGE_STATE_PATH });
    await ctx.close();
  });

  test("network error shows preview-error block with connection hint", async ({ page }) => {
    // Abort the preview request so the browser throws a TypeError (network failure).
    await page.route("**/api/export/excel/preview**", (route) => route.abort("connectionrefused"));

    await page.goto("/batch-export", { waitUntil: "domcontentloaded" });

    const errorBlock = page.getByTestId("preview-error");
    await expect(errorBlock).toBeVisible({ timeout: 20_000 });

    // The connection-error hint must be shown (TypeError branch in the component).
    await expect(errorBlock).toContainText(t.common.offlineHint);

    // The retry button must also be present inside the error block.
    await expect(errorBlock.getByTestId("preview-retry-button")).toBeVisible();
  });

  test("HTTP 500 shows preview-error block with server-error hint", async ({ page }) => {
    // Respond with a 500 and an empty JSON body so the component throws
    // `new Error("HTTP 500")` (it prefers a server-provided `error` message
    // when present, which would bypass the /^HTTP 5/ hint branch).
    await page.route("**/api/export/excel/preview**", (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({}),
      }),
    );

    await page.goto("/batch-export", { waitUntil: "domcontentloaded" });

    const errorBlock = page.getByTestId("preview-error");
    await expect(errorBlock).toBeVisible({ timeout: 20_000 });

    // The server-error hint must be shown (/^HTTP 5/ branch in the component).
    await expect(errorBlock).toContainText(t.common.serverErrorHint);

    // The retry button must also be visible.
    await expect(errorBlock.getByTestId("preview-retry-button")).toBeVisible();
  });

  test("clicking the retry button triggers a new preview fetch", async ({ page }) => {
    let requestCount = 0;

    // Count every request to the preview endpoint; always respond with 500 so
    // the error block remains visible after the retry (easier to assert).
    await page.route("**/api/export/excel/preview**", (route) => {
      requestCount++;
      return route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "Internal Server Error" }),
      });
    });

    await page.goto("/batch-export", { waitUntil: "domcontentloaded" });

    const errorBlock = page.getByTestId("preview-error");
    await expect(errorBlock).toBeVisible({ timeout: 20_000 });

    // Record how many requests fired on the initial load.
    const countAfterLoad = requestCount;
    expect(countAfterLoad).toBeGreaterThanOrEqual(1);

    // Click the retry button.
    const retryButton = errorBlock.getByTestId("preview-retry-button");
    await expect(retryButton).toBeVisible();
    await retryButton.click();

    // The error block should reappear (the retry also fails with 500).
    await expect(errorBlock).toBeVisible({ timeout: 15_000 });

    // At least one additional request must have been made after the click.
    expect(requestCount).toBeGreaterThan(countAfterLoad);
  });
});
