import { test, expect, type Page } from "@playwright/test";
import { signInAs } from "./session";

/**
 * E2E coverage for the export history re-run flow on /finance/export.
 *
 * Verifies that clicking the re-run button on a history entry populates
 * the filter fields (from date, to date, and status badges) on the export
 * form so the user can repeat an earlier download with the same parameters.
 *
 * Auth uses the backend-ticket path (signInAs → magic.finance@example.com)
 * to bypass Clerk's `needs_client_trust` guard in headless automation.
 *
 * Strategy:
 *  1. Sign in as the Finance user.
 *  2. Trigger GET /api/export/excel with known filters from the browser context
 *     so an export_logs row is created as a side effect.
 *  3. Navigate to /finance/export — the page fetches history on mount.
 *  4. Click the re-run (RotateCcw) button on the most-recent history entry.
 *  5. Assert that the from/to inputs and the status badge reflect the filters
 *     stored in that log entry.
 */

const FINANCE_EMAIL = "magic.finance@example.com";

/** Calls GET /api/export/excel from the browser context (inheriting cookies/auth). */
async function triggerExportDownload(
  page: Page,
  opts: { from: string; to: string; status: string },
): Promise<void> {
  await page.evaluate(async ({ from, to, status }) => {
    const qs = new URLSearchParams({ from, to, status });
    try {
      await fetch(`/api/export/excel?${qs}`);
    } catch {
      // Ignore fetch errors — we only need the log side-effect.
    }
  }, opts);
}

test("re-run button populates from/to dates and status from a history entry", async ({
  page,
}) => {
  await signInAs(page, FINANCE_EMAIL);

  const FROM = "2025-01-01";
  const TO = "2025-06-30";
  const STATUS = "CLEARED";

  // Create an export log entry with known filters so it appears in history.
  await triggerExportDownload(page, { from: FROM, to: TO, status: STATUS });

  // Navigate to the export page — history is loaded on mount via useEffect.
  await page.goto("/finance/export", { waitUntil: "domcontentloaded" });

  // Wait for at least one history item to be rendered.
  const historyItem = page
    .getByTestId("export-history-card")
    .getByTestId("export-history-item")
    .first();
  await expect(historyItem).toBeVisible({ timeout: 15_000 });

  // Click the re-run button on the most-recent (first) history entry.
  await historyItem.getByTestId("rerun-export-btn").click();

  // applyHistoryFilters sets state: from, to, selectedStatuses.
  // The form inputs should now reflect the filters from that log entry.
  await expect(page.locator("#from-date")).toHaveValue(FROM);
  await expect(page.locator("#to-date")).toHaveValue(TO);

  // The CLEARED status badge should be active (carries the bg-primary class
  // added by the active branch of the status button toggle).
  const clearedBadge = page.getByRole("button", { name: "ສະສາງແລ້ວ" });
  await expect(clearedBadge).toBeVisible();
  await expect(clearedBadge).toHaveClass(/bg-primary/);
});

test("re-run with multiple statuses populates all of them", async ({ page }) => {
  await signInAs(page, FINANCE_EMAIL);

  // Create a log with two statuses and a date range.
  await page.evaluate(async () => {
    const qs = new URLSearchParams();
    qs.set("from", "2025-03-01");
    qs.set("to", "2025-03-31");
    qs.append("status", "ACTIVE");
    qs.append("status", "SUBMITTED");
    try {
      await fetch(`/api/export/excel?${qs}`);
    } catch {
      // ignore
    }
  });

  await page.goto("/finance/export", { waitUntil: "domcontentloaded" });

  const historyItem = page
    .getByTestId("export-history-card")
    .getByTestId("export-history-item")
    .first();
  await expect(historyItem).toBeVisible({ timeout: 15_000 });

  await historyItem.getByTestId("rerun-export-btn").click();

  await expect(page.locator("#from-date")).toHaveValue("2025-03-01");
  await expect(page.locator("#to-date")).toHaveValue("2025-03-31");

  // Both ACTIVE and SUBMITTED badges should now carry the active class.
  const activeBadge = page.getByRole("button", { name: "ເດີນທາງ" }); // ACTIVE
  const submittedBadge = page.getByRole("button", { name: "ສົ່ງລາຍງານ" }); // SUBMITTED
  await expect(activeBadge).toHaveClass(/bg-primary/);
  await expect(submittedBadge).toHaveClass(/bg-primary/);
});
