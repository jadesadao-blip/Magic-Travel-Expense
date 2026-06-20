import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { todayString } from "@workspace/dates";
import { toIso } from './helpers';

/**
 * E2E coverage: a CLEARED trip's settlement summary shows the correct stored
 * (locked-in, not live-recomputed) figures on the web trip detail page.
 *
 * This test targets /trips/:id (Vite web app route). In Replit,
 * REPLIT_DEV_DOMAIN resolves to the Vite web app, so no E2E_BASE_URL
 * override is needed.
 *
 * The test seeds a trip, drives it to CLEARED so a settlement row is
 * persisted, then asserts each rendered field in the BalanceSummaryCard
 * equals the value returned by GET /api/trips/:id/summary → settlement.
 *
 * Fields verified: advanceUsd, exchangedUsd, remainingUsd, advanceFcy,
 * spentFcy, remainingFcy, netExpenseUsd, returnedUsd, closingRate, and
 * settlement direction.
 *
 * Auth: magic.superadmin@example.com (SUPER_ADMIN) — needed because the seed
 * drives the trip straight to CLEARED and adds exchange logs / expenses while
 * bypassing the normal per-status locks.
 *
 * The seeded trip is deleted in a finally block to keep the database clean.
 */

const SUPER_ADMIN_EMAIL = "magic.superadmin@example.com";
const STORAGE_STATE_PATH = "/tmp/mobile-settlement-parity-storageState.json";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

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
// Authenticated API calls made from the Node side with a Clerk bearer token.
// ---------------------------------------------------------------------------

async function apiPost<T>(token: string, path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_ORIGIN}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`POST ${path} failed: ${res.status} ${text}`);
  }
  return (text ? JSON.parse(text) : null) as T;
}

async function apiGet<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${API_ORIGIN}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`GET ${path} failed: ${res.status} ${text}`);
  }
  return JSON.parse(text) as T;
}

async function deleteTrip(token: string, tripId: number): Promise<void> {
  await fetch(`${API_ORIGIN}/api/trips/${tripId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

// ---------------------------------------------------------------------------
// Seed a CLEARED trip with a non-trivial multi-currency settlement.
//
// Composition (exercises every settlement field):
//   advance:     USD 1,000 @ 21,500 LAK  → advanceUsd 1000, advanceLak 21.5M
//   exchange OUT USD→THB: 500 USD @ 33   → exchangedUsd 500, advanceFcy 16,500 THB
//   expense:     THB 10,000 @ 645 LAK    → spentFcy 10,000, actualLak 6.45M
//   exchange IN  THB→USD: 6,500 @ 0.03   → returnedFcy 6,500 → USD 195 (closingRate 0.03)
//
//   remainingUsd = 1000 − 500 = 500
//   remainingFcy = 16,500 − 10,000 = 6,500
//   settlementAmount = actualLak(6.45M) − advanceLak(21.5M) < 0 → RETURN
// ---------------------------------------------------------------------------

async function seedClearedTrip(
  token: string,
): Promise<{ tripId: number; settlement: StoredSettlement }> {
  const FCY = "THB";

  const trip = await apiPost<{ id: number }>(token, "/api/trips", {
    tripName: `Settlement Parity E2E ${Date.now()}`,
    destination: "Bangkok",
    startDate: toIso(-5),
    endDate: toIso(5),
    baseCurrency: "LAK",
    exchangeRates: [],
    // BalanceSummaryCard only renders when the trip has an advance-cash
    // category (name "ເງິນແຮ" or starting with "V."). A zero-allocation
    // entry satisfies the gate without altering any totals.
    categories: [{ categoryName: "ເງິນແຮ", allocatedAmount: 0, currency: "LAK" }],
  });
  const tripId = trip.id;
  expect(tripId, "Created trip should have a numeric id").toBeTruthy();

  await apiPost(token, `/api/trips/${tripId}/status`, { status: "ACTIVE" });

  await apiPost(token, `/api/trips/${tripId}/advance-cash`, {
    amount: 1_000,
    currency: "USD",
    exchangeRate: 21_500,
    givenAt: toIso(0),
  });

  await apiPost(token, `/api/trips/${tripId}/exchange-logs`, {
    direction: "OUT",
    exchangeDate: todayString(),
    fromCurrency: "USD",
    fromAmount: 500,
    toCurrency: FCY,
    toAmount: 16_500,
    exchangeRate: 33,
    notes: null,
  });

  await apiPost(token, `/api/trips/${tripId}/expenses`, {
    expenseDate: todayString(),
    description: "Settlement parity FCY expense",
    amountPaid: 10_000,
    currency: FCY,
    exchangeRate: 645,
    categoryId: null,
  });

  await apiPost(token, `/api/trips/${tripId}/exchange-logs`, {
    direction: "IN",
    exchangeDate: todayString(),
    fromCurrency: FCY,
    fromAmount: 6_500,
    toCurrency: "USD",
    toAmount: 195,
    exchangeRate: 0.03,
    notes: null,
  });

  await apiPost(token, `/api/trips/${tripId}/status`, {
    status: "CLEARED",
    paymentMethod: "CASH",
    paymentNote: "settlement parity e2e",
  });

  const summary = await apiGet<{ settlement: StoredSettlement | null }>(
    token,
    `/api/trips/${tripId}/summary`,
  );
  const settlement = summary.settlement;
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
  await expect(el, `${testId} should be visible`).toBeVisible({ timeout: 20_000 });
  return parseMoney(await el.innerText());
}

function expectClose(actual: number, expected: number, label: string): void {
  const tol = Math.max(0.01, Math.abs(expected) * 0.001);
  expect(
    Math.abs(actual - expected),
    `${label}: rendered ${actual} should match stored ${expected} (±${tol})`,
  ).toBeLessThanOrEqual(tol);
}

async function assertWebMatchesStored(
  page: Page,
  stored: StoredSettlement,
): Promise<void> {
  // The stored-settlement header must be present (not the live-preview header).
  const title = page.getByTestId("settlement-title");
  await expect(title, "settlement title visible").toBeVisible({ timeout: 20_000 });
  await expect(title, "shows the CLEARED settlement header").toHaveText(
    "ສະຫຼຸບການສະສາງ",
  );
  await expect(title, "title marked as stored (not live preview)").toHaveAttribute(
    "data-stored",
    "true",
  );

  const advanceUsd = await readMoney(page, "settlement-advance-usd");
  const exchangedUsd = await readMoney(page, "settlement-exchanged-usd");
  const remainingUsd = await readMoney(page, "settlement-remaining-usd");
  const advanceFcy = await readMoney(page, "settlement-advance-fcy");
  const spentFcy = await readMoney(page, "settlement-spent-fcy");
  const remainingFcy = await readMoney(page, "settlement-remaining-fcy");
  const netExpenseUsd = await readMoney(page, "settlement-net-expense-usd");
  const returnedUsd = await readMoney(page, "settlement-returned-usd");
  const closingRate = await readMoney(page, "settlement-closing-rate");

  expectClose(advanceUsd, stored.advanceUsd, "advanceUsd");
  expectClose(exchangedUsd, stored.exchangedUsd, "exchangedUsd");
  expectClose(remainingUsd, stored.remainingUsd, "remainingUsd");
  expectClose(advanceFcy, stored.advanceFcy, "advanceFcy");
  expectClose(spentFcy, stored.spentFcy, "spentFcy");
  expectClose(remainingFcy, stored.remainingFcy, "remainingFcy");
  expectClose(netExpenseUsd, stored.netExpenseUsd ?? 0, "netExpenseUsd");
  expectClose(returnedUsd, stored.returnedUsd ?? 0, "returnedUsd");
  expectClose(closingRate, stored.closingRate ?? 0, "closingRate");

  // FCY currency code shown on the card must match the stored code.
  await expect(page.getByTestId("settlement-fcy-code"), "FCY code matches stored").toHaveAttribute(
    "data-fcy",
    stored.fcyCode,
  );

  // Settlement direction (sign of the stored amount).
  const expectedDirection = (stored.settlementAmount ?? 0) > 0 ? "REIMBURSE" : "RETURN";
  await expect(
    page.getByTestId("settlement-direction"),
    "direction badge matches stored",
  ).toHaveAttribute("data-direction", expectedDirection);
}

// ---------------------------------------------------------------------------
// Shared session
// ---------------------------------------------------------------------------

let sharedToken = "";

test.describe("Settlement Parity", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: undefined });
    const p = await ctx.newPage();
    await signInAs(p, SUPER_ADMIN_EMAIL);
    sharedToken = await getClerkToken(p);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  // ---------------------------------------------------------------------------
  // Test
  // ---------------------------------------------------------------------------

  test(
    "cleared-trip settlement shows the correct stored figures on the web trip detail page",
    async ({ page }) => {
      const { tripId, settlement } = await seedClearedTrip(sharedToken);

      try {
        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
        await assertWebMatchesStored(page, settlement);
      } finally {
        await deleteTrip(sharedToken, tripId);
      }
    },
  );
});
