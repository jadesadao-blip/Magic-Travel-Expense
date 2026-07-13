import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { t } from "./i18n";

/**
 * E2E coverage for the multi-currency cash flow on external plans (web).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The per-currency "Total cash brought" rows and the expense currency picker
 * are covered by unit tests with mocked Radix Select/Dialog components, but no
 * spec exercised the full journey in a real browser: create a plan with a
 * foreign (USD) base plus a second currency and cash in both, verify the
 * breakdown chips and derived kip total on the detail page, change a cash
 * amount through the merged edit-plan dialog, then record an expense in a
 * non-base currency (LAK) through the modal's currency picker.  Dialog state
 * seeding, chip rendering, and the derived-total refetch cycle are exactly
 * the wiring that unit mocks cannot catch.
 *
 * Strategy
 * --------
 * We sign in as a regular employee once (beforeAll, saved to storageState),
 * then per-test we:
 *   1. Intercept GET /api/me to return isExternal:true.
 *   2. Intercept the external trips endpoints with a *stateful* mock that
 *      mirrors the real server's contract: POST derives the stored kip total
 *      from cashAmounts × the submitted rates (LAK = 1), PATCH re-derives it,
 *      and POST /expenses appends to the expense list with
 *      amountLak = amountPaid × exchangeRate.  A subsequent GET (React Query
 *      invalidation) always returns the current state.
 *   3. Drive the real UI end to end.
 *
 * Covered
 *   ✓ create with USD base + extra THB row + cash in both currencies →
 *     POST carries the per-currency cashAmounts (no client-side kip total)
 *   ✓ detail header shows the per-currency breakdown chips and the
 *     server-derived kip total
 *   ✓ edit-plan dialog seeds one cash row per currency from the stored
 *     breakdown; changing the base amount PATCHes the full breakdown and the
 *     chips + kip total update after refetch
 *   ✓ expense modal on a USD-base plan offers USD/LAK/THB in the currency
 *     picker; recording a LAK expense sends currency LAK at rate 1 and the
 *     expense row + totals render in kip
 *   ✓ blanking EVERY cash row in edit-plan sends cashAmounts: [] (the
 *     server's clear signal), the detail page drops the cash line + chips,
 *     and the plan-baseline figure falls back to 0 (bar hidden) instead of
 *     keeping a stale kip total
 *   ✓ unchecking the credit-card toggle in edit-plan sends
 *     creditCardAmounts: [] (the same clear signal), and the detail page
 *     drops the credit-limit line, chips and the cash/credit funding split
 *     instead of keeping a stale credit limit
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "ext-multicurrency-cash-clerk-state.json",
);

const TRIP_ID = 88_888;

const USD_RATE = 21_500;
const THB_RATE = 620;

const EXTERNAL_USER = {
  id: 1,
  fullName: "External MultiCash E2E",
  department: "ບຸກຄົນພາຍນອກ",
  isExternal: true,
  status: "ACTIVE",
  needsProfileUpdate: false,
  role: "EMPLOYEE",
};

type RateRow = { currency: string; rate: number };
type CashRow = { currency: string; amount: number };

type ExpenseRow = {
  id: number;
  category: string;
  expenseDate: string;
  amountPaid: number;
  currency: string;
  exchangeRate: number;
  amountLak: number;
  remark: string | null;
  dayNumber: number | null;
  timeSlot: string | null;
  paymentMethod: string | null;
};

type TripState = {
  tripName: string;
  destination: string | null;
  startDate: string;
  endDate: string;
  baseCurrency: string;
  exchangeRates: RateRow[];
  cashAmounts: CashRow[] | null;
  totalCash: number | null;
  creditCardAmounts: CashRow[] | null;
  totalCredit: number | null;
  expenses: ExpenseRow[];
};

/** Mirror of the server's kip derivation: Σ amount × rate, LAK at 1:1. */
function deriveTotalCashLak(cash: CashRow[], rates: RateRow[]): number {
  let total = 0;
  for (const c of cash) {
    const rate =
      c.currency === "LAK"
        ? 1
        : rates.find((r) => r.currency === c.currency)?.rate ?? 0;
    total += c.amount * rate;
  }
  return Math.round(total * 100) / 100;
}

function makeDetailPayload(state: TripState) {
  const actualTotal = state.expenses.reduce((s, e) => s + e.amountLak, 0);
  const byCurrency = new Map<string, number>();
  for (const e of state.expenses) {
    byCurrency.set(
      e.currency,
      (byCurrency.get(e.currency) ?? 0) + e.amountPaid,
    );
  }
  return {
    trip: {
      id: TRIP_ID,
      tripName: state.tripName,
      destination: state.destination,
      startDate: state.startDate,
      endDate: state.endDate,
      baseCurrency: state.baseCurrency,
      exchangeRates: state.exchangeRates,
      effectiveRates: state.exchangeRates,
      cashAmounts: state.cashAmounts,
      creditCardAmounts: state.creditCardAmounts,
      totalCredit: state.totalCredit,
      totalCash: state.totalCash,
      permission: "OWNER",
      isOwner: true,
    },
    activities: [],
    expenses: state.expenses.map((e) => ({
      ...e,
      tripId: TRIP_ID,
      activityId: null,
      activityName: null,
      attachments: [],
      recordedBy: null,
      recordedByUser: null,
    })),
    exchanges: [],
    summary: {
      plannedTotal: 0,
      actualTotal,
      byActivity: [],
      byCategory: [],
      currencyTotals: [...byCurrency.entries()].map(([currency, amount]) => ({
        currency,
        amount,
      })),
      cashBalances: [],
    },
  };
}

test.describe("External trip: multi-currency cash flow (web)", () => {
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

  /**
   * Wire the stateful API mocks.  The POST /trips handler builds the trip
   * state from the submitted payload (deriving totalCash from cashAmounts the
   * way the real server does), PATCH mutates it and re-derives, and
   * POST /expenses appends an expense row — so every GET after a React Query
   * invalidation renders the current state exactly as in production.
   */
  async function setupMocks(
    page: Parameters<typeof signInAs>[0],
    initialState?: TripState,
  ) {
    let state: TripState = initialState ?? {
      tripName: "placeholder",
      destination: null,
      startDate: "2026-08-01",
      endDate: "2026-08-05",
      baseCurrency: "LAK",
      exchangeRates: [],
      cashAmounts: null,
      totalCash: null,
      creditCardAmounts: null,
      totalCredit: null,
      expenses: [],
    };
    let lastCreateBody: Record<string, unknown> | null = null;
    let lastPatchBody: Record<string, unknown> | null = null;
    let lastExpenseBody: Record<string, unknown> | null = null;
    let nextExpenseId = 1;

    await page.route("**/api/me", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(EXTERNAL_USER),
      }),
    );

    await page.route("**/api/external/trips", (route) => {
      const method = route.request().method();
      if (method === "POST") {
        let body: Record<string, unknown> = {};
        try {
          body = JSON.parse(route.request().postData() ?? "{}") as Record<
            string,
            unknown
          >;
        } catch {
          // ignore parse failures
        }
        lastCreateBody = body;
        const rates = (body.exchangeRates as RateRow[]) ?? [];
        const cash = (body.cashAmounts as CashRow[]) ?? null;
        state = {
          tripName: (body.tripName as string) ?? "Untitled",
          destination: (body.destination as string | null) ?? null,
          startDate: (body.startDate as string) ?? "2026-08-01",
          endDate: (body.endDate as string) ?? "2026-08-05",
          baseCurrency: (body.baseCurrency as string) ?? "LAK",
          exchangeRates: rates,
          cashAmounts: cash && cash.length > 0 ? cash : null,
          totalCash:
            cash && cash.length > 0 ? deriveTotalCashLak(cash, rates) : null,
          creditCardAmounts: null,
          totalCredit: null,
          expenses: [],
        };
        route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ id: TRIP_ID }),
        });
        return;
      }
      if (method === "GET") {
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
          body: JSON.stringify(makeDetailPayload(state)),
        });
        return;
      }
      if (method === "PATCH") {
        let body: Record<string, unknown> = {};
        try {
          body = JSON.parse(route.request().postData() ?? "{}") as Record<
            string,
            unknown
          >;
        } catch {
          // ignore parse failures
        }
        lastPatchBody = body;
        if (body.tripName !== undefined) state.tripName = body.tripName as string;
        if (body.exchangeRates !== undefined)
          state.exchangeRates = body.exchangeRates as RateRow[];
        if (body.cashAmounts !== undefined) {
          const entries = (body.cashAmounts as CashRow[]) ?? [];
          if (entries.length === 0) {
            state.cashAmounts = null;
            state.totalCash = null;
          } else {
            state.cashAmounts = entries;
            state.totalCash = deriveTotalCashLak(entries, state.exchangeRates);
          }
        } else if (
          body.exchangeRates !== undefined &&
          state.cashAmounts &&
          state.cashAmounts.length > 0
        ) {
          state.totalCash = deriveTotalCashLak(
            state.cashAmounts,
            state.exchangeRates,
          );
        }
        if (body.creditCardAmounts !== undefined) {
          const entries = (body.creditCardAmounts as CashRow[]) ?? [];
          if (entries.length === 0) {
            state.creditCardAmounts = null;
            state.totalCredit = null;
          } else {
            state.creditCardAmounts = entries;
            state.totalCredit = deriveTotalCashLak(
              entries,
              state.exchangeRates,
            );
          }
        }
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true }),
        });
        return;
      }
      route.continue();
    });

    await page.route(
      `**/api/external/trips/${TRIP_ID}/expenses`,
      (route) => {
        if (route.request().method() !== "POST") {
          route.continue();
          return;
        }
        let body: Record<string, unknown> = {};
        try {
          body = JSON.parse(route.request().postData() ?? "{}") as Record<
            string,
            unknown
          >;
        } catch {
          // ignore parse failures
        }
        lastExpenseBody = body;
        const amountPaid = (body.amountPaid as number) ?? 0;
        const exchangeRate = (body.exchangeRate as number) ?? 1;
        state.expenses.push({
          id: nextExpenseId++,
          category: (body.category as string) ?? "other",
          expenseDate: (body.expenseDate as string) ?? state.startDate,
          amountPaid,
          currency: (body.currency as string) ?? "LAK",
          exchangeRate,
          amountLak: amountPaid * exchangeRate,
          remark: (body.remark as string | null) ?? null,
          dayNumber: (body.dayNumber as number | null) ?? 1,
          timeSlot: (body.timeSlot as string | null) ?? null,
          paymentMethod: (body.paymentMethod as string | null) ?? "CASH",
        });
        route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ id: nextExpenseId - 1 }),
        });
      },
    );

    return {
      lastCreateBody: () => lastCreateBody,
      lastPatchBody: () => lastPatchBody,
      lastExpenseBody: () => lastExpenseBody,
      getState: () => state,
    };
  }

  test("full journey: multi-currency cash create → breakdown + kip total → edit amount → LAK expense on a USD-base plan", async ({
    page,
  }) => {
    const mocks = await setupMocks(page);

    // ── 1. Create the plan: USD base + extra THB row + cash in both ─────────
    await page.goto("/external/trips/new", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("input-external-trip-name")).toBeVisible({
      timeout: 20_000,
    });

    await page
      .getByTestId("input-external-trip-name")
      .fill("E2E Multi-Cash Trip");
    await page.getByTestId("input-external-start-date").fill("2026-08-01");
    await page.getByTestId("input-external-end-date").fill("2026-08-05");

    // Base currency USD → the base-rate field appears; pin an explicit rate.
    await page.getByTestId("select-budget-currency").click();
    await page.getByRole("option", { name: /USD/ }).click();
    await expect(page.getByTestId("input-budget-rate")).toBeVisible();
    await page.getByTestId("input-budget-rate").fill(String(USD_RATE));

    // Extra currency row pinned to THB with an explicit rate.
    await page.getByTestId("button-add-currency").click();
    await expect(page.getByTestId("select-extra-currency-0")).toBeVisible();
    await page.getByTestId("select-extra-currency-0").click();
    await page.getByRole("option", { name: /THB/ }).click();
    await page.getByTestId("input-extra-rate-0").fill(String(THB_RATE));

    // One cash row per configured currency: base USD row + THB row.
    await expect(page.getByTestId("input-total-cash-THB")).toBeVisible();
    await page.getByTestId("input-total-cash").fill("300");
    await page.getByTestId("input-total-cash-THB").fill("2000");

    await page.getByTestId("button-submit-external-trip").click();

    // The POST carries the per-currency breakdown; the kip total is derived
    // server-side (mock mirrors the derivation), never sent by the client.
    await expect(page).toHaveURL(new RegExp(`/external/trips/${TRIP_ID}`), {
      timeout: 15_000,
    });
    const created = mocks.lastCreateBody()!;
    expect(created.baseCurrency).toBe("USD");
    expect(created.cashAmounts).toEqual([
      { currency: "USD", amount: 300 },
      { currency: "THB", amount: 2000 },
    ]);
    expect(created.exchangeRates).toEqual([
      { currency: "USD", rate: USD_RATE },
      { currency: "THB", rate: THB_RATE },
    ]);
    expect(created).not.toHaveProperty("totalCash");

    // ── 2. Detail: breakdown chips + derived kip total ───────────────────────
    await expect(
      page.locator("h1").filter({ hasText: "E2E Multi-Cash Trip" }),
    ).toBeVisible({ timeout: 20_000 });

    // The cash section is labeled with the catalog's "Cash brought" copy.
    await expect(
      page.getByText(t.external.totalCashDisplay, { exact: true }),
    ).toBeVisible();
    const breakdown = page.getByTestId("text-total-cash-breakdown");
    await expect(breakdown).toBeVisible();
    await expect(breakdown).toContainText("USD 300");
    await expect(breakdown).toContainText("THB 2,000");
    // 300 × 21,500 + 2,000 × 620 = 7,690,000 kip.
    await expect(page.getByTestId("text-total-cash")).toContainText(
      "₭7,690,000",
    );
    // Rate badges confirm both configured rates are live on the plan.
    await expect(page.getByText(`1 USD = ${USD_RATE.toLocaleString("en")} ₭`)).toBeVisible();
    await expect(page.getByText(`1 THB = ${THB_RATE.toLocaleString("en")} ₭`)).toBeVisible();

    // ── 3. Edit plan: dialog seeds one row per currency; change USD amount ──
    await page.getByTestId("button-edit-trip").click();
    await expect(page.getByTestId("dialog-edit-chooser")).toBeVisible({
      timeout: 5_000,
    });
    await page.getByTestId("button-edit-plan").click();
    const editPlanDialog = page.getByTestId("dialog-edit-plan");
    await expect(editPlanDialog).toBeVisible({ timeout: 5_000 });
    // The cash rows sit under the catalog's "Total cash brought" label.
    await expect(
      editPlanDialog.getByText(t.external.totalCashLabel, { exact: true }),
    ).toBeVisible();

    // Cash rows are seeded from the stored per-currency breakdown.
    await expect(page.getByTestId("input-edit-total-cash")).toHaveValue("300");
    await expect(page.getByTestId("input-edit-total-cash-THB")).toHaveValue(
      /^2,?000$/,
    );

    await page.getByTestId("input-edit-total-cash").fill("450");
    await page.getByTestId("button-save-plan").click();
    await expect(page.getByTestId("dialog-edit-plan")).toBeHidden({
      timeout: 10_000,
    });

    // The PATCH carries the FULL breakdown (both rows), not just the change.
    const patch = mocks.lastPatchBody()!;
    expect(patch.cashAmounts).toEqual([
      { currency: "USD", amount: 450 },
      { currency: "THB", amount: 2000 },
    ]);

    // Refetched detail shows the updated chip and re-derived kip total:
    // 450 × 21,500 + 2,000 × 620 = 10,915,000 kip.
    await expect(breakdown).toContainText("USD 450", { timeout: 10_000 });
    await expect(breakdown).toContainText("THB 2,000");
    await expect(page.getByTestId("text-total-cash")).toContainText(
      "₭10,915,000",
      { timeout: 10_000 },
    );

    // ── 4. Record a LAK expense through the currency picker ─────────────────
    const addExpenseButton = page.getByTestId("button-add-external-expense");
    await expect(addExpenseButton).toContainText(t.external.recordExpense);
    await addExpenseButton.click();
    await expect(page.getByTestId("chip-type-food")).toBeVisible({
      timeout: 5_000,
    });
    await page.getByTestId("chip-type-food").click();
    await page.getByTestId("input-external-amount").fill("50000");

    // Picker offers exactly the plan's usable currencies: USD (base), LAK,
    // THB (rated) — and defaults to the base currency.
    const currencySelect = page.getByTestId("select-external-currency");
    await expect(currencySelect).toBeVisible();
    await expect(currencySelect).toContainText("USD");
    await currencySelect.click();
    // Scope option assertions to the opened dropdown so other mounted
    // controls can never leak extra options into the count.
    const currencyListbox = page.getByRole("listbox");
    await expect(currencyListbox.getByRole("option")).toHaveCount(3);
    await expect(
      currencyListbox.getByRole("option", { name: /USD/ }),
    ).toBeVisible();
    await expect(
      currencyListbox.getByRole("option", { name: /THB/ }),
    ).toBeVisible();
    await currencyListbox.getByRole("option", { name: /LAK/ }).click();
    await expect(currencySelect).toContainText("LAK");

    await page.getByTestId("button-external-save-expense").click();

    // The POST records the picked currency at the LAK 1:1 rate.
    await expect
      .poll(() => mocks.lastExpenseBody(), { timeout: 10_000 })
      .not.toBeNull();
    const exp = mocks.lastExpenseBody()!;
    expect(exp.currency).toBe("LAK");
    expect(exp.exchangeRate).toBe(1);
    expect(exp.amountPaid).toBe(50_000);
    expect(exp.category).toBe("food");

    // The refetched detail renders the expense row with its kip amount.
    await expect(page.getByTestId("row-expense-1")).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByTestId("expense-amount-1")).toContainText(
      "₭50,000",
    );
  });

  test("clearing every cash row PATCHes cashAmounts: [] and removes the stored cash + baseline fallback", async ({
    page,
  }) => {
    // Seed a trip that already carries a multi-currency cash breakdown, the
    // way the server would return it: USD base + THB, cash in both, and the
    // derived kip total (300 × 21,500 + 2,000 × 620 = 7,690,000).
    const mocks = await setupMocks(page, {
      tripName: "E2E Clear Cash Trip",
      destination: null,
      startDate: "2026-08-01",
      endDate: "2026-08-05",
      baseCurrency: "USD",
      exchangeRates: [
        { currency: "USD", rate: USD_RATE },
        { currency: "THB", rate: THB_RATE },
      ],
      cashAmounts: [
        { currency: "USD", amount: 300 },
        { currency: "THB", amount: 2000 },
      ],
      totalCash: 7_690_000,
      creditCardAmounts: null,
      totalCredit: null,
      expenses: [],
    });

    await page.goto(`/external/trips/${TRIP_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.locator("h1").filter({ hasText: "E2E Clear Cash Trip" }),
    ).toBeVisible({ timeout: 20_000 });

    // Precondition: the cash line, breakdown chips and kip total are shown,
    // and — with no activity budgets — the plan baseline IS the cash total
    // (7,690,000 ₭ = USD 357.67 at the base rate), so the budget bar renders.
    await expect(
      page.getByText(t.external.totalCashDisplay, { exact: true }),
    ).toBeVisible();
    const breakdown = page.getByTestId("text-total-cash-breakdown");
    await expect(breakdown).toContainText("USD 300");
    await expect(breakdown).toContainText("THB 2,000");
    await expect(page.getByTestId("text-total-cash")).toContainText(
      "₭7,690,000",
    );
    await expect(page.getByTestId("text-planned-total")).toHaveText(
      "USD 357.67",
    );
    await expect(page.getByTestId("budget-bar-overall")).toBeVisible();

    // ── Blank ALL cash rows in the edit-plan dialog ──────────────────────────
    await page.getByTestId("button-edit-trip").click();
    await expect(page.getByTestId("dialog-edit-chooser")).toBeVisible({
      timeout: 5_000,
    });
    await page.getByTestId("button-edit-plan").click();
    await expect(page.getByTestId("dialog-edit-plan")).toBeVisible({
      timeout: 5_000,
    });

    // Rows are seeded from the stored breakdown; blank them both.
    await expect(page.getByTestId("input-edit-total-cash")).toHaveValue("300");
    await expect(page.getByTestId("input-edit-total-cash-THB")).toHaveValue(
      /^2,?000$/,
    );
    await page.getByTestId("input-edit-total-cash").fill("");
    await page.getByTestId("input-edit-total-cash-THB").fill("");

    await page.getByTestId("button-save-plan").click();
    await expect(page.getByTestId("dialog-edit-plan")).toBeHidden({
      timeout: 10_000,
    });

    // The PATCH carries the explicit clear signal — an EMPTY cashAmounts list
    // (the server nulls both the breakdown and the derived kip total on []).
    // Nothing else changed, so no other plan fields ride along.
    const patch = mocks.lastPatchBody()!;
    expect(patch.cashAmounts).toEqual([]);
    expect(patch.exchangeRates).toBeUndefined();
    expect(patch).not.toHaveProperty("totalCash");
    expect(patch.tripName).toBeUndefined();

    // Mock state mirrors the server contract: both stored fields are nulled.
    expect(mocks.getState().cashAmounts).toBeNull();
    expect(mocks.getState().totalCash).toBeNull();

    // Refetched detail: the whole cash line is gone — no label, no chips, no
    // stale kip total left behind.
    await expect(
      page.getByText(t.external.totalCashDisplay, { exact: true }),
    ).toBeHidden({ timeout: 10_000 });
    await expect(page.getByTestId("text-total-cash-breakdown")).toHaveCount(0);
    await expect(page.getByTestId("text-total-cash")).toHaveCount(0);

    // Plan-baseline fallback: with the cash cleared (and no activity budgets)
    // the baseline drops to 0 — shown as USD 0, with the budget bar hidden —
    // instead of silently keeping the stale 7,690,000 kip figure.
    await expect(page.getByTestId("text-planned-total")).toHaveText("USD 0");
    await expect(page.getByTestId("budget-bar-overall")).toHaveCount(0);
  });

  test("unchecking the credit-card toggle PATCHes creditCardAmounts: [] and removes the credit limit + funding split", async ({
    page,
  }) => {
    // Seed a trip that already carries a stored credit-card limit alongside
    // its cash, the way the server would return it: USD base with cash
    // (USD 300 → 6,450,000 ₭) and a USD 500 credit limit (→ 10,750,000 ₭).
    const mocks = await setupMocks(page, {
      tripName: "E2E Clear Card Trip",
      destination: null,
      startDate: "2026-08-01",
      endDate: "2026-08-05",
      baseCurrency: "USD",
      exchangeRates: [{ currency: "USD", rate: USD_RATE }],
      cashAmounts: [{ currency: "USD", amount: 300 }],
      totalCash: 6_450_000,
      creditCardAmounts: [{ currency: "USD", amount: 500 }],
      totalCredit: 10_750_000,
      expenses: [],
    });

    await page.goto(`/external/trips/${TRIP_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.locator("h1").filter({ hasText: "E2E Clear Card Trip" }),
    ).toBeVisible({ timeout: 20_000 });

    // Precondition: the credit-limit line (label + chip + kip figure) and the
    // cash/credit funding-split card are rendered from the stored limit.
    await expect(
      page.getByText(t.external.creditLimitDisplay, { exact: true }),
    ).toBeVisible();
    const creditBreakdown = page.getByTestId("text-credit-limit-breakdown");
    await expect(creditBreakdown).toContainText("USD 500");
    await expect(page.getByTestId("text-total-credit")).toContainText(
      "₭10,750,000",
    );
    await expect(page.getByTestId("card-funding-split")).toBeVisible();

    // ── Uncheck the credit-card toggle in the edit-plan dialog ──────────────
    await page.getByTestId("button-edit-trip").click();
    await expect(page.getByTestId("dialog-edit-chooser")).toBeVisible({
      timeout: 5_000,
    });
    await page.getByTestId("button-edit-plan").click();
    await expect(page.getByTestId("dialog-edit-plan")).toBeVisible({
      timeout: 5_000,
    });

    // The toggle is seeded checked and the limit row carries the stored 500.
    const cardToggle = page.getByTestId("checkbox-edit-credit-card");
    await expect(cardToggle).toBeChecked();
    await expect(page.getByTestId("input-edit-credit-limit")).toHaveValue(
      "500",
    );

    await cardToggle.uncheck();
    // Unchecking hides the limit rows entirely — no blanking needed.
    await expect(page.getByTestId("input-edit-credit-limit")).toHaveCount(0);

    await page.getByTestId("button-save-plan").click();
    await expect(page.getByTestId("dialog-edit-plan")).toBeHidden({
      timeout: 10_000,
    });

    // The PATCH carries the explicit clear signal — an EMPTY creditCardAmounts
    // list (the server nulls the stored breakdown and derived kip limit on
    // []). Nothing else changed, so no other plan fields ride along — in
    // particular the untouched cash breakdown must NOT be resent.
    const patch = mocks.lastPatchBody()!;
    expect(patch.creditCardAmounts).toEqual([]);
    expect(patch.cashAmounts).toBeUndefined();
    expect(patch.exchangeRates).toBeUndefined();
    expect(patch.tripName).toBeUndefined();

    // Mock state mirrors the server contract: both stored fields are nulled,
    // while the cash side is untouched.
    expect(mocks.getState().creditCardAmounts).toBeNull();
    expect(mocks.getState().totalCredit).toBeNull();
    expect(mocks.getState().cashAmounts).toEqual([
      { currency: "USD", amount: 300 },
    ]);

    // Refetched detail: the credit-limit line is gone — no label, no chip,
    // no stale kip limit — and the funding-split card disappears with it.
    await expect(
      page.getByText(t.external.creditLimitDisplay, { exact: true }),
    ).toBeHidden({ timeout: 10_000 });
    await expect(page.getByTestId("text-credit-limit-breakdown")).toHaveCount(
      0,
    );
    await expect(page.getByTestId("text-total-credit")).toHaveCount(0);
    await expect(page.getByTestId("card-funding-split")).toHaveCount(0);

    // The cash line survives untouched.
    await expect(page.getByTestId("text-total-cash-breakdown")).toContainText(
      "USD 300",
    );
    await expect(page.getByTestId("text-total-cash")).toContainText(
      "₭6,450,000",
    );
  });
});
