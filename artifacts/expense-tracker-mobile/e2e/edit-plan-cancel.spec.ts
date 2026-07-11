import { test, expect, type Page } from "@playwright/test";
import { describeMetroOnly } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage for the "Edit trip info" (edit-plan) modal on the external trip
 * detail screen in the Expo mobile app (`/(home)/external/[id]`).
 *
 * Mirrors the web suite's `external-edit-plan.spec.ts`, focusing on the cases
 * the web suite cannot cover for mobile:
 *
 *   ✓ Owner sees the edit-plan entry point and the dialog pre-populates with
 *     the current trip name and dates.
 *   ✓ Tapping Cancel closes the dialog WITHOUT sending a PATCH and WITHOUT
 *     changing the header (name + date range) — even after the fields were
 *     edited inside the dialog.
 *   ✓ Reopening the dialog after a cancel re-seeds the original values (the
 *     discarded draft does not leak back in).
 *   ✓ Non-owner (VIEW permission) does not see the edit-plan entry point at
 *     all; the view-only badge renders instead.
 *
 * Strategy (same as exchange-rate-dialog.spec.ts): no real external user is
 * required. Route intercepts fake:
 *   1. GET /api/me                  → { isExternal: true, ... } so the home
 *                                     layout allows the external screen.
 *   2. GET /api/external/trips/:id  → deterministic mock trip whose
 *                                     isOwner/permission we control per test.
 *   3. PATCH /api/external/trips/:id → counted; a cancel must send zero.
 *
 * testIDs used:
 *   external-edit-btn          — owner-only entry point on the detail header
 *   external-chooser-edit-plan — chooser entry that opens the edit-plan modal
 *   external-edit-plan-name    — trip name input inside the modal
 *   external-edit-plan-start   — start date input (YYYY-MM-DD)
 *   external-edit-plan-end     — end date input (YYYY-MM-DD)
 *   external-edit-plan-cancel  — Cancel button (closes without saving)
 *   external-edit-plan-save    — Save button
 *   external-view-only-badge   — shown instead of edit controls for VIEW users
 */

const MOCK_TRIP_ID = 9902;

const MOCK_USER = {
  id: 1,
  clerkId: "user_mock",
  email: "magic.employee@example.com",
  firstName: "Magic",
  lastName: "Employee",
  fullName: "Magic Employee",
  nickName: null,
  gender: null,
  department: "ບຸກຄົນພາຍນອກ",
  employeeId: null,
  employeeLevelId: null,
  role: "EMPLOYEE",
  isExternal: true,
  status: "ACTIVE",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const TRIP_NAME = "Mobile E2E Edit Plan Cancel Test";
const TRIP_START = "2026-06-01";
const TRIP_END = "2026-06-10";
// fmtDate renders en-GB "01 Jun 2026" and joins with an en dash.
const HEADER_DATES = "01 Jun 2026 – 10 Jun 2026";

function makeTripResponse(opts: { isOwner: boolean; permission: string }) {
  return {
    trip: {
      id: MOCK_TRIP_ID,
      tripName: TRIP_NAME,
      destination: "Bangkok",
      startDate: TRIP_START,
      endDate: TRIP_END,
      baseCurrency: "LAK",
      exchangeRates: [],
      totalCash: null,
      ownerId: 1,
      ownerName: "Magic Employee",
      ownerAvatarUrl: null,
      isOwner: opts.isOwner,
      permission: opts.permission,
    },
    activities: [],
    expenses: [],
    summary: {
      plannedTotal: 5_000_000,
      actualTotal: 2_000_000,
      byActivity: [],
      byCategory: [],
      // The detail screen maps over this unconditionally — omitting it
      // crashes the screen into the ErrorBoundary.
      currencyTotals: [],
    },
  };
}

/**
 * Install route intercepts faking the external profile and the external trip.
 * Returns a counter for PATCH requests so tests can assert "no save was sent".
 */
async function installExternalMocks(
  page: Page,
  opts: { isOwner: boolean; permission: string },
): Promise<{ patchCount: () => number }> {
  let patches = 0;

  // NOTE: the mobile api-client fetches the profile at `/api/me` (see
  // lib/api-client-react generated client), NOT `/api/users/me`.
  await page.route("**/api/me", (route) => {
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_USER),
    });
  });

  await page.route(`**/api/external/trips/${MOCK_TRIP_ID}`, (route) => {
    const method = route.request().method();
    if (method === "GET") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(makeTripResponse(opts)),
      });
    } else if (method === "PATCH" || method === "PUT") {
      patches += 1;
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ id: MOCK_TRIP_ID }),
      });
    } else {
      route.continue();
    }
  });

  await page.route("**/api/external/trips", (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
    } else {
      route.continue();
    }
  });

  return { patchCount: () => patches };
}

async function openDetail(page: Page) {
  await page.goto(`/external/${MOCK_TRIP_ID}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByText(TRIP_NAME)).toBeVisible({ timeout: 15_000 });
}

describeMetroOnly("Edit plan modal cancel — mobile", () => {
  test("owner opens the edit dialog, edits fields, taps Cancel — header unchanged and no PATCH sent", async ({
    page,
  }) => {
    const mocks = await installExternalMocks(page, {
      isOwner: true,
      permission: "EDIT",
    });
    await openDetail(page);

    // Header shows the original date range before any interaction.
    await expect(page.getByText(HEADER_DATES)).toBeVisible({ timeout: 10_000 });

    // Owner entry point must be visible; open the dialog.
    const editBtn = page.getByTestId("external-edit-btn");
    await expect(editBtn).toBeVisible({ timeout: 10_000 });
    await editBtn.click();
    await page.getByTestId("external-chooser-edit-plan").click();

    // Dialog pre-populates with the current trip name and dates.
    const nameInput = page.getByTestId("external-edit-plan-name");
    const startInput = page.getByTestId("external-edit-plan-start");
    const endInput = page.getByTestId("external-edit-plan-end");
    await expect(nameInput).toBeVisible({ timeout: 5_000 });
    await expect(nameInput).toHaveValue(TRIP_NAME);
    await expect(startInput).toHaveValue(TRIP_START);
    await expect(endInput).toHaveValue(TRIP_END);

    // Edit every field so the cancel genuinely has a draft to discard.
    await nameInput.fill("Renamed But Discarded");
    await startInput.fill("2026-07-01");
    await endInput.fill("2026-07-15");

    // Tap Cancel — the dialog must close without saving.
    await page.getByTestId("external-edit-plan-cancel").click();
    await expect(nameInput).toBeHidden({ timeout: 5_000 });

    // Header still shows the ORIGINAL name and date range.
    await expect(page.getByText(TRIP_NAME)).toBeVisible();
    await expect(page.getByText(HEADER_DATES)).toBeVisible();
    await expect(page.getByText("Renamed But Discarded")).toBeHidden();

    // No PATCH may have been sent by the cancel path.
    expect(mocks.patchCount()).toBe(0);

    // Reopening the dialog re-seeds the ORIGINAL values — the discarded draft
    // must not leak back into the fields.
    await editBtn.click();
    await page.getByTestId("external-chooser-edit-plan").click();
    await expect(nameInput).toBeVisible({ timeout: 5_000 });
    await expect(nameInput).toHaveValue(TRIP_NAME);
    await expect(startInput).toHaveValue(TRIP_START);
    await expect(endInput).toHaveValue(TRIP_END);
  });

  test("non-owner (VIEW) does not see the edit-plan entry point; view-only badge shows instead", async ({
    page,
  }) => {
    await installExternalMocks(page, { isOwner: false, permission: "VIEW" });
    await openDetail(page);

    // The view-only badge renders for VIEW users…
    const badge = page.getByTestId("external-view-only-badge");
    await expect(badge).toBeVisible({ timeout: 10_000 });
    await expect(badge).toContainText(t.external.viewOnly);

    // …and every owner-only control is absent.
    await expect(page.getByTestId("external-edit-btn")).toBeHidden();
    await expect(page.getByTestId("external-share-btn")).toBeHidden();
  });
});
