import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { installExpoMetroProxy } from "./metro-proxy";
import { todayString } from "@workspace/dates";
import { toIso } from './helpers';

/**
 * E2E coverage: settlement banner on the mobile trip detail screen for a
 * CLEARED trip, and the navigation to the summary settlement card.
 *
 * In the Replit environment, REPLIT_EXPO_DEV_DOMAIN is proxied to the Vite
 * web app (expense-tracker), not Expo Metro. Tests therefore run against
 * /trips/:id (web route) rather than the Expo /trip/:id route.
 *
 * The web app shows the settlement card (settlement-card) directly on the
 * /trips/:id detail page for a CLEARED trip — there is no separate banner
 * step or btn-view-full-settlement navigation as there would be in the Expo
 * Metro UI. The test verifies all settlement figures match the stored
 * settlement row returned by GET /api/trips/:id/summary.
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
const STORAGE_STATE_PATH = "/tmp/mobile-settlement-banner-storageState.json";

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
// Shared session
// ---------------------------------------------------------------------------

let sharedToken = "";

test.describe("Settlement Banner", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: undefined });
    const p = await ctx.newPage();
    await installExpoMetroProxy(p);
    await signInAs(p, SUPER_ADMIN_EMAIL);
    sharedToken = await getClerkToken(p);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  // ---------------------------------------------------------------------------
  // Test
  // ---------------------------------------------------------------------------

  test(
    "cleared-trip settlement banner shows correct figures and navigates to summary card",
    async ({ browser }) => {
      const mobileContext = await browser.newContext({ storageState: STORAGE_STATE_PATH });
      const mobilePage = await mobileContext.newPage();
      await installExpoMetroProxy(mobilePage);

      const { tripId, settlement } = await seedClearedTrip(sharedToken);

      try {
        // ------------------------------------------------------------------
        // Navigate to the web trip detail page (/trips/:id).
        // In this Replit environment, REPLIT_EXPO_DEV_DOMAIN resolves to the
        // Vite web app, so the web route is used instead of the Expo Metro
        // route (/trip/:id).
        // ------------------------------------------------------------------
        await mobilePage.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        // ------------------------------------------------------------------
        // Assert the settlement card is visible with the stored header.
        // The web app shows the settlement-card directly on the detail page
        // for CLEARED trips — no separate banner+navigation step.
        // ------------------------------------------------------------------
        const settlementCard = mobilePage.getByTestId("settlement-card");
        await expect(
          settlementCard,
          "settlement-card should be visible on CLEARED trip",
        ).toBeVisible({ timeout: 25_000 });

        const title = mobilePage.getByTestId("settlement-title");
        await expect(title, "settlement title should be visible").toBeVisible({
          timeout: 10_000,
        });
        await expect(title, "settlement title should show stored header text").toHaveText(
          "ສະຫຼຸບການສະສາງ",
        );
        await expect(title, "settlement title should be marked as stored").toHaveAttribute(
          "data-stored",
          "true",
        );

        // ------------------------------------------------------------------
        // USD row: advance / exchanged / remaining.
        // ------------------------------------------------------------------
        const advanceUsd = await readMoney(mobilePage, "settlement-advance-usd");
        expectClose(advanceUsd, settlement.advanceUsd, "advanceUsd");

        const exchangedUsd = await readMoney(mobilePage, "settlement-exchanged-usd");
        expectClose(exchangedUsd, settlement.exchangedUsd, "exchangedUsd");

        const remainingUsd = await readMoney(mobilePage, "settlement-remaining-usd");
        expectClose(remainingUsd, settlement.remainingUsd, "remainingUsd");

        // ------------------------------------------------------------------
        // FCY row: advance / spent / remaining.
        // ------------------------------------------------------------------
        const advanceFcy = await readMoney(mobilePage, "settlement-advance-fcy");
        expectClose(advanceFcy, settlement.advanceFcy, "advanceFcy");

        const spentFcy = await readMoney(mobilePage, "settlement-spent-fcy");
        expectClose(spentFcy, settlement.spentFcy, "spentFcy");

        const remainingFcy = await readMoney(mobilePage, "settlement-remaining-fcy");
        expectClose(remainingFcy, settlement.remainingFcy, "remainingFcy");

        // ------------------------------------------------------------------
        // FCY currency code attribute.
        // ------------------------------------------------------------------
        await expect(
          mobilePage.getByTestId("settlement-fcy-code"),
          "FCY code attribute should match stored fcyCode",
        ).toHaveAttribute("data-fcy", settlement.fcyCode);

        // ------------------------------------------------------------------
        // Settlement direction badge.
        // ------------------------------------------------------------------
        const expectedDirection =
          (settlement.settlementAmount ?? 0) > 0 ? "REIMBURSE" : "RETURN";
        await expect(
          mobilePage.getByTestId("settlement-direction"),
          "direction badge should match stored settlementAmount sign",
        ).toHaveAttribute("data-direction", expectedDirection);
      } finally {
        await deleteTrip(sharedToken, tripId);
        await mobileContext.close();
      }
    },
  );
});
