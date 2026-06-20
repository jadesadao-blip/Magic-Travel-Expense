import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { getUserIdByEmail, createSignInTicket } from "./clerk-backend";
import { installExpoMetroProxy } from "./metro-proxy";
import { todayString } from "@workspace/dates";
import { toIso, checkMetroAvailable } from "./helpers";

/**
 * E2E coverage: the expense-list totals (trip total and per-expense LAK
 * amounts) shown on the mobile trip-detail screen and the web trip-detail
 * page agree with each other for the same trip.
 *
 * Surfaces under test:
 *   - mobile: artifacts/expense-tracker-mobile/app/(home)/trip/[id].tsx
 *             overview "trip-total-lak" + per-row "expense-amount-lak-{id}"
 *   - web:    artifacts/expense-tracker/src/pages/trips/detail.tsx
 *             summary card "trip-total-lak" + per-row "expense-amount-lak-{id}"
 *
 * Both surfaces derive their values from the same API fields:
 *   trip.totalSpent   — sum of all expense.amountLak values (LAK equivalent)
 *   expense.amountLak — canonical LAK-equivalent for each expense row
 *
 * The spec seeds an ACTIVE trip with a mix of:
 *   - one LAK expense  (50,000 LAK, rate 1)
 *   - one THB expense  (100 THB @ 645 LAK = 64,500 LAK)
 * …giving a known totalSpent of 114,500 LAK.
 *
 * It reads the rendered values from both surfaces via testID, asserts each
 * matches the API-stored canonical value, and cross-checks that mobile and
 * web agree with each other.
 *
 * Auth:    magic.superadmin@example.com (SUPER_ADMIN).
 * Cleanup: seeded trip deleted in a finally block.
 */

const SUPER_ADMIN_EMAIL = "magic.superadmin@example.com";
const STORAGE_STATE_PATH = "/tmp/mobile-expense-list-parity-storageState.json";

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
// API types (subset of what the API returns)
// ---------------------------------------------------------------------------

interface TripDetail {
  id: number;
  totalSpent: number;
}

interface TimelineExpense {
  id: number;
  amountLak: number;
  amountPaid: number;
  currency: string;
  description: string;
}

interface TimelineDay {
  dayNumber: number;
  date: string;
  totalLak: number;
  expenses: TimelineExpense[];
}

// ---------------------------------------------------------------------------
// Authenticated API helpers (Node side — no CORS / PNA restrictions).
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
// Seed an ACTIVE trip with one LAK and one THB expense.
//
// Composition:
//   LAK expense: amountPaid=50,000 LAK, rate=1  → amountLak=50,000
//   THB expense: amountPaid=100 THB, rate=645    → amountLak=64,500
//   totalSpent = 114,500 LAK
// ---------------------------------------------------------------------------

interface SeededTrip {
  tripId: number;
  totalSpent: number;
  lakExpense: TimelineExpense;
  fcyExpense: TimelineExpense;
}

async function seedActiveTrip(token: string): Promise<SeededTrip> {
  const trip = await apiPost<{ id: number }>(token, "/api/trips", {
    tripName: `Expense List Parity E2E ${Date.now()}`,
    destination: "Vientiane",
    startDate: toIso(-2),
    endDate: toIso(2),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [],
  });
  const tripId = trip.id;
  expect(tripId, "Created trip should have a numeric id").toBeTruthy();

  await apiPost(token, `/api/trips/${tripId}/status`, { status: "ACTIVE" });

  // LAK expense — amountLak = 50,000
  await apiPost(token, `/api/trips/${tripId}/expenses`, {
    expenseDate: todayString(),
    description: "Parity LAK expense",
    amountPaid: 50_000,
    currency: "LAK",
    exchangeRate: 1,
    categoryId: null,
  });

  // THB expense — amountLak = 64,500
  await apiPost(token, `/api/trips/${tripId}/expenses`, {
    expenseDate: todayString(),
    description: "Parity THB expense",
    amountPaid: 100,
    currency: "THB",
    exchangeRate: 645,
    categoryId: null,
  });

  // Fetch canonical values that both surfaces will render.
  const tripDetail = await apiGet<TripDetail>(token, `/api/trips/${tripId}`);
  const timeline = await apiGet<TimelineDay[]>(token, `/api/trips/${tripId}/timeline`);

  const allExpenses = timeline.flatMap((d) => d.expenses);
  const lakExpense = allExpenses.find((e) => e.currency === "LAK");
  const fcyExpense = allExpenses.find((e) => e.currency === "THB");

  if (!lakExpense) throw new Error("LAK expense not found in timeline");
  if (!fcyExpense) throw new Error("THB expense not found in timeline");

  return {
    tripId,
    totalSpent: tripDetail.totalSpent,
    lakExpense,
    fcyExpense,
  };
}

// ---------------------------------------------------------------------------
// Value extraction
// ---------------------------------------------------------------------------

/** Strip currency symbols, spaces, and thousands separators → number. */
function parseMoney(text: string | null): number {
  if (text == null) throw new Error("Expected money text, got null");
  const cleaned = text.replace(/[^0-9.-]/g, "");
  const n = Number.parseFloat(cleaned);
  if (!Number.isFinite(n)) throw new Error(`Could not parse number from "${text}"`);
  return n;
}

async function readMoney(page: Page, testId: string): Promise<number> {
  const el = page.getByTestId(testId);
  await expect(el, `${testId} should be visible`).toBeVisible({ timeout: 20_000 });
  return parseMoney(await el.innerText());
}

/**
 * LAK amounts stored in the DB are integers; both surfaces call Math.round
 * before rendering.  A tolerance of 1 covers any edge-case float drift.
 */
function expectClose(actual: number, expected: number, label: string): void {
  const tol = Math.max(1, Math.abs(expected) * 0.001);
  expect(
    Math.abs(actual - expected),
    `${label}: rendered ${actual} should be within ${tol} of expected ${expected}`,
  ).toBeLessThanOrEqual(tol);
}

// ---------------------------------------------------------------------------
// Read and verify all parity values on one surface.
// Returns the extracted numbers so the caller can cross-check surfaces.
// ---------------------------------------------------------------------------

async function assertSurfaceMatchesApi(
  page: Page,
  seeded: SeededTrip,
  surface: "mobile" | "web",
): Promise<Record<string, number>> {
  const { totalSpent, lakExpense, fcyExpense } = seeded;

  // Wait for the trip total to appear.
  const total = await readMoney(page, "trip-total-lak");
  expectClose(total, totalSpent, `${surface} trip-total-lak`);

  // LAK expense — amountPaid === amountLak for LAK currency.
  const lakAmt = await readMoney(page, `expense-amount-lak-${lakExpense.id}`);
  expectClose(lakAmt, lakExpense.amountLak, `${surface} lak-expense amount`);

  // THB expense — amountLak is the LAK-equivalent shown below the FCY amount.
  const fcyAmt = await readMoney(page, `expense-amount-lak-${fcyExpense.id}`);
  expectClose(fcyAmt, fcyExpense.amountLak, `${surface} fcy-expense amountLak`);

  return { total, lakExpenseAmt: lakAmt, fcyExpenseAmt: fcyAmt };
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
      (window as unknown as { Clerk?: { loaded?: boolean } }).Clerk?.loaded === true,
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
  expect(status, "web-origin Clerk ticket sign-in should complete").toBe("complete");
}

// ---------------------------------------------------------------------------
// Shared session
// ---------------------------------------------------------------------------

let sharedToken = "";
let metroAvailable = false;

test.describe("Expense List Parity", () => {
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
    "expense-list totals match between mobile and web for the same trip",
    async ({ browser }) => {
      // --- Mobile context: proxy expo.pike → Metro; API → Node side. ----------
      const mobileContext = await browser.newContext({ storageState: STORAGE_STATE_PATH });
      const mobilePage = await mobileContext.newPage();
      await installExpoMetroProxy(mobilePage);

      // Seed the trip via the Node-side API.
      const seeded = await seedActiveTrip(sharedToken);
      const { tripId } = seeded;

      let webContext: Awaited<ReturnType<typeof browser.newContext>> | undefined;
      try {
        // --- Mobile surface: /trip/:id ----------------------------------------
        await mobilePage.goto(`/trip/${tripId}`, {
          waitUntil: "domcontentloaded",
        });
        const mobileValues = await assertSurfaceMatchesApi(mobilePage, seeded, "mobile");

        // --- Web surface: /trips/:id ------------------------------------------
        // Separate context (no proxy) hits the real Vite web app.
        // Clerk sessions are per-origin so it signs in independently.
        webContext = await browser.newContext();
        const webPage = await webContext.newPage();
        await signInAtWebOrigin(webPage, SUPER_ADMIN_EMAIL);
        await webPage.goto(`${WEB_ORIGIN}/trips/${tripId}`, {
          waitUntil: "domcontentloaded",
        });
        const webValues = await assertSurfaceMatchesApi(webPage, seeded, "web");

        // --- Cross-surface parity check ---------------------------------------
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
