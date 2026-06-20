import { test, expect, type Page } from "@playwright/test";
import { signInAs } from "./session";
import { toIso } from './helpers';

/**
 * E2E coverage for the advance-cash total footer row on the trip summary page.
 *
 * The footer row ("ລວມທັງໝົດ") is conditionally rendered inside the Advance
 * Cash card when there are 2 or more advance-cash records for a trip.
 *
 * Covered scenarios:
 *   1. Two LAK records  → footer is visible; value equals the sum of both amountLak values.
 *   2. One LAK record   → footer is absent.
 *
 * These tests target the Vite web app's /trips/:id/summary route (the route
 * that is reachable via REPLIT_EXPO_DEV_DOMAIN in the Replit environment).
 * API seeding uses relative /api paths (same-origin, Vite proxy) so the
 * Clerk session cookie is forwarded automatically — no explicit Authorization
 * header is needed.
 *
 * Auth: magic.finance@example.com (FINANCE role) is required because the
 * POST /api/trips/:id/advance-cash endpoint is restricted to FINANCE / ADMIN.
 *
 * All seeded trips are deleted in finally-blocks to keep the database clean.
 */

const FINANCE_EMAIL = "magic.finance@example.com";
const STORAGE_STATE_PATH = "/tmp/mobile-advance-cash-footer-storageState.json";

/**
 * Make an authenticated same-origin API call from inside the signed-in page.
 */
async function apiFetch<T>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: T | null }> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const res = await fetch(`/api${path}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      let json: unknown = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }
      return { status: res.status, json } as { status: number; json: T | null };
    },
    { method, path, body },
  );
}

/**
 * Seed a trip owned by the currently signed-in user and transition it to
 * ACTIVE status (required by the advance-cash POST endpoint).
 */
async function seedTrip(page: Page): Promise<{ tripId: number }> {
  // Navigate to a valid HTTP origin first so relative-URL fetches work
  // (page starts at about:blank when using storageState without explicit goto).
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const tripName = `Advance Cash Footer E2E ${Date.now()}`;
  const createRes = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Vientiane",
    startDate: toIso(-3),
    endDate: toIso(3),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [],
  });
  expect(
    createRes.status,
    `POST /api/trips should return 201, got ${createRes.status}: ${JSON.stringify(createRes.json)}`,
  ).toBe(201);
  const tripId = createRes.json!.id;
  expect(tripId, "Created trip should have a numeric id").toBeTruthy();

  const activateRes = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
    status: "ACTIVE",
  });
  expect(
    activateRes.status,
    `POST /api/trips/${tripId}/status should return 200, got ${activateRes.status}: ${JSON.stringify(activateRes.json)}`,
  ).toBe(200);

  return { tripId };
}

/**
 * Seed one LAK advance-cash record on the given trip.
 */
async function seedAdvanceRecord(
  page: Page,
  tripId: number,
  amountLak: number,
): Promise<{ recordId: number }> {
  const res = await apiFetch<{ id: number }>(
    page,
    "POST",
    `/trips/${tripId}/advance-cash`,
    {
      amount: amountLak,
      currency: "LAK",
      exchangeRate: 1,
      givenAt: toIso(0),
    },
  );
  expect(
    res.status,
    `POST /api/trips/${tripId}/advance-cash should return 201, got ${res.status}: ${JSON.stringify(res.json)}`,
  ).toBe(201);
  return { recordId: res.json!.id };
}

/**
 * Verify the summary API is accessible for the trip before navigating to the
 * page.  This surfaces backend errors with a clear message instead of a 20 s
 * UI timeout.
 */
async function assertSummaryApiOk(
  page: Page,
  tripId: number,
): Promise<void> {
  const res = await apiFetch<{ tripId: number; advanceCashRecords?: unknown[] }>(
    page,
    "GET",
    `/trips/${tripId}/summary`,
  );
  expect(
    res.status,
    `GET /api/trips/${tripId}/summary should return 200, got ${res.status}: ${JSON.stringify(res.json)}`,
  ).toBe(200);
  expect(
    res.json?.tripId,
    "Summary response should contain the correct tripId",
  ).toBe(tripId);
}

/**
 * Delete a trip (cleanup).
 */
async function deleteTrip(page: Page, tripId: number): Promise<void> {
  await apiFetch(page, "DELETE", `/trips/${tripId}`);
}

// ---------------------------------------------------------------------------
// Shared session
// ---------------------------------------------------------------------------

test.describe("Advance Cash Footer", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: undefined });
    const p = await ctx.newPage();
    await signInAs(p, FINANCE_EMAIL);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  // ---------------------------------------------------------------------------
  // Scenario 1 — Two advance records: footer is visible with the correct total
  // ---------------------------------------------------------------------------

  test(
    "shows the advance-cash total footer with the correct LAK sum when there are 2 or more records",
    async ({ page }) => {
      const { tripId } = await seedTrip(page);

      try {
        await seedAdvanceRecord(page, tripId, 5_000_000);
        await seedAdvanceRecord(page, tripId, 3_000_000);

        // Verify the summary API returns the correct data before navigating.
        await assertSummaryApiOk(page, tripId);

        await page.goto(`/trips/${tripId}/summary`, {
          waitUntil: "domcontentloaded",
        });

        // Wait for the advance-cash total footer row — it only appears once the
        // React Query response is rendered (2+ records case).
        const footerRow = page.getByTestId("advance-cash-total-row");
        const footerValue = page.getByTestId("advance-cash-total-value");

        await expect(footerRow).toBeVisible({ timeout: 25_000 });
        await expect(footerValue).toBeVisible({ timeout: 5_000 });

        await expect(footerRow).toContainText("ລວມທັງໝົດ");
        await expect(footerValue).toContainText("8,000,000");
      } finally {
        await deleteTrip(page, tripId);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Scenario 2 — One advance record: footer is absent
  // ---------------------------------------------------------------------------

  test(
    "does not render the advance-cash total footer when there is only 1 record",
    async ({ page }) => {
      const { tripId } = await seedTrip(page);

      try {
        await seedAdvanceRecord(page, tripId, 5_000_000);

        // Verify the summary API is accessible before navigating.
        await assertSummaryApiOk(page, tripId);

        await page.goto(`/trips/${tripId}/summary`, {
          waitUntil: "domcontentloaded",
        });

        // Wait for the "ເງິນທົດລອງ" advance-cash section heading to appear —
        // this confirms the React Query data has loaded and the summary card is
        // rendered before asserting the footer is absent.
        await expect(page.getByText("ເງິນທົດລອງ").first()).toBeVisible({
          timeout: 25_000,
        });

        await expect(
          page.getByTestId("advance-cash-total-row"),
        ).toBeHidden({ timeout: 5_000 });
        await expect(
          page.getByTestId("advance-cash-total-value"),
        ).toBeHidden({ timeout: 5_000 });
      } finally {
        await deleteTrip(page, tripId);
      }
    },
  );
});
