import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, toIso } from "./helpers";

const PRESIDENT_STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "undo-approval-president-clerk-state.json",
);

/**
 * E2E coverage: "undo approval" flow on the web trip detail page.
 *
 * ADMIN role has isManager=true AND isFinance=true (detail.tsx lines 577-578),
 * so both APPROVED-state panels render for an ADMIN viewer:
 *   - {isManager && status === "APPROVED"}            → btn-reject-approved-trip ("ຍົກເລີກການອະນຸມັດ")
 *   - {isFinance && isManager && status === "APPROVED"} → btn-clear-trip + btn-reject-approved-trip ("ຍົກເລີກ")
 *
 * This means two instances of btn-reject-approved-trip are present. Tests use
 * .first() when clicking and .count() when verifying disappearance so that
 * Playwright's strict-mode locator checks don't fail.
 *
 * Verifies:
 *   1. Both btn-clear-trip and btn-reject-approved-trip are visible for ADMIN
 *      on an APPROVED trip (two btn-reject-approved-trip instances expected).
 *   2. Clicking btn-reject-approved-trip (.first()) opens the rejection dialog.
 *   3. Confirm is disabled until a note is typed.
 *   4. After submission the trip transitions to REJECTED and BOTH
 *      btn-reject-approved-trip instances disappear along with btn-clear-trip.
 *   5. Status history records the APPROVED → REJECTED transition + note.
 *
 * Auth: magic.admin@example.com (ADMIN role — isManager + isFinance)
 *
 * ADMIN is the effective top role in production (SUPER_ADMIN-only gates are dead
 * in prod — see memory: admin-role-tiers).
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation. beforeAll explicitly passes
 * an empty storageState to browser.newContext() so that a stale sign-in from a
 * prior run does not cause Clerk to throw "You're already signed in."
 */

const ADMIN_EMAIL = "magic.admin@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "undo-approval-clerk-state.json",
);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function ensureProfileComplete(page: Page): Promise<void> {
  // Navigate to the app root first so apiFetch can resolve relative URLs
  // (fetch('/api/…') throws "Failed to parse URL" from about:blank).
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const res = await apiFetch(page, "PATCH", "/me", {
    fullName: "ທົດສອບ ຜູ້ດູແລ",
    department: "HR and Administration",
  });
  expect(res.status, "Profile update should succeed").toBe(200);
}

/**
 * Creates a trip owned by the signed-in user and advances it all the way to
 * APPROVED status via the API. Returns the numeric trip id.
 */
async function seedApprovedTrip(page: Page): Promise<number> {
  const tripName = `Undo Approval E2E ${Date.now()}`;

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

  const approveRes = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
    status: "APPROVED",
  });
  expect(approveRes.status, "APPROVED transition should succeed").toBe(200);

  return tripId;
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

test.describe("undo approval (btn-reject-approved-trip)", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    // Explicitly pass an empty storageState so that test.use({ storageState })
    // does not inject stale cookies into this setup context — doing so would
    // cause Clerk to throw "You're already signed in" when we try to sign in
    // with a fresh ticket.
    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const page = await context.newPage();
    await signInAs(page, ADMIN_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  // ---------------------------------------------------------------------------
  // Test 1 — ADMIN sees the correct panels on an APPROVED trip
  //
  // ADMIN has isManager=true AND isFinance=true, so two panels render:
  //   • isManager panel  → btn-reject-approved-trip ("ຍົກເລີກການອະນຸມັດ")
  //   • isFinance+isManager panel → btn-clear-trip + btn-reject-approved-trip ("ຍົກເລີກ")
  // ---------------------------------------------------------------------------

  test("ADMIN sees btn-clear-trip and two btn-reject-approved-trip instances on an APPROVED trip", async ({
    page,
  }) => {
    await ensureProfileComplete(page);
    const tripId = await seedApprovedTrip(page);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      // Status badge must show APPROVED ("ລໍຖ້າສະສາງ").
      await expect(
        page.getByTestId("trip-status-badge").filter({ hasText: "ລໍຖ້າສະສາງ" }),
        "Status badge should show APPROVED label",
      ).toBeVisible({ timeout: 20_000 });

      // The isFinance+isManager panel renders btn-clear-trip.
      await expect(
        page.getByTestId("btn-clear-trip"),
        "Clear (settle) button should be visible for ADMIN on an APPROVED trip",
      ).toBeVisible({ timeout: 10_000 });

      // Both panels render btn-reject-approved-trip — expect exactly 2 instances.
      await expect(
        page.getByTestId("btn-reject-approved-trip"),
        "Two undo-approval button instances should be visible for ADMIN (one per panel)",
      ).toHaveCount(2, { timeout: 10_000 });

      // Neither SUBMITTED-state button should be present.
      await expect(
        page.getByTestId("btn-approve-trip"),
        "Approve-submitted button should not be present for an APPROVED trip",
      ).toHaveCount(0);

      await expect(
        page.getByTestId("btn-reject-trip"),
        "Reject-submitted button should not be present for an APPROVED trip",
      ).toHaveCount(0);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  // ---------------------------------------------------------------------------
  // Test 2 — Undo approval transitions trip to REJECTED
  // ---------------------------------------------------------------------------

  test("ADMIN can undo approval of an APPROVED trip with a note and status updates to REJECTED", async ({
    page,
  }) => {
    await ensureProfileComplete(page);
    const tripId = await seedApprovedTrip(page);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      // Wait for at least one undo-approval button to appear.
      await expect(
        page.getByTestId("btn-reject-approved-trip").first(),
        "At least one undo-approval button should be visible on an APPROVED trip for ADMIN",
      ).toBeVisible({ timeout: 20_000 });

      // Click the first instance to open the rejection dialog.
      await page.getByTestId("btn-reject-approved-trip").first().click();

      // The rejection-note textarea must appear.
      await expect(
        page.getByTestId("rejection-note-input"),
        "Rejection note textarea should appear in the dialog",
      ).toBeVisible({ timeout: 10_000 });

      // Confirm button must be disabled while the note field is empty.
      await expect(
        page.getByTestId("btn-confirm-reject"),
        "Confirm reject button should be disabled when note is empty",
      ).toBeDisabled();

      // Fill in the rejection note.
      const rejectionNote = "E2E undo-approval: ເອກະສານຍັງບໍ່ຄົບ";
      await page.getByTestId("rejection-note-input").fill(rejectionNote);

      // Confirm button must be enabled once a note is provided.
      await expect(
        page.getByTestId("btn-confirm-reject"),
        "Confirm reject button should be enabled once a note is provided",
      ).toBeEnabled();

      // Submit the rejection.
      await page.getByTestId("btn-confirm-reject").click();

      // Dialog should close.
      await expect(
        page.getByTestId("rejection-note-input"),
        "Rejection note dialog should close after submission",
      ).toBeHidden({ timeout: 20_000 });

      // Status badge should update to REJECTED ("ຕ້ອງແກ້ໄຂ").
      await expect(
        page.getByTestId("trip-status-badge").filter({ hasText: "ຕ້ອງແກ້ໄຂ" }),
        "Status badge should show REJECTED label after undo-approval",
      ).toBeVisible({ timeout: 20_000 });

      // All btn-reject-approved-trip instances must disappear.
      await expect(
        page.getByTestId("btn-reject-approved-trip"),
        "All undo-approval button instances should disappear after the trip is rejected",
      ).toHaveCount(0, { timeout: 10_000 });

      // The clear-trip button must also disappear.
      await expect(
        page.getByTestId("btn-clear-trip"),
        "Clear (settle) button should disappear after the trip is rejected",
      ).toHaveCount(0);

      // Status history must record the transition.
      const historyCard = page.getByTestId("trip-status-history");
      await expect(
        historyCard,
        "Status history card should appear after the transition",
      ).toBeVisible({ timeout: 15_000 });

      await expect(
        historyCard.getByText("ຕ້ອງແກ້ໄຂ"),
        "REJECTED label should appear as a toStatus entry in the history card",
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

// ---------------------------------------------------------------------------
// PRESIDENT suite
//
// PRESIDENT has isManager=true but isFinance=false (detail.tsx line 577-578).
// Only the single isManager panel renders for PRESIDENT on an APPROVED trip:
//
//   {isManager && status === "APPROVED"}  → ONE btn-reject-approved-trip
//
// There is NO btn-clear-trip (that requires isFinance && isManager).
// This is the simpler single-button code path that has no coverage in the
// ADMIN suite above (ADMIN always renders two btn-reject-approved-trip
// instances because it satisfies both isManager and isFinance).
//
// Auth: magic.manager@example.com (seeded with role PRESIDENT via seed-test-users.ts)
// ---------------------------------------------------------------------------

const PRESIDENT_EMAIL = "magic.manager@example.com";

test.describe("undo approval — PRESIDENT role (isManager only)", () => {
  test.use({ storageState: PRESIDENT_STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const page = await context.newPage();
    await signInAs(page, PRESIDENT_EMAIL);
    await context.storageState({ path: PRESIDENT_STORAGE_STATE_PATH });
    await context.close();
  });

  // -------------------------------------------------------------------------
  // Test 1 — PRESIDENT sees exactly ONE btn-reject-approved-trip, no btn-clear-trip
  // -------------------------------------------------------------------------

  test("PRESIDENT sees exactly one btn-reject-approved-trip and no btn-clear-trip on an APPROVED trip", async ({
    page,
  }) => {
    await ensureProfileComplete(page);
    const tripId = await seedApprovedTrip(page);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      // Status badge must show APPROVED ("ລໍຖ້າສະສາງ").
      await expect(
        page.getByTestId("trip-status-badge").filter({ hasText: "ລໍຖ້າສະສາງ" }),
        "Status badge should show APPROVED label",
      ).toBeVisible({ timeout: 20_000 });

      // Exactly ONE undo-approval button for PRESIDENT (isManager panel only).
      await expect(
        page.getByTestId("btn-reject-approved-trip"),
        "Exactly one undo-approval button should be visible for PRESIDENT on an APPROVED trip",
      ).toHaveCount(1, { timeout: 10_000 });

      // btn-clear-trip must NOT be present — PRESIDENT is not isFinance.
      await expect(
        page.getByTestId("btn-clear-trip"),
        "Clear (settle) button should not be present for PRESIDENT (not isFinance)",
      ).toHaveCount(0);

      // Neither SUBMITTED-state button should be present.
      await expect(
        page.getByTestId("btn-approve-trip"),
        "Approve-submitted button should not be present for an APPROVED trip",
      ).toHaveCount(0);

      await expect(
        page.getByTestId("btn-reject-trip"),
        "Reject-submitted button should not be present for an APPROVED trip",
      ).toHaveCount(0);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  // -------------------------------------------------------------------------
  // Test 2 — PRESIDENT can undo approval, trip transitions to REJECTED
  // -------------------------------------------------------------------------

  test("PRESIDENT can undo approval of an APPROVED trip with a note and status updates to REJECTED", async ({
    page,
  }) => {
    await ensureProfileComplete(page);
    const tripId = await seedApprovedTrip(page);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      // Wait for the single undo-approval button to appear.
      await expect(
        page.getByTestId("btn-reject-approved-trip"),
        "Undo-approval button should be visible on an APPROVED trip for PRESIDENT",
      ).toBeVisible({ timeout: 20_000 });

      // Confirm there is exactly one (not two as with ADMIN).
      await expect(
        page.getByTestId("btn-reject-approved-trip"),
        "Exactly one undo-approval button should be visible for PRESIDENT",
      ).toHaveCount(1);

      // Click the button to open the rejection dialog.
      await page.getByTestId("btn-reject-approved-trip").click();

      // The rejection-note textarea must appear.
      await expect(
        page.getByTestId("rejection-note-input"),
        "Rejection note textarea should appear in the dialog",
      ).toBeVisible({ timeout: 10_000 });

      // Confirm button must be disabled while the note field is empty.
      await expect(
        page.getByTestId("btn-confirm-reject"),
        "Confirm reject button should be disabled when note is empty",
      ).toBeDisabled();

      // Fill in the rejection note.
      const rejectionNote = "E2E PRESIDENT undo-approval: ຕ້ອງການຂໍ້ມູນເພີ່ມ";
      await page.getByTestId("rejection-note-input").fill(rejectionNote);

      // Confirm button must be enabled once a note is provided.
      await expect(
        page.getByTestId("btn-confirm-reject"),
        "Confirm reject button should be enabled once a note is provided",
      ).toBeEnabled();

      // Submit the rejection.
      await page.getByTestId("btn-confirm-reject").click();

      // Dialog should close.
      await expect(
        page.getByTestId("rejection-note-input"),
        "Rejection note dialog should close after submission",
      ).toBeHidden({ timeout: 20_000 });

      // Status badge should update to REJECTED ("ຕ້ອງແກ້ໄຂ").
      await expect(
        page.getByTestId("trip-status-badge").filter({ hasText: "ຕ້ອງແກ້ໄຂ" }),
        "Status badge should show REJECTED label after undo-approval",
      ).toBeVisible({ timeout: 20_000 });

      // The single btn-reject-approved-trip must disappear.
      await expect(
        page.getByTestId("btn-reject-approved-trip"),
        "Undo-approval button should disappear after the trip is rejected",
      ).toHaveCount(0, { timeout: 10_000 });

      // btn-clear-trip was never present; confirm it is still absent.
      await expect(
        page.getByTestId("btn-clear-trip"),
        "Clear (settle) button should not appear for PRESIDENT after rejection",
      ).toHaveCount(0);

      // Status history must record the transition.
      const historyCard = page.getByTestId("trip-status-history");
      await expect(
        historyCard,
        "Status history card should appear after the transition",
      ).toBeVisible({ timeout: 15_000 });

      await expect(
        historyCard.getByText("ຕ້ອງແກ້ໄຂ"),
        "REJECTED label should appear as a toStatus entry in the history card",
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
