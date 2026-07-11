import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { t } from "./i18n";

/**
 * E2E coverage for REMOVING a plan's credit card and the server-side heal
 * that flips its CREDIT_CARD expenses back to CASH (web).
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * The server heals expenses when a plan's card is removed: a PATCH that
 * clears creditCardAmounts sets paymentMethod back to CASH on the plan's
 * CREDIT_CARD expenses (artifacts/api-server/src/routes/external.ts), and
 * the web expense modal only sends CREDIT_CARD while the plan still has a
 * card. Unit tests cover pieces of this in isolation, but no browser-level
 * test covered the full user story: record a card expense, uncheck the card
 * in the edit-plan dialog, and verify the funding-split card disappears and
 * all spend counts as cash again. A regression here silently misreports how
 * money was spent.
 *
 * Strategy (extends the stateful mock from external-credit-card.spec.ts)
 * ----------------------------------------------------------------------
 * We sign in as a regular employee once (beforeAll, saved to storageState),
 * then:
 *   1. Intercept GET /api/me to return isExternal:true.
 *   2. Intercept the external trips endpoints with a *stateful* mock seeded
 *      with a plan that already has a card and one CREDIT_CARD expense. The
 *      PATCH handler mirrors the real server's card-removal heal: empty
 *      creditCardAmounts → clear the stored card AND flip every CREDIT_CARD
 *      expense to CASH, so the React Query refetch renders the healed state
 *      exactly as production would.
 *   3. Drive the real UI end to end.
 *
 * Covered
 *   ✓ detail initially shows the credit-limit row + funding-split card with
 *     the expense counted in the credit column
 *   ✓ edit-plan dialog pre-checks checkbox-edit-credit-card; unchecking it
 *     and saving sends a PATCH whose creditCardAmounts is exactly []
 *   ✓ refetched detail hides the funding-split card and the credit-limit
 *     row while the expense row and total spent stay intact (spend is cash)
 *   ✓ reopening the expense in the modal shows no Cash/Credit chips and
 *     saving re-sends paymentMethod CASH (the client-side half of the heal)
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "ext-card-removal-clerk-state.json",
);

const TRIP_ID = 78_778;

const CASH_LAK = 5_000_000;
const CREDIT_LIMIT_LAK = 2_000_000;
const EXPENSE_LAK = 500_000;

const EXTERNAL_USER = {
  id: 1,
  fullName: "External CardRemoval E2E",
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

test.describe("External trip: credit-card removal heals expenses to cash (web)", () => {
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
   * Stateful API mocks seeded with a card-carrying plan + one CREDIT_CARD
   * expense. PATCH /trips/:id mirrors the real server's contract, including
   * the card-removal heal: creditCardAmounts [] clears the stored card and
   * flips every CREDIT_CARD expense back to CASH. PATCH /expenses/:id
   * applies the submitted paymentMethod so a re-save through the modal is
   * observable end to end.
   */
  async function setupMocks(page: Parameters<typeof signInAs>[0]) {
    const state: TripState = {
      tripName: "E2E Card Removal Trip",
      destination: null,
      startDate: "2026-10-01",
      endDate: "2026-10-05",
      baseCurrency: "LAK",
      exchangeRates: [],
      cashAmounts: [{ currency: "LAK", amount: CASH_LAK }],
      totalCash: CASH_LAK,
      creditCardAmounts: [{ currency: "LAK", amount: CREDIT_LIMIT_LAK }],
      totalCredit: CREDIT_LIMIT_LAK,
      expenses: [
        {
          id: 1,
          category: "food",
          expenseDate: "2026-10-01",
          amountPaid: EXPENSE_LAK,
          currency: "LAK",
          exchangeRate: 1,
          amountLak: EXPENSE_LAK,
          remark: "Card dinner",
          dayNumber: 1,
          timeSlot: null,
          paymentMethod: "CREDIT_CARD",
        },
      ],
    };
    let tripPatchCount = 0;
    let lastTripPatchBody: Record<string, unknown> | null = null;
    let lastExpensePatchBody: Record<string, unknown> | null = null;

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
          body: JSON.stringify(makeDetailPayload(state)),
        });
        return;
      }

      if (method === "PATCH") {
        tripPatchCount += 1;
        let body: Record<string, unknown> = {};
        try {
          body = JSON.parse(route.request().postData() ?? "{}") as Record<
            string,
            unknown
          >;
        } catch {
          // ignore parse failures
        }
        lastTripPatchBody = body;

        if (body.tripName !== undefined)
          state.tripName = body.tripName as string;
        if (body.destination !== undefined)
          state.destination = body.destination as string | null;
        if (body.startDate !== undefined)
          state.startDate = body.startDate as string;
        if (body.endDate !== undefined) state.endDate = body.endDate as string;
        if (body.exchangeRates !== undefined)
          state.exchangeRates = body.exchangeRates as RateRow[];
        if (body.cashAmounts !== undefined) {
          const cash = (body.cashAmounts as CashRow[]) ?? [];
          state.cashAmounts = cash.length > 0 ? cash : null;
          state.totalCash =
            cash.length > 0 ? deriveTotalLak(cash, state.exchangeRates) : null;
        }
        // Mirror of the server's card handling (external.ts PATCH /trips/:id):
        // empty creditCardAmounts clears the stored card AND heals every live
        // CREDIT_CARD expense back to CASH; non-empty replaces the breakdown
        // and re-derives the stored kip total.
        if (body.creditCardAmounts !== undefined) {
          const credit = (body.creditCardAmounts as CashRow[]) ?? [];
          if (credit.length === 0) {
            const hadCard =
              state.creditCardAmounts != null &&
              state.creditCardAmounts.length > 0;
            state.creditCardAmounts = null;
            state.totalCredit = null;
            if (hadCard) {
              for (const e of state.expenses) {
                if (e.paymentMethod === "CREDIT_CARD") e.paymentMethod = "CASH";
              }
            }
          } else {
            state.creditCardAmounts = credit;
            state.totalCredit = deriveTotalLak(credit, state.exchangeRates);
          }
        }

        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true }),
        });
        return;
      }

      route.continue();
    });

    await page.route("**/api/external/expenses/1", (route) => {
      if (route.request().method() !== "PATCH") {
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
      lastExpensePatchBody = body;
      const row = state.expenses.find((e) => e.id === 1)!;
      const amountPaid = (body.amountPaid as number) ?? row.amountPaid;
      const exchangeRate = (body.exchangeRate as number) ?? row.exchangeRate;
      row.category = (body.category as string) ?? row.category;
      row.amountPaid = amountPaid;
      row.currency = (body.currency as string) ?? row.currency;
      row.exchangeRate = exchangeRate;
      row.amountLak = amountPaid * exchangeRate;
      row.remark = (body.remark as string | null) ?? row.remark;
      row.paymentMethod =
        (body.paymentMethod as string | null) ?? row.paymentMethod;
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true }),
      });
    });

    return {
      tripPatchCount: () => tripPatchCount,
      lastTripPatchBody: () => lastTripPatchBody,
      lastExpensePatchBody: () => lastExpensePatchBody,
      getState: () => state,
    };
  }

  test("uncheck the card in the edit-plan dialog → PATCH sends empty creditCardAmounts, funding split disappears, expense heals to cash", async ({
    page,
  }) => {
    const mocks = await setupMocks(page);

    // ── 1. Detail: the plan has a card, the expense sits in the credit column
    await page.goto(`/external/trips/${TRIP_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.locator("h1").filter({ hasText: "E2E Card Removal Trip" }),
    ).toBeVisible({ timeout: 20_000 });

    await expect(
      page.getByText(t.external.creditLimitDisplay, { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("text-total-credit")).toContainText(
      "2,000,000",
    );

    const fundingCard = page.getByTestId("card-funding-split");
    await expect(fundingCard).toBeVisible();
    // The CREDIT_CARD expense draws on the card: credit spent 500,000 with
    // 1,500,000 remaining, while the cash column shows no spend yet.
    await expect(page.getByTestId("text-credit-spent")).toContainText(
      "500,000",
    );
    await expect(page.getByTestId("text-credit-remaining")).toContainText(
      "1,500,000",
    );
    await expect(page.getByTestId("text-cash-remaining")).toContainText(
      "5,000,000",
    );

    // ── 2. Edit → Edit plan: the card checkbox is pre-checked; uncheck it ────
    await page.getByTestId("button-edit-trip").click();
    await expect(page.getByTestId("dialog-edit-chooser")).toBeVisible({
      timeout: 5_000,
    });
    await page.getByTestId("button-edit-plan").click();
    await expect(page.getByTestId("dialog-edit-plan")).toBeVisible({
      timeout: 5_000,
    });

    const cardToggle = page.getByTestId("checkbox-edit-credit-card");
    await expect(cardToggle).toBeChecked();
    await cardToggle.uncheck();
    await expect(cardToggle).not.toBeChecked();

    await page.getByTestId("button-save-plan").click();
    await expect(page.getByTestId("dialog-edit-plan")).toBeHidden({
      timeout: 10_000,
    });

    // Exactly one PATCH whose creditCardAmounts is exactly [] — the "remove
    // the card" wire contract the server's heal keys off.
    expect(mocks.tripPatchCount()).toBe(1);
    const patch = mocks.lastTripPatchBody()!;
    expect(patch.creditCardAmounts).toEqual([]);

    // ── 3. Refetched detail: no funding split, no credit-limit row, but the
    //       expense row and the total spent are intact — spend is cash now.
    await expect(page.getByTestId("card-funding-split")).toHaveCount(0, {
      timeout: 10_000,
    });
    await expect(page.getByTestId("text-total-credit")).toHaveCount(0);
    await expect(
      page.getByText(t.external.creditLimitDisplay, { exact: true }),
    ).toHaveCount(0);
    await expect(page.getByTestId("row-expense-1")).toBeVisible();
    await expect(page.getByTestId("text-actual-total")).toContainText(
      "500,000",
    );
    // The mock's heal (mirroring the server) flipped the stored row to CASH.
    expect(mocks.getState().expenses[0].paymentMethod).toBe("CASH");

    // ── 4. Reopen the expense: no Cash/Credit chips without a card ──────────
    await page.getByTestId("button-edit-expense-1").click();
    await expect(page.getByTestId("input-external-amount")).toBeVisible({
      timeout: 5_000,
    });
    await expect(page.getByTestId("chip-pay-cash")).toHaveCount(0);
    await expect(page.getByTestId("chip-pay-credit")).toHaveCount(0);

    // ── 5. Saving keeps paymentMethod CASH (client half of the heal) ────────
    await page.getByTestId("button-external-save-expense").click();
    await expect
      .poll(() => mocks.lastExpensePatchBody(), { timeout: 10_000 })
      .not.toBeNull();
    expect(mocks.lastExpensePatchBody()!.paymentMethod).toBe("CASH");
    expect(mocks.getState().expenses[0].paymentMethod).toBe("CASH");
  });
});
