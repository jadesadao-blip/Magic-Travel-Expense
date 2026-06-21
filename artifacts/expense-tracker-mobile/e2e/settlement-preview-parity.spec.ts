import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { getUserIdByEmail, createSignInTicket } from "./clerk-backend";
import { installExpoMetroProxy } from "./metro-proxy";
import { todayString } from "@workspace/dates";
import { toIso, checkMetroAvailable } from "./helpers";

/**
 * E2E coverage: the LIVE settlement preview rendered on an ACTIVE trip shows
 * the SAME computed figures on BOTH the mobile and web surfaces.
 *
 * Surfaces under test:
 *   - mobile: artifacts/expense-tracker-mobile/app/(home)/trip/summary.tsx
 *             settlement card (Expo Metro route /trip/summary?tripId=…)
 *             when trip.status !== "CLEARED" → uses useGetSettlementPreview
 *   - web:    artifacts/expense-tracker/src/components/ExchangeLogCard.tsx
 *             BalanceSummaryCard, rendered on the web trip detail page
 *             (route /trips/:id) when tripStatus !== "CLEARED"
 *
 * Both surfaces call the same endpoint:
 *   GET /api/trips/:id/settlement-preview → { settlement: { advance_usd, … } }
 *
 * The test seeds an ACTIVE trip, reads the canonical preview from the API
 * via Node (no browser CORS), then asserts each rendered field on both
 * surfaces equals the API value and that the two surfaces agree with each
 * other.
 *
 * Fields verified: advance_usd, exchanged_usd, remaining_usd, advance_fcy,
 * spent_fcy, remaining_fcy, fcy_code.
 *
 * (netExpenseUsd, returnedUsd, closingRate, and direction are settlement-only
 * fields that are absent in the live preview and therefore not checked here.)
 *
 * ---------------------------------------------------------------------------
 * Seeded trip composition:
 *   advance:      USD 1,000 @ 21,500 LAK  → advance_usd=1000
 *   exchange OUT  USD→THB:  500 USD @ 33  → exchanged_usd=500, advance_fcy=16,500
 *   expense:      THB 10,000 @ 645 LAK    → spent_fcy=10,000
 *
 *   remaining_usd = 1000 − 500 = 500
 *   remaining_fcy = 16,500 − 10,000 = 6,500
 * ---------------------------------------------------------------------------
 *
 * Auth: magic.superadmin@example.com (SUPER_ADMIN).
 * The seeded trip is deleted in a finally block to keep the database clean.
 */

const SUPER_ADMIN_EMAIL = "magic.superadmin@example.com";
const STORAGE_STATE_PATH = "/tmp/mobile-settlement-preview-parity-storageState.json";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

const WEB_ORIGIN =
  process.env.WEB_BASE_URL ??
  (process.env.REPLIT_EXPO_DEV_DOMAIN
    ? `https://${process.env.REPLIT_EXPO_DEV_DOMAIN}`
    : "http://localhost:5000");

// ---------------------------------------------------------------------------
// Live preview shape returned by GET /api/trips/:id/settlement-preview
// ---------------------------------------------------------------------------

interface LiveSettlement {
  advance_usd: number;
  exchanged_usd: number;
  remaining_usd: number;
  advance_fcy: number;
  spent_fcy: number;
  remaining_fcy: number;
  fcy_code: string | null;
}

// ---------------------------------------------------------------------------
// Authenticated API calls from the Node side (no CORS / PNA restrictions).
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

// ---------------------------------------------------------------------------
// Seed an ACTIVE trip with advance cash + exchange OUT + expense.
// The trip is left in ACTIVE status so both surfaces use the live preview.
// ---------------------------------------------------------------------------

async function seedActiveTrip(
  token: string,
): Promise<{ tripId: number; preview: LiveSettlement }> {
  const FCY = "THB";

  const trip = await apiPost<{ id: number }>(token, "/api/trips", {
    tripName: `Settlement Preview Parity E2E ${Date.now()}`,
    destination: "Bangkok",
    startDate: toIso(-5),
    endDate: toIso(5),
    baseCurrency: "LAK",
    exchangeRates: [],
    // "ເງິນແຮ" advance-cash category is required for the web BalanceSummaryCard
    // gate inside ExchangeLogCard to render (zero allocation, no effect on figures).
    categories: [{ categoryName: "ເງິນແຮ", allocatedAmount: 0, currency: "LAK" }],
  });
  const tripId = trip.id;
  expect(tripId, "Created trip should have a numeric id").toBeTruthy();

  // Activate the trip so advance cash and exchange logs can be added.
  await apiPost(token, `/api/trips/${tripId}/status`, { status: "ACTIVE" });

  // Advance cash: USD 1,000.
  await apiPost(token, `/api/trips/${tripId}/advance-cash`, {
    amount: 1_000,
    currency: "USD",
    exchangeRate: 21_500,
    givenAt: toIso(0),
  });

  // OUT exchange: USD 500 → THB 16,500 (rate 33).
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

  // Expense paid in THB (the FCY spend).
  await apiPost(token, `/api/trips/${tripId}/expenses`, {
    expenseDate: todayString(),
    description: "Preview parity FCY expense",
    amountPaid: 10_000,
    currency: FCY,
    exchangeRate: 645,
    categoryId: null,
  });

  // Fetch the canonical preview that BOTH surfaces will render.
  const previewResp = await apiGet<{ settlement: LiveSettlement | null }>(
    token,
    `/api/trips/${tripId}/settlement-preview`,
  );
  const preview = previewResp.settlement;
  if (!preview) {
    throw new Error(
      "Expected a live settlement preview for the ACTIVE trip, got null",
    );
  }
  return { tripId, preview };
}

// ---------------------------------------------------------------------------
// Value extraction helpers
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

/**
 * Tolerance scales with magnitude but never tighter than 0.01.
 * Displayed values may be rounded (trailing zeros dropped, locale formatting).
 */
function expectClose(actual: number, expected: number, label: string): void {
  const tol = Math.max(0.01, Math.abs(expected) * 0.001);
  expect(
    Math.abs(actual - expected),
    `${label}: rendered ${actual} should match preview ${expected} (±${tol})`,
  ).toBeLessThanOrEqual(tol);
}

/**
 * Read every live-preview field rendered on the currently-loaded surface and
 * assert each equals the canonical preview value. Returns the extracted
 * numbers so the caller can cross-check the two surfaces against each other.
 */
async function assertSurfaceMatchesPreview(
  page: Page,
  preview: LiveSettlement,
  surface: "web" | "mobile",
): Promise<Record<string, number>> {
  // The live-preview title must be present (not the stored-settlement title).
  const title = page.getByTestId("settlement-title");
  await expect(title, `${surface}: settlement title visible`).toBeVisible({
    timeout: 20_000,
  });
  await expect(
    title,
    `${surface}: shows the live-preview header`,
  ).toHaveText("ຍອດຄົງເຫຼືອ");
  await expect(
    title,
    `${surface}: title marked as NOT stored (live preview)`,
  ).toHaveAttribute("data-stored", "false");

  const values: Record<string, number> = {};

  values.advanceUsd = await readMoney(page, "settlement-advance-usd");
  values.exchangedUsd = await readMoney(page, "settlement-exchanged-usd");
  values.remainingUsd = await readMoney(page, "settlement-remaining-usd");
  values.advanceFcy = await readMoney(page, "settlement-advance-fcy");
  values.spentFcy = await readMoney(page, "settlement-spent-fcy");
  values.remainingFcy = await readMoney(page, "settlement-remaining-fcy");

  expectClose(values.advanceUsd, preview.advance_usd, `${surface} advanceUsd`);
  expectClose(values.exchangedUsd, preview.exchanged_usd, `${surface} exchangedUsd`);
  expectClose(values.remainingUsd, preview.remaining_usd, `${surface} remainingUsd`);
  expectClose(values.advanceFcy, preview.advance_fcy, `${surface} advanceFcy`);
  expectClose(values.spentFcy, preview.spent_fcy, `${surface} spentFcy`);
  expectClose(values.remainingFcy, preview.remaining_fcy, `${surface} remainingFcy`);

  // FCY currency code shown on the card must match the preview code.
  const fcyCode = preview.fcy_code ?? "FCY";
  await expect(
    page.getByTestId("settlement-fcy-code"),
    `${surface}: FCY code block visible`,
  ).toBeVisible({ timeout: 10_000 });
  await expect(
    page.getByTestId("settlement-fcy-code"),
    `${surface}: FCY code attribute matches preview`,
  ).toHaveAttribute("data-fcy", fcyCode);

  // The stored-only settlement-direction badge must NOT appear in live preview.
  await expect(
    page.getByTestId("settlement-direction"),
    `${surface}: no settlement direction badge in live preview`,
  ).not.toBeVisible();

  return values;
}

// ---------------------------------------------------------------------------
// Cross-origin Clerk sign-in for the web surface (different origin from Metro).
// ---------------------------------------------------------------------------

async function signInAtWebOrigin(page: Page, email: string): Promise<void> {
  const userId = await getUserIdByEmail(email);
  const ticket = await createSignInTicket(userId);
  await page.goto(`${WEB_ORIGIN}/sign-in`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () =>
      (window as unknown as { Clerk?: { loaded?: boolean } }).Clerk?.loaded ===
      true,
    undefined,
    { timeout: 30_000 },
  );
  const status = await page.evaluate(async (t) => {
    const Clerk = (
      window as unknown as {
        Clerk: {
          client: {
            signIn: {
              create: (o: unknown) => Promise<{
                status: string;
                createdSessionId: string;
              }>;
            };
          };
          setActive: (o: unknown) => Promise<void>;
        };
      }
    ).Clerk;
    const res = await Clerk.client.signIn.create({ strategy: "ticket", ticket: t });
    if (res.status === "complete") {
      await Clerk.setActive({ session: res.createdSessionId });
    }
    return res.status;
  }, ticket);
  expect(status, "web-origin Clerk ticket sign-in should complete").toBe(
    "complete",
  );
}

// ---------------------------------------------------------------------------
// Shared session
// ---------------------------------------------------------------------------

let sharedToken = "";
let metroAvailable = false;

test.describe("Settlement Preview Parity", () => {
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
  // Test
  // ---------------------------------------------------------------------------

  test(
    "active-trip live settlement preview shows identical computed figures on mobile and web",
    async ({ browser }) => {
      // --- Mobile context: proxy expo.pike → Metro and API → Node side. -------
      const mobileContext = await browser.newContext({ storageState: STORAGE_STATE_PATH });
      const mobilePage = await mobileContext.newPage();
      await installExpoMetroProxy(mobilePage);

      // Seed the trip via Node-side bearer token.
      const { tripId, preview } = await seedActiveTrip(sharedToken);

      let webContext: Awaited<ReturnType<typeof browser.newContext>> | undefined;
      try {
        // --- Mobile surface (Expo Metro /trip/summary?tripId=…) ---------------
        await mobilePage.goto(`/trip/summary?tripId=${tripId}`, {
          waitUntil: "domcontentloaded",
        });
        const mobileValues = await assertSurfaceMatchesPreview(
          mobilePage,
          preview,
          "mobile",
        );

        // --- Web surface (Vite /trips/:id → BalanceSummaryCard) ---------------
        // A separate context (no proxy) renders the real Vite web app; Clerk
        // sessions are per-origin so it signs in independently.
        webContext = await browser.newContext();
        const webPage = await webContext.newPage();
        await signInAtWebOrigin(webPage, SUPER_ADMIN_EMAIL);
        await webPage.goto(`${WEB_ORIGIN}/trips/${tripId}`, {
          waitUntil: "domcontentloaded",
        });
        const webValues = await assertSurfaceMatchesPreview(
          webPage,
          preview,
          "web",
        );

        // --- Cross-check: web and mobile render the same numbers --------------
        for (const key of Object.keys(mobileValues)) {
          expectClose(
            webValues[key],
            mobileValues[key],
            `web↔mobile parity for ${key}`,
          );
        }
      } finally {
        await deleteTrip(sharedToken, tripId);
        await webContext?.close();
        await mobileContext.close();
      }
    },
  );
});
