import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, toIso } from "./helpers";
import { t } from "./i18n";

/** Suffix of the pending-count subtitle ("ລາຍການລໍຖ້າການອະນຸມັດ") sans leading digit. */
const PENDING_SUFFIX = t.pages.approvals.pendingCount(0).replace(/^\d+\s*/, "");

/**
 * E2E coverage: ADMIN approvals list page (/approvals).
 *
 * Verifies:
 *   1. An ADMIN session navigates to /approvals and sees the pending-approvals
 *      queue heading.
 *   2. A SUBMITTED trip (seeded via API) appears in the queue as a clickable row.
 *   3. Clicking a row from the list navigates to the trip detail page and shows
 *      the Approve and Reject action buttons (confirming the end-to-end link).
 *   4. The subtitle badge shows the correct pending count when multiple SUBMITTED
 *      trips exist ("N ລາຍການລໍຖ້າການອະນຸມັດ").
 *   5. The empty-state illustration and message appear when all trips are
 *      approved/rejected and no SUBMITTED trips remain in the queue.
 *
 * Auth: magic.admin@example.com (ADMIN role)
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.  A single sign-in is
 * performed in beforeAll and saved as a Playwright storageState snapshot; all
 * tests in this suite reuse that snapshot so the Clerk ticket exchange only
 * happens once.
 */

const ADMIN_EMAIL = "magic.admin@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "admin-approvals-clerk-state.json",
);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function ensureProfileComplete(page: Page): Promise<void> {
  const res = await apiFetch(page, "PATCH", "/me", {
    fullName: "ທົດສອບ ຜູ້ດູແລ",
    department: "HR and Administration",
  });
  expect(res.status, "Profile update should succeed").toBe(200);
}

async function seedSubmittedTrip(
  page: Page,
): Promise<{ tripId: number; tripName: string }> {
  const tripName = `Admin Approvals E2E ${Date.now()}`;

  const createRes = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Luang Prabang",
    startDate: toIso(-5),
    endDate: toIso(5),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [{ categoryName: "ອາຫານ", allocatedAmount: 5_000_000 }],
  });
  expect(createRes.status, "Create trip should return 201").toBe(201);
  const tripId = createRes.json!.id;
  expect(tripId, "Created trip should have an id").toBeTruthy();

  const activeRes = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
    status: "ACTIVE",
  });
  expect(activeRes.status, "ACTIVE transition should succeed").toBe(200);

  const submitRes = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
    status: "SUBMITTED",
  });
  expect(submitRes.status, "SUBMITTED transition should succeed").toBe(200);

  return { tripId, tripName };
}

async function approveTrip(page: Page, tripId: number): Promise<void> {
  await apiFetch(page, "POST", `/trips/${tripId}/status`, {
    status: "APPROVED",
  });
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

test.describe("ADMIN approvals page", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, ADMIN_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test("ADMIN sees the approvals queue and can navigate into a SUBMITTED trip", async ({
    page,
  }) => {
    await ensureProfileComplete(page);
    const { tripId, tripName } = await seedSubmittedTrip(page);

    try {
      await page.goto("/approvals", { waitUntil: "domcontentloaded" });

      await expect(
        page.getByRole("heading", { name: t.pages.approvals.title }),
        "Approvals page heading should be visible",
      ).toBeVisible({ timeout: 45_000 });

      const tripRow = page.getByTestId(`approval-row-${tripId}`);
      await expect(
        tripRow,
        `Approval row for trip ${tripId} should be visible in the queue`,
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        tripRow.getByText(tripName),
        "Trip name should be shown on the approval row",
      ).toBeVisible();

      await tripRow.click();
      await expect(page).toHaveURL(new RegExp(`/trips/${tripId}`), {
        timeout: 15_000,
      });

      await expect(
        page.getByTestId("btn-approve-trip"),
        "Approve button should be visible after navigating from the approvals list",
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        page.getByTestId("btn-reject-trip"),
        "Reject button should be visible after navigating from the approvals list",
      ).toBeVisible();
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("ADMIN approvals subtitle shows correct pending count for multiple SUBMITTED trips", async ({
    page,
  }) => {
    await ensureProfileComplete(page);

    const trip1 = await seedSubmittedTrip(page);
    const trip2 = await seedSubmittedTrip(page);

    try {
      await page.goto("/approvals", { waitUntil: "domcontentloaded" });

      await expect(
        page.getByRole("heading", { name: t.pages.approvals.title }),
        "Approvals page heading should be visible",
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        page.getByTestId(`approval-row-${trip1.tripId}`),
        `Row for trip ${trip1.tripId} should be visible`,
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        page.getByTestId(`approval-row-${trip2.tripId}`),
        `Row for trip ${trip2.tripId} should be visible`,
      ).toBeVisible();

      const subtitle = page.getByText(new RegExp(PENDING_SUFFIX));
      await expect(subtitle, "Subtitle should be visible").toBeVisible({
        timeout: 45_000,
      });
      const subtitleText = await subtitle.innerText();

      const countMatch = subtitleText.match(/^(\d+)\s/);
      expect(
        countMatch,
        `Subtitle "${subtitleText}" should start with a digit`,
      ).not.toBeNull();

      const subtitleCount = parseInt(countMatch![1], 10);

      const rowCount = await page
        .locator("[data-testid^='approval-row-']")
        .count();

      expect(
        subtitleCount,
        `Subtitle count (${subtitleCount}) should equal number of rendered approval rows (${rowCount})`,
      ).toBe(rowCount);

      expect(
        subtitleCount,
        "Subtitle count should reflect at least the two seeded SUBMITTED trips",
      ).toBeGreaterThanOrEqual(2);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${trip1.tripId}`);
      await apiFetch(page, "DELETE", `/trips/${trip2.tripId}`);
    }
  });

  test("ADMIN approvals shows empty-state when no SUBMITTED trips remain", async ({
    page,
  }) => {
    await ensureProfileComplete(page);

    await page.goto("/approvals", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: t.pages.approvals.title }),
      "Approvals page heading should be visible",
    ).toBeVisible({ timeout: 45_000 });

    const existingRowIds = await page
      .locator("[data-testid^='approval-row-']")
      .evaluateAll((els) =>
        els
          .map((el) => el.getAttribute("data-testid") ?? "")
          .map((id) => id.replace("approval-row-", ""))
          .filter(Boolean)
          .map(Number),
      );

    for (const tripId of existingRowIds) {
      await approveTrip(page, tripId);
    }

    const { tripId: ownTripId } = await seedSubmittedTrip(page);
    await approveTrip(page, ownTripId);

    try {
      await page.goto("/approvals", { waitUntil: "domcontentloaded" });
      await expect(
        page.getByRole("heading", { name: t.pages.approvals.title }),
        "Approvals page heading should be visible after reload",
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        page.getByRole("heading", { name: t.pages.approvals.emptyTitle }),
        "Empty-state heading 'ບໍ່ມີລາຍການລໍຖ້າ' should appear when no trips are pending",
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        page.locator(".bg-success\\/10"),
        "Success icon background should be present in the empty state",
      ).toBeVisible();

      await expect(
        page.locator("[data-testid^='approval-row-']"),
        "No approval rows should be rendered in the empty state",
      ).toHaveCount(0);

      await expect(
        page.getByText(new RegExp(PENDING_SUFFIX)),
        "Subtitle should show zero pending items",
      ).toContainText(t.pages.approvals.pendingCount(0));
    } finally {
      await apiFetch(page, "DELETE", `/trips/${ownTripId}`);
    }
  });

  // ---------------------------------------------------------------------------
  // Approve-from-queue flow
  // ---------------------------------------------------------------------------

  test("ADMIN can approve a trip via the approvals queue and it leaves the queue", async ({
    page,
  }) => {
    await ensureProfileComplete(page);
    const { tripId, tripName } = await seedSubmittedTrip(page);

    try {
      await page.goto("/approvals", { waitUntil: "domcontentloaded" });
      await expect(
        page.getByRole("heading", { name: t.pages.approvals.title }),
        "Approvals page heading should be visible",
      ).toBeVisible({ timeout: 45_000 });

      const tripRow = page.getByTestId(`approval-row-${tripId}`);
      await expect(
        tripRow,
        `Approval row for trip ${tripId} should be in the queue`,
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        tripRow.getByText(tripName),
        "Trip name should appear in the approval row",
      ).toBeVisible();

      await tripRow.click();
      await expect(page).toHaveURL(new RegExp(`/trips/${tripId}`), {
        timeout: 15_000,
      });

      await expect(
        page.getByTestId("btn-approve-trip"),
        "Approve button should be visible on the SUBMITTED trip detail page",
      ).toBeVisible({ timeout: 45_000 });

      await page.getByTestId("btn-approve-trip").click();

      await expect(
        page.getByTestId("trip-status-badge").filter({ hasText: t.status.badge.APPROVED }),
        "Status badge should show APPROVED label after approving from the queue",
      ).toBeVisible({ timeout: 45_000 });

      await page.goto("/approvals", { waitUntil: "domcontentloaded" });
      await expect(
        page.getByRole("heading", { name: t.pages.approvals.title }),
        "Approvals page heading should be visible after navigating back",
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        page.getByTestId(`approval-row-${tripId}`),
        `Approval row for trip ${tripId} should be gone after approval`,
      ).toHaveCount(0);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  // ---------------------------------------------------------------------------
  // Real-time update: queue reflects changes made in a second browser context
  // ---------------------------------------------------------------------------

  test("approvals queue reflects external approval after page reload without full navigation", async ({
    page,
    browser,
  }) => {
    await ensureProfileComplete(page);
    const { tripId } = await seedSubmittedTrip(page);

    try {
      await page.goto("/approvals", { waitUntil: "domcontentloaded" });

      await expect(
        page.getByRole("heading", { name: t.pages.approvals.title }),
        "Approvals heading should be visible",
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        page.getByTestId(`approval-row-${tripId}`),
        `Approval row for trip ${tripId} should be visible before action`,
      ).toBeVisible({ timeout: 45_000 });

      const subtitleBefore = page.getByText(new RegExp(PENDING_SUFFIX));
      await expect(subtitleBefore, "Subtitle should be visible").toBeVisible();
      const textBefore = await subtitleBefore.innerText();
      const matchBefore = textBefore.match(/^(\d+)/);
      const countBefore = matchBefore ? parseInt(matchBefore[1], 10) : 1;
      expect(countBefore, "Count before action should be at least 1").toBeGreaterThanOrEqual(1);

      // Use the shared session so context2 does not need a fresh Clerk ticket.
      const context2 = await browser.newContext({ storageState: STORAGE_STATE_PATH });
      const page2 = await context2.newPage();
      try {
        const approveRes = await apiFetch(page2, "POST", `/trips/${tripId}/status`, {
          status: "APPROVED",
        });
        expect(
          approveRes.status,
          "Approving the trip from the second context should return 200",
        ).toBe(200);
      } finally {
        await context2.close();
      }

      await page.reload({ waitUntil: "domcontentloaded" });

      await expect(
        page.getByRole("heading", { name: t.pages.approvals.title }),
        "Approvals heading should still be visible after reload",
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        page.getByTestId(`approval-row-${tripId}`),
        `Approval row for trip ${tripId} should be absent after reload`,
      ).toHaveCount(0, { timeout: 15_000 });

      const subtitleAfter = page.getByText(new RegExp(PENDING_SUFFIX));
      await expect(subtitleAfter, "Subtitle should be visible after reload").toBeVisible();
      const textAfter = await subtitleAfter.innerText();
      const matchAfter = textAfter.match(/^(\d+)/);
      const countAfter = matchAfter ? parseInt(matchAfter[1], 10) : 0;

      expect(
        countAfter,
        `Subtitle count should drop by 1 after approval (was ${countBefore}, now ${countAfter})`,
      ).toBe(countBefore - 1);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  // ---------------------------------------------------------------------------
  // Sidebar badge — same-session update after approve
  // ---------------------------------------------------------------------------

  /**
   * Verifies that the sidebar approvals badge (nav-badge-approvals_pending) drops
   * immediately after an ADMIN approves a SUBMITTED trip from the trip detail page
   * — without any page.goto() or page.reload() in between.
   *
   * The badge is driven by the same React Query cache key (getListTripsQueryKey)
   * that the approve mutation invalidates.  A regression here means the mutation
   * is no longer invalidating that key, or the sidebar is using a different key,
   * causing stale badge counts until the 30-second refetchInterval fires.
   */
  test("sidebar approvals badge drops immediately after approving a trip in the same session", async ({
    page,
  }) => {
    await ensureProfileComplete(page);
    const { tripId } = await seedSubmittedTrip(page);

    try {
      // Navigate to the trip detail page.  The sidebar is always mounted in the
      // AdminLayout so the badge is visible as soon as the page renders.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      // Wait for the Approve button to confirm the page rendered with SUBMITTED status.
      await expect(
        page.getByTestId("btn-approve-trip"),
        "Approve button should be visible on the SUBMITTED trip detail page",
      ).toBeVisible({ timeout: 45_000 });

      // Read the current sidebar badge count.  The badge element is only rendered
      // when count > 0; if there happen to be zero other pending trips the seeded
      // trip itself must have made it at least 1.
      const badgeLocator = page.getByTestId("nav-badge-approvals_pending");
      await expect(
        badgeLocator,
        "Sidebar approvals badge should be visible (seeded trip is SUBMITTED)",
      ).toBeVisible({ timeout: 15_000 });

      const badgeTextBefore = await badgeLocator.innerText();
      const countBefore = parseInt(badgeTextBefore.trim(), 10);
      expect(
        countBefore,
        `Sidebar badge should be a positive integer, got "${badgeTextBefore}"`,
      ).toBeGreaterThanOrEqual(1);

      // ── Approve the trip ──────────────────────────────────────────────────
      await page.getByTestId("btn-approve-trip").click();

      // Wait for the trip status badge to update.  This confirms the mutation
      // completed and React Query finished invalidating / re-fetching.
      await expect(
        page.getByTestId("trip-status-badge").filter({ hasText: t.status.badge.APPROVED }),
        "Trip status badge should switch to APPROVED after clicking Approve",
      ).toBeVisible({ timeout: 45_000 });

      // ── Assert the sidebar badge dropped — no page.goto() / reload ────────
      if (countBefore === 1) {
        // When this was the only pending trip the badge should vanish entirely
        // (it is not rendered when count === 0).
        await expect(
          badgeLocator,
          "Sidebar approvals badge should disappear when no pending trips remain",
        ).toBeHidden({ timeout: 15_000 });
      } else {
        // When other pending trips still exist the badge should show count-1.
        await expect(
          badgeLocator,
          `Sidebar approvals badge should drop from ${countBefore} to ${countBefore - 1}`,
        ).toHaveText(String(countBefore - 1), { timeout: 15_000 });
      }
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  // ---------------------------------------------------------------------------
  // Reject-from-queue flow
  // ---------------------------------------------------------------------------

  test("ADMIN can reject a trip via the approvals queue and it leaves the queue", async ({
    page,
  }) => {
    await ensureProfileComplete(page);
    const { tripId, tripName } = await seedSubmittedTrip(page);

    try {
      await page.goto("/approvals", { waitUntil: "domcontentloaded" });
      await expect(
        page.getByRole("heading", { name: t.pages.approvals.title }),
        "Approvals page heading should be visible",
      ).toBeVisible({ timeout: 45_000 });

      const tripRow = page.getByTestId(`approval-row-${tripId}`);
      await expect(
        tripRow,
        `Approval row for trip ${tripId} should be in the queue`,
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        tripRow.getByText(tripName),
        "Trip name should appear in the approval row",
      ).toBeVisible();

      await tripRow.click();
      await expect(page).toHaveURL(new RegExp(`/trips/${tripId}`), {
        timeout: 15_000,
      });

      await expect(
        page.getByTestId("btn-reject-trip"),
        "Reject button should be visible on the SUBMITTED trip detail page",
      ).toBeVisible({ timeout: 45_000 });

      await page.getByTestId("btn-reject-trip").click();

      await expect(
        page.getByTestId("rejection-note-input"),
        "Rejection note textarea should appear in the dialog",
      ).toBeVisible({ timeout: 10_000 });

      await expect(
        page.getByTestId("btn-confirm-reject"),
        "Confirm reject button should be disabled when note is empty",
      ).toBeDisabled();

      const rejectionNote = "E2E queue-reject: ໃບບິນບໍ່ຄົບ";
      await page.getByTestId("rejection-note-input").fill(rejectionNote);

      await expect(
        page.getByTestId("btn-confirm-reject"),
        "Confirm reject button should be enabled once a note is provided",
      ).toBeEnabled();

      await page.getByTestId("btn-confirm-reject").click();

      await expect(
        page.getByTestId("rejection-note-input"),
        "Rejection note dialog should close after submission",
      ).toBeHidden({ timeout: 45_000 });

      await expect(
        page.getByTestId("trip-status-badge").filter({ hasText: t.status.badge.REJECTED }),
        "Status badge should show REJECTED label after rejecting from the queue",
      ).toBeVisible({ timeout: 45_000 });

      await page.goto("/approvals", { waitUntil: "domcontentloaded" });
      await expect(
        page.getByRole("heading", { name: t.pages.approvals.title }),
        "Approvals page heading should be visible after navigating back",
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        page.getByTestId(`approval-row-${tripId}`),
        `Approval row for trip ${tripId} should be gone after rejection`,
      ).toHaveCount(0);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});
