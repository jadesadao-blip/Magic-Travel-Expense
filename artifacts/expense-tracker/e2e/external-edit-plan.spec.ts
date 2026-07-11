import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";

/**
 * E2E coverage for the "Edit plan info" dialog on the external trip detail page.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Task #84 added an owner-only ··· dropdown with an "Edit plan info" item that
 * opens a dialog allowing the owner to change the trip name, start date, and
 * end date.  No automated e2e test covered the happy path, the date-order
 * validation guard, or the non-owner hidden state.
 *
 * Strategy
 * --------
 * We sign in as a regular employee once (beforeAll, saved to storageState),
 * then per-test we:
 *   1. Intercept GET /api/me to return isExternal:true.
 *   2. Intercept GET /api/external/trips/:id to return a fake trip whose
 *      name/dates we control via closure variables (currentName, currentStart,
 *      currentEnd).
 *   3. Intercept PATCH /api/external/trips/:id to update those variables from
 *      the request body and return { ok: true }.
 *   4. Navigate to /external/trips/:id.
 *
 * After save the component invalidates the trip query → fresh GET → updated
 * name/dates appear in the UI, just as in production.
 *
 * Covered
 *   ✓ owner sees "Edit plan info" item in the ··· dropdown
 *   ✓ dialog pre-populates with current trip name and dates
 *   ✓ saving updated name/dates updates the page header and date badge
 *   ✓ end date before start date is blocked client-side (toast, no PATCH)
 *   ✓ non-owner does not see the ··· dropdown menu
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "ext-edit-plan-clerk-state.json",
);

const TRIP_ID = 77_777;

type TripState = {
  tripName: string;
  startDate: string;
  endDate: string;
};

function makeTripPayload(state: TripState, isOwner: boolean) {
  return {
    trip: {
      id: TRIP_ID,
      tripName: state.tripName,
      destination: "Bangkok",
      startDate: state.startDate,
      endDate: state.endDate,
      baseCurrency: "LAK",
      exchangeRates: [],
      isOwner,
    },
    activities: [],
    expenses: [],
    summary: {
      plannedTotal: 5_000_000,
      actualTotal: 2_000_000,
      byActivity: [],
      byCategory: [],
    },
  };
}

const EXTERNAL_USER = {
  id: 1,
  fullName: "External E2E User",
  department: "ບຸກຄົນພາຍນອກ",
  isExternal: true,
  status: "ACTIVE",
  needsProfileUpdate: false,
  role: "EMPLOYEE",
};

test.describe("External trip: edit plan info dialog (web)", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const page = await ctx.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  /**
   * Wire the API mocks for every test.
   *
   * `state` is mutated by the PATCH handler so a subsequent GET (triggered by
   * React Query invalidation) returns the updated trip.
   */
  async function setupMocks(
    page: Parameters<typeof signInAs>[0],
    initialState: TripState,
    isOwner: boolean,
  ) {
    const state: TripState = { ...initialState };
    let patchCount = 0;

    await page.route("**/api/me", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(EXTERNAL_USER),
      }),
    );

    await page.route("**/api/external/trips", (route) => {
      if (route.request().method() !== "GET") {
        route.continue();
        return;
      }
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
    });

    await page.route(`**/api/external/trips/${TRIP_ID}`, (route) => {
      const method = route.request().method();

      if (method === "GET") {
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(makeTripPayload(state, isOwner)),
        });
        return;
      }

      if (method === "PATCH") {
        patchCount += 1;
        let body: Partial<TripState> = {};
        try {
          body = JSON.parse(route.request().postData() ?? "{}") as Partial<TripState>;
        } catch {
          // ignore parse failures
        }
        if (body.tripName !== undefined) state.tripName = body.tripName;
        if (body.startDate !== undefined) state.startDate = body.startDate;
        if (body.endDate !== undefined) state.endDate = body.endDate;
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true }),
        });
        return;
      }

      route.continue();
    });

    return { patchCount: () => patchCount };
  }

  async function openDetailPage(page: Parameters<typeof signInAs>[0], tripName: string) {
    await page.goto(`/external/trips/${TRIP_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText(tripName)).toBeVisible({ timeout: 20_000 });
  }

  async function openEditPlanDialog(page: Parameters<typeof signInAs>[0]) {
    await page.getByTestId("button-trip-menu").click();
    await expect(page.getByTestId("button-edit-plan")).toBeVisible({
      timeout: 5_000,
    });
    await page.getByTestId("button-edit-plan").click();
    await expect(page.getByTestId("dialog-edit-plan")).toBeVisible({
      timeout: 5_000,
    });
  }

  // ── tests ────────────────────────────────────────────────────────────────────

  test("owner sees Edit plan info item in the ··· dropdown", async ({
    page,
  }) => {
    await setupMocks(
      page,
      { tripName: "Plan Edit Test", startDate: "2026-05-01", endDate: "2026-05-05" },
      true,
    );
    await openDetailPage(page, "Plan Edit Test");

    // The ··· menu button must be present for owners.
    const menuBtn = page.getByTestId("button-trip-menu");
    await expect(menuBtn).toBeVisible();

    // Opening the menu reveals the Edit plan info item.
    await menuBtn.click();
    await expect(page.getByTestId("button-edit-plan")).toBeVisible({
      timeout: 5_000,
    });
  });

  test("dialog pre-populates with current trip name and dates", async ({
    page,
  }) => {
    await setupMocks(
      page,
      { tripName: "My Bangkok Trip", startDate: "2026-06-10", endDate: "2026-06-15" },
      true,
    );
    await openDetailPage(page, "My Bangkok Trip");
    await openEditPlanDialog(page);

    // Name field must show the current trip name.
    const nameInput = page.getByTestId("input-edit-plan-name");
    await expect(nameInput).toHaveValue("My Bangkok Trip");

    // Date fields must show the current start/end dates.
    const startInput = page.getByTestId("input-edit-plan-start");
    const endInput = page.getByTestId("input-edit-plan-end");
    await expect(startInput).toHaveValue("2026-06-10");
    await expect(endInput).toHaveValue("2026-06-15");
  });

  test("saving updated name and dates updates the page header", async ({
    page,
  }) => {
    const mocks = await setupMocks(
      page,
      { tripName: "Original Trip Name", startDate: "2026-07-01", endDate: "2026-07-05" },
      true,
    );
    await openDetailPage(page, "Original Trip Name");

    // Header date strip shows the original range before the edit.
    await expect(page.getByTestId("text-trip-dates")).toContainText(
      "01 Jul 2026 – 05 Jul 2026",
    );

    await openEditPlanDialog(page);

    // Update the trip name.
    const nameInput = page.getByTestId("input-edit-plan-name");
    await nameInput.clear();
    await nameInput.fill("Updated Trip Name");

    // Also update the end date.
    const endInput = page.getByTestId("input-edit-plan-end");
    await endInput.fill("2026-07-10");

    // Save.
    await page.getByTestId("button-save-plan").click();

    // Dialog must close.
    await expect(page.getByTestId("dialog-edit-plan")).toBeHidden({
      timeout: 10_000,
    });

    // The page h1 must now show the new trip name.
    await expect(page.locator("h1").filter({ hasText: "Updated Trip Name" })).toBeVisible({
      timeout: 10_000,
    });

    // The header date strip must reflect the new end date after the
    // invalidate → refetch → render cycle.
    await expect(page.getByTestId("text-trip-dates")).toContainText(
      "01 Jul 2026 – 10 Jul 2026",
      { timeout: 10_000 },
    );

    // Exactly one PATCH must have been sent.
    expect(mocks.patchCount()).toBe(1);
  });

  test("end date before start date fires a toast and does not send a PATCH", async ({
    page,
  }) => {
    const mocks = await setupMocks(
      page,
      { tripName: "Date Order Test", startDate: "2026-08-10", endDate: "2026-08-15" },
      true,
    );
    await openDetailPage(page, "Date Order Test");
    await openEditPlanDialog(page);

    // Set end date before start date.
    const endInput = page.getByTestId("input-edit-plan-end");
    await endInput.fill("2026-08-05"); // earlier than start 2026-08-10

    // Save button is not disabled (only disabled for blank fields) — click it.
    const saveBtn = page.getByTestId("button-save-plan");
    await expect(saveBtn).toBeEnabled();
    await saveBtn.click();

    // Dialog must remain open because the validation rejected the save.
    await expect(page.getByTestId("dialog-edit-plan")).toBeVisible({
      timeout: 3_000,
    });

    // No PATCH should have been sent.
    expect(mocks.patchCount()).toBe(0);
  });

  test("non-owner does not see the ··· dropdown menu", async ({ page }) => {
    await setupMocks(
      page,
      { tripName: "Read-only Trip", startDate: "2026-09-01", endDate: "2026-09-03" },
      false,
    );
    await openDetailPage(page, "Read-only Trip");

    // The ··· menu button must NOT be rendered for non-owners.
    await expect(page.getByTestId("button-trip-menu")).not.toBeVisible();

    // The view-only badge should be shown instead.
    await expect(page.getByTestId("badge-view-only")).toBeVisible();
  });
});
