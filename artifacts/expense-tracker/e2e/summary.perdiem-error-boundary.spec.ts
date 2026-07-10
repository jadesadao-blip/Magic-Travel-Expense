import { test, expect } from "@playwright/test";
import { signInAs } from "./session";
import { apiFetch, toIso } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage confirming that the ErrorBoundary wrapping PerDiemSection on
 * the TripSummary page catches render failures and keeps the rest of the page
 * intact.
 *
 * Fault injection strategy
 * ────────────────────────
 * The test intercepts the `/api/trips/:id/perdiem` endpoint and returns a 200
 * response with a malformed body (`{ byUser: null, … }`).  PerDiemSection
 * reads `data.byUser.length` during render; `null.length` throws a TypeError
 * at runtime, which the wrapping ErrorBoundary catches.
 *
 * This approach exercises the real React ErrorBoundary code path inside a
 * running browser — a purely component-level Vitest test cannot cover the same
 * surface because it runs outside a real DOM event loop.
 *
 * Assertions
 * ──────────
 *  1. The Lao fallback heading ("ບໍ່ສາມາດສະແດງຄ່າເບ້ຍລ້ຽງໄດ້") appears in
 *     the per-diem slot.
 *  2. The Lao fallback description line also appears.
 *  3. The balance card fields ("ງົບປະມານລວມ" and "ຈ່າຍໄປແລ້ວ") are still
 *     visible — the rest of the summary page is unaffected.
 *  4. The category summary table heading ("ສະຫຼຸບຕາມໝວດໝູ່") is still visible.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.
 * The employee profile is completed with a PATCH /me before navigation so the
 * app does not redirect to /onboarding.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

test("per-diem ErrorBoundary catches a render failure and keeps the balance card and category table visible", async ({
  page,
}) => {
  // Guard: the DEV quick-login panel must exist, otherwise skip.
  await page.goto("/sign-in", { waitUntil: "domcontentloaded" });
  try {
    await page.getByText(/DEV ·/).waitFor({ state: "visible", timeout: 10_000 });
  } catch {
    test.skip(true, "DEV quick-login panel not rendered — non-dev build.");
  }

  await signInAs(page, EMPLOYEE_EMAIL);

  // Ensure the employee profile is complete so the app does not redirect to
  // /onboarding before reaching the summary page. Idempotent.
  await apiFetch(page, "PATCH", "/me", { department: "Finance" });

  // Create a fresh trip with one budget category so the category table renders.
  const tripName = `PerDiem ErrorBoundary E2E ${Date.now()}`;
  const created = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Vientiane",
    startDate: toIso(-5),
    endDate: toIso(5),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [{ categoryName: "ອາຫານ", allocatedAmount: 2_000_000 }],
  });
  expect(created.status).toBe(201);
  const tripId = created.json!.id;

  try {
    // Intercept the per-diem endpoint BEFORE navigation so every request
    // during page load receives the malformed payload.
    // Returning `byUser: null` causes PerDiemSection to call `null.length`
    // during render, triggering the TypeError that the ErrorBoundary catches.
    await page.route(`**/api/trips/${tripId}/per-diem`, (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ byUser: null, enabled: true, totalLak: 0 }),
      }),
    );

    await page.goto(`/trips/${tripId}/summary`, { waitUntil: "domcontentloaded" });

    // All text assertions are scoped to the visible summary wrapper: the page
    // also renders a hidden PrintableReport that duplicates summary labels,
    // and unscoped getByText(...).first() can resolve to a hidden node and
    // fail toBeVisible(). Page-load / card-intact checks use stable testids
    // instead of label text (the old "ງົບປະມານລວມ" balance-card label no longer
    // exists — the card was redesigned into the withdrawal summary card).
    const content = page.getByTestId("trip-summary-content");

    // Wait for the balance card to confirm the page loaded past the skeleton.
    await expect(page.getByTestId("withdrawal-summary-card")).toBeVisible({ timeout: 45_000 });

    // ── Fallback in the per-diem slot ──────────────────────────────────────
    // The per-diem section may resolve slightly after the balance card, so
    // give it up to 15 s for the ErrorBoundary fallback to appear.
    await expect(
      content.getByText(t.tripSummary.perDiemErrorTitle)
    ).toBeVisible({ timeout: 15_000 });

    await expect(
      content.getByText(t.tripSummary.perDiemErrorDesc)
    ).toBeVisible({ timeout: 15_000 });

    // ── Balance card still intact ──────────────────────────────────────────
    await expect(page.getByTestId("withdrawal-summary-card")).toBeVisible();
    await expect(content.getByText(t.tripSummary.spent, { exact: true }).first()).toBeVisible();

    // ── Category summary table still intact ───────────────────────────────
    await expect(content.getByText(t.tripSummary.categorySummary, { exact: true })).toBeVisible();
  } finally {
    try {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    } catch {
      // Page context may already be closed; ignore cleanup failures.
    }
  }
});
