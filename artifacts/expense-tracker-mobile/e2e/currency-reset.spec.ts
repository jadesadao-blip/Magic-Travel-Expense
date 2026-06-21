import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { toIso, checkMetroAvailable } from './helpers';

/**
 * E2E coverage for currency-chip reset in AddExpenseSheet when switching
 * between expense rows on the mobile app.
 *
 * Regression guard: the sheet's currency state is initialised from
 * expense.currency when the component mounts. Because the edit sheet is
 * conditionally rendered (`editingExpense && <AddExpenseSheet …/>`), it
 * unmounts when closed and remounts with fresh state for the next expense.
 * This test confirms that opening expense B after expense A always shows
 * expense B's currency chip — never a stale remnant of expense A's currency.
 *
 * Flow
 *   sign in
 *   → seed trip + two expenses via API
 *      – expense A : USD currency
 *      – expense B : LAK currency
 *   → navigate to trip detail
 *   → click expense A row → sheet opens in edit mode
 *      – assert USD chip  : aria-selected="true"
 *      – assert LAK chip  : aria-selected="false"
 *   → dismiss sheet (Escape)
 *   → click expense B row → sheet opens in edit mode
 *      – assert LAK chip  : aria-selected="true"   (reset worked)
 *      – assert USD chip  : aria-selected="false"  (no stale state)
 *
 * Auth: backend-ticket strategy (password sign-in returns needs_client_trust
 * in headless Chromium on this Clerk instance, so the ticket path is the
 * only reliable approach — see e2e/session.ts).
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

interface SeedResult {
  tripId: number;
  expenseIdA: number;
  expenseIdB: number;
}

/**
 * Create a trip and two expenses:
 *   – expense A : USD currency
 *   – expense B : LAK currency
 */
async function seedData(page: Page, token: string): Promise<SeedResult> {
  const tripName = `Mobile Currency Reset E2E ${Date.now()}`;

  // ── 1. create trip ─────────────────────────────────────────────────────────
  const tripId = await page.evaluate(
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
          exchangeRates: [{ currency: "USD", rate: 21_500 }],
          categories: [],
        }),
      });
      if (!res.ok) throw new Error(`POST /api/trips failed: ${res.status}`);
      const json = (await res.json()) as { id: number };
      return json.id;
    },
    { token, apiOrigin: API_ORIGIN, tripName, startDate: toIso(-5), endDate: toIso(5) },
  );

  // ── 2. create expense A — USD ──────────────────────────────────────────────
  const expenseIdA = await page.evaluate(
    async ({ token, apiOrigin, tripId, expenseDate }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/expenses`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description: `Expense A USD ${Date.now()}`,
          expenseDate,
          amountPaid: 10,
          currency: "USD",
          exchangeRate: 21_500,
          isNoBill: false,
        }),
      });
      if (!res.ok)
        throw new Error(`POST expenses for tripId=${tripId} failed: ${res.status}`);
      const json = (await res.json()) as { id: number };
      return json.id;
    },
    { token, apiOrigin: API_ORIGIN, tripId, expenseDate: toIso(0) },
  );

  // ── 3. create expense B — LAK ──────────────────────────────────────────────
  const expenseIdB = await page.evaluate(
    async ({ token, apiOrigin, tripId, expenseDate }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/expenses`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description: `Expense B LAK ${Date.now()}`,
          expenseDate,
          amountPaid: 50_000,
          currency: "LAK",
          exchangeRate: 1,
          isNoBill: false,
        }),
      });
      if (!res.ok)
        throw new Error(`POST expenses for tripId=${tripId} failed: ${res.status}`);
      const json = (await res.json()) as { id: number };
      return json.id;
    },
    { token, apiOrigin: API_ORIGIN, tripId, expenseDate: toIso(0) },
  );

  return { tripId, expenseIdA, expenseIdB };
}

// ---------------------------------------------------------------------------
// Shared session
// ---------------------------------------------------------------------------

const STORAGE_STATE_PATH = "/tmp/mobile-currency-reset-storageState.json";

let sharedToken = "";
let metroAvailable = false;

test.describe("Currency Chip Reset", () => {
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
    await signInAs(p, EMPLOYEE_EMAIL);
    sharedToken = await getClerkToken(p);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  test(
    "currency chip resets correctly when switching from expense A (USD) to expense B (LAK)",
    async ({ page }) => {
      const { tripId, expenseIdA, expenseIdB } = await seedData(page, sharedToken);

      // Navigate to the trip detail screen.
      await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

      const rowA = page.getByTestId(`expense-row-${expenseIdA}`);
      const rowB = page.getByTestId(`expense-row-${expenseIdB}`);
      const sheet = page.getByTestId("add-expense-sheet");

      await expect(rowA).toBeVisible({ timeout: 20_000 });
      await expect(rowB).toBeVisible({ timeout: 10_000 });

      // ── open expense A (USD) ──────────────────────────────────────────────────
      await rowA.click();
      await expect(sheet).toBeVisible({ timeout: 10_000 });
      // The edit-mode title confirms the sheet opened for an existing expense.
      await expect(page.getByText("ແກ້ໄຂຄ່າໃຊ້ຈ່າຍ")).toBeVisible({ timeout: 5_000 });

      const usdChip = page.getByTestId("currency-chip-USD");
      const lakChip = page.getByTestId("currency-chip-LAK");

      await expect(usdChip).toBeVisible({ timeout: 5_000 });
      await expect(usdChip).toHaveAttribute("aria-selected", "true");
      await expect(lakChip).toHaveAttribute("aria-selected", "false");

      // ── dismiss the sheet ─────────────────────────────────────────────────────
      // Use the X close button rather than Escape: in edit mode the amount
      // TextInput is auto-focused and consumes the Escape key before it
      // reaches the Modal's onRequestClose handler.
      await page.getByTestId("close-expense-sheet").click();
      await expect(sheet).toBeHidden({ timeout: 5_000 });

      // ── open expense B (LAK) ──────────────────────────────────────────────────
      await rowB.click();
      await expect(sheet).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText("ແກ້ໄຂຄ່າໃຊ້ຈ່າຍ")).toBeVisible({ timeout: 5_000 });

      // After switching to expense B (LAK), the LAK chip must now be selected and
      // the USD chip from expense A must NOT be — confirming the state was reset
      // on remount, not carried over.
      await expect(lakChip).toHaveAttribute("aria-selected", "true");
      await expect(usdChip).toHaveAttribute("aria-selected", "false");
    },
  );
});
