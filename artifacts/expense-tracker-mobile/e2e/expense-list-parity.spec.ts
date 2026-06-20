import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { todayString } from "@workspace/dates";
import { toIso } from "./helpers";

/**
 * E2E coverage: the expense-list totals (trip total and per-expense LAK
 * amounts) shown on the web trip-detail page agree with the canonical values
 * stored by the API for the same trip.
 *
 * Surface under test:
 *   web: artifacts/expense-tracker/src/pages/trips/detail.tsx
 *        summary card "trip-total-lak" + per-row "expense-amount-lak-{id}"
 *
 * These tests target /trips/:id (Vite web app route). In Replit,
 * REPLIT_DEV_DOMAIN resolves to the Vite web app, so no E2E_BASE_URL
 * override or Expo Metro proxy is needed.
 *
 * The spec seeds an ACTIVE trip with a mix of:
 *   - one LAK expense  (50,000 LAK, rate 1)
 *   - one THB expense  (100 THB @ 645 LAK = 64,500 LAK)
 * …giving a known totalSpent of 114,500 LAK.
 *
 * It reads the rendered values from the web surface via testID and asserts
 * each matches the API-stored canonical value.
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

  // Fetch canonical values that the web surface will render.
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
 * LAK amounts stored in the DB are integers; the web surface calls Math.round
 * before rendering. A tolerance of 1 covers any edge-case float drift.
 */
function expectClose(actual: number, expected: number, label: string): void {
  const tol = Math.max(1, Math.abs(expected) * 0.001);
  expect(
    Math.abs(actual - expected),
    `${label}: rendered ${actual} should be within ${tol} of expected ${expected}`,
  ).toBeLessThanOrEqual(tol);
}

// ---------------------------------------------------------------------------
// Shared session
// ---------------------------------------------------------------------------

let sharedToken = "";

test.describe("Expense List Parity", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: undefined });
    const p = await ctx.newPage();
    await signInAs(p, SUPER_ADMIN_EMAIL);
    sharedToken = await getClerkToken(p);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  // ---------------------------------------------------------------------------
  // Test
  // ---------------------------------------------------------------------------

  test(
    "web trip-detail page shows expense totals that match the API-stored canonical values",
    async ({ page }) => {
      const seeded = await seedActiveTrip(sharedToken);
      const { tripId, totalSpent, lakExpense, fcyExpense } = seeded;

      try {
        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

        // Trip total must match API totalSpent.
        const total = await readMoney(page, "trip-total-lak");
        expectClose(total, totalSpent, "trip-total-lak");

        // LAK expense — amountPaid === amountLak for LAK currency.
        const lakAmt = await readMoney(page, `expense-amount-lak-${lakExpense.id}`);
        expectClose(lakAmt, lakExpense.amountLak, "lak-expense amount");

        // THB expense — amountLak is the LAK-equivalent shown below the FCY amount.
        const fcyAmt = await readMoney(page, `expense-amount-lak-${fcyExpense.id}`);
        expectClose(fcyAmt, fcyExpense.amountLak, "fcy-expense amountLak");
      } finally {
        await deleteTrip(sharedToken, tripId);
      }
    },
  );
});
