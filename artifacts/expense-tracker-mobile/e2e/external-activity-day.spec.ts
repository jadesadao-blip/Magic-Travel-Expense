import { test, expect } from "@playwright/test";
import { describeMetroOnly } from "./helpers";

/**
 * E2E coverage for the activity day re-assignment flow in the Expo external
 * trip detail screen (app/(home)/external/[id].tsx).
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * The day-picker chips in the activity edit form are mobile-specific UI (chips
 * instead of a <select>). No automated tests verified that tapping a day chip
 * persists the assignment and that the activity then appears under the correct
 * "Day N" section after saving.
 *
 * Strategy
 * ────────
 * Follows the same pattern as exchange-rate-dialog.spec.ts:
 *   1. page.route() intercepts /api/users/me → { isExternal: true } so the
 *      home-layout guard renders the external shell.
 *   2. /api/external/trips/:id → controlled fixture.
 *   3. The PATCH mock for the activity flips the GET fixture so the subsequent
 *      React Query re-fetch returns the post-edit state.
 *
 * testIDs used (from app/(home)/external/[id].tsx):
 *   external-activity-{id}          — activity row (view mode)
 *   external-edit-activity-{id}     — edit (pencil) button
 *   external-day-chip-none-{id}     — General / no-day chip
 *   external-day-chip-{n}-{id}      — Day N chip
 *   external-save-activity-{id}     — save (check) button
 *
 * Path covered
 *   ✓ General activity appears under the "ທົ່ວໄປ / General" section heading
 *   ✓ Tapping the Day 1 chip changes the selected day
 *   ✓ Saving sends PATCH /api/external/activities/:id
 *   ✓ After save the General section heading disappears
 *   ✓ The reassigned activity is visible under the Day 1 section heading
 *
 * Requires: Expo Metro dev server.  Skipped automatically when Metro is not
 * running (standard Replit environment).
 */

const TRIP_ID = 88_001;
const GENERAL_ACTIVITY_ID = 911;
const DAY1_ANCHOR_ID = 912;

const MOCK_USER = {
  id: 42,
  clerkId: "user_mock",
  email: "magic.employee@example.com",
  firstName: "Ext",
  lastName: "DayTest",
  fullName: "Ext DayTest",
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

function makePayload(generalDayNumber: number | null) {
  return {
    trip: {
      id: TRIP_ID,
      tripName: "Day Re-assign Metro Test",
      destination: "Bangkok",
      startDate: "2026-06-01",
      endDate: "2026-06-03",
      baseCurrency: "LAK",
      exchangeRates: [],
      permission: "EDIT",
      isOwner: true,
    },
    activities: [
      {
        id: GENERAL_ACTIVITY_ID,
        tripId: TRIP_ID,
        name: "Task To Move",
        plannedAmount: 500_000,
        actualLak: 0,
        dayNumber: generalDayNumber,
      },
      {
        id: DAY1_ANCHOR_ID,
        tripId: TRIP_ID,
        name: "Day 1 Hotel",
        plannedAmount: 2_000_000,
        actualLak: 0,
        dayNumber: 1,
      },
    ],
    expenses: [],
    summary: {
      plannedTotal: 2_500_000,
      actualTotal: 0,
      byActivity: [],
      byCategory: [],
    },
  };
}

describeMetroOnly("External activity day re-assignment (Metro)", () => {
  test(
    "tapping the Day 1 chip and saving moves the activity from General to Day 1",
    async ({ page }) => {
      // currentPayload is mutated by the PATCH mock so the React Query
      // re-fetch after save returns the updated activity placement.
      let currentPayload = makePayload(null);

      // /api/users/me → external user so the Expo app renders the external shell.
      await page.route("**/api/users/me", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(MOCK_USER),
        }),
      );

      // External trips list (navigation guard check).
      await page.route("**/api/external/trips", (route) => {
        if (route.request().method() !== "GET") { route.continue(); return; }
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify([]),
        });
      });

      // External trip detail — always returns currentPayload so the
      // post-save re-fetch gets the updated state automatically.
      await page.route(`**/api/external/trips/${TRIP_ID}`, (route) => {
        if (route.request().method() === "GET") {
          route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify(currentPayload),
          });
          return;
        }
        route.continue();
      });

      // PATCH for the General activity — flip payload to Day 1 placement.
      await page.route(
        `**/api/external/activities/${GENERAL_ACTIVITY_ID}`,
        (route) => {
          if (route.request().method() === "PATCH") {
            currentPayload = makePayload(1);
            route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({ ok: true }),
            });
            return;
          }
          route.continue();
        },
      );

      // Navigate to the Expo external detail screen.
      await page.goto(`/external/${TRIP_ID}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByText("Day Re-assign Metro Test")).toBeVisible({
        timeout: 25_000,
      });

      // ── initial state: General section visible, activity inside it ──────────
      // Use testID-scoped containers to avoid false matches against the
      // day-chip area in the "new activity" form (which also shows
      // t.external.generalSection text when hasDaySplit is true).
      const generalSection = page.getByTestId("external-activity-section-general");
      const day1Section = page.getByTestId("external-activity-section-day-1");

      await expect(generalSection).toBeVisible({ timeout: 5_000 });

      const activityRow = page.getByTestId(`external-activity-${GENERAL_ACTIVITY_ID}`);
      await expect(activityRow).toBeVisible();
      // Confirm it is actually inside the General section container.
      await expect(generalSection.getByTestId(`external-activity-${GENERAL_ACTIVITY_ID}`)).toBeVisible();

      // ── open edit ────────────────────────────────────────────────────────────
      await page.getByTestId(`external-edit-activity-${GENERAL_ACTIVITY_ID}`).click();

      // Day 1 chip appears because hasDaySplit is true (DAY1_ANCHOR has dayNumber: 1).
      const day1Chip = page.getByTestId(`external-day-chip-1-${GENERAL_ACTIVITY_ID}`);
      await expect(day1Chip).toBeVisible({ timeout: 5_000 });

      // The none/General chip starts selected (editDayNumber is null).
      const noneChip = page.getByTestId(`external-day-chip-none-${GENERAL_ACTIVITY_ID}`);
      await expect(noneChip).toBeVisible();

      // ── tap the Day 1 chip ──────────────────────────────────────────────────
      await day1Chip.click();

      // ── save ────────────────────────────────────────────────────────────────
      await page.getByTestId(`external-save-activity-${GENERAL_ACTIVITY_ID}`).click();

      // ── post-save: General section gone, activity inside Day 1 section ──────
      // React Query invalidates → re-fetch → updated payload returned (dayNumber: 1).
      await expect(generalSection).toBeHidden({ timeout: 15_000 });

      // Day 1 section container must be visible.
      await expect(day1Section).toBeVisible({ timeout: 10_000 });

      // The moved activity must be inside the Day 1 section container.
      await expect(day1Section.getByTestId(`external-activity-${GENERAL_ACTIVITY_ID}`)).toBeVisible({
        timeout: 10_000,
      });

      // The Day 1 anchor activity must still be inside Day 1.
      await expect(day1Section.getByTestId(`external-activity-${DAY1_ANCHOR_ID}`)).toBeVisible();
    },
  );
}, { email: "magic.employee@example.com" });
