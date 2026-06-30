import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { t } from "./i18n";

/**
 * E2E coverage for the activity suggestion chips on the external trip detail
 * page (artifacts/expense-tracker/src/pages/external/detail.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The chips drive `applySuggestion`, which has three distinct branches:
 *   1. Named chip (key !== "other") → pre-fills the name input with the label.
 *   2. "ອື່ນໆ" chip (key === "other") → clears the name input so the user can
 *      type a custom name, AND focuses the input.
 *   3. Named chip whose label already matches an existing activity → fires a
 *      duplicate toast and does NOT pre-fill the input.
 *
 * None of these were covered by automated tests.  A regression would silently
 * break the chip→pre-fill UX or allow duplicate activities.
 *
 * Strategy
 * --------
 * We sign in as a regular employee once (beforeAll, saved to storageState),
 * then per-test we:
 *   1. Intercept GET /api/me to return isExternal:true.
 *   2. Intercept GET /api/external/trips/:id to return a fake trip whose
 *      activities we control per-test.
 *   3. Navigate to /external/trips/:id.
 *
 * POST/PATCH routes are not exercised; we only assert client-side chip state.
 *
 * Covered
 *   ✓ clicking a named chip pre-fills the activity name input
 *   ✓ clicking a second chip replaces the pre-filled value
 *   ✓ clicking the ອື່ນໆ chip clears any existing value and focuses the input
 *   ✓ clicking ອື່ນໆ on an already-empty input keeps it empty and focuses it
 *   ✓ clicking a chip whose label already exists fires a duplicate toast and
 *     leaves the input unchanged
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "ext-chips-clerk-state.json",
);

const TRIP_ID = 77_777;

// Pull chip labels and toast text from the shared i18n catalog so
// wording changes propagate to the tests automatically.
const TRANSPORT_LABEL = t.external.activitySuggestions.find(
  (s) => s.key === "transport",
)!.label;
const ACCOMMODATION_LABEL = t.external.activitySuggestions.find(
  (s) => s.key === "accommodation",
)!.label;
const DUPLICATE_TOAST = t.external.activityAlreadyExists;

interface Activity {
  id: number;
  tripId: number;
  name: string;
  plannedAmount: number | null;
  actualLak: number;
}

function makeTripPayload(activities: Activity[] = []) {
  return {
    trip: {
      id: TRIP_ID,
      tripName: "E2E Chips Test Trip",
      destination: "ໄທ (Thailand)",
      startDate: "2026-05-01",
      endDate: "2026-05-04",
      baseCurrency: "LAK",
      exchangeRates: [],
      permission: "EDIT",
      isOwner: true,
    },
    activities,
    expenses: [],
    summary: {
      plannedTotal: 1_000_000,
      actualTotal: 500_000,
      byActivity: [],
      byCategory: [],
    },
  };
}

const EXTERNAL_USER = {
  id: 1,
  fullName: "External Chips E2E",
  department: "ບຸກຄົນພາຍນອກ",
  isExternal: true,
  status: "ACTIVE",
  needsProfileUpdate: false,
  role: "EMPLOYEE",
};

test.describe("External trip detail: activity suggestion chips (web)", () => {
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

  async function setupMocks(
    page: Parameters<typeof signInAs>[0],
    activities: Activity[] = [],
  ) {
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
      if (route.request().method() === "GET") {
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(makeTripPayload(activities)),
        });
        return;
      }
      route.continue();
    });
  }

  async function openDetailPage(page: Parameters<typeof signInAs>[0]) {
    await page.goto(`/external/trips/${TRIP_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText("E2E Chips Test Trip")).toBeVisible({
      timeout: 20_000,
    });
  }

  // ── tests ─────────────────────────────────────────────────────────────────────

  test("clicking a named chip pre-fills the activity name input with the chip label", async ({
    page,
  }) => {
    await setupMocks(page, []);
    await openDetailPage(page);

    const nameInput = page.getByTestId("input-new-activity-name");

    // Input starts empty.
    await expect(nameInput).toHaveValue("");

    // Click the transport chip.
    await page.getByTestId("chip-activity-suggestion-detail-transport").click();

    // The input must be filled with the chip's label (from the i18n catalog).
    await expect(nameInput).toHaveValue(TRANSPORT_LABEL);
  });

  test("clicking a second distinct chip replaces the pre-filled value", async ({
    page,
  }) => {
    await setupMocks(page, []);
    await openDetailPage(page);

    const nameInput = page.getByTestId("input-new-activity-name");

    // Fill with transport first.
    await page.getByTestId("chip-activity-suggestion-detail-transport").click();
    await expect(nameInput).toHaveValue(TRANSPORT_LABEL);

    // Then click accommodation — it should replace the value.
    await page.getByTestId("chip-activity-suggestion-detail-accommodation").click();
    await expect(nameInput).toHaveValue(ACCOMMODATION_LABEL);
  });

  test("clicking the ອື່ນໆ chip clears any existing value and focuses the input", async ({
    page,
  }) => {
    await setupMocks(page, []);
    await openDetailPage(page);

    const nameInput = page.getByTestId("input-new-activity-name");

    // Pre-fill by clicking a named chip.
    await page.getByTestId("chip-activity-suggestion-detail-transport").click();
    await expect(nameInput).toHaveValue(TRANSPORT_LABEL);

    // Then click ອື່ນໆ — it must clear the value so the user can type freely.
    await page.getByTestId("chip-activity-suggestion-detail-other").click();
    await expect(nameInput).toHaveValue("");

    // The input must receive focus so the user can immediately type.
    await expect(nameInput).toBeFocused();
  });

  test("clicking ອື່ນໆ on an already-empty input keeps it empty and focuses it", async ({
    page,
  }) => {
    await setupMocks(page, []);
    await openDetailPage(page);

    const nameInput = page.getByTestId("input-new-activity-name");
    await expect(nameInput).toHaveValue("");

    await page.getByTestId("chip-activity-suggestion-detail-other").click();

    // Still empty — ອື່ນໆ never adds content.
    await expect(nameInput).toHaveValue("");

    // The input must receive focus so the user can immediately type.
    await expect(nameInput).toBeFocused();
  });

  test("clicking a chip whose label already exists shows a duplicate toast and does not pre-fill", async ({
    page,
  }) => {
    // The trip already has the transport label as an activity.
    // i18n-data: fixture activity name matches the chip label from the catalog
    await setupMocks(page, [
      {
        id: 1,
        tripId: TRIP_ID,
        name: TRANSPORT_LABEL,
        plannedAmount: 500_000,
        actualLak: 200_000,
      },
    ]);
    await openDetailPage(page);

    const nameInput = page.getByTestId("input-new-activity-name");

    // Input starts empty.
    await expect(nameInput).toHaveValue("");

    // Click the transport chip — its label already exists as an activity.
    await page.getByTestId("chip-activity-suggestion-detail-transport").click();

    // The duplicate toast must appear with the catalog string.
    await expect(page.getByText(DUPLICATE_TOAST)).toBeVisible({
      timeout: 5_000,
    });

    // The input must NOT have been filled.
    await expect(nameInput).toHaveValue("");
  });
});
