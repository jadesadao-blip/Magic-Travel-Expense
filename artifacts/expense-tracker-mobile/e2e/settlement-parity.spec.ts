import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { getUserIdByEmail, createSignInTicket } from "./clerk-backend";
import { installExpoMetroProxy } from "./metro-proxy";

/**
 * E2E coverage: a CLEARED trip's settlement summary shows the SAME stored
 * (locked-in, not live-recomputed) figures on BOTH the mobile and web surfaces.
 *
 * Surfaces under test:
 *   - mobile: artifacts/expense-tracker-mobile/app/(home)/trip/summary.tsx
 *             settlement card (Expo Metro route /trip/summary?tripId=…)
 *   - web:    artifacts/expense-tracker/src/components/ExchangeLogCard.tsx
 *             BalanceSummaryCard, rendered on the web trip detail page
 *             (route /trips/:id).
 *
 * Both surfaces read the identical stored record from
 * GET /api/trips/:id/summary → `settlement` (only present once the trip is
 * CLEARED; otherwise both render a live preview instead). This test seeds a
 * trip, drives it to CLEARED so a settlement row is persisted, then asserts
 * each rendered field equals the stored value on both surfaces and that the two
 * surfaces agree with each other.
 *
 * Fields verified: advance/exchanged/remaining USD, advance/spent/remaining
 * FCY, netExpenseUsd, returnedUsd, closingRate, and settlement direction.
 *
 * ---------------------------------------------------------------------------
 * Why the proxy (see ./metro-proxy.ts):
 *   In this Replit environment the Expo Metro dev server redirects to the
 *   public expo.pike domain (which serves the Vite WEB app), and once there the
 *   Expo app's API calls are blocked by Chrome Private Network Access. The
 *   mobile context installs installExpoMetroProxy() to fulfil expo.pike from
 *   Metro and the API from the Node side. The web context uses no proxy — the
 *   Vite web app is served directly at the expo.pike origin.
 * ---------------------------------------------------------------------------
 *
 * Auth: magic.superadmin@example.com (SUPER_ADMIN) — needed because the seed
 * drives the trip straight to CLEARED and adds exchange logs / expenses while
 * bypassing the normal per-status locks. Clerk sessions are per-origin, so the
 * web context signs in separately on the web origin.
 *
 * Run with Metro as the base URL:
 *   E2E_BASE_URL=http://localhost:8082 pnpm test:e2e:settlement-parity
 *
 * The seeded trip is deleted in a finally block to keep the database clean.
 */

const SUPER_ADMIN_EMAIL = "magic.superadmin@example.com";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

// The web BalanceSummaryCard is served by the Vite web app, which lives on the
// expo.pike domain in this environment. Allow an override for local runs.
const WEB_ORIGIN =
  process.env.WEB_BASE_URL ??
  (process.env.REPLIT_EXPO_DEV_DOMAIN
    ? `https://${process.env.REPLIT_EXPO_DEV_DOMAIN}`
    : "http://localhost:5000");

function toIso(daysFromToday: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

function todayString(): string {
  return new Date().toISOString().split("T")[0];
}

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
// Authenticated API calls, made from the Node side with a Clerk bearer token.
// Node has no CORS / Private-Network-Access restrictions, so this works against
// the API regardless of which origin the browser page is on.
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
// Composition (designed to exercise every settlement field):
//   advance:     USD 1,000 @ 21,500 LAK  → advance_usd 1000, advanceLak 21.5M
//   exchange OUT USD→THB: 500 USD @ 33   → exchanged_usd 500, advance_fcy 16,500 THB
//   expense:     THB 10,000 @ 645 LAK    → spent_fcy 10,000, actualLak 6.45M
//   exchange IN  THB→USD: 6,500 @ 0.03   → returned_fcy 6,500 → USD 195 (closing rate 0.03)
//
//   remaining_usd = 1000 − 500 = 500
//   remaining_fcy = 16,500 − 10,000 = 6,500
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
    // The web settlement card (BalanceSummaryCard) lives inside ExchangeLogCard,
    // which the web trip detail page only renders when the trip has an
    // advance-cash category (name "ເງິນແຮ" or starting with "V."). The card's
    // figures come from the stored settlement (/summary), not this category, so a
    // zero-allocation reserve category satisfies the gate without altering totals.
    categories: [{ categoryName: "ເງິນແຮ", allocatedAmount: 0, currency: "LAK" }],
  });
  const tripId = trip.id;
  expect(tripId, "Created trip should have a numeric id").toBeTruthy();

  // ACTIVE is required before advance-cash / exchange logs / expenses can be added.
  await apiPost(token, `/api/trips/${tripId}/status`, { status: "ACTIVE" });

  // Advance cash: USD 1,000.
  await apiPost(token, `/api/trips/${tripId}/advance-cash`, {
    amount: 1_000,
    currency: "USD",
    exchangeRate: 21_500,
    givenAt: toIso(0),
  });

  // OUT exchange USD → THB (creates the FCY advance).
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
    description: "Settlement parity FCY expense",
    amountPaid: 10_000,
    currency: FCY,
    exchangeRate: 645,
    categoryId: null,
  });

  // IN exchange THB → USD (returns leftover FCY → drives returnedUsd + closingRate).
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

  // Drive to CLEARED — persists the trip_settlements row.
  await apiPost(token, `/api/trips/${tripId}/status`, {
    status: "CLEARED",
    paymentMethod: "CASH",
    paymentNote: "settlement parity e2e",
  });

  // Read the canonical stored settlement that BOTH surfaces consume.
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

/**
 * Assert a rendered field equals the stored value. Displayed values are
 * rounded for presentation (mobile drops trailing zeros, the closing rate is
 * shown with fewer decimals than it is stored), so we compare with a tolerance.
 */
function expectClose(actual: number, expected: number, label: string): void {
  // Tolerance scales with magnitude (handles closing-rate display rounding)
  // but never tighter than 0.01.
  const tol = Math.max(0.01, Math.abs(expected) * 0.001);
  expect(
    Math.abs(actual - expected),
    `${label}: rendered ${actual} should match stored ${expected} (±${tol})`,
  ).toBeLessThanOrEqual(tol);
}

/**
 * Read every settlement field rendered on the currently-loaded surface and
 * assert each equals the stored value. Returns the extracted numbers so the
 * caller can cross-check the two surfaces against each other.
 */
async function assertSurfaceMatchesStored(
  page: Page,
  stored: StoredSettlement,
  surface: "web" | "mobile",
): Promise<Record<string, number>> {
  // The stored-settlement header must be present (not the live-preview header).
  const title = page.getByTestId("settlement-title");
  await expect(title, `${surface}: settlement title visible`).toBeVisible({
    timeout: 20_000,
  });
  await expect(
    title,
    `${surface}: shows the CLEARED settlement header`,
  ).toHaveText("ສະຫຼຸບການສະສາງ");
  await expect(
    title,
    `${surface}: title marked as stored (not live preview)`,
  ).toHaveAttribute("data-stored", "true");

  const values: Record<string, number> = {};

  values.advanceUsd = await readMoney(page, "settlement-advance-usd");
  values.exchangedUsd = await readMoney(page, "settlement-exchanged-usd");
  values.remainingUsd = await readMoney(page, "settlement-remaining-usd");
  values.advanceFcy = await readMoney(page, "settlement-advance-fcy");
  values.spentFcy = await readMoney(page, "settlement-spent-fcy");
  values.remainingFcy = await readMoney(page, "settlement-remaining-fcy");
  values.netExpenseUsd = await readMoney(page, "settlement-net-expense-usd");
  values.returnedUsd = await readMoney(page, "settlement-returned-usd");
  values.closingRate = await readMoney(page, "settlement-closing-rate");

  expectClose(values.advanceUsd, stored.advanceUsd, `${surface} advanceUsd`);
  expectClose(values.exchangedUsd, stored.exchangedUsd, `${surface} exchangedUsd`);
  expectClose(values.remainingUsd, stored.remainingUsd, `${surface} remainingUsd`);
  expectClose(values.advanceFcy, stored.advanceFcy, `${surface} advanceFcy`);
  expectClose(values.spentFcy, stored.spentFcy, `${surface} spentFcy`);
  expectClose(values.remainingFcy, stored.remainingFcy, `${surface} remainingFcy`);
  expectClose(
    values.netExpenseUsd,
    stored.netExpenseUsd ?? 0,
    `${surface} netExpenseUsd`,
  );
  expectClose(values.returnedUsd, stored.returnedUsd ?? 0, `${surface} returnedUsd`);
  expectClose(values.closingRate, stored.closingRate ?? 0, `${surface} closingRate`);

  // The FCY currency code shown on the card must match the stored code.
  await expect(
    page.getByTestId("settlement-fcy-code"),
    `${surface}: FCY code matches stored`,
  ).toHaveAttribute("data-fcy", stored.fcyCode);

  // Settlement direction (sign of the stored amount).
  const expectedDirection =
    (stored.settlementAmount ?? 0) > 0 ? "REIMBURSE" : "RETURN";
  await expect(
    page.getByTestId("settlement-direction"),
    `${surface}: direction badge matches stored`,
  ).toHaveAttribute("data-direction", expectedDirection);

  return values;
}

// ---------------------------------------------------------------------------
// Cross-origin sign in (web app origin differs from the Metro baseURL).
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
// Test
// ---------------------------------------------------------------------------

test(
  "cleared-trip settlement shows identical stored figures on mobile and web",
  async ({ browser }) => {
    // --- Mobile context: proxy expo.pike → Metro and the API → Node side. ----
    const mobileContext = await browser.newContext();
    const mobilePage = await mobileContext.newPage();
    await installExpoMetroProxy(mobilePage);

    // Sign in on the Metro surface and mint a bearer token for Node-side seeding.
    await signInAs(mobilePage, SUPER_ADMIN_EMAIL);
    const token = await getClerkToken(mobilePage);
    const { tripId, settlement } = await seedClearedTrip(token);

    let webContext: Awaited<ReturnType<typeof browser.newContext>> | undefined;
    try {
      // --- Mobile surface (Expo Metro /trip/summary?tripId=…) ---------------
      await mobilePage.goto(`/trip/summary?tripId=${tripId}`, {
        waitUntil: "domcontentloaded",
      });
      const mobileValues = await assertSurfaceMatchesStored(
        mobilePage,
        settlement,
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
      const webValues = await assertSurfaceMatchesStored(
        webPage,
        settlement,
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
      await deleteTrip(token, tripId);
      await webContext?.close();
      await mobileContext.close();
    }
  },
);
