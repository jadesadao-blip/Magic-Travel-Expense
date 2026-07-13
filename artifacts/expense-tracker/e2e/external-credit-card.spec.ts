import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { t } from "./i18n";

/**
 * E2E coverage for paying by credit card on external plans (web).
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * External plans can carry a credit card with per-currency spending limits,
 * and the expense modal shows Cash/Credit chips that lock the currency picker
 * to the plan's base currency while Credit is selected.  Unit tests cover the
 * chips with mocked Radix Dialog/Select components, but no spec drove the real
 * UI end to end: enable the card at plan creation, see the credit-limit
 * breakdown on the detail page, record a credit-card expense through the
 * modal, and watch the cash-vs-credit funding split update after the refetch.
 * Chip → picker-lock wiring and the funding-split recompute are exactly what
 * the unit mocks cannot catch.
 *
 * Strategy (mirrors external-multicurrency-cash.spec.ts)
 * ------------------------------------------------------
 * We sign in as a regular employee once (beforeAll, saved to storageState),
 * then per-test we:
 *   1. Intercept GET /api/me to return isExternal:true.
 *   2. Intercept the external trips endpoints with a *stateful* mock that
 *      mirrors the real server's contract: POST derives the stored kip totals
 *      (totalCash AND totalCredit) from the submitted per-currency rows × the
 *      submitted rates, and POST /expenses appends to the expense list with
 *      amountLak = amountPaid × exchangeRate and the submitted paymentMethod.
 *      A subsequent GET (React Query invalidation) returns the current state.
 *   3. Drive the real UI end to end.
 *
 * Covered
 *   ✓ create with the credit-card toggle + a USD limit → POST carries
 *     creditCardAmounts (kip totals derived server-side, never sent)
 *   ✓ detail shows the credit-limit breakdown chip + derived kip total and
 *     the funding-split card with cash/credit spent-and-remaining figures
 *   ✓ expense modal: Credit chip locks the currency picker to the base
 *     currency (picker replaced by a static base-currency label, even after
 *     LAK was picked first)
 *   ✓ saving sends paymentMethod CREDIT_CARD at the base currency + rate
 *   ✓ refetched detail moves the spend to the credit column: credit
 *     spent/remaining update while the cash column stays untouched
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "ext-credit-card-clerk-state.json",
);

const TRIP_ID = 77_777;

const USD_RATE = 21_500;
const CASH_USD = 300; // ₭6,450,000
const CREDIT_LIMIT_USD = 500; // ₭10,750,000
const EXPENSE_USD = 120; // ₭2,580,000 → ₭8,170,000 credit remaining

const EXTERNAL_USER = {
  id: 1,
  fullName: "External CreditCard E2E",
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
function deriveTotalLak(rows: CashRow[], rates: RateRow[]): number {
  let total = 0;
  for (const c of rows) {
    const rate =
      c.currency === "LAK"
        ? 1
        : rates.find((r) => r.currency === c.currency)?.rate ?? 0;
    total += c.amount * rate;
  }
  return Math.round(total * 100) / 100;
}

/** Detail-page inline money format for a USD-base plan: "USD 380 (≈ ₭8,170,000)". */
function usdInline(lak: number): string {
  const usd = (lak / USD_RATE).toLocaleString("en", {
    maximumFractionDigits: 2,
  });
  return `USD ${usd} (${t.external.approxKip(
    Math.round(lak).toLocaleString("en"),
  )})`;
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
      totalCash: state.totalCash,
      creditCardAmounts: state.creditCardAmounts,
      totalCredit: state.totalCredit,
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

test.describe("External trip: credit-card funding flow (web)", () => {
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
   * Stateful API mocks mirroring the real server's credit-card contract:
   * POST /trips stores the per-currency cash AND credit breakdowns, deriving
   * both kip totals from the submitted rates; POST /expenses appends a row
   * carrying the submitted paymentMethod so the funding split can recompute
   * from the refetched detail exactly as in production.
   */
  async function setupMocks(page: Parameters<typeof signInAs>[0]) {
    let state: TripState = {
      tripName: "placeholder",
      destination: null,
      startDate: "2026-09-01",
      endDate: "2026-09-05",
      baseCurrency: "LAK",
      exchangeRates: [],
      cashAmounts: null,
      totalCash: null,
      creditCardAmounts: null,
      totalCredit: null,
      expenses: [],
    };
    let lastCreateBody: Record<string, unknown> | null = null;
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
        const credit = (body.creditCardAmounts as CashRow[]) ?? null;
        state = {
          tripName: (body.tripName as string) ?? "Untitled",
          destination: (body.destination as string | null) ?? null,
          startDate: (body.startDate as string) ?? "2026-09-01",
          endDate: (body.endDate as string) ?? "2026-09-05",
          baseCurrency: (body.baseCurrency as string) ?? "LAK",
          exchangeRates: rates,
          cashAmounts: cash && cash.length > 0 ? cash : null,
          totalCash:
            cash && cash.length > 0 ? deriveTotalLak(cash, rates) : null,
          creditCardAmounts: credit && credit.length > 0 ? credit : null,
          totalCredit:
            credit && credit.length > 0 ? deriveTotalLak(credit, rates) : null,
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
      if (route.request().method() === "GET") {
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(makeDetailPayload(state)),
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
      lastExpenseBody: () => lastExpenseBody,
    };
  }

  test("full journey: card enabled at create → limit + funding split on detail → Credit chip locks currency → CREDIT_CARD expense updates the split", async ({
    page,
  }) => {
    const mocks = await setupMocks(page);

    // ── 1. Create the plan: USD base, cash 300, card enabled with a 500 limit
    await page.goto("/external/trips/new", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("input-external-trip-name")).toBeVisible({
      timeout: 20_000,
    });

    await page
      .getByTestId("input-external-trip-name")
      .fill("E2E Credit Card Trip");
    await page.getByTestId("input-external-start-date").fill("2026-09-01");
    await page.getByTestId("input-external-end-date").fill("2026-09-05");

    // Base currency USD → the base-rate field appears; pin an explicit rate.
    await page.getByTestId("select-budget-currency").click();
    await page.getByRole("option", { name: /USD/ }).click();
    await expect(page.getByTestId("input-budget-rate")).toBeVisible();
    await page.getByTestId("input-budget-rate").fill(String(USD_RATE));

    await page.getByTestId("input-total-cash").fill(String(CASH_USD));

    // The credit-limit rows only appear once the toggle is checked, and they
    // are labeled with the catalog's "Credit card limit" copy.
    await expect(page.getByTestId("input-credit-limit")).toHaveCount(0);
    const creditToggle = page.getByTestId("checkbox-credit-card");
    await expect(creditToggle).toBeVisible();
    await creditToggle.check();
    await expect(
      page.getByText(t.external.creditLimitLabel, { exact: true }),
    ).toBeVisible();
    await page
      .getByTestId("input-credit-limit")
      .fill(String(CREDIT_LIMIT_USD));

    await page.getByTestId("button-submit-external-trip").click();

    // The POST carries the per-currency credit breakdown; the kip totals are
    // derived server-side (mock mirrors the derivation), never sent by the
    // client.
    await expect(page).toHaveURL(new RegExp(`/external/trips/${TRIP_ID}`), {
      timeout: 15_000,
    });
    const created = mocks.lastCreateBody()!;
    expect(created.baseCurrency).toBe("USD");
    expect(created.cashAmounts).toEqual([
      { currency: "USD", amount: CASH_USD },
    ]);
    expect(created.creditCardAmounts).toEqual([
      { currency: "USD", amount: CREDIT_LIMIT_USD },
    ]);
    expect(created.exchangeRates).toEqual([
      { currency: "USD", rate: USD_RATE },
    ]);
    expect(created).not.toHaveProperty("totalCash");
    expect(created).not.toHaveProperty("totalCredit");

    // ── 2. Detail: credit-limit breakdown + derived kip total ───────────────
    await expect(
      page.locator("h1").filter({ hasText: "E2E Credit Card Trip" }),
    ).toBeVisible({ timeout: 20_000 });

    // Credit-limit row labeled with the catalog copy, breakdown chip in USD,
    // and the kip total derived from the submitted rate:
    // 500 × 21,500 = 10,750,000 kip.
    await expect(
      page.getByText(t.external.creditLimitDisplay, { exact: true }),
    ).toBeVisible();
    const limitBreakdown = page.getByTestId("text-credit-limit-breakdown");
    await expect(limitBreakdown).toBeVisible();
    await expect(limitBreakdown).toContainText("USD 500");
    await expect(page.getByTestId("text-total-credit")).toHaveText(
      usdInline(CREDIT_LIMIT_USD * USD_RATE),
    );

    // Funding-split card: nothing spent yet, full budgets remaining.
    const fundingCard = page.getByTestId("card-funding-split");
    await expect(fundingCard).toBeVisible();
    await expect(
      fundingCard.getByText(t.external.fundingSplitTitle, { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("text-cash-spent")).toHaveText(
      t.external.fundingSpent(usdInline(0)),
    );
    await expect(page.getByTestId("text-cash-remaining")).toHaveText(
      t.external.fundingRemaining(usdInline(CASH_USD * USD_RATE)),
    );
    await expect(page.getByTestId("text-credit-spent")).toHaveText(
      t.external.fundingSpent(usdInline(0)),
    );
    await expect(page.getByTestId("text-credit-remaining")).toHaveText(
      t.external.fundingRemaining(usdInline(CREDIT_LIMIT_USD * USD_RATE)),
    );

    // ── 3. Expense modal: Credit chip locks the currency to the base ────────
    await page.getByTestId("button-add-external-expense").click();
    await expect(page.getByTestId("chip-type-food")).toBeVisible({
      timeout: 5_000,
    });
    await page.getByTestId("chip-type-food").click();
    await page.getByTestId("input-external-amount").fill(String(EXPENSE_USD));

    // While Cash is selected the picker is live — deliberately switch to LAK
    // so the lock has something real to undo.
    const currencySelect = page.getByTestId("select-external-currency");
    await expect(currencySelect).toBeVisible();
    await expect(currencySelect).toContainText("USD");
    await currencySelect.click();
    await page
      .getByRole("listbox")
      .getByRole("option", { name: /LAK/ })
      .click();
    await expect(currencySelect).toContainText("LAK");

    // Both payment chips render inside the modal; picking Credit snaps the
    // currency back to the base currency and replaces the picker with a
    // static label — the currency can no longer be changed.
    const cashChip = page.getByTestId("chip-pay-cash");
    const creditChip = page.getByTestId("chip-pay-credit");
    await expect(cashChip).toHaveText(t.external.payCash);
    await expect(creditChip).toHaveText(t.external.payCredit);
    await creditChip.click();
    await expect(currencySelect).toHaveCount(0);
    const lockedCurrency = page.getByTestId("text-external-currency");
    await expect(lockedCurrency).toBeVisible();
    await expect(lockedCurrency).toContainText("USD");

    await page.getByTestId("button-external-save-expense").click();

    // ── 4. The POST records a CREDIT_CARD payment at the base currency ──────
    await expect
      .poll(() => mocks.lastExpenseBody(), { timeout: 10_000 })
      .not.toBeNull();
    const exp = mocks.lastExpenseBody()!;
    expect(exp.paymentMethod).toBe("CREDIT_CARD");
    expect(exp.currency).toBe("USD");
    expect(exp.exchangeRate).toBe(USD_RATE);
    expect(exp.amountPaid).toBe(EXPENSE_USD);
    expect(exp.category).toBe("food");

    // ── 5. Refetched detail: spend moves to the credit column only ──────────
    // Credit: spent 120 × 21,500 = 2,580,000 → remaining 8,170,000 kip.
    await expect(page.getByTestId("text-credit-spent")).toHaveText(
      t.external.fundingSpent(usdInline(EXPENSE_USD * USD_RATE)),
      { timeout: 10_000 },
    );
    await expect(page.getByTestId("text-credit-remaining")).toHaveText(
      t.external.fundingRemaining(
        usdInline((CREDIT_LIMIT_USD - EXPENSE_USD) * USD_RATE),
      ),
    );
    // Cash column untouched: still zero spent, full cash remaining.
    await expect(page.getByTestId("text-cash-spent")).toHaveText(
      t.external.fundingSpent(usdInline(0)),
    );
    await expect(page.getByTestId("text-cash-remaining")).toHaveText(
      t.external.fundingRemaining(usdInline(CASH_USD * USD_RATE)),
    );

    // The expense row itself renders in the list with its kip amount.
    await expect(page.getByTestId("row-expense-1")).toBeVisible({
      timeout: 10_000,
    });
  });
});
