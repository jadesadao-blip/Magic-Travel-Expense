import { test, expect, type Page } from "@playwright/test";
import { describeMetroOnly } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage for the plan-list long-press "Edit plan info" shortcut on the
 * external trips LIST screen (`/(home)/external/index`).
 *
 * The owner-only long-press menu on a plan card deep-links to
 * `/(home)/external/:id?edit=plan`; the detail screen consumes the query
 * param once (clearing it via router.setParams) and auto-opens the full
 * edit-plan dialog. Unit tests cover the owner/non-owner branches — this spec
 * exercises the real browser flow against the Expo web bundle:
 *
 *   ✓ Long-pressing an OWNED card fires the web confirm-menu (showMenu renders
 *     as sequential window.confirm dialogs on web; accepting the FIRST one =
 *     "Edit plan info"), navigates to the detail deep link, and the edit-plan
 *     modal (testID modal-edit-plan) auto-opens seeded with the trip's current
 *     name and dates.
 *   ✓ The ?edit=plan query param is consumed: after the auto-open the URL no
 *     longer carries it, and a full page refresh does NOT re-open the dialog.
 *   ✓ A NON-OWNED card has no long-press shortcut: the same long-press fires
 *     zero confirm dialogs.
 *
 * Strategy (same as edit-plan-cancel.spec.ts): no real external user data is
 * required. Route intercepts fake:
 *   1. GET /api/me                  → { isExternal: true, ... } so the home
 *                                     layout allows the external screens.
 *   2. GET /api/external/trips      → two-card list: one owned, one VIEW-only.
 *   3. GET /api/external/trips/:id  → deterministic detail payloads (must
 *                                     include summary.currencyTotals — the
 *                                     detail screen maps it unconditionally).
 */

const OWNED_TRIP_ID = 9921;
const VIEW_TRIP_ID = 9922;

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

const OWNED_TRIP_NAME = "Mobile E2E Edit Shortcut Owned";
const VIEW_TRIP_NAME = "Mobile E2E Edit Shortcut Shared";
const TRIP_START = "2026-06-01";
const TRIP_END = "2026-06-10";

function makeListItem(opts: {
  id: number;
  tripName: string;
  isOwner: boolean;
  permission: string;
}) {
  return {
    id: opts.id,
    tripName: opts.tripName,
    destination: "Bangkok",
    startDate: TRIP_START,
    endDate: TRIP_END,
    baseCurrency: "LAK",
    plannedTotal: 5_000_000,
    actualTotalLak: 2_000_000,
    totalCash: 5_000_000,
    cashAmounts: null,
    creditCardAmounts: null,
    totalCredit: null,
    baseRate: null,
    expenseCount: 0,
    currencyTotals: [],
    permission: opts.permission,
    isOwner: opts.isOwner,
  };
}

function makeTripResponse(opts: {
  id: number;
  tripName: string;
  isOwner: boolean;
  permission: string;
}) {
  return {
    trip: {
      id: opts.id,
      tripName: opts.tripName,
      destination: "Bangkok",
      startDate: TRIP_START,
      endDate: TRIP_END,
      baseCurrency: "LAK",
      exchangeRates: [],
      totalCash: null,
      ownerId: opts.isOwner ? 1 : 2,
      ownerName: opts.isOwner ? "Magic Employee" : "Someone Else",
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

/** Install route intercepts faking the external profile, list and details. */
async function installExternalMocks(page: Page): Promise<void> {
  // NOTE: the mobile api-client fetches the profile at `/api/me` (see
  // lib/api-client-react generated client), NOT `/api/users/me`.
  await page.route("**/api/me", (route) => {
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_USER),
    });
  });

  await page.route("**/api/external/trips", (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          makeListItem({
            id: OWNED_TRIP_ID,
            tripName: OWNED_TRIP_NAME,
            isOwner: true,
            permission: "OWNER",
          }),
          makeListItem({
            id: VIEW_TRIP_ID,
            tripName: VIEW_TRIP_NAME,
            isOwner: false,
            permission: "VIEW",
          }),
        ]),
      });
    } else {
      route.continue();
    }
  });

  for (const { id, tripName, isOwner, permission } of [
    {
      id: OWNED_TRIP_ID,
      tripName: OWNED_TRIP_NAME,
      isOwner: true,
      permission: "OWNER",
    },
    {
      id: VIEW_TRIP_ID,
      tripName: VIEW_TRIP_NAME,
      isOwner: false,
      permission: "VIEW",
    },
  ]) {
    await page.route(`**/api/external/trips/${id}`, (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            makeTripResponse({ id, tripName, isOwner, permission }),
          ),
        });
      } else {
        route.continue();
      }
    });
  }
}

async function openList(page: Page) {
  await page.goto("/external", { waitUntil: "domcontentloaded" });
  await expect(page.getByText(OWNED_TRIP_NAME)).toBeVisible({
    timeout: 15_000,
  });
}

/**
 * Simulate a long-press by holding the pointer down for longer than the
 * card's delayLongPress (500 ms).
 */
async function longPress(page: Page, locator: ReturnType<Page["getByTestId"]>) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Could not get bounding box for long-press target");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
}

describeMetroOnly("Plan-list edit shortcut — mobile", () => {
  test("owner long-press → accept Edit confirm → edit-plan modal auto-opens seeded; param consumed, refresh does not re-open", async ({
    page,
  }) => {
    await installExternalMocks(page);
    await openList(page);

    // On web, showMenu renders as SEQUENTIAL window.confirm dialogs (one per
    // non-cancel option, in order). Accepting the FIRST one picks "Edit plan
    // info". Record every dialog so we can assert the option ordering.
    const dialogMessages: string[] = [];
    page.on("dialog", (dialog) => {
      dialogMessages.push(dialog.message());
      void dialog.accept();
    });

    await longPress(page, page.getByTestId(`external-trip-card-${OWNED_TRIP_ID}`));

    // The first confirm must be the Edit option for THIS trip.
    await expect
      .poll(() => dialogMessages.length, { timeout: 5_000 })
      .toBeGreaterThan(0);
    expect(dialogMessages[0]).toContain(OWNED_TRIP_NAME);
    expect(dialogMessages[0]).toContain(t.external.editPlanButton);

    // Accepting it deep-links to the detail screen which auto-opens the
    // edit-plan modal, pre-seeded with the current name and dates.
    const modal = page.getByTestId("modal-edit-plan");
    await expect(modal).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("external-edit-plan-name")).toHaveValue(
      OWNED_TRIP_NAME,
    );
    await expect(page.getByTestId("external-edit-plan-start")).toHaveValue(
      TRIP_START,
    );
    await expect(page.getByTestId("external-edit-plan-end")).toHaveValue(
      TRIP_END,
    );

    // Exactly one confirm fired — accepting Edit short-circuits the menu, so
    // the Delete confirm never appears.
    expect(dialogMessages).toHaveLength(1);

    // The ?edit=plan query param must have been consumed (cleared via
    // router.setParams) once the dialog opened.
    await expect
      .poll(() => page.url(), { timeout: 5_000 })
      .not.toContain("edit=plan");

    // Close the dialog, then refresh: the dialog must NOT re-open.
    await page.getByTestId("external-edit-plan-cancel").click();
    await expect(modal).toBeHidden({ timeout: 5_000 });

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByText(OWNED_TRIP_NAME)).toBeVisible({
      timeout: 15_000,
    });
    // Give the auto-open effect a moment to (wrongly) fire if it were going to.
    await page.waitForTimeout(1_500);
    await expect(modal).toBeHidden();
  });

  test("non-owner card has no long-press shortcut — no confirm dialog fires", async ({
    page,
  }) => {
    await installExternalMocks(page);
    await openList(page);

    let dialogCount = 0;
    page.on("dialog", (dialog) => {
      dialogCount += 1;
      void dialog.dismiss();
    });

    await longPress(page, page.getByTestId(`external-trip-card-${VIEW_TRIP_ID}`));

    // No menu confirm may appear for a card the user does not own.
    await page.waitForTimeout(1_500);
    expect(dialogCount).toBe(0);

    // And no edit-plan modal opened anywhere.
    await expect(page.getByTestId("modal-edit-plan")).toBeHidden();
  });
});
