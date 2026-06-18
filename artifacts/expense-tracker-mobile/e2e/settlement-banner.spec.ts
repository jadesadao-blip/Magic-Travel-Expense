import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { installExpoMetroProxy } from "./metro-proxy";

/**
 * E2E coverage: settlement banner on the mobile trip detail screen for a
 * CLEARED trip, and the navigation to the summary settlement card.
 *
 * Flow:
 *   1. Seed a CLEARED trip with a multi-currency settlement via the API.
 *   2. Navigate to the trip detail screen (/trip/:id on Metro).
 *   3. Assert settlement-banner is visible and all figures match the stored
 *      settlement (advance/exchanged/remaining USD, advance/spent/remaining
 *      FCY, and the final LAK settlement amount).
 *   4. Tap the "ລາຍລະອຽດ" button (btn-view-full-settlement).
 *   5. Assert the summary screen renders the settlement-card with matching
 *      numbers (settlement-advance-usd, settlement-remaining-fcy, etc.).
 *
 * Seeding composition (same as settlement-parity.spec.ts):
 *   advance:      USD 1,000 @ 21,500 LAK
 *   exchange OUT: USD 500  → THB 16,500  (rate 33)
 *   expense:      THB 10,000            (rate 645 LAK)
 *   exchange IN:  THB 6,500 → USD 195   (rate 0.03 → closingRate)
 *
 *   remaining_usd = 500, remaining_fcy = 6,500, direction = RETURN
 *
 * Auth: magic.superadmin@example.com — only SUPER_ADMIN can drive a trip
 * straight to CLEARED while bypassing normal per-status locks.
 */

const SUPER_ADMIN_EMAIL = "magic.superadmin@example.com";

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
// Helpers
// ---------------------------------------------------------------------------

function toIso(daysFromToday: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

function todayString(): string {
  return new Date().toISOString().split("T")[0];
}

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
  if (!res.ok) throw new Error(`POST ${path} failed: ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

async function apiGet<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${API_ORIGIN}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status} ${text}`);
  return JSON.parse(text) as T;
}

async function deleteTrip(token: string, tripId: number): Promise<void> {
  await fetch(`${API_ORIGIN}/api/trips/${tripId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

async function seedClearedTrip(
  token: string,
): Promise<{ tripId: number; settlement: StoredSettlement }> {
  const FCY = "THB";

  const trip = await apiPost<{ id: number }>(token, "/api/trips", {
    tripName: `Settlement Banner E2E ${Date.now()}`,
    destination: "Bangkok",
    startDate: toIso(-5),
    endDate: toIso(5),
    baseCurrency: "LAK",
    exchangeRates: [],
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
    description: "Settlement banner FCY expense",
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
    paymentNote: "settlement banner e2e",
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
  await expect(el, `${testId} should be visible`).toBeVisible({ timeout: 20_000 });
  return parseMoney(await el.innerText());
}

/** Assert rendered value is within tolerance of the stored value. */
function expectClose(actual: number, expected: number, label: string): void {
  const tol = Math.max(0.01, Math.abs(expected) * 0.001);
  expect(
    Math.abs(actual - expected),
    `${label}: rendered ${actual} should match stored ${expected} (±${tol})`,
  ).toBeLessThanOrEqual(tol);
}

// ---------------------------------------------------------------------------
// Test
// ---------------------------------------------------------------------------

test(
  "cleared-trip settlement banner shows correct figures and navigates to summary card",
  async ({ browser }) => {
    const mobileContext = await browser.newContext();
    const mobilePage = await mobileContext.newPage();
    await installExpoMetroProxy(mobilePage);

    await signInAs(mobilePage, SUPER_ADMIN_EMAIL);
    const token = await getClerkToken(mobilePage);
    const { tripId, settlement } = await seedClearedTrip(token);

    try {
      // ------------------------------------------------------------------
      // 1. Navigate to the trip detail screen and wait for the banner.
      // ------------------------------------------------------------------
      await mobilePage.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

      const banner = mobilePage.getByTestId("settlement-banner");
      await expect(banner, "settlement-banner should be visible on CLEARED trip").toBeVisible({
        timeout: 25_000,
      });

      // ------------------------------------------------------------------
      // 2. Assert every banner figure matches the stored settlement.
      // ------------------------------------------------------------------

      // USD row
      const advanceUsd = await readMoney(mobilePage, "banner-advance-usd");
      expectClose(advanceUsd, settlement.advanceUsd, "banner advanceUsd");

      const exchangedUsd = await readMoney(mobilePage, "banner-exchanged-usd");
      expectClose(exchangedUsd, settlement.exchangedUsd, "banner exchangedUsd");

      const remainingUsd = await readMoney(mobilePage, "banner-remaining-usd");
      expectClose(remainingUsd, settlement.remainingUsd, "banner remainingUsd");

      // FCY row
      const advanceFcy = await readMoney(mobilePage, "banner-advance-fcy");
      expectClose(advanceFcy, settlement.advanceFcy, "banner advanceFcy");

      const spentFcy = await readMoney(mobilePage, "banner-spent-fcy");
      expectClose(spentFcy, settlement.spentFcy, "banner spentFcy");

      const remainingFcy = await readMoney(mobilePage, "banner-remaining-fcy");
      expectClose(remainingFcy, settlement.remainingFcy, "banner remainingFcy");

      // Final LAK settlement amount
      const settlementAmount = await readMoney(mobilePage, "banner-settlement-amount");
      expectClose(
        settlementAmount,
        Math.abs(settlement.settlementAmount ?? 0),
        "banner settlementAmount (absolute value)",
      );

      // Direction badge on the banner.
      const expectedBannerDirection =
        (settlement.settlementAmount ?? 0) > 0 ? "REIMBURSE" : "RETURN";
      await expect(
        mobilePage.getByTestId("banner-direction"),
        "banner-direction badge should be visible",
      ).toBeVisible({ timeout: 10_000 });
      await expect(
        mobilePage.getByTestId("banner-direction"),
        "banner direction badge data-direction matches settlement direction",
      ).toHaveAttribute("data-direction", expectedBannerDirection);

      // ------------------------------------------------------------------
      // 3. Tap "ລາຍລະອຽດ" → navigate to the summary screen.
      // ------------------------------------------------------------------
      const viewBtn = mobilePage.getByTestId("btn-view-full-settlement");
      await expect(viewBtn, "btn-view-full-settlement should be visible").toBeVisible({
        timeout: 10_000,
      });
      await viewBtn.click();

      // ------------------------------------------------------------------
      // 4. Assert the settlement-card on the summary screen.
      // ------------------------------------------------------------------
      const settlementCard = mobilePage.getByTestId("settlement-card");
      await expect(settlementCard, "settlement-card should be visible on summary screen").toBeVisible({
        timeout: 25_000,
      });

      // Title must be the CLEARED/stored variant.
      const title = mobilePage.getByTestId("settlement-title");
      await expect(title, "settlement title should be visible").toBeVisible({ timeout: 10_000 });
      await expect(title, "settlement title should show stored header text").toHaveText(
        "ສະຫຼຸບການສະສາງ",
      );
      await expect(title, "settlement title should be marked as stored").toHaveAttribute(
        "data-stored",
        "true",
      );

      // Spot-check a selection of summary-card values against the stored settlement.
      const summaryAdvanceUsd = await readMoney(mobilePage, "settlement-advance-usd");
      expectClose(summaryAdvanceUsd, settlement.advanceUsd, "summary advanceUsd");

      const summaryExchangedUsd = await readMoney(mobilePage, "settlement-exchanged-usd");
      expectClose(summaryExchangedUsd, settlement.exchangedUsd, "summary exchangedUsd");

      const summaryRemainingUsd = await readMoney(mobilePage, "settlement-remaining-usd");
      expectClose(summaryRemainingUsd, settlement.remainingUsd, "summary remainingUsd");

      const summaryAdvanceFcy = await readMoney(mobilePage, "settlement-advance-fcy");
      expectClose(summaryAdvanceFcy, settlement.advanceFcy, "summary advanceFcy");

      const summarySpentFcy = await readMoney(mobilePage, "settlement-spent-fcy");
      expectClose(summarySpentFcy, settlement.spentFcy, "summary spentFcy");

      const summaryRemainingFcy = await readMoney(mobilePage, "settlement-remaining-fcy");
      expectClose(summaryRemainingFcy, settlement.remainingFcy, "summary remainingFcy");

      // FCY currency code on the summary card.
      await expect(
        mobilePage.getByTestId("settlement-fcy-code"),
        "summary FCY code matches stored",
      ).toHaveAttribute("data-fcy", settlement.fcyCode);

      // Settlement direction badge.
      const expectedDirection =
        (settlement.settlementAmount ?? 0) > 0 ? "REIMBURSE" : "RETURN";
      await expect(
        mobilePage.getByTestId("settlement-direction"),
        "summary direction badge matches stored",
      ).toHaveAttribute("data-direction", expectedDirection);

      // Banner and summary must agree on the key figures.
      expectClose(summaryAdvanceUsd, advanceUsd, "summary↔banner advanceUsd");
      expectClose(summaryRemainingUsd, remainingUsd, "summary↔banner remainingUsd");
      expectClose(summarySpentFcy, spentFcy, "summary↔banner spentFcy");
    } finally {
      await deleteTrip(token, tripId);
      await mobileContext.close();
    }
  },
);
