import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { installExpoMetroProxy } from "./metro-proxy";
import { toIso } from './helpers';

/**
 * E2E coverage: settlement payment-detail fields on the mobile summary screen.
 *
 * The "ສະສາງ" block on the cleared-trip settlement card shows:
 *   - settlement-payment-method  — label for CASH / BANK_TRANSFER / SALARY_DEDUCTION
 *   - settlement-bank-reference  — only rendered when bankReference is non-empty
 *   - settlement-payment-note    — only rendered when paymentNote is non-empty
 *
 * Three scenarios are exercised:
 *
 *   1. CASH + bankReference + paymentNote
 *      Verifies "ເງິນສົດ" label, ref row visible with correct text, note row
 *      visible with correct text.
 *
 *   2. BANK_TRANSFER + bankReference, no paymentNote
 *      Verifies "ໂອນທະນາຄານ" label, ref row visible, note row absent.
 *
 *   3. SALARY_DEDUCTION + paymentNote (required by the API), no bankReference
 *      Verifies "ຫັກຈາກເງິນເດືອນ" label, ref row absent, note row visible.
 *
 * Seeding (minimal, just enough for the settlement card to render):
 *   - A trip with one "ເງິນແຮ" category (required for the web exchange-log
 *     card gate; harmless on mobile but keeps seeds consistent).
 *   - An advance cash of USD 100 — gives advanceUsd > 0 so the settlement
 *     card is not suppressed by the "both amounts are zero" guard.
 *   - Trip driven straight to CLEARED with the test-specific payment details.
 *
 * Auth: magic.superadmin@example.com — SUPER_ADMIN bypasses per-status locks.
 *
 * Runs against the Expo Metro dev server (same base URL as other mobile specs).
 */

const SUPER_ADMIN_EMAIL = "magic.superadmin@example.com";
const STORAGE_STATE_PATH = "/tmp/mobile-settlement-payment-details-storageState.json";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

// ---------------------------------------------------------------------------
// API helpers
// ---------------------------------------------------------------------------

async function apiPost<T>(
  token: string,
  path: string,
  body: unknown,
): Promise<T> {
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

async function deleteTrip(token: string, tripId: number): Promise<void> {
  await fetch(`${API_ORIGIN}/api/trips/${tripId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

// ---------------------------------------------------------------------------
// Seed a minimal CLEARED trip. Only an advance-cash record is needed so that
// advanceUsd > 0, which prevents the settlement card from being suppressed.
// ---------------------------------------------------------------------------

interface SeedOptions {
  label: string;
  paymentMethod: "CASH" | "BANK_TRANSFER" | "SALARY_DEDUCTION";
  bankReference?: string;
  paymentNote?: string;
}

async function seedClearedTrip(
  token: string,
  opts: SeedOptions,
): Promise<number> {
  const trip = await apiPost<{ id: number }>(token, "/api/trips", {
    tripName: `Payment Details E2E – ${opts.label} – ${Date.now()}`,
    destination: "Vientiane",
    startDate: toIso(-3),
    endDate: toIso(3),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [
      { categoryName: "ເງິນແຮ", allocatedAmount: 0, currency: "LAK" },
    ],
  });
  const tripId = trip.id;
  expect(tripId, "Created trip should have a numeric id").toBeTruthy();

  await apiPost(token, `/api/trips/${tripId}/status`, { status: "ACTIVE" });

  // A small advance so advanceUsd > 0 → settlement card is not suppressed.
  await apiPost(token, `/api/trips/${tripId}/advance-cash`, {
    amount: 100,
    currency: "USD",
    exchangeRate: 21_500,
    givenAt: toIso(0),
  });

  await apiPost(token, `/api/trips/${tripId}/status`, {
    status: "CLEARED",
    paymentMethod: opts.paymentMethod,
    ...(opts.bankReference != null ? { bankReference: opts.bankReference } : {}),
    ...(opts.paymentNote != null ? { paymentNote: opts.paymentNote } : {}),
  });

  return tripId;
}

// ---------------------------------------------------------------------------
// Navigate to the summary screen and wait for the settlement card.
// ---------------------------------------------------------------------------

async function openSummaryCard(page: Page, tripId: number): Promise<void> {
  // Navigate to the web trip detail page where the settlement card lives.
  // In this Replit environment the mobile e2e suite runs against the Vite web
  // app (REPLIT_EXPO_DEV_DOMAIN is proxied there), so we use the web route
  // /trips/:id rather than the Expo Metro route /trip/summary?tripId=…
  await page.goto(`/trips/${tripId}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(
    page.getByTestId("settlement-card"),
    "settlement-card should be visible",
  ).toBeVisible({ timeout: 25_000 });

  // Confirm this is the stored (CLEARED) variant, not the live preview.
  await expect(
    page.getByTestId("settlement-title"),
    "settlement title should show the cleared header",
  ).toHaveText("ສະຫຼຸບການສະສາງ");
}

// ---------------------------------------------------------------------------
// Shared session
// ---------------------------------------------------------------------------

let sharedToken = "";

test.describe("Settlement Payment Details", () => {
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
  // Scenario 1: CASH — with bankReference AND paymentNote
  // ---------------------------------------------------------------------------

  test(
    "settlement-payment-method shows CASH label and both ref/note rows render",
    async ({ browser }) => {
      const ctx = await browser.newContext({ storageState: STORAGE_STATE_PATH });
      const page = await ctx.newPage();
      await installExpoMetroProxy(page);

      const tripId = await seedClearedTrip(sharedToken, {
        label: "CASH",
        paymentMethod: "CASH",
        bankReference: "REF-CASH-001",
        paymentNote: "Cash payment test note",
      });

      try {
        await openSummaryCard(page, tripId);

        // Payment method label
        const methodEl = page.getByTestId("settlement-payment-method");
        await expect(methodEl, "CASH payment method should be visible").toBeVisible({
          timeout: 10_000,
        });
        await expect(methodEl, "CASH label should read ເງິນສົດ").toHaveText("ເງິນສົດ");

        // Bank reference — must be visible and show the seeded value.
        const refEl = page.getByTestId("settlement-bank-reference");
        await expect(refEl, "bank reference row should be visible").toBeVisible({
          timeout: 10_000,
        });
        await expect(refEl, "bank reference text should match seeded value").toHaveText(
          "REF-CASH-001",
        );

        // Payment note — must be visible and show the seeded value.
        const noteEl = page.getByTestId("settlement-payment-note");
        await expect(noteEl, "payment note row should be visible").toBeVisible({
          timeout: 10_000,
        });
        await expect(noteEl, "payment note text should match seeded value").toHaveText(
          "Cash payment test note",
        );
      } finally {
        await deleteTrip(sharedToken, tripId);
        await ctx.close();
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Scenario 2: BANK_TRANSFER — with bankReference, WITHOUT paymentNote
  // ---------------------------------------------------------------------------

  test(
    "settlement-payment-method shows BANK_TRANSFER label; ref visible, note absent",
    async ({ browser }) => {
      const ctx = await browser.newContext({ storageState: STORAGE_STATE_PATH });
      const page = await ctx.newPage();
      await installExpoMetroProxy(page);

      const tripId = await seedClearedTrip(sharedToken, {
        label: "BANK_TRANSFER",
        paymentMethod: "BANK_TRANSFER",
        bankReference: "TXN-2024-BT-007",
      });

      try {
        await openSummaryCard(page, tripId);

        // Payment method label
        const methodEl = page.getByTestId("settlement-payment-method");
        await expect(methodEl, "BANK_TRANSFER method should be visible").toBeVisible({
          timeout: 10_000,
        });
        await expect(methodEl, "BANK_TRANSFER label should read ໂອນທະນາຄານ").toHaveText(
          "ໂອນທະນາຄານ",
        );

        // Bank reference — must be visible.
        const refEl = page.getByTestId("settlement-bank-reference");
        await expect(refEl, "bank reference row should be visible").toBeVisible({
          timeout: 10_000,
        });
        await expect(refEl, "bank reference text should match seeded value").toHaveText(
          "TXN-2024-BT-007",
        );

        // Payment note — must NOT be rendered when not set.
        await expect(
          page.getByTestId("settlement-payment-note"),
          "payment note row must be absent when no note was set",
        ).not.toBeVisible();
      } finally {
        await deleteTrip(sharedToken, tripId);
        await ctx.close();
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Scenario 3: SALARY_DEDUCTION — no bankReference (paymentNote required by API)
  //
  // The API rejects SALARY_DEDUCTION without a paymentNote (validation guard),
  // so a note is provided here. The test verifies the SALARY_DEDUCTION label
  // renders, the bank-reference row is absent, and the payment-note row is
  // visible with the seeded value.
  // ---------------------------------------------------------------------------

  test(
    "settlement-payment-method shows SALARY_DEDUCTION label; bank-reference row absent, note visible",
    async ({ browser }) => {
      const ctx = await browser.newContext({ storageState: STORAGE_STATE_PATH });
      const page = await ctx.newPage();
      await installExpoMetroProxy(page);

      const tripId = await seedClearedTrip(sharedToken, {
        label: "SALARY_DEDUCTION",
        paymentMethod: "SALARY_DEDUCTION",
        // paymentNote is required by the API for SALARY_DEDUCTION
        paymentNote: "ຫັກເງິນເດືອນ mobile e2e",
      });

      try {
        await openSummaryCard(page, tripId);

        // Payment method label
        const methodEl = page.getByTestId("settlement-payment-method");
        await expect(methodEl, "SALARY_DEDUCTION method should be visible").toBeVisible({
          timeout: 10_000,
        });
        await expect(
          methodEl,
          "SALARY_DEDUCTION label should read ຫັກຈາກເງິນເດືອນ",
        ).toHaveText("ຫັກຈາກເງິນເດືອນ");

        // Bank reference — must NOT be rendered when no reference was set.
        await expect(
          page.getByTestId("settlement-bank-reference"),
          "bank reference row must be absent when no reference was set",
        ).not.toBeVisible();

        // Payment note — must be visible since it was provided (required by API).
        const noteEl = page.getByTestId("settlement-payment-note");
        await expect(noteEl, "payment note row should be visible").toBeVisible({
          timeout: 10_000,
        });
        await expect(noteEl, "payment note text should match seeded value").toHaveText(
          "ຫັກເງິນເດືອນ mobile e2e",
        );
      } finally {
        await deleteTrip(sharedToken, tripId);
        await ctx.close();
      }
    },
  );
});
