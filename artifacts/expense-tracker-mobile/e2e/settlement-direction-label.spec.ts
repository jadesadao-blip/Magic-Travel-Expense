import { test, expect } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { installExpoMetroProxy } from "./metro-proxy";
import { todayString } from "@workspace/dates";
import { checkMetroAvailable } from "./helpers";

/**
 * E2E coverage: settlement-direction-label on the mobile trip detail screen
 * for an ACTIVE trip.
 *
 * The label is conditionally rendered (`isSubmittable && settlementDirection`)
 * inside the floating footer area of the trip detail page (/trip/:id).  It
 * shows one of three Lao phrases depending on the computed direction:
 *
 *   RETURN    → "ສົ່ງເງິນຄືນບໍລິສັດ"   (spent < advance)
 *   REIMBURSE → "ບໍລິສັດຈ່າຍຄືນໃຫ້"   (spent > advance)
 *   SETTLED   → "ຕ່ຽງກັນ"              (spent = advance)
 *
 * Two scenarios are covered:
 *
 *   1. RETURN direction:
 *      advance USD 100 @ 20,000 LAK (= 2,000,000 LAK advance)
 *      expense LAK 500,000          (= 500,000 LAK spent)
 *      → settlementAmount = 500,000 − 2,000,000 < 0 → RETURN
 *
 *   2. REIMBURSE direction:
 *      advance USD 50 @ 20,000 LAK  (= 1,000,000 LAK advance)
 *      expense LAK 2,000,000        (= 2,000,000 LAK spent)
 *      → settlementAmount = 2,000,000 − 1,000,000 > 0 → REIMBURSE
 *
 * In both cases the test:
 *   - Asserts `settlement-direction-label` is visible before tapping Submit.
 *   - Reads `settlementDirection` from the summary API and derives the expected
 *     Lao label text, then asserts the rendered text matches.
 *
 * Auth: magic.superadmin@example.com (SUPER_ADMIN) — avoids per-status locks
 * on advance-cash POST so both scenarios can be seeded uniformly.
 *
 * All seeded trips are deleted in finally-blocks.
 */

const SUPER_ADMIN_EMAIL = "magic.superadmin@example.com";
const STORAGE_STATE_PATH = "/tmp/mobile-settlement-direction-label-storageState.json";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

const DIRECTION_LABEL: Record<string, string> = {
  RETURN: "ສົ່ງເງິນຄືນບໍລິສັດ",
  REIMBURSE: "ບໍລິສັດຈ່າຍຄືນໃຫ້",
  SETTLED: "ຕ່ຽງກັນ",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function toIso(daysFromToday: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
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

interface SeedOpts {
  advanceUsd: number;
  expenseLak: number;
}

/**
 * Seed an ACTIVE trip with a single USD advance-cash record and a single LAK
 * expense, then return the tripId and the direction computed by the summary API.
 */
async function seedActiveTrip(
  token: string,
  opts: SeedOpts,
): Promise<{ tripId: number; direction: string }> {
  const trip = await apiPost<{ id: number }>(token, "/api/trips", {
    tripName: `Settlement Direction Label E2E ${Date.now()}`,
    destination: "Vientiane",
    startDate: toIso(-3),
    endDate: toIso(3),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [],
  });
  const tripId = trip.id;
  expect(tripId, "created trip should have a numeric id").toBeTruthy();

  await apiPost(token, `/api/trips/${tripId}/status`, { status: "ACTIVE" });

  await apiPost(token, `/api/trips/${tripId}/advance-cash`, {
    amount: opts.advanceUsd,
    currency: "USD",
    exchangeRate: 20_000,
    givenAt: toIso(0),
  });

  await apiPost(token, `/api/trips/${tripId}/expenses`, {
    expenseDate: todayString(),
    description: "Direction label e2e expense",
    amountPaid: opts.expenseLak,
    currency: "LAK",
    exchangeRate: 1,
    categoryId: null,
  });

  const summary = await apiGet<{ settlementDirection: string }>(
    token,
    `/api/trips/${tripId}/summary`,
  );
  const direction = summary.settlementDirection;
  expect(direction, "summary must include settlementDirection").toBeTruthy();

  return { tripId, direction };
}

// ---------------------------------------------------------------------------
// Shared session
// ---------------------------------------------------------------------------

let sharedToken = "";
let metroAvailable = false;

test.describe("Settlement Direction Label", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async () => {
    metroAvailable = await checkMetroAvailable();
  });

  test.beforeEach(async ({}, testInfo) => {
    testInfo.skip(
      !metroAvailable,
      "Expo Metro dev server not running — start Metro or set E2E_BASE_URL=http://localhost:8082",
    );
  });

  test.beforeAll(async ({ browser }) => {
    if (!metroAvailable) return;
    const ctx = await browser.newContext({ storageState: undefined });
    const p = await ctx.newPage();
    await installExpoMetroProxy(p);
    await signInAs(p, SUPER_ADMIN_EMAIL);
    sharedToken = await getClerkToken(p);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  // ---------------------------------------------------------------------------
  // Tests
  // ---------------------------------------------------------------------------

  test(
    "settlement-direction-label shows RETURN when advance exceeds total spent",
    async ({ browser }) => {
      const ctx = await browser.newContext({ storageState: STORAGE_STATE_PATH });
      const page = await ctx.newPage();
      await installExpoMetroProxy(page);

      // advance 2,000,000 LAK, spent 500,000 LAK → RETURN
      const { tripId, direction } = await seedActiveTrip(sharedToken, {
        advanceUsd: 100,
        expenseLak: 500_000,
      });

      try {
        expect(direction, "seeded trip should have RETURN direction").toBe("RETURN");

        await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

        const label = page.getByTestId("settlement-direction-label");
        await expect(label, "settlement-direction-label should be visible for an ACTIVE trip").toBeVisible({
          timeout: 25_000,
        });

        const expectedText = DIRECTION_LABEL[direction];
        await expect(
          label,
          `settlement-direction-label text should match ${direction} ("${expectedText}")`,
        ).toContainText(expectedText, { timeout: 10_000 });
      } finally {
        await deleteTrip(sharedToken, tripId);
        await ctx.close();
      }
    },
  );

  test(
    "settlement-direction-label shows REIMBURSE when total spent exceeds advance",
    async ({ browser }) => {
      const ctx = await browser.newContext({ storageState: STORAGE_STATE_PATH });
      const page = await ctx.newPage();
      await installExpoMetroProxy(page);

      // advance 1,000,000 LAK, spent 2,000,000 LAK → REIMBURSE
      const { tripId, direction } = await seedActiveTrip(sharedToken, {
        advanceUsd: 50,
        expenseLak: 2_000_000,
      });

      try {
        expect(direction, "seeded trip should have REIMBURSE direction").toBe("REIMBURSE");

        await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

        const label = page.getByTestId("settlement-direction-label");
        await expect(label, "settlement-direction-label should be visible for an ACTIVE trip").toBeVisible({
          timeout: 25_000,
        });

        const expectedText = DIRECTION_LABEL[direction];
        await expect(
          label,
          `settlement-direction-label text should match ${direction} ("${expectedText}")`,
        ).toContainText(expectedText, { timeout: 10_000 });
      } finally {
        await deleteTrip(sharedToken, tripId);
        await ctx.close();
      }
    },
  );

  test(
    "settlement-direction-label disappears after the trip is submitted",
    async ({ browser }) => {
      const ctx = await browser.newContext({ storageState: STORAGE_STATE_PATH });
      const page = await ctx.newPage();
      await installExpoMetroProxy(page);

      // advance 2,000,000 LAK, spent 500,000 LAK → RETURN (label should be visible pre-submit)
      const { tripId, direction } = await seedActiveTrip(sharedToken, {
        advanceUsd: 100,
        expenseLak: 500_000,
      });

      try {
        expect(direction, "seeded trip should have RETURN direction").toBe("RETURN");

        await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

        // 1. Confirm the label is visible on the ACTIVE trip.
        const label = page.getByTestId("settlement-direction-label");
        await expect(
          label,
          "settlement-direction-label should be visible for an ACTIVE trip before submission",
        ).toBeVisible({ timeout: 25_000 });

        // 2. Submit the trip by tapping the submit button.
        const submitBtn = page.getByTestId("btn-submit-trip");
        await expect(submitBtn, "btn-submit-trip should be visible before submission").toBeVisible({
          timeout: 10_000,
        });
        await submitBtn.click();

        // 3. Wait for the submit button itself to disappear (status → SUBMITTED).
        await expect(
          submitBtn,
          "btn-submit-trip should disappear after trip is submitted",
        ).not.toBeVisible({ timeout: 20_000 });

        // 4. Assert the direction label is no longer rendered (isSubmittable is false).
        await expect(
          label,
          "settlement-direction-label should not be visible after the trip is submitted",
        ).not.toBeVisible({ timeout: 10_000 });
      } finally {
        await deleteTrip(sharedToken, tripId);
        await ctx.close();
      }
    },
  );
});
