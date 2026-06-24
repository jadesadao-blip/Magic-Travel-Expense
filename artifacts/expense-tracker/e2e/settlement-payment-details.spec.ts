import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, toIso } from "./helpers";

/**
 * E2E coverage: settlement payment-detail fields on the web trip detail page.
 *
 * The BalanceSummaryCard (inside ExchangeLogCard) on the CLEARED trip shows:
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
 *      Verifies "ຫັກຈາກເງິນເດືອນ" label, bank-reference row absent, note row visible.
 *
 * Seeding:
 *   - A trip with one "ເງິນແຮ" category (required for ExchangeLogCard / the
 *     BalanceSummaryCard gate on the web trip detail page).
 *   - An advance cash of USD 100 — gives advanceUsd > 0 so the settlement card
 *     is not suppressed by the "both amounts are zero" guard.
 *   - Trip driven straight to CLEARED with the test-specific payment details.
 *
 * Auth: magic.superadmin@example.com — SUPER_ADMIN bypasses per-status locks.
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
  "settlement-payment-details-clerk-state.json",
);

// ---------------------------------------------------------------------------
// Seed helpers
// ---------------------------------------------------------------------------

interface SeedOptions {
  label: string;
  paymentMethod: "CASH" | "BANK_TRANSFER" | "SALARY_DEDUCTION";
  bankReference?: string;
  paymentNote?: string;
}

async function seedClearedTrip(page: Page, opts: SeedOptions): Promise<number> {
  const createRes = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName: `Payment Details Web E2E – ${opts.label} – ${Date.now()}`,
    destination: "Vientiane",
    startDate: toIso(-3),
    endDate: toIso(3),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [
      { categoryName: "ເງິນແຮ", allocatedAmount: 0, currency: "LAK" },
    ],
  });
  expect(createRes.status, "Create trip should return 201").toBe(201);
  const tripId = createRes.json!.id;
  expect(tripId, "Created trip should have a numeric id").toBeTruthy();

  const activeRes = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
    status: "ACTIVE",
  });
  expect(activeRes.status, "Status → ACTIVE should succeed").toBe(200);

  // A small advance so advanceUsd > 0 → settlement card is not suppressed.
  const advRes = await apiFetch(page, "POST", `/trips/${tripId}/advance-cash`, {
    amount: 100,
    currency: "USD",
    exchangeRate: 21_500,
    givenAt: toIso(0),
  });
  expect(advRes.status, "Advance cash should be created").toBe(201);

  const clearedBody: Record<string, unknown> = {
    status: "CLEARED",
    paymentMethod: opts.paymentMethod,
  };
  if (opts.bankReference != null) clearedBody.bankReference = opts.bankReference;
  if (opts.paymentNote != null) clearedBody.paymentNote = opts.paymentNote;

  const clearedRes = await apiFetch(page, "POST", `/trips/${tripId}/status`, clearedBody);
  expect(clearedRes.status, "Status → CLEARED should succeed").toBe(200);

  return tripId;
}

// ---------------------------------------------------------------------------
// Navigation helper
// ---------------------------------------------------------------------------

async function openSettlementCard(page: Page, tripId: number): Promise<void> {
  await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
  await expect(
    page.getByTestId("settlement-card"),
    "settlement-card should be visible",
  ).toBeVisible({ timeout: 25_000 });
  await expect(
    page.getByTestId("settlement-title"),
    "settlement title should show the stored-settlement header",
  ).toHaveText("ສະຫຼຸບການສະສາງ");
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

test.describe("Settlement payment details", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, SUPER_ADMIN_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  // ---------------------------------------------------------------------------
  // Scenario 1: CASH — with bankReference AND paymentNote
  // ---------------------------------------------------------------------------

  test(
    "web: settlement-payment-method shows CASH label and both ref/note rows render",
    async ({ page }) => {
      const tripId = await seedClearedTrip(page, {
        label: "CASH",
        paymentMethod: "CASH",
        bankReference: "REF-WEB-CASH-001",
        paymentNote: "Cash payment web e2e note",
      });

      try {
        await openSettlementCard(page, tripId);

        // Payment method label
        const methodEl = page.getByTestId("settlement-payment-method");
        await expect(methodEl, "CASH payment method should be visible").toBeVisible({
          timeout: 10_000,
        });
        await expect(methodEl, "CASH label should read ເງິນສົດ").toHaveText("ເງິນສົດ");

        // Bank reference — must be visible with the seeded value.
        const refEl = page.getByTestId("settlement-bank-reference");
        await expect(refEl, "bank reference row should be visible").toBeVisible({
          timeout: 10_000,
        });
        await expect(refEl, "bank reference text should match seeded value").toHaveText(
          "REF-WEB-CASH-001",
        );

        // Payment note — must be visible with the seeded value.
        const noteEl = page.getByTestId("settlement-payment-note");
        await expect(noteEl, "payment note row should be visible").toBeVisible({
          timeout: 10_000,
        });
        await expect(noteEl, "payment note text should match seeded value").toHaveText(
          "Cash payment web e2e note",
        );
      } finally {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Scenario 2: BANK_TRANSFER — with bankReference, WITHOUT paymentNote
  // ---------------------------------------------------------------------------

  test(
    "web: settlement-payment-method shows BANK_TRANSFER label; ref visible, note absent",
    async ({ page }) => {
      const tripId = await seedClearedTrip(page, {
        label: "BANK_TRANSFER",
        paymentMethod: "BANK_TRANSFER",
        bankReference: "TXN-WEB-BT-007",
      });

      try {
        await openSettlementCard(page, tripId);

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
          "TXN-WEB-BT-007",
        );

        // Payment note — must NOT be rendered when not set.
        await expect(
          page.getByTestId("settlement-payment-note"),
          "payment note row must be absent when no note was set",
        ).not.toBeVisible();
      } finally {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Scenario 3: SALARY_DEDUCTION — no bankReference (paymentNote required by API)
  //
  // The API rejects SALARY_DEDUCTION without a paymentNote (validation guard),
  // so a note is provided here. The test verifies the SALARY_DEDUCTION label
  // renders and the bank-reference row is absent when no reference is set.
  // ---------------------------------------------------------------------------

  test(
    "web: settlement-payment-method shows SALARY_DEDUCTION label; bank-reference row absent",
    async ({ page }) => {
      const tripId = await seedClearedTrip(page, {
        label: "SALARY_DEDUCTION",
        paymentMethod: "SALARY_DEDUCTION",
        // paymentNote is required by the API for SALARY_DEDUCTION
        paymentNote: "ຫັກເງິນເດືອນ web e2e",
      });

      try {
        await openSettlementCard(page, tripId);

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
          "ຫັກເງິນເດືອນ web e2e",
        );
      } finally {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      }
    },
  );
});
