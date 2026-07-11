import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { t } from "./i18n";

// ── i18n regex helpers ────────────────────────────────────────────────────────
// Derive patterns from the shared catalog so wording changes stay in sync.

/** Matches "ມື°ທີ N" at the start of any day-section or day-group label. */
const daySectionRe = (n: number) =>
  new RegExp(t.external.daySection(n, "").split("—")[0].trim());

/** Matches the day-subtotal label together with a specific formatted amount. */
const daySubtotalRe = (amount: string) =>
  new RegExp(t.external.daySubtotal(amount));

/** Matches the "Other" group label prefix (locale-correct). */
const otherGroupRe = () =>
  new RegExp(t.external.otherGroup.split("/")[0].trim());

/**
 * E2E coverage for the external trip day-split planning and budget bars
 * (artifacts/expense-tracker/src/pages/external/new.tsx and detail.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The overall budget bar and expense-grouped-by-day views on the external
 * trip detail page had no automated e2e coverage. A regression in any of
 * these areas would not be caught before shipping.
 *
 * NOTE: earlier tests for the day-split *planning* UI (toggle on the new-trip
 * form, per-day activity sections, per-activity budget bars, day-picker
 * re-assignment) were removed when the external flow was redesigned so that
 * recording an expense IS the activity — that UI no longer exists.
 *
 * Strategy
 * --------
 * We sign in as a regular employee once (beforeAll, saved to storageState),
 * then per-test we:
 *   1. Intercept GET /api/me to return isExternal:true so the app renders the
 *      external shell instead of the employee dashboard.
 *   2. Intercept GET /api/external/trips and /api/external/trips/:id to return
 *      controlled fake data via closure variables.
 *
 * Covered
 *   ✓ overall budget bar reflects the trip-level planned vs actual totals
 *   ✓ expenses are grouped by day with a day-group header and subtotal
 *   ✓ an expense outside the trip date range lands in the "Other" group
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "ext-daysplit-clerk-state.json",
);

const TRIP_ID = 77_777;

const EXTERNAL_USER = {
  id: 1,
  fullName: "External E2E User",
  department: "ບຸກຄົນພາຍນອກ",
  isExternal: true,
  status: "ACTIVE",
  needsProfileUpdate: false,
  role: "EMPLOYEE",
};

function makeDetailPayload(
  activities: Array<{
    id: number;
    name: string;
    plannedAmount: number | null;
    actualLak: number;
    dayNumber?: number | null;
  }>,
  expenses: Array<{
    id: number;
    activityId: number | null;
    activityName: string | null;
    category: string;
    expenseDate: string;
    amountPaid: number;
    currency: string;
    exchangeRate: number;
    amountLak: number;
    remark: string | null;
    attachments: unknown[];
  }>,
  summaryOverride?: { plannedTotal?: number; actualTotal?: number },
) {
  const plannedTotal = summaryOverride?.plannedTotal
    ?? activities.reduce((s, a) => s + (a.plannedAmount ?? 0), 0);
  const actualTotal = summaryOverride?.actualTotal
    ?? activities.reduce((s, a) => s + a.actualLak, 0);
  return {
    trip: {
      id: TRIP_ID,
      tripName: "E2E Day-Split Trip",
      destination: "Bangkok",
      startDate: "2026-05-01",
      endDate: "2026-05-03",
      baseCurrency: "LAK",
      exchangeRates: [],
      permission: "EDIT",
      isOwner: true,
    },
    activities,
    expenses,
    summary: {
      plannedTotal,
      actualTotal,
      byActivity: [],
      byCategory: [],
      currencyTotals: [],
    },
  };
}

/** Wire the standard per-test API mocks. */
async function setupMocks(
  page: Parameters<typeof signInAs>[0],
  detailPayload: ReturnType<typeof makeDetailPayload>,
) {
  await page.route("**/api/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(EXTERNAL_USER),
    }),
  );

  await page.route("**/api/external/trips", (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
      return;
    }
    route.continue();
  });

  await page.route(`**/api/external/trips/${TRIP_ID}`, (route) => {
    const method = route.request().method();
    if (method === "GET") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(detailPayload),
      });
      return;
    }
    if (method === "PATCH") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      });
      return;
    }
    route.continue();
  });
}

/** Navigate to the detail page and wait for the trip name. */
async function openDetailPage(page: Parameters<typeof signInAs>[0]) {
  await page.goto(`/external/trips/${TRIP_ID}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByText("E2E Day-Split Trip")).toBeVisible({
    timeout: 20_000,
  });
}

test.describe("External trip: day-split planning and budget bars (web)", () => {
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

  test("overall budget bar renders with primary color when under budget", async ({
    page,
  }) => {
    const payload = makeDetailPayload(
      [{ id: 404, name: "General", plannedAmount: 5_000_000, actualLak: 2_000_000, dayNumber: null }],
      [],
      { plannedTotal: 5_000_000, actualTotal: 2_000_000 },
    );
    await setupMocks(page, payload);
    await openDetailPage(page);

    await expect(page.getByTestId("budget-bar-overall")).toBeVisible({
      timeout: 5_000,
    });
    const fill = page.getByTestId("budget-bar-fill-overall");
    await expect(fill).toBeVisible();
    await expect(fill).toHaveClass(/bg-primary/);
  });

  test("overall budget bar turns red when total actual exceeds total planned", async ({
    page,
  }) => {
    const payload = makeDetailPayload(
      [{ id: 405, name: "Hotel", plannedAmount: 3_000_000, actualLak: 4_000_000, dayNumber: null }],
      [],
      { plannedTotal: 3_000_000, actualTotal: 4_000_000 },
    );
    await setupMocks(page, payload);
    await openDetailPage(page);

    await expect(page.getByTestId("budget-bar-overall")).toBeVisible({
      timeout: 5_000,
    });
    const fill = page.getByTestId("budget-bar-fill-overall");
    await expect(fill).toBeVisible();
    await expect(fill).toHaveClass(/bg-destructive/);
  });

  // ── expense grouping by day ───────────────────────────────────────────────────

  test("expenses are grouped by day with a day-group header when dates differ", async ({
    page,
  }) => {
    const payload = makeDetailPayload(
      [{ id: 501, name: "Hotel", plannedAmount: 5_000_000, actualLak: 4_000_000, dayNumber: 1 }],
      [
        {
          id: 601,
          activityId: 501,
          activityName: "Hotel",
          category: "Lodging",
          expenseDate: "2026-05-01",
          amountPaid: 2_000_000,
          currency: "LAK",
          exchangeRate: 1,
          amountLak: 2_000_000,
          remark: null,
          attachments: [],
        },
        {
          id: 602,
          activityId: 501,
          activityName: "Hotel",
          category: "Food",
          expenseDate: "2026-05-02",
          amountPaid: 500_000,
          currency: "LAK",
          exchangeRate: 1,
          amountLak: 500_000,
          remark: null,
          attachments: [],
        },
      ],
      { plannedTotal: 5_000_000, actualTotal: 4_000_000 },
    );
    await setupMocks(page, payload);
    await openDetailPage(page);

    // Both expense rows must be present.
    await expect(page.getByTestId("row-expense-601")).toBeVisible({
      timeout: 5_000,
    });
    await expect(page.getByTestId("row-expense-602")).toBeVisible();

    // Day-group headers must be visible using dayGroup format (catalog: t.external.dayGroup)
    await expect(page.getByText(daySectionRe(1))).toBeVisible();
    await expect(page.getByText(daySectionRe(2))).toBeVisible();

    // Subtotals must be shown for each group.
    // Day 1: ₭2,000,000 — daySubtotal string: "ລວມ: ₭2,000,000"
    await expect(page.getByText(daySubtotalRe("₭2,000,000"))).toBeVisible();
    // Day 2: ₭500,000
    await expect(page.getByText(daySubtotalRe("₭500,000"))).toBeVisible();
  });

  test("expense outside the trip date range lands in the Other group", async ({
    page,
  }) => {
    const payload = makeDetailPayload(
      [{ id: 501, name: "Hotel", plannedAmount: 5_000_000, actualLak: 300_000, dayNumber: null }],
      [
        {
          id: 603,
          activityId: null,
          activityName: null,
          category: "Pre-trip Taxi",
          expenseDate: "2026-04-28",
          amountPaid: 300_000,
          currency: "LAK",
          exchangeRate: 1,
          amountLak: 300_000,
          remark: null,
          attachments: [],
        },
      ],
      { plannedTotal: 5_000_000, actualTotal: 300_000 },
    );
    await setupMocks(page, payload);
    await openDetailPage(page);

    await expect(page.getByTestId("row-expense-603")).toBeVisible({
      timeout: 5_000,
    });

    // The i18n key for "Other" group is t.external.otherGroup
    await expect(page.getByText(otherGroupRe())).toBeVisible();
  });

  // ── list three-dot menu: edit plan ──────────────────────────────────────────

  /** One list-item row matching the ExternalTripListItem contract. */
  function makeListItem(overrides: { isOwner: boolean; permission: string }) {
    return {
      id: TRIP_ID,
      tripName: "E2E Day-Split Trip",
      destination: "Bangkok",
      startDate: "2026-05-01",
      endDate: "2026-05-03",
      baseCurrency: "LAK",
      plannedTotal: 0,
      actualTotalLak: 0,
      totalCash: null,
      cashAmounts: null,
      creditCardAmounts: null,
      totalCredit: null,
      baseRate: null,
      expenseCount: 0,
      currencyTotals: [],
      ...overrides,
    };
  }

  /** Same wiring as setupMocks but with a non-empty trips list. */
  async function setupListMocks(
    page: Parameters<typeof signInAs>[0],
    listItem: ReturnType<typeof makeListItem>,
    detailPayload: ReturnType<typeof makeDetailPayload>,
  ) {
    await page.route("**/api/me", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(EXTERNAL_USER),
      }),
    );
    await page.route("**/api/external/trips", (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify([listItem]),
        });
        return;
      }
      route.continue();
    });
    await page.route(`**/api/external/trips/${TRIP_ID}`, (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(detailPayload),
        });
        return;
      }
      route.continue();
    });
  }

  test("owner: list three-dot menu offers edit-plan and opens the full edit dialog", async ({
    page,
  }) => {
    const payload = makeDetailPayload([], []);
    await setupListMocks(
      page,
      makeListItem({ isOwner: true, permission: "OWNER" }),
      payload,
    );

    await page.goto("/external", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId(`card-external-trip-${TRIP_ID}`)).toBeVisible({
      timeout: 20_000,
    });

    await page.getByTestId(`btn-trip-menu-${TRIP_ID}`).click();
    const editItem = page.getByTestId(`btn-edit-trip-${TRIP_ID}`);
    await expect(editItem).toBeVisible();
    await expect(editItem).toContainText(t.external.editPlanButton);
    // Delete stays right below it.
    await expect(page.getByTestId(`btn-delete-trip-${TRIP_ID}`)).toBeVisible();

    await editItem.click();

    // Lands on the detail page with the SAME full edit-plan dialog open,
    // seeded from the trip, and the ?edit=plan marker cleaned from the URL.
    const dialog = page.getByTestId("dialog-edit-plan");
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("input-edit-plan-name")).toHaveValue(
      "E2E Day-Split Trip",
    );
    await expect(page).toHaveURL(
      new RegExp(`/external/trips/${TRIP_ID}(?!.*edit=plan)`),
    );
  });

  test("non-owner: no menu on the card and a deep link never opens the edit dialog", async ({
    page,
  }) => {
    const payload = makeDetailPayload([], []);
    const viewerPayload = {
      ...payload,
      trip: { ...payload.trip, isOwner: false, permission: "VIEW" },
    };
    await setupListMocks(
      page,
      makeListItem({ isOwner: false, permission: "VIEW" }),
      viewerPayload,
    );

    await page.goto("/external", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId(`card-external-trip-${TRIP_ID}`)).toBeVisible({
      timeout: 20_000,
    });
    // The three-dot menu (edit + delete) is owner-only, same as the detail
    // page's header Edit button.
    await expect(page.getByTestId(`btn-trip-menu-${TRIP_ID}`)).toHaveCount(0);

    // Even a hand-typed deep link must not open the edit dialog.
    await page.goto(`/external/trips/${TRIP_ID}?edit=plan`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText("E2E Day-Split Trip")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId("dialog-edit-plan")).toHaveCount(0);
    await expect(page).toHaveURL(
      new RegExp(`/external/trips/${TRIP_ID}(?!.*edit=plan)`),
    );
  });
});
