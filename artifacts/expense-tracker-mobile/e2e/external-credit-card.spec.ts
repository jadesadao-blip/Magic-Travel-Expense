import { test, expect, type Page, type Route } from "@playwright/test";
import { describeMetroOnly } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage for paying by credit card on the EXTERNAL trip flow in the Expo
 * mobile app. Mirrors the web suite's `external-credit-card.spec.ts`:
 *
 *   ✓ Create form: "I have a credit card" toggle reveals the per-currency
 *     limit input; the POST carries `creditCardAmounts` alongside the cash.
 *   ✓ Detail screen: the credit limit renders as its own row (per-currency
 *     breakdown + kip total) and the funding-split card shows cash vs credit
 *     spent/remaining.
 *   ✓ Expense sheet: the Cash/Credit chips appear only for plans with a card;
 *     picking Credit locks the currency to the trip's base currency (picker
 *     replaced by a read-only value) and the saved expense carries
 *     `paymentMethod: "CREDIT_CARD"`.
 *   ✓ After saving a credit expense, credit spent/remaining move while the
 *     cash side stays untouched.
 *   ✓ Edit-plan dialog: the credit-card toggle + per-currency limit rows are
 *     seeded from the stored breakdown; adding a card PATCHes
 *     `creditCardAmounts`, unchecking the toggle PATCHes `[]` to clear it.
 *
 * Strategy (same as edit-plan-cancel.spec.ts): no real backend data. Stateful
 * route intercepts fake:
 *   1. GET  /api/me                        → external profile
 *   2. POST /api/external/trips            → captures the create payload and
 *                                            derives totalCredit the way the
 *                                            server does (Σ amount × rate)
 *   3. GET  /api/external/trips/:id        → rebuilt from the mutable state
 *   4. POST /api/external/trips/:id/expenses → appends to the state
 */

const MOCK_TRIP_ID = 9903;

const MOCK_USER = {
  id: 1,
  clerkId: "user_mock",
  email: "magic.external@example.com",
  firstName: "Magic",
  lastName: "External",
  fullName: "Magic External",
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

const TRIP_NAME = "Mobile E2E Credit Card Trip";
const TRIP_START = "2026-06-01";
const TRIP_END = "2026-06-05";
const BASE_CURRENCY = "USD";
const RATE = 21_500;
const CASH_USD = 300; // stored by the app as 300 × 21500 = ₭6,450,000
const CREDIT_LIMIT_USD = 500; // totalCredit = 500 × 21500 = ₭10,750,000
const EXPENSE_USD = 100; // amountLak = 100 × 21500 = ₭2,150,000

interface MockExpense {
  id: number;
  activityId: null;
  activityName: null;
  category: string;
  dayNumber: number | null;
  timeSlot: string | null;
  expenseDate: string;
  amountPaid: number;
  currency: string;
  exchangeRate: number;
  amountLak: number;
  paymentMethod: string | null;
  remark: string | null;
  attachments: { id: number; fileType: string; fileUrl: string }[];
  createdByName: string | null;
}

interface MockState {
  created: boolean;
  createBody: Record<string, unknown> | null;
  totalCash: number | null;
  cashAmounts: { currency: string; amount: number }[] | null;
  creditCardAmounts: { currency: string; amount: number }[] | null;
  totalCredit: number | null;
  expenses: MockExpense[];
  expenseBodies: Record<string, unknown>[];
  patchBodies: Record<string, unknown>[];
}

function buildDetailResponse(state: MockState) {
  const actualTotal = state.expenses.reduce((sum, e) => sum + e.amountLak, 0);
  // Per-currency spend totals (foreign only matters for the summary chips).
  const byCurrency = new Map<string, number>();
  for (const e of state.expenses) {
    byCurrency.set(e.currency, (byCurrency.get(e.currency) ?? 0) + e.amountPaid);
  }
  return {
    trip: {
      id: MOCK_TRIP_ID,
      tripName: TRIP_NAME,
      destination: "New York",
      startDate: TRIP_START,
      endDate: TRIP_END,
      baseCurrency: BASE_CURRENCY,
      exchangeRates: [{ currency: BASE_CURRENCY, rate: RATE }],
      effectiveRates: [{ currency: BASE_CURRENCY, rate: RATE }],
      totalCash: state.totalCash,
      cashAmounts: state.cashAmounts,
      creditCardAmounts: state.creditCardAmounts,
      totalCredit: state.totalCredit,
      ownerId: 1,
      ownerName: "Magic External",
      ownerAvatarUrl: null,
      isOwner: true,
      permission: "EDIT",
    },
    activities: [],
    expenses: state.expenses,
    exchanges: [],
    summary: {
      plannedTotal: 0,
      actualTotal,
      byActivity: [],
      byCategory: [],
      // The detail screen maps over this unconditionally — omitting it
      // crashes the screen into the ErrorBoundary.
      currencyTotals: [...byCurrency.entries()].map(([currency, amount]) => ({
        currency,
        amount,
      })),
      cashBalances: [],
    },
  };
}

/** Derive totalCredit exactly like the server: Σ limit amount × its rate. */
function deriveTotalCredit(
  rows: { currency: string; amount: number }[] | null | undefined,
): number | null {
  if (!rows || rows.length === 0) return null;
  return rows.reduce(
    (sum, r) => sum + r.amount * (r.currency === BASE_CURRENCY ? RATE : 1),
    0,
  );
}

async function installMocks(page: Page): Promise<MockState> {
  const state: MockState = {
    created: false,
    createBody: null,
    totalCash: null,
    cashAmounts: null,
    creditCardAmounts: null,
    totalCredit: null,
    expenses: [],
    expenseBodies: [],
    patchBodies: [],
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

  await page.route("**/api/external/trips", (route: Route) => {
    const method = route.request().method();
    if (method === "POST") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      state.created = true;
      state.createBody = body;
      // The create form sends ONLY the per-currency cash breakdown (the
      // legacy single `totalCash` figure is never sent since the
      // cash-breakdown change); the server stores the rows and derives the
      // kip total from them (Σ amount × its rate).
      const cashRows =
        (body.cashAmounts as { currency: string; amount: number }[]) ?? null;
      state.cashAmounts = cashRows && cashRows.length > 0 ? cashRows : null;
      state.totalCash = state.cashAmounts
        ? state.cashAmounts.reduce(
            (sum, r) =>
              sum + r.amount * (r.currency === BASE_CURRENCY ? RATE : 1),
            0,
          )
        : null;
      state.creditCardAmounts =
        (body.creditCardAmounts as { currency: string; amount: number }[]) ??
        null;
      state.totalCredit = deriveTotalCredit(state.creditCardAmounts);
      route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: MOCK_TRIP_ID }),
      });
    } else if (method === "GET") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
    } else {
      route.continue();
    }
  });

  await page.route(`**/api/external/trips/${MOCK_TRIP_ID}`, (route) => {
    const method = route.request().method();
    if (method === "GET") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(buildDetailResponse(state)),
      });
    } else if (method === "PATCH" || method === "PUT") {
      // Edit-plan save. Mirror the server's field-presence contract: only the
      // fields carried in the body change; `creditCardAmounts: []` clears the
      // stored card (and its derived kip total).
      const body = route.request().postDataJSON() as Record<string, unknown>;
      state.patchBodies.push(body);
      if ("creditCardAmounts" in body) {
        const rows = body.creditCardAmounts as
          | { currency: string; amount: number }[]
          | null;
        state.creditCardAmounts = rows && rows.length > 0 ? rows : null;
        state.totalCredit = deriveTotalCredit(state.creditCardAmounts);
      }
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      });
    } else {
      route.continue();
    }
  });

  await page.route(
    `**/api/external/trips/${MOCK_TRIP_ID}/expenses`,
    (route: Route) => {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        state.expenseBodies.push(body);
        const amountPaid = body.amountPaid as number;
        const exchangeRate = body.exchangeRate as number;
        state.expenses.push({
          id: state.expenses.length + 1,
          activityId: null,
          activityName: null,
          category: body.category as string,
          dayNumber: (body.dayNumber as number | null) ?? null,
          timeSlot: (body.timeSlot as string | null) ?? null,
          expenseDate: body.expenseDate as string,
          amountPaid,
          currency: body.currency as string,
          exchangeRate,
          amountLak: Math.round(amountPaid * exchangeRate),
          paymentMethod: (body.paymentMethod as string | null) ?? null,
          remark: (body.remark as string | null) ?? null,
          attachments: [],
          createdByName: "Magic External",
        });
        route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ id: state.expenses.length }),
        });
      } else {
        route.continue();
      }
    },
  );

  return state;
}

/** Inline money string the detail screen renders for a foreign-base plan. */
function moneyInline(usd: number): string {
  const lak = Math.round(usd * RATE).toLocaleString("en-US");
  return `${BASE_CURRENCY} ${usd.toLocaleString("en-US", {
    maximumFractionDigits: 2,
  })} (${t.external.approxKip(lak)})`;
}

describeMetroOnly("External credit card — mobile", () => {
  test("full journey: create plan with credit limit → detail breakdown → credit expense locks currency → funding split updates", async ({
    page,
  }) => {
    const state = await installMocks(page);

    // ---- 1. Create a plan with cash + a credit card limit -----------------
    await page.goto("/external/new", { waitUntil: "domcontentloaded" });
    const nameInput = page.getByTestId("external-trip-name");
    await expect(nameInput).toBeVisible({ timeout: 15_000 });
    await nameInput.fill(TRIP_NAME);
    await page.getByTestId("external-start-date").fill(TRIP_START);
    await page.getByTestId("external-end-date").fill(TRIP_END);

    // Foreign base currency with an explicit rate.
    await page.getByTestId(`external-budget-currency-${BASE_CURRENCY}`).click();
    await page.getByTestId("external-budget-rate").fill(String(RATE));
    await page.getByTestId("external-total-cash").fill(String(CASH_USD));

    // The limit input is hidden until the toggle is switched on.
    await expect(page.getByTestId("external-credit-limit")).toBeHidden();
    await page.getByTestId("external-credit-card-toggle").click();
    const limitInput = page.getByTestId("external-credit-limit");
    await expect(limitInput).toBeVisible();
    await limitInput.fill(String(CREDIT_LIMIT_USD));

    await page.getByTestId("external-submit-trip").click();

    // The create payload carries the per-currency credit limit; the kip cash
    // total is derived on-device (300 × 21500).
    await expect
      .poll(() => state.created, { timeout: 10_000 })
      .toBe(true);
    expect(state.createBody?.baseCurrency).toBe(BASE_CURRENCY);
    expect(state.createBody?.cashAmounts).toEqual([
      { currency: BASE_CURRENCY, amount: CASH_USD },
    ]);
    // The legacy single-figure key must never come back.
    expect(state.createBody).not.toHaveProperty("totalCash");
    expect(state.createBody?.creditCardAmounts).toEqual([
      { currency: BASE_CURRENCY, amount: CREDIT_LIMIT_USD },
    ]);

    // ---- 2. Detail: credit limit row + funding split at zero spend --------
    await expect(page.getByText(TRIP_NAME)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("text-credit-limit-breakdown")).toHaveText(
      `${BASE_CURRENCY} ${CREDIT_LIMIT_USD}`,
    );
    await expect(page.getByTestId("text-total-credit")).toHaveText(
      t.external.approxKip(
        (CREDIT_LIMIT_USD * RATE).toLocaleString("en-US"),
      ),
    );
    const fundingSplit = page.getByTestId("card-funding-split");
    await expect(fundingSplit).toBeVisible();
    await expect(page.getByTestId("text-credit-spent")).toHaveText(
      t.external.fundingSpent(moneyInline(0)),
    );
    await expect(page.getByTestId("text-credit-remaining")).toHaveText(
      t.external.fundingRemaining(moneyInline(CREDIT_LIMIT_USD)),
    );
    await expect(page.getByTestId("text-cash-spent")).toHaveText(
      t.external.fundingSpent(moneyInline(0)),
    );
    await expect(page.getByTestId("text-cash-remaining")).toHaveText(
      t.external.fundingRemaining(moneyInline(CASH_USD)),
    );

    // ---- 3. Record an expense paid by credit card --------------------------
    await page.getByTestId("external-add-expense").click();
    await expect(page.getByTestId("chip-pay-cash")).toBeVisible({
      timeout: 10_000,
    });

    // Cash is the default: the currency picker chips are interactive.
    await expect(page.getByTestId("external-currency-locked")).toBeHidden();

    await page.getByTestId("chip-type-food").click();
    await page.getByTestId("external-input-amount").fill(String(EXPENSE_USD));

    // Switching to Credit locks the currency to the trip's base currency —
    // the picker is replaced by a read-only value.
    await page.getByTestId("chip-pay-credit").click();
    const locked = page.getByTestId("external-currency-locked");
    await expect(locked).toBeVisible();
    await expect(locked).toContainText(BASE_CURRENCY);

    await page.getByTestId("external-save-expense").click();

    // The saved expense carries the funding source, base currency, and rate.
    await expect
      .poll(() => state.expenseBodies.length, { timeout: 10_000 })
      .toBe(1);
    const sent = state.expenseBodies[0];
    expect(sent.paymentMethod).toBe("CREDIT_CARD");
    expect(sent.currency).toBe(BASE_CURRENCY);
    expect(sent.exchangeRate).toBe(RATE);
    expect(sent.amountPaid).toBe(EXPENSE_USD);

    // ---- 4. Funding split: credit moved, cash untouched --------------------
    await expect(page.getByTestId("text-credit-spent")).toHaveText(
      t.external.fundingSpent(moneyInline(EXPENSE_USD)),
      { timeout: 10_000 },
    );
    await expect(page.getByTestId("text-credit-remaining")).toHaveText(
      t.external.fundingRemaining(moneyInline(CREDIT_LIMIT_USD - EXPENSE_USD)),
    );
    await expect(page.getByTestId("text-cash-spent")).toHaveText(
      t.external.fundingSpent(moneyInline(0)),
    );
    await expect(page.getByTestId("text-cash-remaining")).toHaveText(
      t.external.fundingRemaining(moneyInline(CASH_USD)),
    );
  });

  test("plan without a credit card shows no funding split and no payment chips", async ({
    page,
  }) => {
    const state = await installMocks(page);
    // Simulate a pre-existing plan that has cash but no credit card.
    state.created = true;
    state.totalCash = CASH_USD * RATE;

    await page.goto(`/external/${MOCK_TRIP_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText(TRIP_NAME)).toBeVisible({ timeout: 15_000 });

    await expect(page.getByTestId("card-funding-split")).toBeHidden();
    await expect(
      page.getByTestId("text-credit-limit-breakdown"),
    ).toBeHidden();

    await page.getByTestId("external-add-expense").click();
    await expect(page.getByTestId("external-input-amount")).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByTestId("chip-pay-cash")).toBeHidden();
    await expect(page.getByTestId("chip-pay-credit")).toBeHidden();
  });

  test("edit-plan dialog: add a credit card, then remove it via the toggle", async ({
    page,
  }) => {
    const state = await installMocks(page);
    // Pre-existing plan with cash but no credit card yet.
    state.created = true;
    state.totalCash = CASH_USD * RATE;

    await page.goto(`/external/${MOCK_TRIP_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText(TRIP_NAME)).toBeVisible({ timeout: 15_000 });

    // ---- 1. Open the edit dialog and switch the credit card on ------------
    await page.getByTestId("external-edit-btn").click();
    await page.getByTestId("external-chooser-edit-plan").click();
    const toggle = page.getByTestId("external-edit-credit-card-toggle");
    await expect(toggle).toBeVisible({ timeout: 10_000 });
    // No card stored → the limit rows start hidden.
    await expect(page.getByTestId("external-edit-credit-limit")).toBeHidden();
    await toggle.click();
    const limitInput = page.getByTestId("external-edit-credit-limit");
    await expect(limitInput).toBeVisible();
    await limitInput.fill(String(CREDIT_LIMIT_USD));
    await page.getByTestId("external-edit-plan-save").click();

    // The PATCH carries the per-currency limit; the detail refetch now shows
    // the credit row + funding split.
    await expect
      .poll(() => state.patchBodies.length, { timeout: 10_000 })
      .toBe(1);
    expect(state.patchBodies[0].creditCardAmounts).toEqual([
      { currency: BASE_CURRENCY, amount: CREDIT_LIMIT_USD },
    ]);
    await expect(page.getByTestId("text-credit-limit-breakdown")).toHaveText(
      `${BASE_CURRENCY} ${CREDIT_LIMIT_USD}`,
      { timeout: 10_000 },
    );
    await expect(page.getByTestId("card-funding-split")).toBeVisible();

    // ---- 2. Reopen: the toggle is seeded on with the stored limit ---------
    await page.getByTestId("external-edit-btn").click();
    await page.getByTestId("external-chooser-edit-plan").click();
    const seededInput = page.getByTestId("external-edit-credit-limit");
    await expect(seededInput).toBeVisible({ timeout: 10_000 });
    await expect(seededInput).toHaveValue(String(CREDIT_LIMIT_USD));

    // ---- 3. Uncheck the toggle → PATCH sends [] to clear the card ---------
    await page.getByTestId("external-edit-credit-card-toggle").click();
    await expect(seededInput).toBeHidden();
    await page.getByTestId("external-edit-plan-save").click();

    await expect
      .poll(() => state.patchBodies.length, { timeout: 10_000 })
      .toBe(2);
    expect(state.patchBodies[1].creditCardAmounts).toEqual([]);
    await expect(page.getByTestId("card-funding-split")).toBeHidden({
      timeout: 10_000,
    });
  });
});
