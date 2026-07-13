import { test, expect, type Page } from "@playwright/test";
import {
  computeEffectiveRates,
  computeCashBalances,
} from "@workspace/currency";
import { describeMetroOnly } from "./helpers";
import { t } from "./i18n";
import { DESTINATION_LIST } from "../constants/destinations";

/**
 * E2E coverage for the external cash-exchange flow on the mobile (Expo-web)
 * external trip detail screen — the mobile mirror of the web suite's
 * `artifacts/expense-tracker/e2e/external-cash-exchange.spec.ts`.
 *
 * Components under test:
 *   ExternalExchangeCard  (components/ExternalExchangeCard.tsx)
 *   ExternalExpenseSheet  (components/ExternalExpenseSheet.tsx)
 *   detail screen         (app/(home)/external/[id].tsx)
 *
 * Covered
 *   ✓ recording an exchange → live derived-rate line in the form, then a row
 *     with the derived rate + updated per-currency cash-balance chips
 *   ✓ the volume-weighted effective rate REPLACES the configured rate in the
 *     expense sheet's payload, and balances update again after spending
 *   ✓ the expense currency picker offers a currency available ONLY via an
 *     exchange-derived effective rate (absent from the standard list)
 *   ✓ editing an exchange (pencil) → form pre-fills from the row, changed
 *     amounts save via PATCH, the row and its derived rate update, and the
 *     cash balances recompute after the query invalidation
 *   ✓ deleting an exchange (trash + accepted window.confirm) → row disappears,
 *     balances revert to the brought cash, "no exchanges" text shows
 *
 * NOTE: on Expo-web the delete confirmation goes through utils/alert.ts,
 * which uses window.confirm — so the delete test handles a Playwright
 * `dialog` event instead of asserting on DOM.
 *
 * Strategy (same as edit-plan-cancel.spec.ts): no real external user or trip.
 * Route intercepts fake:
 *   1. GET  /api/me                            → { isExternal: true, ... }
 *   2. GET  /api/external/trips/:id            → STATEFUL mock that recomputes
 *      effectiveRates and summary.cashBalances from closure state, mirroring
 *      the server logic in artifacts/api-server/src/routes/external.ts
 *      (weighted derived rate REPLACES the configured rate; balances =
 *      brought − given + received − cash spend).
 *   3. POST …/exchanges and POST …/expenses    → mutate that state.
 * After each mutation the components invalidate the trip query → refetch →
 * the mock returns the post-mutation payload, just like production.
 *
 * NOTE: the trip payload must include `summary.currencyTotals` — the detail
 * screen maps over it unconditionally and omitting it crashes into the
 * ErrorBoundary (see mobile external-detail e2e mock pattern).
 */

const MOCK_TRIP_ID = 9905;
const TRIP_NAME = "Mobile E2E Cash Exchange Test";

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
  /** How many DELETE /exchanges/:id requests reached the mock. */
  deleteCount: number;
}

// The effective-rate and cash-balance math is NOT mirrored here: the mock
// imports the exact implementation the server uses (@workspace/currency,
// lib/currency/src/externalExchange.ts). If the server's exchange rules
// change, this suite recomputes with the new rules automatically and any
// stale UI expectation fails loudly instead of passing against old math.

function makeTripPayload(state: MockState) {
  const actualTotal = state.expenses.reduce((s, e) => s + e.amountLak, 0);
  return {
    trip: {
      id: MOCK_TRIP_ID,
      tripName: TRIP_NAME,
      destination: THAILAND,
      startDate: "2026-07-01",
      endDate: "2026-07-05",
      baseCurrency: "USD",
      exchangeRates: state.configuredRates,
      effectiveRates: computeEffectiveRates(
        state.configuredRates,
        state.exchanges,
      ),
      totalCash: null,
      cashAmounts: state.cashAmounts,
      creditCardAmounts: null,
      totalCredit: null,
      ownerId: 1,
      ownerName: MOCK_USER.fullName,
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
      // The detail screen maps over this unconditionally — omitting it
      // crashes the screen into the ErrorBoundary.
      currencyTotals: [],
      cashBalances: computeCashBalances(
        { cashAmounts: state.cashAmounts, exchangeRates: state.configuredRates },
        state.exchanges,
        state.expenses,
      ),
    },
  };
}

/** A pre-recorded 100 USD → 3,500 THB exchange (derived rate 1 USD = 35 THB). */
function seedThbExchange(state: MockState): void {
  state.exchanges.push({
    id: state.nextId++,
    tripId: MOCK_TRIP_ID,
    fromCurrency: "USD",
    amountGiven: 100,
    toCurrency: "THB",
    amountReceived: 3_500,
    rate: 35,
    createdAt: "2026-07-01T08:00:00.000Z",
  });
}

/**
 * A pre-recorded 100 USD → 500,000 MMK exchange. MMK is NOT in the expense
 * sheet's standard currency list, so it can only appear in the picker via the
 * exchange-derived effective rate.
 */
function seedMmkExchange(state: MockState): void {
  state.exchanges.push({
    id: state.nextId++,
    tripId: MOCK_TRIP_ID,
    fromCurrency: "USD",
    amountGiven: 100,
    toCurrency: "MMK",
    amountReceived: 500_000,
    rate: 5_000,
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
    deleteCount: 0,
  };
  seed?.(state);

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

  // Detail endpoint — stateful GET.
  await page.route(`**/api/external/trips/${MOCK_TRIP_ID}`, (route) => {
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
  await page.route(
    `**/api/external/trips/${MOCK_TRIP_ID}/exchanges`,
    (route) => {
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
        tripId: MOCK_TRIP_ID,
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
    },
  );

  // Edit / delete a recorded exchange. The card invalidates the trip query
  // after either mutation, so the follow-up GET re-derives effective rates
  // and cash balances from the mutated state — exactly like the server.
  await page.route("**/api/external/exchanges/*", (route) => {
    const method = route.request().method();
    const id = Number(route.request().url().split("/").pop());
    if (method === "PATCH") {
      const body = JSON.parse(route.request().postData() ?? "{}") as Partial<{
        fromCurrency: string;
        amountGiven: number;
        toCurrency: string;
        amountReceived: number;
      }>;
      const x = state.exchanges.find((e) => e.id === id);
      if (!x) {
        route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({ error: "Exchange not found" }),
        });
        return;
      }
      x.fromCurrency = body.fromCurrency ?? x.fromCurrency;
      x.toCurrency = body.toCurrency ?? x.toCurrency;
      x.amountGiven = body.amountGiven ?? x.amountGiven;
      x.amountReceived = body.amountReceived ?? x.amountReceived;
      x.rate = x.amountGiven > 0 ? x.amountReceived / x.amountGiven : 0;
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true }),
      });
      return;
    }
    if (method === "DELETE") {
      state.deleteCount++;
      state.exchanges = state.exchanges.filter((e) => e.id !== id);
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true }),
      });
      return;
    }
    route.continue();
  });

  // Record an expense: append to state and remember the raw payload so tests
  // can assert which exchangeRate the sheet actually applied.
  await page.route(
    `**/api/external/trips/${MOCK_TRIP_ID}/expenses`,
    (route) => {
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
        tripId: MOCK_TRIP_ID,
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
    },
  );

  return state;
}

/** Navigate to the external trip detail screen and wait for it to render. */
async function openDetail(page: Page) {
  await page.goto(`/external/${MOCK_TRIP_ID}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByText(TRIP_NAME)).toBeVisible({ timeout: 20_000 });
}

describeMetroOnly("External trip: cash exchange flow — mobile", () => {
  test("recording an exchange shows the derived rate and updates cash balances", async ({
    page,
  }) => {
    await setupMocks(page, [{ currency: "USD", rate: 20_000 }]);
    await openDetail(page);

    const card = page.getByTestId("external-exchange-card");
    await expect(card).toBeVisible({ timeout: 10_000 });

    // Before any exchange: only the brought USD cash, no THB, empty list.
    await expect(page.getByTestId("external-balance-USD")).toContainText(
      "1,000",
    );
    await expect(page.getByTestId("external-balance-THB")).toBeHidden();
    await expect(card.getByText(t.external.exchangeNoExchanges)).toBeVisible();

    // Open the add form. From defaults to the dominant cash currency (USD),
    // To defaults to the destination currency (THB for Thailand) — verified
    // implicitly by the derived-rate line below reading "1 USD = 35 THB".
    await page.getByTestId("external-add-exchange").click();
    await expect(page.getByTestId("external-exchange-form")).toBeVisible();

    // Type both amounts — the live derived-rate line must appear.
    await page.getByTestId("external-exchange-given").fill("100");
    await page.getByTestId("external-exchange-received").fill("3500");
    await expect(
      page.getByTestId("external-exchange-derived-rate"),
    ).toHaveText(t.external.exchangeDerivedRate("USD", "THB", "35"));

    // Save → POST → invalidation → refetch of the stateful mock.
    await page.getByTestId("external-save-exchange").click();

    // The exchange row appears with its derived rate.
    const row = page.getByTestId("external-exchange-row-501");
    await expect(row).toBeVisible({ timeout: 10_000 });
    await expect(row).toContainText("100 USD");
    await expect(row).toContainText("3,500 THB");
    await expect(row).toContainText(
      t.external.exchangeDerivedRate("USD", "THB", "35"),
    );

    // Cash balances update: USD 1,000 − 100 = 900; THB +3,500.
    await expect(page.getByTestId("external-balance-USD")).toContainText(
      "900",
      { timeout: 10_000 },
    );
    await expect(page.getByTestId("external-balance-THB")).toContainText(
      "3,500",
    );
  });

  test("expense sheet applies the volume-weighted effective rate, not the configured rate", async ({
    page,
  }) => {
    // THB has a configured rate of 600 LAK, but the recorded exchange
    // (100 USD @ 20,000 LAK → 3,500 THB) derives 2,000,000 / 3,500 ≈ 571.43,
    // which must REPLACE the configured 600 in the expense sheet.
    const state = await setupMocks(
      page,
      [
        { currency: "USD", rate: 20_000 },
        { currency: "THB", rate: 600 },
      ],
      seedThbExchange,
    );
    await openDetail(page);

    await page.getByTestId("external-add-expense").click();
    await expect(page.getByTestId("external-input-amount")).toBeVisible({
      timeout: 10_000,
    });

    // Minimal valid expense: type + amount, then switch currency to THB.
    await page.getByTestId("chip-type-food").click();
    await page.getByTestId("external-input-amount").fill("350");
    await page.getByTestId("external-currency-THB").click();

    // Picking THB auto-applies the effective rate into the rate field.
    await expect(page.getByTestId("external-input-rate")).toHaveValue(
      /571\.4/,
    );

    await page.getByTestId("external-save-expense").click();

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
    await expect(page.getByTestId("external-balance-THB")).toContainText(
      "3,150",
      { timeout: 10_000 },
    );
  });

  test("expense currency picker offers a currency available only via exchange", async ({
    page,
  }) => {
    // MMK is not in the sheet's standard currency list and has no configured
    // rate — it is pickable ONLY because the exchange produced a derived
    // effective rate for it.
    await setupMocks(page, [{ currency: "USD", rate: 20_000 }], seedMmkExchange);
    await openDetail(page);

    await page.getByTestId("external-add-expense").click();
    await expect(page.getByTestId("external-input-amount")).toBeVisible({
      timeout: 10_000,
    });

    await expect(page.getByTestId("external-currency-MMK")).toBeVisible();
    await expect(page.getByTestId("external-currency-USD")).toBeVisible();
    await expect(page.getByTestId("external-currency-LAK")).toBeVisible();
  });

  test("editing an exchange updates the row, derived rate, and cash balances", async ({
    page,
  }) => {
    // Seeded: 100 USD → 3,500 THB (rate 35). Edit to 200 USD → 7,400 THB
    // (rate 37) and confirm the row, its derived rate, and the balance chips
    // all reflect the PATCHed amounts after the query invalidation.
    await setupMocks(page, [{ currency: "USD", rate: 20_000 }], seedThbExchange);
    await openDetail(page);

    const row = page.getByTestId("external-exchange-row-501");
    await expect(row).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("external-balance-USD")).toContainText(
      "900",
    );
    await expect(page.getByTestId("external-balance-THB")).toContainText(
      "3,500",
    );

    // Pencil → the form opens pre-filled with the exchange's current values
    // (amounts render through formatAmountInput, so received shows "3,500").
    await page.getByTestId("external-edit-exchange-501").click();
    await expect(page.getByTestId("external-exchange-form")).toBeVisible();
    await expect(page.getByTestId("external-exchange-given")).toHaveValue(
      "100",
    );
    await expect(page.getByTestId("external-exchange-received")).toHaveValue(
      "3,500",
    );

    // Change both amounts; the live derived-rate line tracks the new values.
    await page.getByTestId("external-exchange-given").fill("200");
    await page.getByTestId("external-exchange-received").fill("7400");
    await expect(
      page.getByTestId("external-exchange-derived-rate"),
    ).toHaveText(t.external.exchangeDerivedRate("USD", "THB", "37"));

    // Save → PATCH → invalidation → refetch returns the mutated state.
    await page.getByTestId("external-save-exchange").click();
    await expect(page.getByTestId("external-exchange-form")).toBeHidden({
      timeout: 10_000,
    });

    // Row and its derived rate update in place (same id, new amounts).
    await expect(row).toContainText("200 USD", { timeout: 10_000 });
    await expect(row).toContainText("7,400 THB");
    await expect(row).toContainText(
      t.external.exchangeDerivedRate("USD", "THB", "37"),
    );

    // Balances recompute: USD 1,000 − 200 = 800; THB = 7,400.
    await expect(page.getByTestId("external-balance-USD")).toContainText(
      "800",
      { timeout: 10_000 },
    );
    await expect(page.getByTestId("external-balance-THB")).toContainText(
      "7,400",
    );
  });

  test("deleting an exchange removes the row and reverts cash balances", async ({
    page,
  }) => {
    // Seeded: 100 USD → 3,500 THB. Accepting the window.confirm dialog must
    // DELETE the exchange, remove the row, show the empty-list text, and
    // revert the balances to the brought cash only.
    await setupMocks(page, [{ currency: "USD", rate: 20_000 }], seedThbExchange);
    await openDetail(page);

    const row = page.getByTestId("external-exchange-row-501");
    await expect(row).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("external-balance-USD")).toContainText(
      "900",
    );
    await expect(page.getByTestId("external-balance-THB")).toContainText(
      "3,500",
    );

    // Trash → utils/alert.ts shows a browser window.confirm on Expo-web →
    // accept it via Playwright dialog handling (not DOM assertions).
    page.once("dialog", (dialog) => {
      expect(dialog.type()).toBe("confirm");
      expect(dialog.message()).toContain(t.external.exchangeDeleteConfirm);
      dialog.accept();
    });
    await page.getByTestId("external-delete-exchange-501").click();

    // Row disappears, the empty-list text returns, balances revert.
    await expect(row).toBeHidden({ timeout: 10_000 });
    const card = page.getByTestId("external-exchange-card");
    await expect(card.getByText(t.external.exchangeNoExchanges)).toBeVisible();
    await expect(page.getByTestId("external-balance-USD")).toContainText(
      "1,000",
      { timeout: 10_000 },
    );
    await expect(page.getByTestId("external-balance-THB")).toBeHidden();
  });

  test("cancelling the delete confirmation never removes the exchange", async ({
    page,
  }) => {
    // Seeded: 100 USD → 3,500 THB. Dismissing the window.confirm dialog must
    // be a complete no-op: no DELETE request may reach the API, and the row,
    // its derived rate, and the cash balances must all stay unchanged. This
    // guards utils/alert.ts's showConfirm wiring — if it ever ran the
    // callback regardless of the user's choice, "Cancel" would silently
    // destroy the exchange.
    const state = await setupMocks(
      page,
      [{ currency: "USD", rate: 20_000 }],
      seedThbExchange,
    );
    await openDetail(page);

    const row = page.getByTestId("external-exchange-row-501");
    await expect(row).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("external-balance-USD")).toContainText(
      "900",
    );
    await expect(page.getByTestId("external-balance-THB")).toContainText(
      "3,500",
    );

    // Trash → window.confirm appears → DISMISS it (the "Cancel" path).
    let dialogSeen = false;
    page.once("dialog", (dialog) => {
      dialogSeen = true;
      expect(dialog.type()).toBe("confirm");
      expect(dialog.message()).toContain(t.external.exchangeDeleteConfirm);
      dialog.dismiss();
    });
    await page.getByTestId("external-delete-exchange-501").click();

    // The confirm really was shown (the click didn't delete without asking).
    await expect.poll(() => dialogSeen, { timeout: 10_000 }).toBe(true);

    // No DELETE request may ever fire. A wrongly-invoked callback would send
    // it immediately after the dialog resolves, so give it a moment to
    // (not) arrive before asserting the counter stayed at zero.
    await page.waitForTimeout(1_500);
    expect(state.deleteCount).toBe(0);
    expect(state.exchanges).toHaveLength(1);

    // Row, derived rate, and balances are all untouched.
    await expect(row).toBeVisible();
    await expect(row).toContainText("100 USD");
    await expect(row).toContainText("3,500 THB");
    await expect(row).toContainText(
      t.external.exchangeDerivedRate("USD", "THB", "35"),
    );
    await expect(page.getByTestId("external-balance-USD")).toContainText(
      "900",
    );
    await expect(page.getByTestId("external-balance-THB")).toContainText(
      "3,500",
    );
    const card = page.getByTestId("external-exchange-card");
    await expect(card.getByText(t.external.exchangeNoExchanges)).toBeHidden();
  });
});
