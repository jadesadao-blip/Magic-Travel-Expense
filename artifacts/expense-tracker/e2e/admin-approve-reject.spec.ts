import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, toIso } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage: ADMIN approve and reject flow on the web trip detail page.
 *
 * Verifies:
 *   1. An ADMIN session sees the Approve and Reject buttons on a SUBMITTED trip.
 *   2. Clicking Approve transitions the trip to APPROVED and shows the updated status
 *      badge ("ລໍຖ້າສະສາງ").
 *   3. Clicking Reject opens the rejection-note dialog; submitting it transitions the
 *      trip to REJECTED and shows the updated status badge ("ຕ້ອງແກ້ໄຂ").
 *   4. The trip status history list renders correctly for the ADMIN viewer after
 *      each transition.
 *
 * Auth: magic.admin@example.com (ADMIN role)
 *
 * Note: ADMIN is the effective top role in production — SUPER_ADMIN-only gates are
 * dead in prod (see memory: admin-role-tiers). ADMIN has isManager=true, so the
 * approve/reject panel is rendered for ADMIN just as it is for SUPER_ADMIN.
 *
 * Strategy: sign in as ADMIN, create and advance a trip to SUBMITTED status entirely
 * via the API (the ADMIN is the trip owner). Each test tears down the seeded trip in
 * a finally block.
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
  "admin-approve-reject-clerk-state.json",
);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Ensures the signed-in user has a complete profile (fullName + department),
 * which is required to bypass the onboarding gate.  Safe to call even when the
 * profile is already complete — PATCH /api/me is idempotent for these fields.
 */
async function ensureProfileComplete(page: Page): Promise<void> {
  const res = await apiFetch(page, "PATCH", "/me", {
    fullName: "ທົດສອບ ຜູ້ດູແລ",
    department: "HR and Administration",
  });
  expect(res.status, "Profile update should succeed").toBe(200);
}

/**
 * Creates a trip owned by the currently signed-in user and drives it all the
 * way to SUBMITTED status via the API. Returns the numeric trip id.
 */
async function seedSubmittedTrip(page: Page): Promise<number> {
  const tripName = `Admin E2E Trip ${Date.now()}`;

  const createRes = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Vientiane",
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

  return tripId;
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

test.describe("ADMIN approve and reject", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, ADMIN_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  // ---------------------------------------------------------------------------
  // Test 1 — Approve
  // ---------------------------------------------------------------------------

  test("ADMIN can approve a SUBMITTED trip and the status updates to APPROVED", async ({
    page,
  }) => {
    await ensureProfileComplete(page);
    const tripId = await seedSubmittedTrip(page);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      // Approve and Reject buttons must be visible for the ADMIN (isManager).
      await expect(
        page.getByTestId("btn-approve-trip"),
        "Approve button should be visible on a SUBMITTED trip for ADMIN",
      ).toBeVisible({ timeout: 45_000 });

      await expect(
        page.getByTestId("btn-reject-trip"),
        "Reject button should be visible on a SUBMITTED trip for ADMIN",
      ).toBeVisible();

      // Approve the trip.
      await page.getByTestId("btn-approve-trip").click();

      // Status badge should update to APPROVED ("ລໍຖ້າສະສາງ").
      await expect(
        page.getByTestId("trip-status-badge").filter({ hasText: t.status.badge.APPROVED }),
        "Status badge should show APPROVED label after approval",
      ).toBeVisible({ timeout: 45_000 });

      // The SUBMITTED-state approve/reject panel should no longer be present.
      await expect(
        page.getByTestId("btn-approve-trip"),
        "Approve button should disappear after the trip is approved",
      ).toBeHidden();

      await expect(
        page.getByTestId("btn-reject-trip"),
        "Reject button should disappear after the trip is approved",
      ).toBeHidden();

      // History section — the container must render after the transition.
      const historyCard = page.getByTestId("trip-status-history");
      await expect(
        historyCard,
        "Status history card should appear after the transition",
      ).toBeVisible({ timeout: 15_000 });

      await expect(
        historyCard.getByText(t.tripDetail.statusHistory),
        "Status history heading should be inside the history card",
      ).toBeVisible();

      await expect(
        historyCard.getByText(t.status.badge.APPROVED),
        "APPROVED label should appear as a toStatus entry in the history list",
      ).toBeVisible();
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  // ---------------------------------------------------------------------------
  // Test 2 — Reject
  // ---------------------------------------------------------------------------

  test("ADMIN can reject a SUBMITTED trip with a note and the status updates to REJECTED", async ({
    page,
  }) => {
    await ensureProfileComplete(page);
    const tripId = await seedSubmittedTrip(page);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await expect(
        page.getByTestId("btn-reject-trip"),
        "Reject button should be visible on a SUBMITTED trip for ADMIN",
      ).toBeVisible({ timeout: 45_000 });

      // Open the rejection dialog.
      await page.getByTestId("btn-reject-trip").click();

      await expect(
        page.getByTestId("rejection-note-input"),
        "Rejection note textarea should appear in the dialog",
      ).toBeVisible({ timeout: 10_000 });

      await expect(
        page.getByTestId("btn-confirm-reject"),
        "Confirm reject button should be disabled when note is empty",
      ).toBeDisabled();

      const rejectionNote = "E2E test (ADMIN): ໃບບິນບໍ່ຄົບ";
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
        "Status badge should show REJECTED label after rejection",
      ).toBeVisible({ timeout: 45_000 });

      const historyCard = page.getByTestId("trip-status-history");
      await expect(
        historyCard,
        "Status history card should appear after the rejection transition",
      ).toBeVisible({ timeout: 15_000 });

      await expect(
        historyCard.getByText(t.status.badge.REJECTED),
        "REJECTED label should appear as a toStatus entry inside the history card",
      ).toBeVisible();

      await expect(
        historyCard.getByText(rejectionNote),
        "Rejection note should be visible inside the status history card",
      ).toBeVisible();
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});
