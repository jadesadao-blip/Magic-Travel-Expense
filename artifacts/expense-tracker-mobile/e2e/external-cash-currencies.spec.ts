import { test, expect, type Page } from "@playwright/test";
import { describeMetroOnly } from "./helpers";

/**
 * E2E coverage for per-currency cash entry on the external-plan create and
 * edit screens in the Expo mobile app.
 *
 * The mobile external plan flow renders one cash row per configured currency
 * (base currency + every additional-currency row) and submits `cashAmounts`
 * (per-currency breakdown) instead of the legacy single `totalCash` figure.
 * Unit tests cover the parsing logic; this spec walks the real create → edit
 * → save flow against the Metro bundle and asserts the actual network
 * payloads, so a regression cannot silently corrupt saved plan cash
 * breakdowns.
 *
 * Covered:
 *   ✓ Create: base-currency (LAK) cash + an added extra-currency (USD) cash
 *     row → POST body carries both `cashAmounts` entries plus the USD rate,
 *     and no legacy `totalCash` key.
 *   ✓ Edit (modern plan): stored `cashAmounts` seed one row per currency;
 *     changing one row PATCHes the full per-currency breakdown.
 *   ✓ Edit (legacy foreign plan, only `totalCash`): the stored LAK figure is
 *     converted through the base rate and seeds the single base-currency row;
 *     saving after an edit sends `cashAmounts`, never `totalCash`.
 *   ✓ Edit (legacy LAK plan): `totalCash` seeds the LAK row verbatim, and
 *     saving without changes sends NO PATCH at all (legacy plans stay
 *     untouched).
 *
 * Strategy (same as edit-plan-cancel.spec.ts): no real external user is
 * required. Route intercepts fake `/api/me` (isExternal) and the external
 * trip endpoints; POST/PATCH bodies are captured for assertions.
 */

const MOCK_TRIP_ID = 9905;
const CREATED_TRIP_ID = 9906;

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

const TRIP_NAME = "Mobile E2E Cash Currencies Test";

interface TripOverrides {
  baseCurrency?: string;
  exchangeRates?: { currency: string; rate: number }[];
  totalCash?: number | null;
  cashAmounts?: { currency: string; amount: number }[] | null;
}

function makeTripResponse(overrides: TripOverrides = {}) {
  return {
    trip: {
      id: MOCK_TRIP_ID,
      tripName: TRIP_NAME,
      destination: "Bangkok",
      startDate: "2026-06-01",
      endDate: "2026-06-10",
      baseCurrency: overrides.baseCurrency ?? "LAK",
      exchangeRates: overrides.exchangeRates ?? [],
      effectiveRates: overrides.exchangeRates ?? [],
      totalCash: overrides.totalCash ?? null,
      cashAmounts: overrides.cashAmounts ?? null,
      creditCardAmounts: null,
      totalCredit: null,
      ownerId: 1,
      ownerName: "Magic Employee",
      ownerAvatarUrl: null,
      isOwner: true,
      permission: "EDIT",
    },
    activities: [],
    expenses: [],
    summary: {
      plannedTotal: 0,
      actualTotal: 0,
      byActivity: [],
      byCategory: [],
      // The detail screen maps over this unconditionally — omitting it
      // crashes the screen into the ErrorBoundary.
      currencyTotals: [],
      cashBalances: [],
    },
  };
}

interface CapturedRequest {
  method: string;
  body: Record<string, unknown>;
}

/**
 * Install route intercepts faking the external profile and trip endpoints.
 * Every POST to the collection and PATCH/PUT to the detail endpoint is
 * captured (method + parsed JSON body) for payload assertions.
 */
async function installExternalMocks(
  page: Page,
  tripOverrides: TripOverrides = {},
): Promise<{ captured: CapturedRequest[] }> {
  const captured: CapturedRequest[] = [];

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
        body: JSON.stringify(makeTripResponse(tripOverrides)),
      });
    } else if (method === "PATCH" || method === "PUT") {
      captured.push({
        method,
        body: route.request().postDataJSON() as Record<string, unknown>,
      });
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ id: MOCK_TRIP_ID }),
      });
    } else {
      route.continue();
    }
  });

  // Detail screen for the freshly-created trip (create test redirects here).
  await page.route(`**/api/external/trips/${CREATED_TRIP_ID}`, (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(makeTripResponse()),
      });
    } else {
      route.continue();
    }
  });

  await page.route("**/api/external/trips", (route) => {
    const method = route.request().method();
    if (method === "GET") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
    } else if (method === "POST") {
      captured.push({
        method,
        body: route.request().postDataJSON() as Record<string, unknown>,
      });
      route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: CREATED_TRIP_ID }),
      });
    } else {
      route.continue();
    }
  });

  return { captured };
}

async function openDetailAndEditPlan(page: Page) {
  await page.goto(`/external/${MOCK_TRIP_ID}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByText(TRIP_NAME)).toBeVisible({ timeout: 15_000 });
  const editBtn = page.getByTestId("external-edit-btn");
  await expect(editBtn).toBeVisible({ timeout: 10_000 });
  await editBtn.click();
  await page.getByTestId("external-chooser-edit-plan").click();
  await expect(page.getByTestId("external-edit-plan-name")).toBeVisible({
    timeout: 5_000,
  });
}

describeMetroOnly("External plan cash in every currency — mobile", () => {
  test("create: cash entered per currency (base LAK + added USD) submits both cashAmounts entries and the USD rate", async ({
    page,
  }) => {
    const mocks = await installExternalMocks(page);

    await page.goto("/external/new", { waitUntil: "domcontentloaded" });

    const nameInput = page.getByTestId("external-trip-name");
    await expect(nameInput).toBeVisible({ timeout: 15_000 });
    await nameInput.fill("Multi-currency cash trip");

    // Base currency defaults to LAK; its cash row is always present.
    const baseCash = page.getByTestId("external-total-cash");
    await expect(baseCash).toBeVisible();
    await baseCash.fill("5000000");
    // Live thousands formatting must not corrupt the numeric value.
    await expect(baseCash).toHaveValue("5,000,000");

    // Add an extra currency row. With base LAK the first free option is USD,
    // pre-seeded with its default rate (22,000 kip).
    await page.getByTestId("external-add-currency").click();
    await expect(page.getByTestId("external-extra-currency-0")).toContainText(
      "USD",
    );
    await expect(page.getByTestId("external-extra-rate-0")).toHaveValue(
      "22,000",
    );

    // A dedicated cash row appears for the extra currency.
    const usdCash = page.getByTestId("external-total-cash-USD");
    await expect(usdCash).toBeVisible();
    await usdCash.fill("300");

    // Submit and capture the POST payload.
    await page.getByTestId("external-submit-trip").click();
    await expect
      .poll(() => mocks.captured.length, { timeout: 10_000 })
      .toBeGreaterThan(0);

    const post = mocks.captured.find((r) => r.method === "POST");
    expect(post).toBeTruthy();
    expect(post!.body.cashAmounts).toEqual([
      { currency: "LAK", amount: 5_000_000 },
      { currency: "USD", amount: 300 },
    ]);
    // The extra currency's rate rides along so the server can derive the
    // stored kip equivalent.
    expect(post!.body.exchangeRates).toEqual([
      { currency: "USD", rate: 22_000 },
    ]);
    // The legacy single-figure field must NOT be sent.
    expect(post!.body).not.toHaveProperty("totalCash");

    // The app navigates to the created trip's detail screen.
    await expect(page.getByText(TRIP_NAME)).toBeVisible({ timeout: 15_000 });
  });

  test("edit: stored per-currency cashAmounts seed one row each; saving a change PATCHes the full breakdown", async ({
    page,
  }) => {
    const mocks = await installExternalMocks(page, {
      baseCurrency: "THB",
      exchangeRates: [{ currency: "THB", rate: 620 }],
      // Derived kip total: 2,000 × 620 + 500,000 = 1,740,000.
      totalCash: 1_740_000,
      cashAmounts: [
        { currency: "THB", amount: 2000 },
        { currency: "LAK", amount: 500_000 },
      ],
    });
    await openDetailAndEditPlan(page);

    // One row per stored currency, seeded with the stored amounts.
    const thbRow = page.getByTestId("external-edit-plan-total-cash");
    const lakRow = page.getByTestId("external-edit-plan-total-cash-LAK");
    await expect(thbRow).toHaveValue("2,000");
    await expect(lakRow).toHaveValue("500,000");

    // Bump the base-currency (THB) amount; leave LAK untouched.
    await thbRow.fill("2500");
    await page.getByTestId("external-edit-plan-save").click();

    await expect
      .poll(() => mocks.captured.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
    const patch = mocks.captured.find((r) => r.method === "PATCH");
    expect(patch).toBeTruthy();
    // The FULL per-currency breakdown is sent — the untouched LAK row must
    // survive, or a save would silently drop it from the plan.
    expect(patch!.body.cashAmounts).toEqual([
      { currency: "THB", amount: 2500 },
      { currency: "LAK", amount: 500_000 },
    ]);
    expect(patch!.body).not.toHaveProperty("totalCash");
  });

  test("edit: adding a NEW currency rate in the dialog opens a fresh cash row whose amount is saved in cashAmounts", async ({
    page,
  }) => {
    const mocks = await installExternalMocks(page, {
      baseCurrency: "THB",
      exchangeRates: [{ currency: "THB", rate: 620 }],
      totalCash: 1_240_000,
      cashAmounts: [{ currency: "THB", amount: 2000 }],
    });
    await openDetailAndEditPlan(page);

    // Only the stored THB row exists — no USD row before the rate is added.
    await expect(
      page.getByTestId("external-edit-plan-total-cash"),
    ).toHaveValue("2,000");
    await expect(
      page.getByTestId("external-edit-plan-total-cash-USD"),
    ).toHaveCount(0);

    // Add a NEW USD rate via the inline rate editor.
    await page.getByTestId("external-new-rate-currency").fill("USD");
    await page.getByTestId("external-new-rate-value").fill("22000");
    await page.getByTestId("external-add-rate").click();
    // The rate lands in the draft-rates list…
    await expect(page.getByTestId("external-rate-input-USD")).toHaveValue(
      "22000",
    );
    // …and a fresh USD cash row appears immediately (reactive derivation).
    const usdRow = page.getByTestId("external-edit-plan-total-cash-USD");
    await expect(usdRow).toBeVisible();
    await expect(usdRow).toHaveValue("");

    // Type cash for the new currency and save.
    await usdRow.fill("300");
    await page.getByTestId("external-edit-plan-save").click();

    await expect
      .poll(() => mocks.captured.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
    const patch = mocks.captured.find((r) => r.method === "PATCH");
    expect(patch).toBeTruthy();
    // The typed USD cash must NOT be silently lost — both the existing THB
    // entry and the new USD entry ride in the breakdown.
    expect(patch!.body.cashAmounts).toEqual([
      { currency: "THB", amount: 2000 },
      { currency: "USD", amount: 300 },
    ]);
    // The new rate itself is persisted alongside.
    expect(patch!.body.exchangeRates).toEqual([
      { currency: "THB", rate: 620 },
      { currency: "USD", rate: 22_000 },
    ]);
    expect(patch!.body).not.toHaveProperty("totalCash");
  });

  test("edit legacy foreign plan (only totalCash): stored kip converts through the base rate into the single base-currency row; saving sends cashAmounts", async ({
    page,
  }) => {
    const mocks = await installExternalMocks(page, {
      baseCurrency: "THB",
      exchangeRates: [{ currency: "THB", rate: 620 }],
      // Legacy plan: only the derived LAK figure exists.
      totalCash: 1_240_000,
      cashAmounts: null,
    });
    await openDetailAndEditPlan(page);

    // 1,240,000 kip ÷ 620 = 2,000 THB seeds the base-currency row.
    const thbRow = page.getByTestId("external-edit-plan-total-cash");
    await expect(thbRow).toHaveValue("2,000");
    // No stored LAK entry → no LAK row.
    await expect(
      page.getByTestId("external-edit-plan-total-cash-LAK"),
    ).toHaveCount(0);

    await thbRow.fill("2100");
    await page.getByTestId("external-edit-plan-save").click();

    await expect
      .poll(() => mocks.captured.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
    const patch = mocks.captured.find((r) => r.method === "PATCH");
    expect(patch).toBeTruthy();
    expect(patch!.body.cashAmounts).toEqual([
      { currency: "THB", amount: 2100 },
    ]);
    expect(patch!.body).not.toHaveProperty("totalCash");
  });

  test("edit legacy LAK plan: totalCash seeds the LAK row verbatim; saving without changes sends NO PATCH", async ({
    page,
  }) => {
    const mocks = await installExternalMocks(page, {
      baseCurrency: "LAK",
      exchangeRates: [],
      totalCash: 750_000,
      cashAmounts: null,
    });
    await openDetailAndEditPlan(page);

    // LAK base rate is 1:1 — the stored figure seeds the row unchanged.
    const lakRow = page.getByTestId("external-edit-plan-total-cash");
    await expect(lakRow).toHaveValue("750,000");

    // Save without touching anything — the dialog must close with no PATCH,
    // so an untouched legacy plan can never be rewritten (or corrupted).
    await page.getByTestId("external-edit-plan-save").click();
    await expect(page.getByTestId("external-edit-plan-name")).toBeHidden({
      timeout: 5_000,
    });
    expect(mocks.captured.filter((r) => r.method === "PATCH")).toHaveLength(0);
  });
});
