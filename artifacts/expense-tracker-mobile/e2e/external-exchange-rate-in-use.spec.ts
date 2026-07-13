import { test, expect, type Page } from "@playwright/test";
import { describeMetroOnly } from "./helpers";
import { t } from "./i18n";
import { DESTINATION_LIST } from "../constants/destinations";

/**
 * E2E coverage for the blocked edit/delete of a cash exchange on the mobile
 * (Expo-web) external trip detail screen — the mobile mirror of the web
 * suite's "rate in use" tests in
 * `artifacts/expense-tracker/e2e/external-cash-exchange.spec.ts`.
 *
 * When the server refuses to change an exchange because it is the only rate
 * source for a currency that still has expenses, it responds
 * 422 { code: "EXCHANGE_RATE_IN_USE", currencies: ["THB"] }. The card
 * (components/ExternalExchangeCard.tsx) must surface the SPECIFIC localized
 * stranded-currency warning — not the generic save/delete-failed alert — and
 * leave the exchange row and cash balances untouched.
 *
 * Covered
 *   ✓ blocked DELETE → alert dialog with exchangeRateInUse("THB"), the row
 *     survives, balances unchanged
 *   ✓ blocked EDIT (save) → same specific alert, form stays open, and after
 *     cancelling the row keeps its original amounts and balances
 *   ✓ blocked EDIT with a PLAIN 422 (no EXCHANGE_RATE_IN_USE code) → the
 *     no-usable-LAK-rate warning exchangeNoRateFrom(fromCurrency), NOT the
 *     generic save-failed alert; form stays open, state untouched
 *   ✓ blocked CREATE (add-exchange form) with a PLAIN 422 → same
 *     exchangeNoRateFrom(fromCurrency) warning, form stays open, no new row
 *     appears and balances are unchanged
 *
 * Strategy (same as external-cash-exchange.spec.ts): no real external user or
 * trip. Route intercepts fake:
 *   1. GET   /api/me                          → { isExternal: true, ... }
 *   2. GET   /api/external/trips/:id          → deterministic payload with a
 *      seeded 100 USD → 3,500 THB exchange and its derived balances
 *   3. PATCH/DELETE /api/external/exchanges/:id → always 422 rate-in-use
 *
 * On Expo-web the card's alerts go through utils/alert.ts, which uses
 * window.confirm / window.alert — so assertions capture Playwright `dialog`
 * events rather than DOM toasts.
 *
 * NOTE: the trip payload must include `summary.currencyTotals` — the detail
 * screen maps over it unconditionally and omitting it crashes into the
 * ErrorBoundary (see mobile external-detail e2e mock pattern).
 */

const MOCK_TRIP_ID = 9907;
const TRIP_NAME = "Mobile E2E Rate In Use Test";
const EXCHANGE_ID = 501;

/** Canonical destination label for Thailand → destination currency THB. */
const THAILAND = DESTINATION_LIST.find((d) => d.code === "TH")!.label;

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

/** The seeded 100 USD → 3,500 THB exchange (derived rate 1 USD = 35 THB). */
const SEED_EXCHANGE = {
  id: EXCHANGE_ID,
  tripId: MOCK_TRIP_ID,
  fromCurrency: "USD",
  amountGiven: 100,
  toCurrency: "THB",
  amountReceived: 3_500,
  rate: 35,
  createdAt: "2026-07-01T08:00:00.000Z",
};

/**
 * Trip payload with the seeded exchange already applied: brought 1,000 USD,
 * exchanged 100 USD away for 3,500 THB → balances USD 900 / THB 3,500.
 * The blocked mutations never change state, so this is static.
 */
function makeTripPayload() {
  return {
    trip: {
      id: MOCK_TRIP_ID,
      tripName: TRIP_NAME,
      destination: THAILAND,
      startDate: "2026-07-01",
      endDate: "2026-07-05",
      baseCurrency: "USD",
      exchangeRates: [{ currency: "USD", rate: 20_000 }],
      effectiveRates: [
        { currency: "USD", rate: 20_000 },
        // Volume-weighted derived rate: 100 × 20,000 / 3,500 ≈ 571.43
        { currency: "THB", rate: 2_000_000 / 3_500 },
      ],
      totalCash: null,
      cashAmounts: [{ currency: "USD", amount: 1_000 }],
      creditCardAmounts: null,
      totalCredit: null,
      ownerId: 1,
      ownerName: MOCK_USER.fullName,
      ownerAvatarUrl: null,
      permission: "EDIT",
      isOwner: true,
    },
    activities: [],
    expenses: [],
    exchanges: [SEED_EXCHANGE],
    summary: {
      plannedTotal: 0,
      actualTotal: 0,
      byActivity: [],
      byCategory: [],
      // The detail screen maps over this unconditionally — omitting it
      // crashes the screen into the ErrorBoundary.
      currencyTotals: [],
      cashBalances: [
        { currency: "USD", amount: 900 },
        { currency: "THB", amount: 3_500 },
      ],
    },
  };
}

/**
 * Wire all API mocks. POST (create), PATCH and DELETE on exchanges always
 * answer a 422; by default it carries the EXCHANGE_RATE_IN_USE code, while
 * `plain422: true` strips the code to exercise the fallback branch (the
 * from-currency has no usable LAK rate). The returned counters let tests
 * assert the request really reached the server mock (i.e. the alert came
 * from the response, not from client-side validation).
 */
async function setupMocks(
  page: Page,
  options: { plain422?: boolean } = {},
): Promise<{
  patchCount: () => number;
  deleteCount: () => number;
  postCount: () => number;
}> {
  let patches = 0;
  let deletes = 0;
  let posts = 0;

  const errorBody = JSON.stringify(
    options.plain422
      ? { error: "no usable rate" }
      : { code: "EXCHANGE_RATE_IN_USE", currencies: ["THB"] },
  );

  // NOTE: the mobile api-client fetches the profile at `/api/me`, not
  // `/api/users/me`.
  await page.route("**/api/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_USER),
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

  await page.route(`**/api/external/trips/${MOCK_TRIP_ID}`, (route) => {
    if (route.request().method() !== "GET") {
      route.continue();
      return;
    }
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(makeTripPayload()),
    });
  });

  // The exchange is THB's only rate source and THB "still has expenses":
  // every attempt to change or remove it is refused with the specific 422.
  await page.route(`**/api/external/exchanges/${EXCHANGE_ID}`, (route) => {
    const method = route.request().method();
    if (method !== "PATCH" && method !== "DELETE") {
      route.continue();
      return;
    }
    if (method === "PATCH") patches += 1;
    else deletes += 1;
    route.fulfill({
      status: 422,
      contentType: "application/json",
      body: errorBody,
    });
  });

  // The CREATE path: POST from the add-exchange form is refused with the
  // same 422 body — a regression limited to the create mutation hook (e.g.
  // a different error type thrown) must not slip past the edit-only tests.
  await page.route(
    `**/api/external/trips/${MOCK_TRIP_ID}/exchanges`,
    (route) => {
      if (route.request().method() !== "POST") {
        route.continue();
        return;
      }
      posts += 1;
      route.fulfill({
        status: 422,
        contentType: "application/json",
        body: errorBody,
      });
    },
  );

  return {
    patchCount: () => patches,
    deleteCount: () => deletes,
    postCount: () => posts,
  };
}

/** Navigate to the external trip detail screen and wait for it to render. */
async function openDetail(page: Page) {
  await page.goto(`/external/${MOCK_TRIP_ID}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByText(TRIP_NAME)).toBeVisible({ timeout: 20_000 });
}

/** Assert the seeded row and balances are exactly as before the mutation. */
async function expectStateUntouched(page: Page) {
  const row = page.getByTestId(`external-exchange-row-${EXCHANGE_ID}`);
  await expect(row).toBeVisible();
  await expect(row).toContainText("100 USD");
  await expect(row).toContainText("3,500 THB");
  await expect(row).toContainText(
    t.external.exchangeDerivedRate("USD", "THB", "35"),
  );
  await expect(page.getByTestId("external-balance-USD")).toContainText("900");
  await expect(page.getByTestId("external-balance-THB")).toContainText(
    "3,500",
  );
}

describeMetroOnly("External exchange rate-in-use warning — mobile", () => {
  test("blocked delete shows the stranded-currency warning; row and balances unchanged", async ({
    page,
  }) => {
    const mocks = await setupMocks(page);

    // utils/alert.ts uses window.confirm (delete confirmation) and
    // window.alert (the warning) on web — capture both dialogs.
    const alerts: string[] = [];
    page.on("dialog", (dialog) => {
      if (dialog.type() === "alert") alerts.push(dialog.message());
      dialog.accept();
    });

    await openDetail(page);
    await expectStateUntouched(page);

    // Trash → confirm dialog (auto-accepted above) → DELETE → 422.
    await page.getByTestId(`external-delete-exchange-${EXCHANGE_ID}`).click();

    // The SPECIFIC localized rate-in-use alert, naming the stranded currency.
    await expect
      .poll(() => alerts, { timeout: 10_000 })
      .toContain(t.external.exchangeRateInUse("THB"));
    // And NOT the generic delete-failed alert.
    expect(alerts).not.toContain(t.external.exchangeDeleteFail);
    // The alert came from the server's 422, not client-side validation.
    expect(mocks.deleteCount()).toBe(1);

    // The row survives and the balances are untouched.
    await expectStateUntouched(page);
  });

  test("blocked edit shows the stranded-currency warning; row and balances unchanged", async ({
    page,
  }) => {
    const mocks = await setupMocks(page);

    const alerts: string[] = [];
    page.on("dialog", (dialog) => {
      if (dialog.type() === "alert") alerts.push(dialog.message());
      dialog.accept();
    });

    await openDetail(page);
    await expectStateUntouched(page);

    // Pencil → the form opens pre-filled; change both amounts and save.
    await page.getByTestId(`external-edit-exchange-${EXCHANGE_ID}`).click();
    await expect(page.getByTestId("external-exchange-form")).toBeVisible();
    await page.getByTestId("external-exchange-given").fill("200");
    await page.getByTestId("external-exchange-received").fill("7400");
    await page.getByTestId("external-save-exchange").click();

    // The SPECIFIC localized rate-in-use alert, naming the stranded currency.
    await expect
      .poll(() => alerts, { timeout: 10_000 })
      .toContain(t.external.exchangeRateInUse("THB"));
    // And NOT the generic save-failed / no-rate alerts.
    expect(alerts).not.toContain(t.external.exchangeSaveFail);
    expect(alerts).not.toContain(t.external.exchangeNoRateFrom("USD"));
    expect(mocks.patchCount()).toBe(1);

    // The form stays open after the failed save (only success closes it).
    await expect(page.getByTestId("external-exchange-form")).toBeVisible();
    await page.getByTestId("external-cancel-exchange").click();
    await expect(page.getByTestId("external-exchange-form")).toBeHidden();

    // The row keeps its original amounts and the balances are untouched.
    await expectStateUntouched(page);
  });

  test("edit rejected with a plain 422 shows the no-usable-rate warning; form stays open, state unchanged", async ({
    page,
  }) => {
    // Same blocked-edit flow, but the server answers a GENERIC 422 without
    // the EXCHANGE_RATE_IN_USE code — the from-currency has no usable LAK
    // rate. The card must fall back to exchangeNoRateFrom(fromCurrency),
    // never the generic save-failed alert.
    const mocks = await setupMocks(page, { plain422: true });

    const alerts: string[] = [];
    page.on("dialog", (dialog) => {
      if (dialog.type() === "alert") alerts.push(dialog.message());
      dialog.accept();
    });

    await openDetail(page);
    await expectStateUntouched(page);

    // Pencil → the form opens pre-filled; change both amounts and save.
    await page.getByTestId(`external-edit-exchange-${EXCHANGE_ID}`).click();
    await expect(page.getByTestId("external-exchange-form")).toBeVisible();
    await page.getByTestId("external-exchange-given").fill("200");
    await page.getByTestId("external-exchange-received").fill("7400");
    await page.getByTestId("external-save-exchange").click();

    // The SPECIFIC no-usable-LAK-rate alert, naming the from-currency.
    await expect
      .poll(() => alerts, { timeout: 10_000 })
      .toContain(t.external.exchangeNoRateFrom("USD"));
    // And NOT the generic save-failed or rate-in-use alerts.
    expect(alerts).not.toContain(t.external.exchangeSaveFail);
    expect(alerts).not.toContain(t.external.exchangeRateInUse("THB"));
    // The alert came from the server's 422, not client-side validation.
    expect(mocks.patchCount()).toBe(1);

    // The form stays open after the failed save (only success closes it).
    await expect(page.getByTestId("external-exchange-form")).toBeVisible();
    await page.getByTestId("external-cancel-exchange").click();
    await expect(page.getByTestId("external-exchange-form")).toBeHidden();

    // The row keeps its original amounts and the balances are untouched.
    await expectStateUntouched(page);
  });

  test("create rejected with a plain 422 shows the no-usable-rate warning; form stays open, no new row", async ({
    page,
  }) => {
    // Same generic-422 scenario, but through the ADD-exchange form (POST).
    // The create branch of handleSave shares the catch with the edit branch,
    // yet a regression limited to the create mutation hook (e.g. throwing a
    // non-ApiError) would only show here — so it needs its own proof.
    //
    // The form defaults: dominant positive cash balance is THB (3,500 > 900
    // USD) → fromCurrency THB; destination currency THB equals it, so the
    // to-currency falls back to the next option, USD.
    const mocks = await setupMocks(page, { plain422: true });

    const alerts: string[] = [];
    page.on("dialog", (dialog) => {
      if (dialog.type() === "alert") alerts.push(dialog.message());
      dialog.accept();
    });

    await openDetail(page);
    await expectStateUntouched(page);
    await expect(
      page.locator('[data-testid^="external-exchange-row-"]'),
    ).toHaveCount(1);

    // Plus button → empty add form; fill both amounts and save.
    await page.getByTestId("external-add-exchange").click();
    await expect(page.getByTestId("external-exchange-form")).toBeVisible();
    await page.getByTestId("external-exchange-given").fill("500");
    await page.getByTestId("external-exchange-received").fill("14");
    await page.getByTestId("external-save-exchange").click();

    // The SPECIFIC no-usable-LAK-rate alert, naming the from-currency (THB).
    await expect
      .poll(() => alerts, { timeout: 10_000 })
      .toContain(t.external.exchangeNoRateFrom("THB"));
    // And NOT the generic save-failed or rate-in-use alerts.
    expect(alerts).not.toContain(t.external.exchangeSaveFail);
    expect(alerts).not.toContain(t.external.exchangeRateInUse("THB"));
    // The alert came from the server's 422, not client-side validation.
    expect(mocks.postCount()).toBe(1);

    // The form stays open after the failed save (only success closes it).
    await expect(page.getByTestId("external-exchange-form")).toBeVisible();
    await page.getByTestId("external-cancel-exchange").click();
    await expect(page.getByTestId("external-exchange-form")).toBeHidden();

    // No new row appeared; the seeded row and balances are untouched.
    await expect(
      page.locator('[data-testid^="external-exchange-row-"]'),
    ).toHaveCount(1);
    await expectStateUntouched(page);
  });
});
