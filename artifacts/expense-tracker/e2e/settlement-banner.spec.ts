import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, toIso } from "./helpers";
import { todayString } from "@workspace/dates";

/**
 * E2E coverage: the settlement banner (BalanceSummaryCard inside ExchangeLogCard)
 * on the web trip detail page (/trips/:id) for a CLEARED trip.
 *
 * Flow:
 *   1. Open a trip, seed a CLEARED trip with a multi-currency settlement via the API.
 *   2. Navigate to /trips/:id on the web app.
 *   3. Assert settlement-card is visible with the stored header text and
 *      data-stored="true".
 *   4. Assert advance/exchanged/remaining USD figures match the stored settlement.
 *   5. Assert advance/spent/remaining FCY figures match the stored settlement.
 *   6. Assert the settlement direction badge and FCY code attribute are correct.
 *   7. Assert numbers match what GET /api/trips/:id/summary returns.
 *
 * Seeding composition (same as settlement-parity.spec.ts / settlement-banner.spec.ts
 * in the mobile suite):
 *   advance:      USD 1,000 @ 21,500 LAK
 *   exchange OUT: USD 500  → THB 16,500  (rate 33)
 *   expense:      THB 10,000            (rate 645 LAK)
 *   exchange IN:  THB 6,500 → USD 195   (rate 0.03 → closingRate)
 *
 *   remaining_usd = 500, remaining_fcy = 6,500, direction = RETURN
 *
 * Auth: magic.superadmin@example.com — SUPER_ADMIN role.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.  A single sign-in is
 * performed in beforeAll and saved as a Playwright storageState snapshot; all
 * tests in this suite reuse that snapshot so the Clerk ticket exchange only
 * happens once.
 *
 * The seeded trip is deleted in a finally block to keep the database clean.
 */

const SUPER_ADMIN_EMAIL = "magic.superadmin@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "settlement-banner-clerk-state.json",
);

// ---------------------------------------------------------------------------
// Stored settlement shape (subset of GET /api/trips/:id/summary → settlement)
// ---------------------------------------------------------------------------

interface StoredSettlement {
  advanceUsd: number;
  exchangedUsd: number;
  remainingUsd: number;
  advanceFcy: number;
  spentFcy: number;
  remainingFcy: number;
  fcyCode: string;
  netExpenseUsd: number | null;
  returnedUsd: number | null;
  closingRate: number | null;
  settlementAmount: number | null;
}

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

async function seedClearedTrip(
  page: Page,
): Promise<{ tripId: number; settlement: StoredSettlement }> {
  const FCY = "THB";

  // Create trip with an "ເງິນແຮ" category so the ExchangeLogCard (which hosts
  // BalanceSummaryCard) is rendered on the trip detail page.
  const createRes = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName: `Settlement Banner Web E2E ${Date.now()}`,
    destination: "Bangkok",
    startDate: toIso(-5),
    endDate: toIso(5),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [{ categoryName: "ເງິນແຮ", allocatedAmount: 0, currency: "LAK" }],
  });
  expect(createRes.status, "Create trip should return 201").toBe(201);
  const tripId = createRes.json!.id;
  expect(tripId, "Created trip should have a numeric id").toBeTruthy();

  // ACTIVE status is required before advance-cash / exchange logs / expenses.
  const activeRes = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
    status: "ACTIVE",
  });
  expect(activeRes.status, "Status → ACTIVE should succeed").toBe(200);

  // Advance cash: USD 1,000 @ 21,500 LAK.
  const advRes = await apiFetch(page, "POST", `/trips/${tripId}/advance-cash`, {
    amount: 1_000,
    currency: "USD",
    exchangeRate: 21_500,
    givenAt: toIso(0),
  });
  expect(advRes.status, "Advance cash should be created").toBe(201);

  // OUT exchange: USD 500 → THB 16,500 (rate 33).
  const outRes = await apiFetch(page, "POST", `/trips/${tripId}/exchange-logs`, {
    direction: "OUT",
    exchangeDate: todayString(),
    fromCurrency: "USD",
    fromAmount: 500,
    toCurrency: FCY,
    toAmount: 16_500,
    exchangeRate: 33,
    notes: null,
  });
  expect(outRes.status, "OUT exchange log should be created").toBe(201);

  // Expense: THB 10,000 @ 645 LAK.
  const expRes = await apiFetch(page, "POST", `/trips/${tripId}/expenses`, {
    expenseDate: todayString(),
    description: "Settlement banner web e2e expense",
    amountPaid: 10_000,
    currency: FCY,
    exchangeRate: 645,
    categoryId: null,
  });
  expect(expRes.status, "Expense should be created").toBe(201);

  // IN exchange: THB 6,500 → USD 195 (closingRate 0.03).
  const inRes = await apiFetch(page, "POST", `/trips/${tripId}/exchange-logs`, {
    direction: "IN",
    exchangeDate: todayString(),
    fromCurrency: FCY,
    fromAmount: 6_500,
    toCurrency: "USD",
    toAmount: 195,
    exchangeRate: 0.03,
    notes: null,
  });
  expect(inRes.status, "IN exchange log should be created").toBe(201);

  // Drive to CLEARED — persists the trip_settlements row.
  const clearedRes = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
    status: "CLEARED",
    paymentMethod: "CASH",
    paymentNote: "settlement banner web e2e",
  });
  expect(clearedRes.status, "Status → CLEARED should succeed").toBe(200);

  // Read the canonical stored settlement that BalanceSummaryCard consumes.
  const summaryRes = await apiFetch<{ settlement: StoredSettlement | null }>(
    page,
    "GET",
    `/trips/${tripId}/summary`,
  );
  expect(summaryRes.status, "Summary should return 200").toBe(200);
  const settlement = summaryRes.json?.settlement ?? null;
  if (!settlement) {
    throw new Error(
      "Expected a stored settlement on the CLEARED trip summary, got null",
    );
  }

  return { tripId, settlement };
}

// ---------------------------------------------------------------------------
// Value extraction + numeric comparison
// ---------------------------------------------------------------------------

/** Strip currency symbols / thousands separators → number. */
function parseMoney(text: string | null): number {
  if (text == null) throw new Error("Expected settlement value text, got null");
  const cleaned = text.replace(/[^0-9.-]/g, "");
  const n = Number.parseFloat(cleaned);
  if (!Number.isFinite(n)) {
    throw new Error(`Could not parse a number from "${text}"`);
  }
  return n;
}

async function readMoney(page: Page, testId: string): Promise<number> {
  const el = page.getByTestId(testId);
  await expect(el, `${testId} should be visible`).toBeVisible({ timeout: 45_000 });
  return parseMoney(await el.innerText());
}

/** Assert a rendered field is within tolerance of the stored value. */
function expectClose(actual: number, expected: number, label: string): void {
  const tol = Math.max(0.01, Math.abs(expected) * 0.001);
  expect(
    Math.abs(actual - expected),
    `${label}: rendered ${actual} should match stored ${expected} (±${tol})`,
  ).toBeLessThanOrEqual(tol);
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

test.describe("Settlement banner", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, SUPER_ADMIN_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test(
    "web trip detail page shows correct settlement banner for a CLEARED trip",
    async ({ page }) => {
      const { tripId, settlement } = await seedClearedTrip(page);

      try {
        // Navigate to the web trip detail page.
        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        // ------------------------------------------------------------------
        // 1. Settlement card must be present with the stored-settlement header.
        // ------------------------------------------------------------------
        const card = page.getByTestId("settlement-card");
        await expect(card, "settlement-card should be visible on CLEARED trip").toBeVisible({
          timeout: 25_000,
        });

        const title = page.getByTestId("settlement-title");
        await expect(title, "settlement title should be visible").toBeVisible({
          timeout: 10_000,
        });
        await expect(title, "settlement title should show stored header text").toHaveText(
          "ສະຫຼຸບການສະສາງ",
        );
        await expect(
          title,
          "settlement title should be marked as stored (not live preview)",
        ).toHaveAttribute("data-stored", "true");

        // ------------------------------------------------------------------
        // 2. USD row: advance / exchanged / remaining.
        // ------------------------------------------------------------------
        const advanceUsd = await readMoney(page, "settlement-advance-usd");
        expectClose(advanceUsd, settlement.advanceUsd, "advanceUsd");

        const exchangedUsd = await readMoney(page, "settlement-exchanged-usd");
        expectClose(exchangedUsd, settlement.exchangedUsd, "exchangedUsd");

        const remainingUsd = await readMoney(page, "settlement-remaining-usd");
        expectClose(remainingUsd, settlement.remainingUsd, "remainingUsd");

        // ------------------------------------------------------------------
        // 3. FCY row: advance / spent / remaining.
        // ------------------------------------------------------------------
        const advanceFcy = await readMoney(page, "settlement-advance-fcy");
        expectClose(advanceFcy, settlement.advanceFcy, "advanceFcy");

        const spentFcy = await readMoney(page, "settlement-spent-fcy");
        expectClose(spentFcy, settlement.spentFcy, "spentFcy");

        const remainingFcy = await readMoney(page, "settlement-remaining-fcy");
        expectClose(remainingFcy, settlement.remainingFcy, "remainingFcy");

        // ------------------------------------------------------------------
        // 4. Stored-only fields: netExpenseUsd, returnedUsd, closingRate.
        // ------------------------------------------------------------------
        const netExpenseUsd = await readMoney(page, "settlement-net-expense-usd");
        expectClose(netExpenseUsd, settlement.netExpenseUsd ?? 0, "netExpenseUsd");

        const returnedUsd = await readMoney(page, "settlement-returned-usd");
        expectClose(returnedUsd, settlement.returnedUsd ?? 0, "returnedUsd");

        if ((settlement.closingRate ?? 0) > 0) {
          const closingRate = await readMoney(page, "settlement-closing-rate");
          expectClose(closingRate, settlement.closingRate ?? 0, "closingRate");
        }

        // ------------------------------------------------------------------
        // 5. FCY currency code attribute.
        // ------------------------------------------------------------------
        await expect(
          page.getByTestId("settlement-fcy-code"),
          "FCY code attribute should match stored fcyCode",
        ).toHaveAttribute("data-fcy", settlement.fcyCode);

        // ------------------------------------------------------------------
        // 6. Settlement direction badge.
        // ------------------------------------------------------------------
        const expectedDirection =
          (settlement.settlementAmount ?? 0) > 0 ? "REIMBURSE" : "RETURN";
        await expect(
          page.getByTestId("settlement-direction"),
          "direction badge should match stored settlementAmount sign",
        ).toHaveAttribute("data-direction", expectedDirection);
      } finally {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      }
    },
  );
});
