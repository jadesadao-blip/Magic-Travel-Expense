import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import {
  computeEffectiveRates,
  computeCashBalances,
} from "@workspace/currency";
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
 *   ✓ editing an exchange (pencil) → row amounts + derived rate update and
 *     balances recompute after the PATCH invalidation
 *   ✓ deleting an exchange (trash + confirm) → row disappears, balances
 *     revert, and the exchange-only currency leaves the expense picker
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
  /** Number of DELETE /exchanges/:id requests that reached the mock. */
  deleteCount: number;
  /** Number of POST …/exchanges (create) requests that reached the mock. */
  postCount: number;
  /** Number of PATCH /exchanges/:id (edit) requests that reached the mock. */
  patchCount: number;
  /**
   * When set, PATCH/DELETE on an exchange answer the server's "rate in use"
   * guard: 422 { code: EXCHANGE_RATE_IN_USE, currencies } and the state is
   * NOT mutated — mirroring artifacts/api-server/src/routes/external.ts.
   */
  rateInUseCurrencies: string[] | null;
  /**
   * When true, POST (create) and PATCH (edit) answer a PLAIN 422 without the
   * EXCHANGE_RATE_IN_USE code — the server's "from-currency has no usable
   * LAK rate" rejection — and the state is NOT mutated. Mirrors the mobile
   * suite's setupMocks({ plain422 }) in
   * artifacts/expense-tracker-mobile/e2e/external-exchange-rate-in-use.spec.ts.
   */
  plain422: boolean;
}

/** The plain 422 body: an error message but NO EXCHANGE_RATE_IN_USE code. */
const PLAIN_422_BODY = JSON.stringify({ error: "no usable rate" });

// The effective-rate and cash-balance math is NOT mirrored here: the mock
// imports the exact implementation the server uses (@workspace/currency,
// lib/currency/src/externalExchange.ts). If the server's exchange rules
// change, this suite recomputes with the new rules automatically and any
// stale UI expectation fails loudly instead of passing against old math.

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
      effectiveRates: computeEffectiveRates(
        state.configuredRates,
        state.exchanges,
      ),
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
      cashBalances: computeCashBalances(
        { cashAmounts: state.cashAmounts, exchangeRates: state.configuredRates },
        state.exchanges,
        state.expenses,
      ),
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
    deleteCount: 0,
    postCount: 0,
    patchCount: 0,
    rateInUseCurrencies: null,
    plain422: false,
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
    state.postCount++;
    if (state.plain422) {
      // Plain 422 without the EXCHANGE_RATE_IN_USE code: the from-currency
      // has no usable LAK rate. State is NOT mutated.
      route.fulfill({
        status: 422,
        contentType: "application/json",
        body: PLAIN_422_BODY,
      });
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

  // Edit / delete a recorded exchange. The card invalidates the trip query
  // after either mutation, so the follow-up GET re-derives effective rates
  // and cash balances from the mutated state — exactly like the server.
  await page.route("**/api/external/exchanges/*", (route) => {
    const method = route.request().method();
    const id = Number(route.request().url().split("/").pop());
    if (
      state.rateInUseCurrencies &&
      (method === "PATCH" || method === "DELETE")
    ) {
      // Same 422 shape the real server sends when the exchange is the only
      // rate source for a currency that still has expenses recorded in it.
      route.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify({
          error: `Cannot change this exchange: expenses are recorded in ${state.rateInUseCurrencies.join(", ")} and rely on it for their rate. Edit or re-map those expenses first.`,
          code: "EXCHANGE_RATE_IN_USE",
          currencies: state.rateInUseCurrencies,
        }),
      });
      return;
    }
    if (method === "PATCH") {
      state.patchCount++;
      if (state.plain422) {
        // Plain 422 without the EXCHANGE_RATE_IN_USE code — see plain422 doc.
        route.fulfill({
          status: 422,
          contentType: "application/json",
          body: PLAIN_422_BODY,
        });
        return;
      }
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

  test("editing an exchange updates the row, derived rate, and cash balances", async ({
    page,
  }) => {
    // Seeded: 100 USD → 3,500 THB (rate 35). Edit to 200 USD → 7,400 THB
    // (rate 37) and confirm the row, its derived rate, and the balance chips
    // all reflect the PATCHed amounts after the query invalidation.
    await setupMocks(page, [{ currency: "USD", rate: 20_000 }], seedExchange);
    await openDetailPage(page);

    const row = page.getByTestId("row-exchange-501");
    await expect(row).toBeVisible();
    await expect(page.getByTestId("balance-USD")).toContainText("900");
    await expect(page.getByTestId("balance-THB")).toContainText("3,500");

    // Pencil → the form opens pre-filled with the exchange's current values.
    await page.getByTestId("button-edit-exchange-501").click();
    await expect(page.getByTestId("form-exchange")).toBeVisible();
    await expect(page.getByTestId("select-exchange-from")).toContainText("USD");
    await expect(page.getByTestId("select-exchange-to")).toContainText("THB");
    await expect(page.getByTestId("input-exchange-given")).toHaveValue("100");
    await expect(page.getByTestId("input-exchange-received")).toHaveValue(
      "3,500",
    );

    // Change both amounts; the live derived-rate line tracks the new values.
    await page.getByTestId("input-exchange-given").fill("200");
    await page.getByTestId("input-exchange-received").fill("7400");
    await expect(page.getByTestId("text-exchange-derived-rate")).toHaveText(
      t.external.exchangeDerivedRate("USD", "THB", "37"),
    );

    // Save → PATCH → invalidation → refetch returns the mutated state.
    await page.getByTestId("button-save-exchange").click();
    await expect(page.getByTestId("form-exchange")).not.toBeVisible({
      timeout: 10_000,
    });

    // Row and its derived rate update in place (same id, new amounts).
    await expect(row).toContainText("200 USD", { timeout: 10_000 });
    await expect(row).toContainText("7,400 THB");
    await expect(page.getByTestId("exchange-rate-501")).toHaveText(
      t.external.exchangeDerivedRate("USD", "THB", "37"),
    );

    // Balances recompute: USD 1,000 − 200 = 800; THB = 7,400.
    await expect(page.getByTestId("balance-USD")).toContainText("800", {
      timeout: 10_000,
    });
    await expect(page.getByTestId("balance-THB")).toContainText("7,400");
  });

  test("deleting an exchange removes the row, reverts balances, and drops the exchange-only currency from the expense picker", async ({
    page,
  }) => {
    // No configured THB rate — THB exists ONLY through the seeded exchange,
    // so deleting it must also remove THB from the expense currency picker.
    await setupMocks(page, [{ currency: "USD", rate: 20_000 }], seedExchange);
    await openDetailPage(page);

    const row = page.getByTestId("row-exchange-501");
    await expect(row).toBeVisible();
    await expect(page.getByTestId("balance-USD")).toContainText("900");
    await expect(page.getByTestId("balance-THB")).toContainText("3,500");

    // Trash → window.confirm dialog → accept.
    page.once("dialog", (dialog) => {
      expect(dialog.message()).toBe(t.external.exchangeDeleteConfirm);
      dialog.accept();
    });
    await page.getByTestId("button-delete-exchange-501").click();

    // Row disappears and balances revert to the brought cash only.
    await expect(row).not.toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(t.external.exchangeNoExchanges)).toBeVisible();
    await expect(page.getByTestId("balance-USD")).toContainText("1,000", {
      timeout: 10_000,
    });
    await expect(page.getByTestId("balance-THB")).not.toBeVisible();

    // THB had no configured rate, so with the exchange gone it must leave
    // the expense currency picker entirely.
    await page.getByTestId("button-add-external-expense").click();
    await expect(page.getByTestId("select-external-currency")).toBeVisible();
    await page.getByTestId("select-external-currency").click();
    await expect(page.getByRole("option", { name: /USD/ })).toBeVisible();
    await expect(page.getByRole("option", { name: /THB/ })).not.toBeVisible();
  });

  test("cancelling the delete confirmation never removes the exchange", async ({
    page,
  }) => {
    // Seeded: 100 USD → 3,500 THB. Dismissing the window.confirm dialog must
    // be a complete no-op: no DELETE request may reach the API, and the row,
    // its derived rate, and the cash balances must all stay unchanged. This
    // guards the exchange card's confirm wiring — if it ever ran the delete
    // regardless of the user's choice, "Cancel" would silently destroy the
    // exchange.
    const state = await setupMocks(
      page,
      [{ currency: "USD", rate: 20_000 }],
      seedExchange,
    );
    await openDetailPage(page);

    const row = page.getByTestId("row-exchange-501");
    await expect(row).toBeVisible();
    await expect(page.getByTestId("balance-USD")).toContainText("900");
    await expect(page.getByTestId("balance-THB")).toContainText("3,500");

    // Trash → window.confirm appears → DISMISS it (the "Cancel" path).
    let dialogSeen = false;
    page.once("dialog", (dialog) => {
      dialogSeen = true;
      expect(dialog.type()).toBe("confirm");
      expect(dialog.message()).toBe(t.external.exchangeDeleteConfirm);
      dialog.dismiss();
    });
    await page.getByTestId("button-delete-exchange-501").click();

    // The confirm really was shown (the click didn't delete without asking).
    await expect.poll(() => dialogSeen, { timeout: 10_000 }).toBe(true);

    // No DELETE request may ever fire. A wrongly-invoked delete would send
    // it immediately after the dialog resolves, so give it a moment to
    // (not) arrive before asserting the counter stayed at zero.
    await page.waitForTimeout(1_500);
    expect(state.deleteCount).toBe(0);
    expect(state.exchanges).toHaveLength(1);

    // Row, derived rate, and balances are all untouched.
    await expect(row).toBeVisible();
    await expect(row).toContainText("100 USD");
    await expect(row).toContainText("3,500 THB");
    await expect(page.getByTestId("exchange-rate-501")).toHaveText(
      t.external.exchangeDerivedRate("USD", "THB", "35"),
    );
    await expect(page.getByTestId("balance-USD")).toContainText("900");
    await expect(page.getByTestId("balance-THB")).toContainText("3,500");
    await expect(
      page.getByText(t.external.exchangeNoExchanges),
    ).not.toBeVisible();
  });

  test("blocked delete (rate in use) shows the stranded-currency warning and changes nothing", async ({
    page,
  }) => {
    // The seeded exchange is THB's only rate source and THB "still has
    // expenses", so the server refuses the DELETE with a 422
    // { code: EXCHANGE_RATE_IN_USE, currencies: ["THB"] }. The card must
    // surface the specific localized warning — not the generic delete-failed
    // toast — and the row/balances must stay exactly as they were.
    const state = await setupMocks(
      page,
      [{ currency: "USD", rate: 20_000 }],
      seedExchange,
    );
    state.rateInUseCurrencies = ["THB"];
    await openDetailPage(page);

    const row = page.getByTestId("row-exchange-501");
    await expect(row).toBeVisible();
    await expect(page.getByTestId("balance-USD")).toContainText("900");
    await expect(page.getByTestId("balance-THB")).toContainText("3,500");

    page.once("dialog", (dialog) => dialog.accept());
    await page.getByTestId("button-delete-exchange-501").click();

    // The specific "rate in use" toast, naming the stranded currency.
    await expect(
      page.getByText(t.external.exchangeRateInUse("THB"), { exact: true }),
    ).toBeVisible({ timeout: 10_000 });
    // And NOT the generic delete-failed message.
    await expect(
      page.getByText(t.external.exchangeDeleteFail, { exact: true }),
    ).not.toBeVisible();

    // The row survives and the balances are untouched.
    await expect(row).toBeVisible();
    await expect(row).toContainText("100 USD");
    await expect(row).toContainText("3,500 THB");
    await expect(page.getByTestId("balance-USD")).toContainText("900");
    await expect(page.getByTestId("balance-THB")).toContainText("3,500");
  });

  test("blocked edit (rate in use) shows the stranded-currency warning and changes nothing", async ({
    page,
  }) => {
    // Editing the exchange away from THB would strand THB expenses without a
    // rate source, so the PATCH returns the same 422. The save handler must
    // map it to the localized warning and leave the row and balances alone.
    const state = await setupMocks(
      page,
      [{ currency: "USD", rate: 20_000 }],
      seedExchange,
    );
    state.rateInUseCurrencies = ["THB"];
    await openDetailPage(page);

    const row = page.getByTestId("row-exchange-501");
    await expect(row).toBeVisible();
    await expect(page.getByTestId("balance-USD")).toContainText("900");
    await expect(page.getByTestId("balance-THB")).toContainText("3,500");

    await page.getByTestId("button-edit-exchange-501").click();
    await expect(page.getByTestId("form-exchange")).toBeVisible();
    await page.getByTestId("input-exchange-given").fill("200");
    await page.getByTestId("input-exchange-received").fill("7400");
    await page.getByTestId("button-save-exchange").click();

    // The specific "rate in use" toast, naming the stranded currency.
    await expect(
      page.getByText(t.external.exchangeRateInUse("THB"), { exact: true }),
    ).toBeVisible({ timeout: 10_000 });
    // And NOT the generic save-failed / no-rate messages.
    await expect(
      page.getByText(t.external.exchangeSaveFail, { exact: true }),
    ).not.toBeVisible();

    // The row keeps its original amounts and the balances are untouched.
    await expect(row).toContainText("100 USD");
    await expect(row).toContainText("3,500 THB");
    await expect(page.getByTestId("exchange-rate-501")).toHaveText(
      t.external.exchangeDerivedRate("USD", "THB", "35"),
    );
    await expect(page.getByTestId("balance-USD")).toContainText("900");
    await expect(page.getByTestId("balance-THB")).toContainText("3,500");
  });

  test("create rejected with a plain 422 shows the no-usable-rate warning; form stays open, no new row", async ({
    page,
  }) => {
    // The server can also refuse a save with a PLAIN 422 (no
    // EXCHANGE_RATE_IN_USE code) when the from-currency has no usable LAK
    // rate. The card's catch must fall back to the SPECIFIC
    // exchangeNoRateFrom(fromCurrency) toast — never the generic
    // exchangeSaveFail — mirroring the mobile proof in
    // artifacts/expense-tracker-mobile/e2e/external-exchange-rate-in-use.spec.ts.
    const state = await setupMocks(page, [{ currency: "USD", rate: 20_000 }]);
    state.plain422 = true;
    await openDetailPage(page);

    // Before: only the brought USD cash, empty exchange list.
    await expect(page.getByTestId("balance-USD")).toContainText("1,000");
    await expect(page.getByText(t.external.exchangeNoExchanges)).toBeVisible();

    // Add form defaults: From = dominant cash currency (USD), To = THB.
    await page.getByTestId("button-add-exchange").click();
    await expect(page.getByTestId("form-exchange")).toBeVisible();
    await expect(page.getByTestId("select-exchange-from")).toContainText("USD");
    await page.getByTestId("input-exchange-given").fill("100");
    await page.getByTestId("input-exchange-received").fill("3500");
    await page.getByTestId("button-save-exchange").click();

    // The SPECIFIC no-usable-LAK-rate toast, naming the from-currency.
    await expect(
      page.getByText(t.external.exchangeNoRateFrom("USD"), { exact: true }),
    ).toBeVisible({ timeout: 10_000 });
    // And NOT the generic save-failed or coded rate-in-use messages.
    await expect(
      page.getByText(t.external.exchangeSaveFail, { exact: true }),
    ).not.toBeVisible();
    await expect(
      page.getByText(t.external.exchangeRateInUse("USD"), { exact: true }),
    ).not.toBeVisible();
    // The toast came from the server's 422, not client-side validation.
    expect(state.postCount).toBe(1);

    // The form stays open after the failed save (only success closes it).
    await expect(page.getByTestId("form-exchange")).toBeVisible();

    // No new row appeared and the balances are unchanged.
    expect(state.exchanges).toHaveLength(0);
    await expect(page.locator('[data-testid^="row-exchange-"]')).toHaveCount(0);
    await expect(page.getByTestId("balance-USD")).toContainText("1,000");
    await expect(page.getByTestId("balance-THB")).not.toBeVisible();
  });

  test("edit rejected with a plain 422 shows the no-usable-rate warning; form stays open, state unchanged", async ({
    page,
  }) => {
    // Same plain-422 scenario through the EDIT form (PATCH). The create and
    // edit branches of handleSave share one catch, but a regression limited
    // to the update mutation hook (e.g. throwing a non-ApiError) would only
    // show here — so it needs its own proof.
    const state = await setupMocks(
      page,
      [{ currency: "USD", rate: 20_000 }],
      seedExchange,
    );
    state.plain422 = true;
    await openDetailPage(page);

    const row = page.getByTestId("row-exchange-501");
    await expect(row).toBeVisible();
    await expect(page.getByTestId("balance-USD")).toContainText("900");
    await expect(page.getByTestId("balance-THB")).toContainText("3,500");

    // Pencil → the form opens pre-filled; change both amounts and save.
    await page.getByTestId("button-edit-exchange-501").click();
    await expect(page.getByTestId("form-exchange")).toBeVisible();
    await page.getByTestId("input-exchange-given").fill("200");
    await page.getByTestId("input-exchange-received").fill("7400");
    await page.getByTestId("button-save-exchange").click();

    // The SPECIFIC no-usable-LAK-rate toast, naming the from-currency.
    await expect(
      page.getByText(t.external.exchangeNoRateFrom("USD"), { exact: true }),
    ).toBeVisible({ timeout: 10_000 });
    // And NOT the generic save-failed or coded rate-in-use messages.
    await expect(
      page.getByText(t.external.exchangeSaveFail, { exact: true }),
    ).not.toBeVisible();
    await expect(
      page.getByText(t.external.exchangeRateInUse("THB"), { exact: true }),
    ).not.toBeVisible();
    // The toast came from the server's 422, not client-side validation.
    expect(state.patchCount).toBe(1);

    // The form stays open after the failed save (only success closes it).
    await expect(page.getByTestId("form-exchange")).toBeVisible();
    await page.getByTestId("button-cancel-exchange").click();
    await expect(page.getByTestId("form-exchange")).not.toBeVisible();

    // The row keeps its original amounts and the balances are untouched.
    await expect(row).toContainText("100 USD");
    await expect(row).toContainText("3,500 THB");
    await expect(page.getByTestId("exchange-rate-501")).toHaveText(
      t.external.exchangeDerivedRate("USD", "THB", "35"),
    );
    await expect(page.getByTestId("balance-USD")).toContainText("900");
    await expect(page.getByTestId("balance-THB")).toContainText("3,500");
  });
});
