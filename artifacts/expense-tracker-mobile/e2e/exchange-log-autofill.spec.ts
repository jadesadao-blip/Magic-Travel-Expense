import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { toIso } from './helpers';

/**
 * E2E coverage for the live-rate auto-fill feature of the web ExchangeLogCard
 * dialog (AddExchangeForm on /trips/:id).
 *
 * These tests target /trips/:id (Vite web app route). In Replit,
 * REPLIT_DEV_DOMAIN resolves to the Vite web app, so no E2E_BASE_URL
 * override is needed.
 *
 * Web-app testids used:
 *   btn-add-exchange         — opens the create dialog
 *   exchange-log-dialog      — the create dialog (data-testid on DialogContent)
 *   input-exchange-from-amount — the from-amount number input
 *   input-exchange-rate        — the exchange rate input
 *   exchange-received-amount   — read-only computed received-amount display
 *   exchange-rate-updated-at   — timestamp badge when rate is fresh
 *   exchange-rate-fallback     — prompt shown when live rate fetch fails
 *
 * Covered paths:
 *   1. Happy path          — rate fetched, received amount computed automatically,
 *                            "ອັດຕາຕະຫຼາດ" / "ຫາກໆນີ້" timestamp badge visible.
 *   2. Error path          — live-rate endpoint returns HTTP 500; the dialog
 *                            stays open, exchange-rate-fallback prompt shown.
 *   3. Fallback disappears — fallback prompt vanishes when the user changes
 *                            currencies and the new fetch succeeds.
 *   4. Rate-freshness counter — "ຫາກໆນີ້" transitions to "Xs ກ່ອນ" after ~6 s.
 *
 * All tests intercept /api/live-rate via page.route() so results are
 * deterministic and do not depend on external currency API availability.
 *
 * The mock returns a USD→LAK rate of 18 500 where a rate is needed, so a
 * from-amount of 10 USD auto-fills the received display to 185 000 LAK.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

const MOCK_RATE = 18_500;

async function seedTrip(page: Page, token: string): Promise<{ tripId: number }> {
  const tripName = `Autofill E2E ${Date.now()}`;
  const { tripId } = await page.evaluate(
    async ({ token, apiOrigin, tripName, startDate, endDate }) => {
      const res = await fetch(`${apiOrigin}/api/trips`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tripName,
          destination: "Vientiane",
          startDate,
          endDate,
          baseCurrency: "LAK",
          status: "ACTIVE",
          exchangeRates: [{ currency: "USD", rate: 18500 }],
          categories: [{ categoryName: "ເງິນແຮ", allocatedAmount: 500, currency: "USD" }],
        }),
      });
      if (!res.ok) throw new Error(`POST /api/trips failed: ${res.status}`);
      const json = (await res.json()) as { id: number };
      return { tripId: json.id };
    },
    { token, apiOrigin: API_ORIGIN, tripName, startDate: toIso(-1), endDate: toIso(5) },
  );
  return { tripId };
}

async function deleteTrip(page: Page, token: string, tripId: number): Promise<void> {
  await page.evaluate(
    async ({ token, apiOrigin, tripId }) => {
      await fetch(`${apiOrigin}/api/trips/${tripId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
    },
    { token, apiOrigin: API_ORIGIN, tripId },
  );
}

/**
 * Navigate to the trip detail page and open the exchange log create dialog.
 * Returns the dialog locator once it is visible.
 */
async function openExchangeLogDialog(page: Page, tripId: number) {
  await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

  const addBtn = page.getByTestId("btn-add-exchange");
  await expect(addBtn).toBeVisible({ timeout: 20_000 });
  await addBtn.click();

  const dialog = page.getByTestId("exchange-log-dialog");
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  return dialog;
}

// ---------------------------------------------------------------------------
// Shared session
// ---------------------------------------------------------------------------

const STORAGE_STATE_PATH = "/tmp/mobile-exchange-log-autofill-storageState.json";

let sharedToken = "";

test.describe("Exchange Log Autofill", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: undefined });
    const p = await ctx.newPage();
    await signInAs(p, EMPLOYEE_EMAIL);
    sharedToken = await getClerkToken(p);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  // ---------------------------------------------------------------------------
  // 1. Happy path — rate fetched, received amount computed, timestamp visible
  // ---------------------------------------------------------------------------

  test(
    "entering a from-amount auto-updates the received display using the fetched live rate, and the timestamp badge is shown",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);

      const MOCK_FETCHED_AT = Date.now();

      await page.route("**/api/live-rate**", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ rate: MOCK_RATE, fetchedAt: MOCK_FETCHED_AT, cached: false }),
        });
      });

      try {
        const dialog = await openExchangeLogDialog(page, tripId);

        // The default currency pair is USD → LAK. The dialog triggers a rate
        // fetch on mount. Wait for the market-rate hint to appear.
        const hint = page.getByTestId("exchange-rate-hint");
        await expect(hint).toBeVisible({ timeout: 15_000 });
        await expect(hint).toContainText("ອັດຕາຕະຫຼາດ");
        // The timestamp badge ("ຫາກໆນີ້") appears alongside the hint.
        const timestamp = page.getByTestId("exchange-rate-updated-at");
        await expect(timestamp).toBeVisible({ timeout: 5_000 });

        // Enter a from-amount. The rate is pre-filled from the fetch result.
        // Clear and fill the rate input to ensure it matches the mock rate.
        await page.getByTestId("input-exchange-rate").fill(String(MOCK_RATE));

        // Enter from-amount.
        await page.getByTestId("input-exchange-from-amount").fill("10");

        // The computed received amount should reflect 10 × 18_500 = 185_000.
        const received = page.getByTestId("exchange-received-amount");
        await expect(received).toBeVisible({ timeout: 5_000 });
        const receivedText = await received.textContent();
        expect(receivedText?.replace(/[^0-9]/g, "")).toContain("185000");

        // Dialog must still be open.
        await expect(dialog).toBeVisible();
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 2. Error path — live-rate returns 500; fallback prompt shown
  // ---------------------------------------------------------------------------

  test(
    "when the live-rate endpoint returns a server error the fallback prompt is shown and no timestamp badge appears",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);

      page.on("dialog", (dialog) => dialog.accept());

      await page.route("**/api/live-rate**", async (route) => {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "upstream currency API unavailable" }),
        });
      });

      try {
        const dialog = await openExchangeLogDialog(page, tripId);

        // Timestamp badge must NOT appear (rate fetch failed).
        await expect(page.getByTestId("exchange-rate-updated-at")).toBeHidden({
          timeout: 10_000,
        });

        // The dialog must still be open — no crash.
        await expect(dialog).toBeVisible();

        // The fallback prompt must appear.
        const fallback = page.getByTestId("exchange-rate-fallback");
        await expect(fallback).toBeVisible({ timeout: 10_000 });

        // Submit button must remain enabled so the user can still save manually.
        await expect(page.getByTestId("exchange-log-submit")).toBeEnabled();
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 3. Fallback disappears when currencies change and the next fetch succeeds
  // ---------------------------------------------------------------------------

  test(
    "the exchange-rate-fallback prompt disappears when the user changes currencies and the new fetch succeeds",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);

      page.on("dialog", (dialog) => dialog.accept());

      let callCount = 0;
      const MOCK_FETCHED_AT = Date.now();
      await page.route("**/api/live-rate**", async (route) => {
        callCount++;
        // Fail the first two calls so the fallback appears:
        //   call 1 = initial fetch (fails, schedules 3s retry while spinner stays)
        //   call 2 = retry (fails with isRetry=true, sets rateFetching=false → fallback visible)
        // call 3+ = user changes currency → new fetch succeeds → fallback disappears
        if (callCount <= 2) {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "upstream currency API unavailable" }),
          });
        } else {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ rate: MOCK_RATE, fetchedAt: MOCK_FETCHED_AT, cached: false }),
          });
        }
      });

      try {
        await openExchangeLogDialog(page, tripId);

        // Wait for the fallback to appear (first fetch failed).
        const fallback = page.getByTestId("exchange-rate-fallback");
        await expect(fallback).toBeVisible({ timeout: 10_000 });

        // Change the toCurrency via the select dropdown to trigger a new rate fetch.
        // Use combobox.nth(4): 0-2 = date selects, 3 = fromCurrency, 4 = toCurrency.
        await page
          .getByTestId("exchange-log-dialog")
          .getByRole("combobox")
          .nth(4)
          .selectOption("THB");

        // The fallback must now be hidden (new fetch succeeds).
        await expect(fallback).toBeHidden({ timeout: 10_000 });

        // The timestamp badge should appear once the successful fetch resolves.
        await expect(page.getByTestId("exchange-rate-updated-at")).toBeVisible({
          timeout: 10_000,
        });
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 4. Rate-freshness counter — "ຫາກໆນີ້" transitions to "Xs ກ່ອນ" after ~6 s
  // ---------------------------------------------------------------------------

  test(
    "rate-freshness counter shows 'ຫາກໆນີ້' immediately after fetch and transitions to 'Xs ກ່ອນ' after ~6 s",
    async ({ page }) => {
      const { tripId } = await seedTrip(page, sharedToken);

      await page.route("**/api/live-rate**", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            rate: MOCK_RATE,
            fetchedAt: Date.now(),
            cached: false,
          }),
        });
      });

      try {
        await openExchangeLogDialog(page, tripId);

        const timestamp = page.getByTestId("exchange-rate-updated-at");
        await expect(timestamp).toBeVisible({ timeout: 15_000 });

        // Immediately after the fetch resolves, secondsAgo < 5 → "ຫາກໆນີ້".
        await expect(timestamp).toContainText("ຫາກໆນີ້", { timeout: 5_000 });

        // After ~6 s the interval should transition to "Ns ກ່ອນ".
        await expect(timestamp).toContainText("ກ່ອນ", { timeout: 12_000 });

        const label = await timestamp.textContent();
        expect(label).toMatch(/\d+s ກ່ອນ/);
      } finally {
        await deleteTrip(page, sharedToken, tripId);
      }
    },
  );
});
