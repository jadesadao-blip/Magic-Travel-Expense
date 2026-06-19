import { test, expect, type Page } from "@playwright/test";
import { signInAs } from "./session";
import { apiFetch, toIso } from "./helpers";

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
 * Strategy: sign in as ADMIN, create trips and advance them to SUBMITTED status
 * entirely via the API, then navigate to /approvals.  Seeded trips are torn
 * down in finally blocks regardless of test outcome.
 *
 * Note on bot-protection: Clerk's front-end password flow answers automation with
 * `needs_client_trust`. Authentication uses the backend-issued sign-in ticket path
 * (strategy: "ticket") via `signInAs()` to bypass that check.
 */

const ADMIN_EMAIL = "magic.admin@example.com";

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
 * way to SUBMITTED status via the API.  Returns the numeric trip id and name.
 */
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

/**
 * Approves a trip via the API (SUBMITTED → APPROVED).
 * Used to drain the queue before asserting the empty-state.
 */
async function approveTrip(page: Page, tripId: number): Promise<void> {
  await apiFetch(page, "POST", `/trips/${tripId}/status`, {
    status: "APPROVED",
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test("ADMIN sees the approvals queue and can navigate into a SUBMITTED trip", async ({
  page,
}) => {
  await signInAs(page, ADMIN_EMAIL);
  await ensureProfileComplete(page);
  const { tripId, tripName } = await seedSubmittedTrip(page);

  try {
    // Navigate to the approvals list page.
    await page.goto("/approvals", { waitUntil: "domcontentloaded" });

    // The page heading (ການອະນຸມັດ) must be visible.
    await expect(
      page.getByRole("heading", { name: "ການອະນຸມັດ" }),
      "Approvals page heading should be visible",
    ).toBeVisible({ timeout: 20_000 });

    // The seeded SUBMITTED trip must appear as a row in the queue.
    const tripRow = page.getByTestId(`approval-row-${tripId}`);
    await expect(
      tripRow,
      `Approval row for trip ${tripId} should be visible in the queue`,
    ).toBeVisible({ timeout: 20_000 });

    // The row must display the trip name.
    await expect(
      tripRow.getByText(tripName),
      "Trip name should be shown on the approval row",
    ).toBeVisible();

    // Clicking the row must navigate to the trip detail page.
    await tripRow.click();
    await expect(page).toHaveURL(new RegExp(`/trips/${tripId}`), {
      timeout: 15_000,
    });

    // On the trip detail page the Approve and Reject buttons must be visible for
    // the ADMIN (isManager=true), confirming the end-to-end list → detail link.
    await expect(
      page.getByTestId("btn-approve-trip"),
      "Approve button should be visible after navigating from the approvals list",
    ).toBeVisible({ timeout: 20_000 });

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
  await signInAs(page, ADMIN_EMAIL);
  await ensureProfileComplete(page);

  const trip1 = await seedSubmittedTrip(page);
  const trip2 = await seedSubmittedTrip(page);

  try {
    await page.goto("/approvals", { waitUntil: "domcontentloaded" });

    // Wait for the heading so the page has fully rendered.
    await expect(
      page.getByRole("heading", { name: "ການອະນຸມັດ" }),
      "Approvals page heading should be visible",
    ).toBeVisible({ timeout: 20_000 });

    // Both seeded trips must appear as rows.
    await expect(
      page.getByTestId(`approval-row-${trip1.tripId}`),
      `Row for trip ${trip1.tripId} should be visible`,
    ).toBeVisible({ timeout: 20_000 });

    await expect(
      page.getByTestId(`approval-row-${trip2.tripId}`),
      `Row for trip ${trip2.tripId} should be visible`,
    ).toBeVisible();

    // The subtitle element contains "{count} ລາຍການລໍຖ້າການອະນຸມັດ".
    // Target it by its unique Lao text so we don't accidentally pick up
    // other muted elements in the sidebar or layout.
    const subtitle = page.getByText(/ລາຍການລໍຖ້າການອະນຸມັດ/);
    await expect(subtitle, "Subtitle should be visible").toBeVisible({
      timeout: 20_000,
    });
    const subtitleText = await subtitle.innerText();

    const countMatch = subtitleText.match(/^(\d+)\s/);
    expect(
      countMatch,
      `Subtitle "${subtitleText}" should start with a digit`,
    ).not.toBeNull();

    const subtitleCount = parseInt(countMatch![1], 10);

    // The subtitle count must equal the total number of approval rows rendered.
    const rowCount = await page
      .locator("[data-testid^='approval-row-']")
      .count();

    expect(
      subtitleCount,
      `Subtitle count (${subtitleCount}) should equal number of rendered approval rows (${rowCount})`,
    ).toBe(rowCount);

    // The subtitle count must be at least 2 (the two trips we seeded).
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
  await signInAs(page, ADMIN_EMAIL);
  await ensureProfileComplete(page);

  // Navigate first to discover any already-SUBMITTED trips in the queue.
  await page.goto("/approvals", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("heading", { name: "ການອະນຸມັດ" }),
    "Approvals page heading should be visible",
  ).toBeVisible({ timeout: 20_000 });

  // Collect the IDs of all currently-submitted trips so we can drain the queue.
  const existingRowIds = await page
    .locator("[data-testid^='approval-row-']")
    .evaluateAll((els) =>
      els
        .map((el) => el.getAttribute("data-testid") ?? "")
        .map((id) => id.replace("approval-row-", ""))
        .filter(Boolean)
        .map(Number),
    );

  // Approve every already-pending trip so the queue is empty before we seed.
  for (const tripId of existingRowIds) {
    await approveTrip(page, tripId);
  }

  // Seed one trip and approve it immediately — it must NOT appear in the queue.
  const { tripId: ownTripId } = await seedSubmittedTrip(page);
  await approveTrip(page, ownTripId);

  try {
    // Reload the approvals page — no SUBMITTED trips should remain.
    await page.goto("/approvals", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "ການອະນຸມັດ" }),
      "Approvals page heading should be visible after reload",
    ).toBeVisible({ timeout: 20_000 });

    // The empty-state container should be rendered.
    await expect(
      page.getByRole("heading", { name: "ບໍ່ມີລາຍການລໍຖ້າ" }),
      "Empty-state heading 'ບໍ່ມີລາຍການລໍຖ້າ' should appear when no trips are pending",
    ).toBeVisible({ timeout: 20_000 });

    // The checkmark icon container (success circle) must be part of the empty state.
    await expect(
      page.locator(".bg-success\\/10"),
      "Success icon background should be present in the empty state",
    ).toBeVisible();

    // No approval rows should exist in the DOM.
    await expect(
      page.locator("[data-testid^='approval-row-']"),
      "No approval rows should be rendered in the empty state",
    ).toHaveCount(0);

    // The subtitle should show "0 ລາຍການລໍຖ້າການອະນຸມັດ".
    // Target by unique Lao content to avoid picking up sidebar/layout elements.
    await expect(
      page.getByText(/ລາຍການລໍຖ້າການອະນຸມັດ/),
      "Subtitle should show zero pending items",
    ).toContainText("0 ລາຍການລໍຖ້າການອະນຸມັດ");
  } finally {
    // The owned trip is already APPROVED; delete it to avoid clutter.
    await apiFetch(page, "DELETE", `/trips/${ownTripId}`);
  }
});

// ---------------------------------------------------------------------------
// Approve-from-queue flow
// ---------------------------------------------------------------------------

test("ADMIN can approve a trip via the approvals queue and it leaves the queue", async ({
  page,
}) => {
  await signInAs(page, ADMIN_EMAIL);
  await ensureProfileComplete(page);
  const { tripId, tripName } = await seedSubmittedTrip(page);

  try {
    // Navigate to the approvals list.
    await page.goto("/approvals", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "ການອະນຸມັດ" }),
      "Approvals page heading should be visible",
    ).toBeVisible({ timeout: 20_000 });

    // The seeded trip must appear as a clickable row.
    const tripRow = page.getByTestId(`approval-row-${tripId}`);
    await expect(
      tripRow,
      `Approval row for trip ${tripId} should be in the queue`,
    ).toBeVisible({ timeout: 20_000 });

    await expect(
      tripRow.getByText(tripName),
      "Trip name should appear in the approval row",
    ).toBeVisible();

    // Click the row to navigate to the trip detail page.
    await tripRow.click();
    await expect(page).toHaveURL(new RegExp(`/trips/${tripId}`), {
      timeout: 15_000,
    });

    // Approve button must be visible on the detail page.
    await expect(
      page.getByTestId("btn-approve-trip"),
      "Approve button should be visible on the SUBMITTED trip detail page",
    ).toBeVisible({ timeout: 20_000 });

    // Click Approve.
    await page.getByTestId("btn-approve-trip").click();

    // Status badge should update to APPROVED ("ລໍຖ້າສະສາງ").
    await expect(
      page.getByTestId("trip-status-badge").filter({ hasText: "ລໍຖ້າສະສາງ" }),
      "Status badge should show APPROVED label after approving from the queue",
    ).toBeVisible({ timeout: 20_000 });

    // Navigate back to the approvals queue.
    await page.goto("/approvals", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "ການອະນຸມັດ" }),
      "Approvals page heading should be visible after navigating back",
    ).toBeVisible({ timeout: 20_000 });

    // The approved trip must no longer appear in the queue.
    await expect(
      page.getByTestId(`approval-row-${tripId}`),
      `Approval row for trip ${tripId} should be gone after approval`,
    ).toHaveCount(0);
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
  await signInAs(page, ADMIN_EMAIL);
  await ensureProfileComplete(page);
  const { tripId, tripName } = await seedSubmittedTrip(page);

  try {
    // Navigate to the approvals list.
    await page.goto("/approvals", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "ການອະນຸມັດ" }),
      "Approvals page heading should be visible",
    ).toBeVisible({ timeout: 20_000 });

    // The seeded trip must appear as a clickable row.
    const tripRow = page.getByTestId(`approval-row-${tripId}`);
    await expect(
      tripRow,
      `Approval row for trip ${tripId} should be in the queue`,
    ).toBeVisible({ timeout: 20_000 });

    await expect(
      tripRow.getByText(tripName),
      "Trip name should appear in the approval row",
    ).toBeVisible();

    // Click the row to navigate to the trip detail page.
    await tripRow.click();
    await expect(page).toHaveURL(new RegExp(`/trips/${tripId}`), {
      timeout: 15_000,
    });

    // Reject button must be visible on the detail page.
    await expect(
      page.getByTestId("btn-reject-trip"),
      "Reject button should be visible on the SUBMITTED trip detail page",
    ).toBeVisible({ timeout: 20_000 });

    // Open the rejection dialog.
    await page.getByTestId("btn-reject-trip").click();

    // Rejection-note dialog must appear.
    await expect(
      page.getByTestId("rejection-note-input"),
      "Rejection note textarea should appear in the dialog",
    ).toBeVisible({ timeout: 10_000 });

    // Confirm button should be disabled while the note is empty.
    await expect(
      page.getByTestId("btn-confirm-reject"),
      "Confirm reject button should be disabled when note is empty",
    ).toBeDisabled();

    // Fill in the rejection note and submit.
    const rejectionNote = "E2E queue-reject: ໃບບິນບໍ່ຄົບ";
    await page.getByTestId("rejection-note-input").fill(rejectionNote);

    await expect(
      page.getByTestId("btn-confirm-reject"),
      "Confirm reject button should be enabled once a note is provided",
    ).toBeEnabled();

    await page.getByTestId("btn-confirm-reject").click();

    // Dialog should close.
    await expect(
      page.getByTestId("rejection-note-input"),
      "Rejection note dialog should close after submission",
    ).toBeHidden({ timeout: 20_000 });

    // Status badge should update to REJECTED ("ຕ້ອງແກ້ໄຂ").
    await expect(
      page.getByTestId("trip-status-badge").filter({ hasText: "ຕ້ອງແກ້ໄຂ" }),
      "Status badge should show REJECTED label after rejecting from the queue",
    ).toBeVisible({ timeout: 20_000 });

    // Navigate back to the approvals queue.
    await page.goto("/approvals", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "ການອະນຸມັດ" }),
      "Approvals page heading should be visible after navigating back",
    ).toBeVisible({ timeout: 20_000 });

    // The rejected trip must no longer appear in the queue.
    await expect(
      page.getByTestId(`approval-row-${tripId}`),
      `Approval row for trip ${tripId} should be gone after rejection`,
    ).toHaveCount(0);
  } finally {
    await apiFetch(page, "DELETE", `/trips/${tripId}`);
  }
});
