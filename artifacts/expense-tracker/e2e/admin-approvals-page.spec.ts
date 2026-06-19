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
 *
 * Auth: magic.admin@example.com (ADMIN role)
 *
 * Strategy: sign in as ADMIN, create a trip and advance it to SUBMITTED status
 * entirely via the API, then navigate to /approvals.  The seeded trip is torn
 * down in a finally block regardless of test outcome.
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
