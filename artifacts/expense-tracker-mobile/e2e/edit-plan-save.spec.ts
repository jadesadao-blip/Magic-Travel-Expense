import { test, expect, type Page } from "@playwright/test";
import { describeMetroOnly } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage for the SAVE path of the "Edit trip info" (edit-plan) modal on
 * the external trip detail screen in the Expo mobile app
 * (`/(home)/external/[id]`).
 *
 * Complements `edit-plan-cancel.spec.ts` (owner/non-owner visibility,
 * pre-fill, cancel discards the draft). This spec covers the remaining
 * behaviours:
 *
 *   ✓ Saving with an empty trip name shows the "name required" error alert
 *     and sends NO PATCH; the dialog stays open.
 *   ✓ Saving with end date < start date shows the "end before start" error
 *     alert and sends NO PATCH; the dialog stays open.
 *   ✓ A valid save sends exactly one PATCH with the edited name/dates, the
 *     dialog closes, and the detail header refreshes to show the NEW name and
 *     date range (the screen re-fetches the trip after a successful save).
 *
 * Strategy (same as edit-plan-cancel.spec.ts): no real external user is
 * required. Route intercepts fake:
 *   1. GET /api/me                   → { isExternal: true, ... } so the home
 *                                      layout allows the external screen.
 *   2. GET /api/external/trips/:id   → served from a mutable mock trip.
 *   3. PATCH /api/external/trips/:id → applies the body onto the mock trip,
 *                                      so the post-save refresh GET returns
 *                                      the updated name/dates.
 *
 * Validation alerts surface via `showAlert`, which on web calls
 * `window.alert("<title>: <message>")` — captured with Playwright's
 * `page.on("dialog")`.
 */

const MOCK_TRIP_ID = 9903;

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

const TRIP_NAME = "Mobile E2E Edit Plan Save Test";
const TRIP_START = "2026-06-01";
const TRIP_END = "2026-06-10";
// fmtDate renders en-GB "01 Jun 2026" and joins with an en dash.
const HEADER_DATES = "01 Jun 2026 – 10 Jun 2026";

const NEW_NAME = "Renamed Via Edit Plan Save";
const NEW_START = "2026-07-05";
const NEW_END = "2026-07-12";
const NEW_HEADER_DATES = "05 Jul 2026 – 12 Jul 2026";

interface MockState {
  tripName: string;
  startDate: string;
  endDate: string;
}

function makeTripResponse(state: MockState) {
  return {
    trip: {
      id: MOCK_TRIP_ID,
      tripName: state.tripName,
      destination: "Bangkok",
      startDate: state.startDate,
      endDate: state.endDate,
      baseCurrency: "LAK",
      exchangeRates: [],
      totalCash: null,
      ownerId: 1,
      ownerName: "Magic Employee",
      ownerAvatarUrl: null,
      isOwner: true,
      permission: "EDIT",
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

interface Mocks {
  patchCount: () => number;
  lastPatchBody: () => Record<string, unknown> | null;
}

/**
 * Install route intercepts faking the external profile and a MUTABLE external
 * trip: a PATCH applies its body onto the mock state, so the refresh GET that
 * follows a successful save returns the updated trip.
 */
async function installExternalMocks(
  page: Page,
  opts: { failPatch?: boolean } = {},
): Promise<Mocks> {
  let patches = 0;
  let lastBody: Record<string, unknown> | null = null;
  const state: MockState = {
    tripName: TRIP_NAME,
    startDate: TRIP_START,
    endDate: TRIP_END,
  };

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
        body: JSON.stringify(makeTripResponse(state)),
      });
    } else if (method === "PATCH" || method === "PUT") {
      patches += 1;
      const body = route.request().postDataJSON() as Record<string, unknown>;
      lastBody = body;
      if (opts.failPatch) {
        route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "boom" }),
        });
        return;
      }
      if (typeof body.tripName === "string") state.tripName = body.tripName;
      if (typeof body.startDate === "string") state.startDate = body.startDate;
      if (typeof body.endDate === "string") state.endDate = body.endDate;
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

  return {
    patchCount: () => patches,
    lastPatchBody: () => lastBody,
  };
}

/** Collects `window.alert` messages (validation errors surface as alerts on web). */
function collectAlerts(page: Page): string[] {
  const messages: string[] = [];
  page.on("dialog", (dialog) => {
    messages.push(dialog.message());
    dialog.accept().catch(() => {});
  });
  return messages;
}

async function openDetail(page: Page) {
  await page.goto(`/external/${MOCK_TRIP_ID}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByText(TRIP_NAME)).toBeVisible({ timeout: 15_000 });
}

async function openEditDialog(page: Page) {
  // The detail header's Edit button opens a chooser menu; "Edit plan info"
  // inside it opens the edit-plan dialog.
  const editBtn = page.getByTestId("external-edit-btn");
  await expect(editBtn).toBeVisible({ timeout: 10_000 });
  await editBtn.click();
  const editPlanItem = page.getByTestId("external-chooser-edit-plan");
  await expect(editPlanItem).toBeVisible({ timeout: 5_000 });
  await editPlanItem.click();
  await expect(page.getByTestId("external-edit-plan-name")).toBeVisible({
    timeout: 5_000,
  });
}

describeMetroOnly("Edit plan modal save — mobile", () => {
  test("saving with an empty name shows the name-required error and sends no PATCH", async ({
    page,
  }) => {
    const alerts = collectAlerts(page);
    const mocks = await installExternalMocks(page);
    await openDetail(page);
    await openEditDialog(page);

    const nameInput = page.getByTestId("external-edit-plan-name");
    await nameInput.fill("");
    await page.getByTestId("external-edit-plan-save").click();

    // The validation alert fires with the "name required" message…
    await expect
      .poll(() => alerts.length, { timeout: 5_000 })
      .toBeGreaterThan(0);
    expect(alerts[0]).toContain(t.external.errorNameRequired);

    // …the dialog stays open and nothing was saved.
    await expect(nameInput).toBeVisible();
    expect(mocks.patchCount()).toBe(0);
  });

  test("saving with end date before start date shows the date-order error and sends no PATCH", async ({
    page,
  }) => {
    const alerts = collectAlerts(page);
    const mocks = await installExternalMocks(page);
    await openDetail(page);
    await openEditDialog(page);

    // End date strictly before the start date.
    await page.getByTestId("external-edit-plan-start").fill("2026-06-10");
    await page.getByTestId("external-edit-plan-end").fill("2026-06-01");
    await page.getByTestId("external-edit-plan-save").click();

    await expect
      .poll(() => alerts.length, { timeout: 5_000 })
      .toBeGreaterThan(0);
    expect(alerts[0]).toContain(t.external.editPlanEndBeforeStart);

    // Dialog stays open, no save was sent.
    await expect(page.getByTestId("external-edit-plan-name")).toBeVisible();
    expect(mocks.patchCount()).toBe(0);
  });

  test("a valid save sends one PATCH and the header refreshes with the new name and dates", async ({
    page,
  }) => {
    const alerts = collectAlerts(page);
    const mocks = await installExternalMocks(page);
    await openDetail(page);

    // Header shows the original name + dates before the edit.
    await expect(page.getByText(HEADER_DATES)).toBeVisible({
      timeout: 10_000,
    });

    await openEditDialog(page);

    // Edit all three fields to valid values.
    await page.getByTestId("external-edit-plan-name").fill(NEW_NAME);
    await page.getByTestId("external-edit-plan-start").fill(NEW_START);
    await page.getByTestId("external-edit-plan-end").fill(NEW_END);
    await page.getByTestId("external-edit-plan-save").click();

    // The dialog closes on success…
    await expect(page.getByTestId("external-edit-plan-name")).toBeHidden({
      timeout: 10_000,
    });

    // …exactly one PATCH went out carrying the edited values…
    expect(mocks.patchCount()).toBe(1);
    expect(mocks.lastPatchBody()).toMatchObject({
      tripName: NEW_NAME,
      startDate: NEW_START,
      endDate: NEW_END,
    });

    // …and the refreshed header shows the NEW name and date range while the
    // old ones are gone.
    await expect(page.getByText(NEW_NAME)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(NEW_HEADER_DATES)).toBeVisible();
    await expect(page.getByText(TRIP_NAME)).toBeHidden();
    await expect(page.getByText(HEADER_DATES)).toBeHidden();

    // No error alert fired during the successful save.
    expect(alerts).toHaveLength(0);

    // Reopening the dialog now pre-fills with the SAVED values.
    await openEditDialog(page);
    await expect(page.getByTestId("external-edit-plan-name")).toHaveValue(
      NEW_NAME,
    );
    await expect(page.getByTestId("external-edit-plan-start")).toHaveValue(
      NEW_START,
    );
    await expect(page.getByTestId("external-edit-plan-end")).toHaveValue(
      NEW_END,
    );
  });

  test("a failed save shows the update-failed error, keeps the dialog open, and the header keeps the old values", async ({
    page,
  }) => {
    const alerts = collectAlerts(page);
    await installExternalMocks(page, { failPatch: true });
    await openDetail(page);
    await openEditDialog(page);

    await page.getByTestId("external-edit-plan-name").fill(NEW_NAME);
    await page.getByTestId("external-edit-plan-save").click();

    // The server-error alert fires…
    await expect
      .poll(() => alerts.length, { timeout: 5_000 })
      .toBeGreaterThan(0);
    expect(alerts[0]).toContain(t.external.editPlanFail);

    // …the dialog stays open with the draft intact so nothing is lost…
    const nameInput = page.getByTestId("external-edit-plan-name");
    await expect(nameInput).toBeVisible();
    await expect(nameInput).toHaveValue(NEW_NAME);

    // …and the header still shows the ORIGINAL name and dates.
    await expect(page.getByText(TRIP_NAME)).toBeVisible();
    await expect(page.getByText(HEADER_DATES)).toBeVisible();
  });
});
