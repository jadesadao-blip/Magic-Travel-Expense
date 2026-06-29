import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs, signOut } from "./session";
import { t } from "./i18n";

/**
 * E2E coverage for the export history panel on /finance/export.
 *
 * Covers three areas:
 *
 * 1. Re-run flow — clicking the RotateCcw button on a history entry restores
 *    its filters (from date, to date, status badges) in the export form.
 *
 * 2. Admin user filter — an admin-only search input above the history list
 *    lets admins narrow entries by the exporting user's name; Finance users
 *    do not see the input at all.
 *
 * 3. 403 error handling — when a Finance user crafts a request for another
 *    user's export history, the API returns 403 and the frontend shows a
 *    friendly error message rather than crashing or showing a blank state.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.  The Finance and Admin
 * describe blocks each maintain a shared storageState so the Clerk ticket
 * exchange only happens once per role.  The multi-account test that crosses
 * between Finance → signOut → Admin keeps explicit signInAs calls because
 * it inherently needs two sequential sessions.
 */

const FINANCE_EMAIL = "magic.finance@example.com";
const ADMIN_EMAIL = "magic.admin@example.com";

const FINANCE_STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "export-history-finance-clerk-state.json",
);
const ADMIN_STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "export-history-admin-clerk-state.json",
);

/** Calls GET /api/export/excel from the Playwright request context (inheriting cookies/auth). */
async function triggerExportDownload(
  page: Page,
  opts: { from: string; to: string; status: string },
): Promise<void> {
  const qs = new URLSearchParams({ from: opts.from, to: opts.to, status: opts.status });
  try {
    await page.request.fetch(`/api/export/excel?${qs}`, { failOnStatusCode: false });
  } catch {
    // Ignore fetch errors — we only need the log side-effect.
  }
}

// ---------------------------------------------------------------------------
// Finance-user describe block
// ---------------------------------------------------------------------------

test.describe("Finance user export history", () => {
  test.use({ storageState: FINANCE_STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, FINANCE_EMAIL);
    await context.storageState({ path: FINANCE_STORAGE_STATE_PATH });
    await context.close();
  });

  test("re-run button populates from/to dates and status from a history entry", async ({
    page,
  }) => {
    const FROM = "2025-01-01";
    const TO = "2025-06-30";
    const STATUS = "CLEARED";

    // Create an export log entry with known filters so it appears in history.
    await triggerExportDownload(page, { from: FROM, to: TO, status: STATUS });

    // Navigate to the export page — history is loaded on mount via useEffect.
    await page.goto("/finance/export", { waitUntil: "domcontentloaded" });

    // Wait for at least one history item to be rendered, then pick by date.
    const historyCard = page.getByTestId("export-history-card");
    await expect(historyCard.getByTestId("export-history-item").first()).toBeVisible({ timeout: 15_000 });
    const historyItem = historyCard.locator(`[data-filters-from="${FROM}"]`);
    await expect(historyItem.first()).toBeVisible({ timeout: 10_000 });

    // Click the re-run button on the matching history entry.
    await historyItem.first().getByTestId("rerun-export-btn").click();

    // applyHistoryFilters sets state: from, to, selectedStatuses.
    // The form inputs should now reflect the filters from that log entry.
    await expect(page.locator("#from-date")).toHaveValue(FROM);
    await expect(page.locator("#to-date")).toHaveValue(TO);

    // The CLEARED status badge should be active (carries the bg-primary class
    // added by the active branch of the status button toggle).
    const clearedBadge = page.getByRole("button", { name: t.status.badge.CLEARED });
    await expect(clearedBadge).toBeVisible();
    await expect(clearedBadge).toHaveClass(/bg-primary/);
  });

  test("re-run with multiple statuses populates all of them", async ({ page }) => {
    // Create a log with two statuses and a date range.
    const qs = new URLSearchParams();
    qs.set("from", "2025-03-01");
    qs.set("to", "2025-03-31");
    qs.append("status", "ACTIVE");
    qs.append("status", "SUBMITTED");
    try {
      await page.request.fetch(`/api/export/excel?${qs}`, { failOnStatusCode: false });
    } catch {
      // ignore
    }

    await page.goto("/finance/export", { waitUntil: "domcontentloaded" });

    const historyCard2 = page.getByTestId("export-history-card");
    await expect(historyCard2.getByTestId("export-history-item").first()).toBeVisible({ timeout: 15_000 });
    const historyItem = historyCard2.locator(`[data-filters-from="2025-03-01"]`);
    await expect(historyItem.first()).toBeVisible({ timeout: 10_000 });

    await historyItem.first().getByTestId("rerun-export-btn").click();

    await expect(page.locator("#from-date")).toHaveValue("2025-03-01");
    await expect(page.locator("#to-date")).toHaveValue("2025-03-31");

    // Both ACTIVE and SUBMITTED badges should now carry the active class.
    const activeBadge = page.getByRole("button", { name: t.status.badge.ACTIVE }); // ACTIVE
    const submittedBadge = page.getByRole("button", { name: t.status.badge.SUBMITTED }); // SUBMITTED
    await expect(activeBadge).toHaveClass(/bg-primary/);
    await expect(submittedBadge).toHaveClass(/bg-primary/);
  });

  test("finance user does not see the history user filter input", async ({ page }) => {
    // Ensure at least one history entry exists.
    await triggerExportDownload(page, { from: "2025-01-01", to: "2025-12-31", status: "APPROVED" });

    await page.goto("/finance/export", { waitUntil: "domcontentloaded" });

    // Wait until the history card is rendered and the history list has settled
    // (either showing items or the empty-state message).
    const historyCard = page.getByTestId("export-history-card");
    await expect(historyCard).toBeVisible({ timeout: 15_000 });

    // Confirm history items are present so we know the list has loaded,
    // not just that the card mounted before data arrived.
    await expect(
      historyCard.getByTestId("export-history-item").first(),
    ).toBeVisible({ timeout: 10_000 });

    // Finance role must NOT see the user-filter input.
    await expect(page.getByTestId("history-user-filter")).not.toBeVisible();
  });

  test("finance user sees the history date-from and date-to inputs but not the admin user filter", async ({
    page,
  }) => {
    await page.goto("/finance/export", { waitUntil: "domcontentloaded" });

    // The history card must mount first.
    await expect(page.getByTestId("export-history-card")).toBeVisible({
      timeout: 15_000,
    });

    // Both date-range inputs are available to Finance users.
    await expect(page.getByTestId("history-date-from")).toBeVisible();
    await expect(page.getByTestId("history-date-to")).toBeVisible();

    // The name/user search filter is admin-only and must NOT render for Finance.
    await expect(page.getByTestId("history-user-filter")).not.toBeVisible();
  });

  test("entering a to-date in the past narrows out recent history rows", async ({
    page,
  }) => {
    // Seed a fresh export log — it is stamped with today's `exportedAt`.
    await triggerExportDownload(page, {
      from: "2025-07-01",
      to: "2025-07-31",
      status: "APPROVED",
    });

    await page.goto("/finance/export", { waitUntil: "domcontentloaded" });

    const historyCard = page.getByTestId("export-history-card");
    const allItems = historyCard.getByTestId("export-history-item");

    // Confirm the freshly-seeded log is rendered before filtering.
    await expect(allItems.first()).toBeVisible({ timeout: 15_000 });
    const totalCount = await allItems.count();
    expect(totalCount).toBeGreaterThanOrEqual(1);

    // A to-date well in the past excludes every recent log (filtered purely
    // client-side — `history-date-to` does not trigger a server refetch).
    await page.getByTestId("history-date-to").fill("2020-12-31");

    await expect(historyCard.getByTestId("export-history-item")).toHaveCount(0);
    await expect(
      historyCard.getByText(t.pageFinanceExport.noMatchingRecords),
    ).toBeVisible();

    // Clearing the to-date restores the previously-visible rows.
    await page.getByTestId("history-date-to").fill("");
    await expect(allItems).toHaveCount(totalCount);
    await expect(
      historyCard.getByText(t.pageFinanceExport.noMatchingRecords),
    ).not.toBeVisible();
  });

  test("a date range covering today keeps the matching history rows visible", async ({
    page,
  }) => {
    // Seed a fresh log (stamped with today's date).
    await triggerExportDownload(page, {
      from: "2025-08-01",
      to: "2025-08-31",
      status: "CLEARED",
    });

    await page.goto("/finance/export", { waitUntil: "domcontentloaded" });

    const historyCard = page.getByTestId("export-history-card");
    const allItems = historyCard.getByTestId("export-history-item");

    await expect(allItems.first()).toBeVisible({ timeout: 15_000 });

    // A wide range that includes today must keep the recent log visible.
    await page.getByTestId("history-date-from").fill("2020-01-01");
    await page.getByTestId("history-date-to").fill("2099-12-31");

    await expect(allItems.first()).toBeVisible({ timeout: 10_000 });
    expect(await allItems.count()).toBeGreaterThanOrEqual(1);
    await expect(
      historyCard.getByText(t.pageFinanceExport.noMatchingRecords),
    ).not.toBeVisible();
  });

  test("finance user gets 403 when fetching another user's export history via userId param", async ({
    page,
  }) => {
    // Navigate to the export page so the Finance user's session cookies are active
    // in the browser context before making the direct API call.
    await page.goto("/finance/export", { waitUntil: "domcontentloaded" });

    // Wait for the page to finish loading its own history (ensures auth is
    // fully established before we craft the cross-user request).
    await expect(page.getByTestId("export-history-card")).toBeVisible({
      timeout: 15_000,
    });

    // Craft a direct API request with a different user's userId.
    // userId=99999 is guaranteed not to match the Finance user's own id.
    const result = await page.evaluate(async () => {
      const res = await fetch("/api/export/history?userId=99999");
      const body = await res.json().catch(() => ({}));
      return { status: res.status, body };
    });

    // The API must reject the cross-user request with 403.
    expect(result.status).toBe(403);
    expect((result.body as { error?: string }).error).toMatch(
      /cannot view another user/i,
    );

    // The page itself must not have crashed — key structural elements are still
    // visible after the unauthorized API call.
    await expect(page.getByTestId("export-history-card")).toBeVisible();
  });

  test("finance user sees a friendly error message when the history API returns 403", async ({
    page,
  }) => {
    // Intercept the export history fetch that the page issues on mount and
    // respond with the same 403 body that the real API returns when a Finance
    // user passes ?userId= for a different user.
    await page.route("**/api/export/history**", async (route) => {
      await route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({
          error: "Forbidden: cannot view another user's export history",
        }),
      });
    });

    await page.goto("/finance/export", { waitUntil: "domcontentloaded" });

    // The history error element must surface the friendly message — not a blank
    // panel or an unhandled JS exception.
    const historyError = page.getByTestId("history-error");
    await expect(historyError).toBeVisible({ timeout: 15_000 });
    await expect(historyError).toContainText("Forbidden");

    // The surrounding export-history card must still be rendered (page did not
    // crash or disappear).
    await expect(page.getByTestId("export-history-card")).toBeVisible();

    // The rest of the page (export form) must also be intact.
    await expect(page.getByTestId("download-excel-btn")).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Admin-user describe block
// ---------------------------------------------------------------------------

test.describe("Admin user export history", () => {
  test.use({ storageState: ADMIN_STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, ADMIN_EMAIL);
    await context.storageState({ path: ADMIN_STORAGE_STATE_PATH });
    await context.close();
  });

  test("admin sees the history user filter input", async ({ page }) => {
    // Ensure at least one history entry exists so the card is not empty.
    await triggerExportDownload(page, { from: "2025-01-01", to: "2025-12-31", status: "APPROVED" });

    await page.goto("/finance/export", { waitUntil: "domcontentloaded" });

    // The card itself must be visible first.
    await expect(page.getByTestId("export-history-card")).toBeVisible({ timeout: 15_000 });

    // The user-filter input is admin-only.
    await expect(page.getByTestId("history-user-filter")).toBeVisible({ timeout: 10_000 });
  });

  test("clearing the admin filter restores all history rows", async ({ page }) => {
    // Ensure history has at least one entry.
    await triggerExportDownload(page, { from: "2025-05-01", to: "2025-05-31", status: "DRAFT" });

    await page.goto("/finance/export", { waitUntil: "domcontentloaded" });

    const historyCard = page.getByTestId("export-history-card");
    const allItems = historyCard.getByTestId("export-history-item");
    await expect(allItems.first()).toBeVisible({ timeout: 15_000 });
    const totalCount = await allItems.count();

    const filterInput = page.getByTestId("history-user-filter");

    // Type a string that matches nothing so no rows are shown.
    await filterInput.fill("ZZZNOTANAME999");
    await expect(historyCard.getByTestId("export-history-item")).toHaveCount(0);
    // The "no results" message should appear.
    await expect(historyCard.getByText(t.pageFinanceExport.noMatchingRecords)).toBeVisible();

    // Clear the filter — all rows should come back.
    await filterInput.clear();
    await expect(allItems).toHaveCount(totalCount);
    await expect(historyCard.getByText(t.pageFinanceExport.noMatchingRecords)).not.toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Multi-account describe block
// (Finance → signOut → Admin: cannot use shared storageState)
// ---------------------------------------------------------------------------

test.describe("Multi-account export history", () => {
  test("admin filter input narrows history rows by display name", async ({ page }) => {
    // Seed an export log from the Finance user ("ທົດສອບ ການເງິນ") so the admin's
    // history contains an entry from a different account.
    await signInAs(page, FINANCE_EMAIL);
    await triggerExportDownload(page, { from: "2025-02-01", to: "2025-02-28", status: "CLEARED" });

    // Sign out before switching accounts — Clerk throws if you call signIn.create
    // while a session is already active.
    await signOut(page);

    // Sign in as admin ("ທົດສອບ ຜູ້ດູແລ") and seed a second log from this account.
    await signInAs(page, ADMIN_EMAIL);
    await triggerExportDownload(page, { from: "2025-04-01", to: "2025-04-30", status: "ACTIVE" });

    await page.goto("/finance/export", { waitUntil: "domcontentloaded" });

    const historyCard = page.getByTestId("export-history-card");
    const allItems = historyCard.getByTestId("export-history-item");

    // Wait for at least 2 items so the filter has something to exclude.
    await expect(allItems.first()).toBeVisible({ timeout: 15_000 });
    const totalCount = await allItems.count();
    expect(totalCount).toBeGreaterThanOrEqual(2);

    const filterInput = page.getByTestId("history-user-filter");

    // --- Filter to admin only ---
    // "ຜູ້ດູແລ" is unique to the admin display name ("ທົດສອບ ຜູ້ດູແລ") and does
    // not appear in the finance display name ("ທົດສອບ ການເງິນ (EMP-007)").
    await filterInput.fill("ຜູ້ດູແລ");

    // At least one admin row must remain visible.
    await expect(allItems.first()).toBeVisible({ timeout: 5_000 });
    const filteredCount = await allItems.count();

    // The filter must have hidden at least one row (finance user's entry).
    expect(filteredCount).toBeLessThan(totalCount);
    expect(filteredCount).toBeGreaterThan(0);

    // Confirm every visible row actually contains the admin name substring.
    for (let i = 0; i < filteredCount; i++) {
      const nameEl = allItems.nth(i).locator("p.flex.items-center");
      const nameText = await nameEl.textContent();
      expect(nameText ?? "").toContain("ຜູ້ດູແລ");
    }

    // Confirm the finance user's name is completely absent from the visible rows.
    await expect(historyCard.getByText("ການເງິນ")).not.toBeVisible(); // i18n-data: seeded user display name
  });
});
