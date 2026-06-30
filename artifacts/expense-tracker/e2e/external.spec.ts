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

/** Matches "ມື°ທີ N —" (with separator) so day 1 never matches day 10, 11, … */
const daySectionWithSepRe = (n: number) =>
  new RegExp(t.external.daySection(n, "").replace(/\s*$/, ""));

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
 * The day-split toggle, per-activity budget bars, and expense-grouped-by-day
 * views were added to the external trip flow but had no automated e2e coverage.
 * A regression in any of these areas would not be caught before shipping.
 *
 * Strategy
 * --------
 * We sign in as a regular employee once (beforeAll, saved to storageState),
 * then per-test we:
 *   1. Intercept GET /api/me to return isExternal:true so the app renders the
 *      external shell instead of the employee dashboard.
 *   2. Intercept GET /api/external/trips and /api/external/trips/:id to return
 *      controlled fake data via closure variables.
 *   3. Intercept POST/PATCH as needed to capture request bodies and return
 *      controlled responses.
 *
 * Covered
 *   ✓ day-split toggle appears once dates are filled in
 *   ✓ enabling the toggle shows per-day activity sections on the new-trip form
 *   ✓ submitting with day-split sends dayNumber in the activities payload
 *   ✓ detail view renders day-split sections when activities carry dayNumber
 *   ✓ activities appear under the correct day section header
 *   ✓ budget bar renders for an activity with a planned budget (normal color)
 *   ✓ budget bar is amber (≥80% used) when actual is between 80–99% of planned
 *   ✓ budget bar is red (over budget) when actual exceeds planned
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
    },
  };
}

/** Wire the standard per-test API mocks. */
async function setupMocks(
  page: Parameters<typeof signInAs>[0],
  detailPayload: ReturnType<typeof makeDetailPayload>,
  capturePost?: (body: unknown) => void,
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
    if (route.request().method() === "POST") {
      let body: unknown = {};
      try {
        body = JSON.parse(route.request().postData() ?? "{}");
      } catch { /* ignore */ }
      capturePost?.(body);
      route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: TRIP_ID }),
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

/** Navigate to the new-trip form and wait for the heading. */
async function openNewForm(page: Parameters<typeof signInAs>[0]) {
  await page.goto("/external/new", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({
    timeout: 20_000,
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

  // ── new-trip form: day-split toggle ──────────────────────────────────────────

  test("day-split toggle is visible when the form loads (default dates pre-filled)", async ({
    page,
  }) => {
    // The form initialises startDate/endDate to today, so hasDates=true from
    // the first render and the toggle must be present without any user input.
    const emptyPayload = makeDetailPayload([], []);
    await setupMocks(page, emptyPayload);
    await openNewForm(page);

    await expect(page.getByTestId("toggle-split-by-day")).toBeVisible({
      timeout: 3_000,
    });
  });

  test("enabling day-split shows per-day sections on the new-trip form", async ({
    page,
  }) => {
    const emptyPayload = makeDetailPayload([], []);
    await setupMocks(page, emptyPayload);
    await openNewForm(page);

    // Set a 3-day trip (Day 1, Day 2, Day 3).
    await page.getByTestId("input-external-start-date").fill("2026-05-01");
    await page.getByTestId("input-external-end-date").fill("2026-05-03");

    // Enable split-by-day.
    await page.getByTestId("toggle-split-by-day").click();

    // Day sections must now be visible in the form.
    // The daySection string is "ມື້ທີ 1 — ..." (lo locale)
    await expect(page.getByText(daySectionRe(1))).toBeVisible({ timeout: 3_000 });
    await expect(page.getByText(daySectionRe(2))).toBeVisible({ timeout: 3_000 });
    await expect(page.getByText(daySectionRe(3))).toBeVisible({ timeout: 3_000 });
  });

  test("14-day trip renders all 14 day sections when split-by-day is enabled", async ({
    page,
  }) => {
    const emptyPayload = makeDetailPayload([], []);
    await setupMocks(page, emptyPayload);
    await openNewForm(page);

    // Set a 14-day trip (2026-05-01 → 2026-05-14 inclusive = 14 days).
    await page.getByTestId("input-external-start-date").fill("2026-05-01");
    await page.getByTestId("input-external-end-date").fill("2026-05-14");

    // Enable split-by-day.
    await page.getByTestId("toggle-split-by-day").click();

    // All 14 day-section headers must be present. Checking every day confirms
    // the form does not truncate at 7 or any other arbitrary limit.
    // Use daySectionWithSepRe(N) (includes the "—" separator) so day 1 does
    // not accidentally match day 10, 11, 12, 13, or 14.
    for (let day = 1; day <= 14; day++) {
      await expect(
        page.getByText(daySectionWithSepRe(day)).first(),
      ).toBeVisible({ timeout: 3_000 });
    }
  });

  test("submitting with day-split enabled includes dayNumber in the activities payload", async ({
    page,
  }) => {
    let capturedBody: unknown = null;
    const emptyPayload = makeDetailPayload([], []);
    await setupMocks(page, emptyPayload, (body) => {
      capturedBody = body;
    });
    await openNewForm(page);

    // Fill trip basics.
    await page.getByTestId("input-external-trip-name").fill("Day-Split Conf");
    await page.getByTestId("input-external-start-date").fill("2026-05-01");
    await page.getByTestId("input-external-end-date").fill("2026-05-02");

    // Enable day-split.
    await page.getByTestId("toggle-split-by-day").click();

    // Wait for day sections to render, then fill activity for Day 1.
    await expect(page.getByText(daySectionRe(1))).toBeVisible({ timeout: 3_000 });
    await page.getByTestId("input-activity-name-0").fill("Hotel");
    await page.getByTestId("input-activity-amount-0").fill("2000000");

    // Submit.
    await page.getByTestId("button-submit-external-trip").click();

    // Wait for POST to be captured (navigation to detail page).
    await expect(page.getByText(/Day-Split Conf|E2E Day-Split Trip/)).toBeVisible({
      timeout: 15_000,
    });

    // The activities in the payload must include dayNumber.
    expect(capturedBody).not.toBeNull();
    const data = (capturedBody as { data: { activities: Array<{ name: string; dayNumber: number | null }> } }).data;
    const hotelActivity = data.activities.find((a) => a.name === "Hotel");
    expect(hotelActivity).toBeDefined();
    expect(hotelActivity!.dayNumber).toBe(1);
  });

  // ── detail view: day-split section rendering ──────────────────────────────────

  test("detail view renders day-split section headers when activities have dayNumber", async ({
    page,
  }) => {
    const payload = makeDetailPayload(
      [
        { id: 301, name: "Hotel", plannedAmount: 3_000_000, actualLak: 1_500_000, dayNumber: 1 },
        { id: 302, name: "Meals", plannedAmount: 800_000, actualLak: 400_000, dayNumber: 2 },
      ],
      [],
    );
    await setupMocks(page, payload);
    await openDetailPage(page);

    // Both day-section headers must be visible.
    await expect(page.getByText(daySectionRe(1))).toBeVisible({ timeout: 5_000 });
    await expect(page.getByText(daySectionRe(2))).toBeVisible({ timeout: 5_000 });
  });

  test("activities appear under the correct day section header", async ({
    page,
  }) => {
    const payload = makeDetailPayload(
      [
        { id: 301, name: "Hotel", plannedAmount: 3_000_000, actualLak: 1_500_000, dayNumber: 1 },
        { id: 302, name: "Boat Tour", plannedAmount: 600_000, actualLak: 600_000, dayNumber: 2 },
      ],
      [],
    );
    await setupMocks(page, payload);
    await openDetailPage(page);

    // Check Day 1 section contains "Hotel".
    const day1Section = page.locator("div").filter({ hasText: daySectionRe(1) }).first();
    await expect(day1Section.getByTestId("row-activity-301")).toBeVisible({
      timeout: 5_000,
    });

    // Check Day 2 section contains "Boat Tour".
    const day2Section = page.locator("div").filter({ hasText: daySectionRe(2) }).first();
    await expect(day2Section.getByTestId("row-activity-302")).toBeVisible({
      timeout: 5_000,
    });
  });

  // ── budget bars: color states ─────────────────────────────────────────────────

  test("budget bar for an activity within budget uses the primary (normal) color class", async ({
    page,
  }) => {
    // 50% used — normal, primary color.
    const payload = makeDetailPayload(
      [
        { id: 401, name: "Transport", plannedAmount: 2_000_000, actualLak: 1_000_000, dayNumber: 1 },
      ],
      [],
    );
    await setupMocks(page, payload);
    await openDetailPage(page);

    await expect(page.getByTestId("row-activity-401")).toBeVisible({
      timeout: 5_000,
    });
    const fill = page.getByTestId("budget-bar-fill-activity-401");
    await expect(fill).toBeVisible();
    await expect(fill).toHaveClass(/bg-primary/);
    await expect(fill).not.toHaveClass(/bg-amber-500/);
    await expect(fill).not.toHaveClass(/bg-destructive/);
  });

  test("budget bar turns amber when actual spend reaches 80% of planned", async ({
    page,
  }) => {
    // 85% used — warning amber.
    const payload = makeDetailPayload(
      [
        { id: 402, name: "Meals", plannedAmount: 1_000_000, actualLak: 850_000, dayNumber: 1 },
      ],
      [],
    );
    await setupMocks(page, payload);
    await openDetailPage(page);

    await expect(page.getByTestId("row-activity-402")).toBeVisible({
      timeout: 5_000,
    });
    const fill = page.getByTestId("budget-bar-fill-activity-402");
    await expect(fill).toBeVisible();
    await expect(fill).toHaveClass(/bg-amber-500/);
    await expect(fill).not.toHaveClass(/bg-destructive/);
  });

  test("budget bar turns red when actual spend exceeds planned budget", async ({
    page,
  }) => {
    // 120% used — over budget red.
    const payload = makeDetailPayload(
      [
        { id: 403, name: "Shopping", plannedAmount: 500_000, actualLak: 600_000, dayNumber: 1 },
      ],
      [],
    );
    await setupMocks(page, payload);
    await openDetailPage(page);

    await expect(page.getByTestId("row-activity-403")).toBeVisible({
      timeout: 5_000,
    });
    const fill = page.getByTestId("budget-bar-fill-activity-403");
    await expect(fill).toBeVisible();
    await expect(fill).toHaveClass(/bg-destructive/);
    await expect(fill).not.toHaveClass(/bg-amber-500/);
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

  // ── day re-assignment ─────────────────────────────────────────────────────────

  test("re-assigning a General activity to Day 1 via the day-picker saves and moves it to the Day 1 section", async ({
    page,
  }) => {
    const GENERAL_ACTIVITY_ID = 901;
    const DAY1_ANCHOR_ID = 902;

    // currentPayload is mutated by the PATCH mock so the subsequent GET
    // re-fetch returns the post-edit state.
    let currentPayload = makeDetailPayload(
      [
        { id: GENERAL_ACTIVITY_ID, name: "General Task", plannedAmount: 1_000_000, actualLak: 0, dayNumber: null },
        { id: DAY1_ANCHOR_ID, name: "Day 1 Hotel", plannedAmount: 2_000_000, actualLak: 0, dayNumber: 1 },
      ],
      [],
    );

    // Mock /api/me so the app renders the external shell.
    await page.route("**/api/me", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(EXTERNAL_USER),
      }),
    );

    // Mock the external trips list (needed for routing guard).
    await page.route("**/api/external/trips", (route) => {
      if (route.request().method() !== "GET") { route.continue(); return; }
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) });
    });

    // Mock the trip detail — always serves currentPayload so the POST-save
    // re-fetch automatically gets the updated state.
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

    // Mock the activity PATCH — update currentPayload so the next GET returns
    // the activity in Day 1.
    await page.route(`**/api/external/activities/${GENERAL_ACTIVITY_ID}`, (route) => {
      if (route.request().method() === "PATCH") {
        currentPayload = makeDetailPayload(
          [
            { id: GENERAL_ACTIVITY_ID, name: "General Task", plannedAmount: 1_000_000, actualLak: 0, dayNumber: 1 },
            { id: DAY1_ANCHOR_ID, name: "Day 1 Hotel", plannedAmount: 2_000_000, actualLak: 0, dayNumber: 1 },
          ],
          [],
        );
        route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
        return;
      }
      route.continue();
    });

    await openDetailPage(page);

    // ── initial state: 901 in General, 902 in Day 1 ──────────────────────────
    const generalSection = page.getByTestId("activity-section-general");
    const day1Section = page.getByTestId("activity-section-day-1");

    await expect(generalSection).toBeVisible({ timeout: 5_000 });
    await expect(generalSection.getByTestId(`row-activity-${GENERAL_ACTIVITY_ID}`)).toBeVisible();
    await expect(day1Section).toBeVisible();
    await expect(day1Section.getByTestId(`row-activity-${DAY1_ANCHOR_ID}`)).toBeVisible();

    // ── open edit for the General activity ───────────────────────────────────
    await page.getByTestId(`button-edit-activity-${GENERAL_ACTIVITY_ID}`).click();

    // The day-picker `<select>` appears only when hasDaySplit is true (it is).
    const dayPicker = page.getByTestId(`select-activity-day-${GENERAL_ACTIVITY_ID}`);
    await expect(dayPicker).toBeVisible({ timeout: 3_000 });

    // Picker starts on the "General" option (empty value).
    await expect(dayPicker).toHaveValue("");

    // Select Day 1 (option value "1").
    await dayPicker.selectOption("1");

    // ── save ─────────────────────────────────────────────────────────────────
    await page.getByTestId(`button-save-activity-${GENERAL_ACTIVITY_ID}`).click();

    // ── post-save state: General section gone, activity now in Day 1 ─────────
    // React Query invalidates the cache → GET re-fetches → returns updated payload.
    await expect(generalSection).toBeHidden({ timeout: 10_000 });
    await expect(day1Section).toBeVisible();
    await expect(day1Section.getByTestId(`row-activity-${GENERAL_ACTIVITY_ID}`)).toBeVisible({
      timeout: 10_000,
    });
    await expect(day1Section.getByTestId(`row-activity-${DAY1_ANCHOR_ID}`)).toBeVisible();
  });
});
