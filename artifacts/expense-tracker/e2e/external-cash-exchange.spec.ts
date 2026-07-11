import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { t } from "./i18n";
import { DESTINATION_LIST } from "../src/constants/destinations";

/**
 * E2E coverage for the external cash-exchange flow (Task: cash exchanges for
 * external users) on the external trip detail page:
 *
 *   ExternalExchangeCard (artifacts/expense-tracker/src/components/ExternalExchangeCard.tsx)
 *   ExternalExpenseModal (artifacts/expense-tracker/src/components/ExternalExpenseModal.tsx)
 *   detail page          (artifacts/expense-tracker/src/pages/external/detail.tsx)
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Unit tests cover the server routes and the components in isolation, but
 * nothing exercised the full browser flow: record an exchange → the derived
 * rate appears → the effective rate replaces the configured rate in the
 * expense form → the exchanged currency becomes pickable → the per-currency
 * cash-balance chips update after the exchange and after spending.
 *
 * Strategy (same as external-exchange-rates.spec.ts)
 * --------------------------------------------------
 * Sign in once as a seeded employee (beforeAll → storageState), then per-test:
 *   1. Intercept GET /api/me → isExternal:true so the external shell renders.
 *   2. Intercept GET /api/external/trips/:id with a STATEFUL mock that
 *      recomputes effectiveRates and cashBalances from closure state, exactly
 *      mirroring the server logic in artifacts/api-server/src/routes/external.ts
 *      (weighted derived rate REPLACES the configured rate; balances =
 *      brought − given + received − cash spend).
 *   3. Intercept POST …/exchanges and POST …/expenses to mutate that state.
 * After each mutation the components invalidate the trip query → refetch →
 * the mock returns the post-mutation payload, just like production.
 *
 * Covered
 *   ✓ recording an exchange → row with derived rate + updated cash balances
 *   ✓ effective (volume-weighted) rate replaces the configured rate in the
 *     expense form's payload
 *   ✓ expense currency picker offers a currency available only via exchange
 *   ✓ cash-balance chips update again after spending in the exchanged currency
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "ext-cash-exchange-clerk-state.json",
);

/** High fake trip ID — never exists in the real DB; all requests intercepted. */
const TRIP_ID = 77_777;
const TRIP_NAME = "E2E Cash Exchange Test";

/** Canonical destination label for Thailand → destination currency THB. */
const THAILAND = DESTINATION_LIST.find((d) => d.code === "TH")!.label;

/** Fake current-user response that renders the external shell. */
const EXTERNAL_USER = {
  id: 1,
  fullName: "External Exchange E2E",
  department: "External",
  isExternal: true,
  status: "ACTIVE",
  needsProfileUpdate: false,
  role: "EMPLOYEE",
};

interface Rate {
  currency: string;
  rate: number;
}

interface Exchange {
  id: number;
  tripId: number;
  fromCurrency: string;
  amountGiven: number;
  toCurrency: string;
  amountReceived: number;
  rate: number;
  createdAt: string;
}

interface Expense {
  id: number;
  tripId: number;
  activityId: number | null;
  activityName: string | null;
  category: string;
  dayNumber: number | null;
  timeSlot: string | null;
  expenseDate: string;
  amountPaid: number;
  currency: string;
  exchangeRate: number;
  amountLak: number;
  remark: string | null;
  paymentMethod: string;
  attachments: unknown[];
  recordedBy: null;
}

interface MockState {
  configuredRates: Rate[];
  cashAmounts: Array<{ currency: string; amount: number }>;
  exchanges: Exchange[];
  expenses: Expense[];
  nextId: number;
  /** Body of the most recent POST /expenses, for payload assertions. */
  lastExpenseBody: Record<string, unknown> | null;
}

/**
 * Mirror of the server's effective-rate computation: replay exchanges
 * oldest-first; each to-currency's volume-weighted rate
 * (sum givenLak / sum received) REPLACES its configured rate.
 */
function computeEffectiveRates(state: MockState): Rate[] {
  const map = new Map<string, number>(
    state.configuredRates.map((r) => [r.currency, r.rate]),
  );
  const acc = new Map<string, { lak: number; recv: number }>();
  for (const x of [...state.exchanges].sort((a, b) => a.id - b.id)) {
    const fromRate =
      x.fromCurrency === "LAK" ? 1 : (map.get(x.fromCurrency) ?? 0);
    const a = acc.get(x.toCurrency) ?? { lak: 0, recv: 0 };
    a.lak += x.amountGiven * fromRate;
    a.recv += x.amountReceived;
    acc.set(x.toCurrency, a);
    if (a.recv > 0) map.set(x.toCurrency, a.lak / a.recv);
  }
  return Array.from(map, ([currency, rate]) => ({ currency, rate }));
}

/** Mirror of the server's per-currency cash balances. */
function computeCashBalances(
  state: MockState,
): Array<{ currency: string; amount: number }> {
  const bal = new Map<string, number>();
  for (const c of state.cashAmounts) {
    bal.set(c.currency, (bal.get(c.currency) ?? 0) + c.amount);
  }
  for (const x of state.exchanges) {
    bal.set(x.fromCurrency, (bal.get(x.fromCurrency) ?? 0) - x.amountGiven);
    bal.set(x.toCurrency, (bal.get(x.toCurrency) ?? 0) + x.amountReceived);
  }
  for (const e of state.expenses) {
    if (e.paymentMethod === "CREDIT_CARD") continue;
    bal.set(e.currency, (bal.get(e.currency) ?? 0) - e.amountPaid);
  }
  return Array.from(bal, ([currency, amount]) => ({ currency, amount }));
}

function makeTripPayload(state: MockState) {
  const actualTotal = state.expenses.reduce((s, e) => s + e.amountLak, 0);
  return {
    trip: {
      id: TRIP_ID,
      tripName: TRIP_NAME,
      destination: THAILAND,
      startDate: "2026-07-01",
      endDate: "2026-07-05",
      baseCurrency: "USD",
      exchangeRates: state.configuredRates,
      effectiveRates: computeEffectiveRates(state),
      totalCash: null,
      cashAmounts: state.cashAmounts,
      creditCardAmounts: null,
      totalCredit: null,
      ownerId: 1,
      ownerName: EXTERNAL_USER.fullName,
      ownerAvatarUrl: null,
      permission: "EDIT",
      isOwner: true,
    },
    activities: [],
    expenses: state.expenses,
    exchanges: state.exchanges,
    summary: {
      plannedTotal: 0,
      actualTotal,
      byActivity: [],
      byCategory: [],
      currencyTotals: [],
      cashBalances: computeCashBalances(state),
    },
  };
}

/** A pre-recorded 100 USD → 3,500 THB exchange (derived rate 1 USD = 35 THB). */
function seedExchange(state: MockState): void {
  state.exchanges.push({
    id: state.nextId++,
    tripId: TRIP_ID,
    fromCurrency: "USD",
    amountGiven: 100,
    toCurrency: "THB",
    amountReceived: 3_500,
    rate: 35,
    createdAt: "2026-07-01T08:00:00.000Z",
  });
}

/** Wire all API mocks; returns the mutable state for assertions. */
async function setupMocks(
  page: Page,
  configuredRates: Rate[],
  seed?: (state: MockState) => void,
): Promise<MockState> {
  const state: MockState = {
    configuredRates,
    cashAmounts: [{ currency: "USD", amount: 1_000 }],
    exchanges: [],
    expenses: [],
    nextId: 501,
    lastExpenseBody: null,
  };
  seed?.(state);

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

  // Detail endpoint — stateful GET.
  await page.route(`**/api/external/trips/${TRIP_ID}`, (route) => {
    if (route.request().method() !== "GET") {
      route.continue();
      return;
    }
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(makeTripPayload(state)),
    });
  });

  // Record an exchange: derive the rate server-side (received/given) and
  // append to state; the follow-up GET returns recomputed effective rates
  // and balances.
  await page.route(`**/api/external/trips/${TRIP_ID}/exchanges`, (route) => {
    if (route.request().method() !== "POST") {
      route.continue();
      return;
    }
    const body = JSON.parse(route.request().postData() ?? "{}") as {
      fromCurrency: string;
      amountGiven: number;
      toCurrency: string;
      amountReceived: number;
    };
    const record: Exchange = {
      id: state.nextId++,
      tripId: TRIP_ID,
      fromCurrency: body.fromCurrency,
      amountGiven: body.amountGiven,
      toCurrency: body.toCurrency,
      amountReceived: body.amountReceived,
      rate: body.amountGiven > 0 ? body.amountReceived / body.amountGiven : 0,
      createdAt: new Date().toISOString(),
    };
    state.exchanges.push(record);
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(record),
    });
  });

  // Record an expense: append to state and remember the raw payload so tests
  // can assert which exchangeRate the form actually applied.
  await page.route(`**/api/external/trips/${TRIP_ID}/expenses`, (route) => {
    if (route.request().method() !== "POST") {
      route.continue();
      return;
    }
    const body = JSON.parse(route.request().postData() ?? "{}") as Record<
      string,
      unknown
    >;
    state.lastExpenseBody = body;
    const amountPaid = Number(body.amountPaid);
    const exchangeRate = Number(body.exchangeRate);
    const expense: Expense = {
      id: state.nextId++,
      tripId: TRIP_ID,
      activityId: null,
      activityName: null,
      category: String(body.category ?? "other"),
      dayNumber: (body.dayNumber as number | null) ?? null,
      timeSlot: (body.timeSlot as string | null) ?? null,
      expenseDate: String(body.expenseDate ?? "2026-07-01"),
      amountPaid,
      currency: String(body.currency ?? "USD"),
      exchangeRate,
      amountLak: amountPaid * exchangeRate,
      remark: (body.remark as string | null) ?? null,
      paymentMethod: String(body.paymentMethod ?? "CASH"),
      attachments: [],
      recordedBy: null,
    };
    state.expenses.push(expense);
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(expense),
    });
  });

  return state;
}

/** Navigate to the external trip detail page and wait for it to render. */
async function openDetailPage(page: Page) {
  await page.goto(`/external/trips/${TRIP_ID}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByText(TRIP_NAME)).toBeVisible({ timeout: 20_000 });
}

test.describe("External trip: cash exchange flow (web)", () => {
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

  test("recording an exchange shows the derived rate and updates cash balances", async ({
    page,
  }) => {
    await setupMocks(page, [{ currency: "USD", rate: 20_000 }]);
    await openDetailPage(page);

    const card = page.getByTestId("card-exchange");
    await expect(card).toBeVisible();

    // Before any exchange: only the brought USD cash, no THB, empty list.
    await expect(page.getByTestId("balance-USD")).toContainText("1,000");
    await expect(page.getByTestId("balance-THB")).not.toBeVisible();
    await expect(card.getByText(t.external.exchangeNoExchanges)).toBeVisible();

    // Open the add form. From defaults to the dominant cash currency (USD),
    // To defaults to the destination currency (THB for Thailand).
    await page.getByTestId("button-add-exchange").click();
    await expect(page.getByTestId("form-exchange")).toBeVisible();
    await expect(page.getByTestId("select-exchange-from")).toContainText("USD");
    await expect(page.getByTestId("select-exchange-to")).toContainText("THB");

    // Type both amounts — the live derived-rate line must appear (1 USD = 35 THB).
    await page.getByTestId("input-exchange-given").fill("100");
    await page.getByTestId("input-exchange-received").fill("3500");
    await expect(page.getByTestId("text-exchange-derived-rate")).toHaveText(
      t.external.exchangeDerivedRate("USD", "THB", "35"),
    );

    // Save → POST → invalidation → refetch of the stateful mock.
    await page.getByTestId("button-save-exchange").click();

    // The exchange row appears with its derived rate.
    const row = page.getByTestId("row-exchange-501");
    await expect(row).toBeVisible({ timeout: 10_000 });
    await expect(row).toContainText("100 USD");
    await expect(row).toContainText("3,500 THB");
    await expect(page.getByTestId("exchange-rate-501")).toHaveText(
      t.external.exchangeDerivedRate("USD", "THB", "35"),
    );

    // Cash balances update: USD 1,000 − 100 = 900; THB +3,500.
    await expect(page.getByTestId("balance-USD")).toContainText("900", {
      timeout: 10_000,
    });
    await expect(page.getByTestId("balance-THB")).toContainText("3,500");
  });

  test("expense form applies the volume-weighted effective rate, not the configured rate", async ({
    page,
  }) => {
    // THB has a configured rate of 600 LAK, but the recorded exchange
    // (100 USD @ 20,000 LAK → 3,500 THB) derives 2,000,000 / 3,500 ≈ 571.43,
    // which must REPLACE the configured 600 in the expense form.
    const state = await setupMocks(
      page,
      [
        { currency: "USD", rate: 20_000 },
        { currency: "THB", rate: 600 },
      ],
      seedExchange,
    );
    await openDetailPage(page);

    await page.getByTestId("button-add-external-expense").click();
    await expect(page.getByTestId("select-external-currency")).toBeVisible();

    // Minimal valid expense: type + amount, then switch currency to THB.
    await page.getByTestId("chip-type-food").click();
    await page.getByTestId("input-external-amount").fill("350");
    await page.getByTestId("select-external-currency").click();
    await page.getByRole("option", { name: /THB/ }).click();

    await page.getByTestId("button-external-save-expense").click();

    // The saved payload must carry the derived effective rate (≈571.43),
    // proving the exchange replaced the configured 600.
    await expect
      .poll(() => state.lastExpenseBody?.exchangeRate ?? null, {
        timeout: 10_000,
      })
      .not.toBeNull();
    expect(state.lastExpenseBody?.currency).toBe("THB");
    const appliedRate = Number(state.lastExpenseBody?.exchangeRate);
    expect(Math.abs(appliedRate - 2_000_000 / 3_500)).toBeLessThan(0.01);
    expect(appliedRate).not.toBe(600);

    // After the refetch the THB cash balance drops: 3,500 − 350 = 3,150.
    await expect(page.getByTestId("balance-THB")).toContainText("3,150", {
      timeout: 10_000,
    });
  });

  test("expense currency picker offers a currency available only via exchange", async ({
    page,
  }) => {
    // No configured THB rate at all — THB is usable ONLY because the exchange
    // produced a derived effective rate for it.
    await setupMocks(page, [{ currency: "USD", rate: 20_000 }], seedExchange);
    await openDetailPage(page);

    await page.getByTestId("button-add-external-expense").click();
    await expect(page.getByTestId("select-external-currency")).toBeVisible();

    await page.getByTestId("select-external-currency").click();
    await expect(page.getByRole("option", { name: /THB/ })).toBeVisible();
    await expect(page.getByRole("option", { name: /USD/ })).toBeVisible();
    await expect(page.getByRole("option", { name: /LAK/ })).toBeVisible();
  });
});
