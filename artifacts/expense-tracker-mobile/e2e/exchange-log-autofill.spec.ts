import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { toIso } from './helpers';

/**
 * E2E coverage for the live-rate auto-fill feature of ExchangeLogSheet.
 *
 * Covered paths:
 *   1. Happy path          — rate fetched, toAmount populated automatically,
 *                            "ອັດຕາຕະຫຼາດ · HH:MM" timestamp badge visible.
 *   2. Error path          — live-rate endpoint returns HTTP 500; component
 *                            handles the error gracefully, toAmount stays blank
 *                            and editable, no crash, and the
 *                            `exchange-rate-fallback` prompt is shown.
 *   3. Manual-edit lock    — after auto-fill, user manually edits toAmount;
 *                            subsequent fromAmount changes must NOT overwrite
 *                            the manually entered value.
 *   4. Fallback disappears — fallback prompt vanishes when the user changes
 *                            currencies (the useEffect resets rateFetchFailed
 *                            unconditionally before calling loadLiveRate).
 *
 * All tests intercept /api/live-rate via page.route() so results are
 * deterministic and do not depend on external currency API availability.
 *
 * The mock returns a USD→LAK rate of 18 500 where a rate is needed, so a
 * from-amount of 10 USD auto-fills to 185 000 LAK (LAK is a NO_DECIMAL_CURRENCY).
 *
 * Auth uses the same backend-ticket strategy (signInAs) as the rest of the
 * mobile e2e suite.  API seeding uses an absolute API_ORIGIN + Bearer token.
 *
 * Run with:
 *   E2E_BASE_URL=http://localhost:8082 pnpm test:e2e:exchange-log-autofill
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
          exchangeRates: [],
          categories: [],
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
 * Navigate to the exchange log screen and open the bottom sheet by tapping the FAB.
 * Returns the sheet locator once it is visible.
 */
async function openExchangeLogSheet(page: Page, tripId: number) {
  await page.goto(`/trip/exchange-log?tripId=${tripId}`, {
    waitUntil: "domcontentloaded",
  });
  const fab = page.getByTestId("add-exchange-log-fab");
  await expect(fab).toBeVisible({ timeout: 20_000 });
  await fab.click();

  const sheet = page.getByTestId("exchange-log-sheet");
  await expect(sheet).toBeVisible({ timeout: 10_000 });
  return sheet;
}

// ---------------------------------------------------------------------------
// 1. Happy path — rate fetched, toAmount auto-populated, timestamp visible
// ---------------------------------------------------------------------------

test(
  "entering a from-amount auto-populates the to-amount field using the fetched live rate, and the timestamp badge is shown",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId } = await seedTrip(page, token);

    const MOCK_FETCHED_AT = Date.now();

    await page.route("**/api/live-rate**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ rate: MOCK_RATE, fetchedAt: MOCK_FETCHED_AT, cached: false }),
      });
    });

    try {
      const sheet = await openExchangeLogSheet(page, tripId);

      // The default currency pair is USD → LAK.  The sheet triggers a rate
      // fetch on mount.  Wait for the timestamp badge to appear, confirming
      // the fetch resolved successfully.
      const timestamp = page.getByTestId("exchange-rate-timestamp");
      await expect(timestamp).toBeVisible({ timeout: 15_000 });
      await expect(timestamp).toContainText("ອັດຕາຕະຫຼາດ");

      // Enter a from-amount.  The effect watching [fromAmount, liveRate]
      // should compute toAmount = 10 * 18_500 = 185_000 (no decimals for LAK).
      await page.getByTestId("exchange-from-amount").fill("10");

      // Wait for the auto-fill to propagate.
      const toAmountInput = page.getByTestId("exchange-to-amount");
      await expect(toAmountInput).not.toHaveValue("", { timeout: 5_000 });

      const toAmountValue = await toAmountInput.inputValue();
      expect(Number(toAmountValue)).toBe(185_000);

      // Sheet must still be open (no unintended close).
      await expect(sheet).toBeVisible();
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);

// ---------------------------------------------------------------------------
// 2. Error path — live-rate endpoint returns HTTP 500; graceful empty state
//    and the exchange-rate-fallback prompt is shown
// ---------------------------------------------------------------------------

test(
  "when the live-rate endpoint returns a server error the to-amount field stays blank and editable with no crash, and the fallback prompt is shown",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId } = await seedTrip(page, token);

    // Auto-accept any window.alert() that showAlert() may fire so it never
    // blocks the browser and the sheet state remains inspectable.
    page.on("dialog", (dialog) => dialog.accept());

    // Simulate a server-side failure for the live-rate endpoint.
    await page.route("**/api/live-rate**", async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "upstream currency API unavailable" }),
      });
    });

    try {
      const sheet = await openExchangeLogSheet(page, tripId);

      // The component's fetchLiveRate wraps customFetch in try/catch, so a 500
      // should be swallowed and return { rate: null, fetchedAt: null }.
      // Wait for rateFetching to clear (the spinner disappears).
      await expect(page.getByTestId("exchange-rate-timestamp")).toBeHidden({
        timeout: 10_000,
      });

      // The sheet must still be open — no crash.
      await expect(sheet).toBeVisible();

      // The fallback prompt must appear once the failed fetch settles.
      const fallback = page.getByTestId("exchange-rate-fallback");
      await expect(fallback).toBeVisible({ timeout: 10_000 });
      await expect(fallback).toContainText("ກະລຸນາໃສ່ອັດຕາດ້ວຍຕົນເອງ");

      // The to-amount field must be present and empty — auto-fill skips when rate is null.
      const toAmountInput = page.getByTestId("exchange-to-amount");
      await expect(toAmountInput).toBeVisible();
      await expect(toAmountInput).toHaveValue("");

      // Entering a from-amount must NOT trigger auto-fill (rate is still null).
      await page.getByTestId("exchange-from-amount").fill("50");
      await page.waitForTimeout(500);
      await expect(toAmountInput).toHaveValue("");

      // The user can still type into the to-amount field manually.
      await toAmountInput.fill("925000");
      await expect(toAmountInput).toHaveValue("925000");

      // The submit button must be enabled — the form is still fully usable.
      await expect(page.getByTestId("exchange-log-submit")).toBeEnabled();
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);

// ---------------------------------------------------------------------------
// 4. Fallback disappears when the fetch succeeds after currencies are changed
// ---------------------------------------------------------------------------

test(
  "the exchange-rate-fallback prompt disappears when the user changes currencies and the new fetch succeeds",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId } = await seedTrip(page, token);

    page.on("dialog", (dialog) => dialog.accept());

    // First: return 500 so the fallback appears.
    let callCount = 0;
    const MOCK_FETCHED_AT = Date.now();
    await page.route("**/api/live-rate**", async (route) => {
      callCount++;
      if (callCount === 1) {
        // First fetch (USD→LAK on mount) fails → fallback shown.
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "upstream currency API unavailable" }),
        });
      } else {
        // Subsequent fetches (after currency change) succeed.
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ rate: MOCK_RATE, fetchedAt: MOCK_FETCHED_AT, cached: false }),
        });
      }
    });

    try {
      await openExchangeLogSheet(page, tripId);

      // Wait for the fallback to appear (first fetch failed).
      const fallback = page.getByTestId("exchange-rate-fallback");
      await expect(fallback).toBeVisible({ timeout: 10_000 });

      // Change the fromCurrency from USD to THB.  The useEffect resets
      // rateFetchFailed to false unconditionally, then fires a new fetch
      // (THB→LAK) which will succeed per our mock above.
      // The from-currency chips are in the first currency row — click "THB".
      const thbChips = page.getByText("THB");
      // The first chip matching "THB" belongs to the from-currency row.
      await thbChips.first().click();

      // The fallback must now be hidden — rateFetchFailed was reset to false
      // immediately on currency change, and the new fetch succeeds.
      await expect(fallback).toBeHidden({ timeout: 10_000 });

      // The timestamp badge should appear once the successful fetch resolves.
      await expect(page.getByTestId("exchange-rate-timestamp")).toBeVisible({
        timeout: 10_000,
      });
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);

// ---------------------------------------------------------------------------
// 5. Rate-freshness counter — "ຫາກໆນີ້" transitions to "Xs ກ່ອນ" after 5 s
// ---------------------------------------------------------------------------

test(
  "rate-freshness counter shows 'ຫາກໆນີ້' immediately after fetch and transitions to 'Xs ກ່ອນ' after ~6 s",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId } = await seedTrip(page, token);

    // fetchedAt matches wall-clock so the component's secondsAgo starts at 0.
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
      await openExchangeLogSheet(page, tripId);

      const timestamp = page.getByTestId("exchange-rate-timestamp");
      await expect(timestamp).toBeVisible({ timeout: 15_000 });

      // Immediately after the fetch resolves, secondsAgo < 5 → "ຫາກໆນີ້".
      await expect(timestamp).toContainText("ຫາກໆນີ້", { timeout: 5_000 });

      // Wait for the 1 s interval to tick past the threshold (secondsAgo >= 5).
      // The component uses setInterval(…, 1000) keyed off rateLastUpdated so
      // after 6 real seconds it will have emitted "5s ກ່ອນ" or "6s ກ່ອນ".
      await expect(timestamp).toContainText("ກ່ອນ", { timeout: 12_000 });

      // The text must match the "Ns ກ່ອນ" pattern — a digit, "s", space, "ກ່ອນ".
      const label = await timestamp.textContent();
      expect(label).toMatch(/\d+s ກ່ອນ/);
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);

// ---------------------------------------------------------------------------
// 3. Manual-edit lock — manual edits to toAmount are not overwritten by
//    the auto-fill logic when the user changes fromAmount afterwards
// ---------------------------------------------------------------------------

test(
  "manually editing the to-amount after auto-fill prevents subsequent from-amount changes from overwriting it",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId } = await seedTrip(page, token);

    const MOCK_FETCHED_AT = Date.now();

    await page.route("**/api/live-rate**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ rate: MOCK_RATE, fetchedAt: MOCK_FETCHED_AT, cached: false }),
      });
    });

    try {
      await openExchangeLogSheet(page, tripId);

      // Wait for the live rate to be fetched (timestamp badge appears).
      await expect(page.getByTestId("exchange-rate-timestamp")).toBeVisible({
        timeout: 15_000,
      });

      // Step 1: Enter a from-amount so that auto-fill triggers.
      const fromAmountInput = page.getByTestId("exchange-from-amount");
      const toAmountInput = page.getByTestId("exchange-to-amount");

      await fromAmountInput.fill("10");
      // Auto-fill should set toAmount = 10 * 18_500 = 185_000.
      await expect(toAmountInput).not.toHaveValue("", { timeout: 5_000 });
      expect(Number(await toAmountInput.inputValue())).toBe(185_000);

      // Step 2: The user manually edits toAmount to a different value.
      // This clears autoFilledRef so the auto-fill effect won't overwrite it again.
      await toAmountInput.fill("200000");
      await expect(toAmountInput).toHaveValue("200000");

      // Step 3: User changes fromAmount again.  Without the lock this would
      // recompute toAmount = 20 * 18_500 = 370_000 and overwrite the manual edit.
      await fromAmountInput.fill("20");
      await page.waitForTimeout(500);

      // The manually entered value must be preserved — NOT overwritten.
      await expect(toAmountInput).toHaveValue("200000");
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);
