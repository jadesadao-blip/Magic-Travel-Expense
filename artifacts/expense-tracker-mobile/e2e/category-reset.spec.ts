import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { toIso, checkMetroAvailable } from './helpers';

/**
 * E2E coverage for category-chip reset in AddExpenseSheet when switching
 * between expense rows on the mobile app.
 *
 * Regression guard: the sheet's categoryId state is initialised from
 * expense.categoryId when the component mounts. Because the edit sheet is
 * conditionally rendered (`editingExpense && <AddExpenseSheet …/>`), it
 * unmounts when closed and remounts with fresh state for the next expense.
 * This test confirms that opening expense B after expense A always shows
 * expense B's category — never a stale remnant of expense A's category.
 *
 * Flow
 *   sign in
 *   → seed trip (with one named category) + two expenses via API
 *      – expense A  : assigned to the named category
 *      – expense B  : no category (null / "ທົ່ວໄປ")
 *   → navigate to trip detail
 *   → click expense A row → sheet opens in edit mode
 *      – assert named-category chip  : aria-selected="true"
 *      – assert ທົ່ວໄປ chip          : aria-selected="false"
 *   → dismiss sheet (close button)
 *   → click expense B row → sheet opens in edit mode
 *      – assert ທົ່ວໄປ chip          : aria-selected="true"   (reset worked)
 *      – assert named-category chip  : aria-selected="false"  (no stale state)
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
  categoryId: number;
  expenseIdA: number;
  expenseIdB: number;
}

/**
 * Create a trip that has one named category, then create two expenses:
 *   – expense A is assigned to that category
 *   – expense B has no category (null)
 *
 * Returns the IDs needed to drive the test assertions.
 */
async function seedData(page: Page, token: string): Promise<SeedResult> {
  const tripName = `Mobile Category Reset E2E ${Date.now()}`;

  // ── 1. create trip with one category ──────────────────────────────────────
  const tripRes = await page.evaluate(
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
          categories: [{ categoryName: "ອາຫານ", allocatedAmount: 500_000 }],
        }),
      });
      if (!res.ok) throw new Error(`POST /api/trips failed: ${res.status}`);
      const json = (await res.json()) as { id: number };
      return json.id;
    },
    { token, apiOrigin: API_ORIGIN, tripName, startDate: toIso(-5), endDate: toIso(5) },
  );

  const tripId = tripRes;

  // ── 2. fetch the trip to obtain the seeded category's id ──────────────────
  const categoryId = await page.evaluate(
    async ({ token, apiOrigin, tripId }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`GET /api/trips/${tripId} failed: ${res.status}`);
      const json = (await res.json()) as {
        categories: Array<{ id: number; categoryName: string }>;
      };
      const cat = json.categories.find((c) => c.categoryName === "ອາຫານ");
      if (!cat) throw new Error("Category 'ອາຫານ' not found in trip response");
      return cat.id;
    },
    { token, apiOrigin: API_ORIGIN, tripId },
  );

  // ── 3. create expense A — assigned to the named category ──────────────────
  const expenseIdA = await page.evaluate(
    async ({ token, apiOrigin, tripId, categoryId, expenseDate }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/expenses`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description: `Expense A ${Date.now()}`,
          expenseDate,
          amountPaid: 50_000,
          currency: "LAK",
          exchangeRate: 1,
          categoryId,
          isNoBill: false,
        }),
      });
      if (!res.ok)
        throw new Error(`POST expenses for tripId=${tripId} failed: ${res.status}`);
      const json = (await res.json()) as { id: number };
      return json.id;
    },
    { token, apiOrigin: API_ORIGIN, tripId, categoryId, expenseDate: toIso(0) },
  );

  // ── 4. create expense B — no category (null) ──────────────────────────────
  const expenseIdB = await page.evaluate(
    async ({ token, apiOrigin, tripId, expenseDate }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/expenses`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description: `Expense B ${Date.now()}`,
          expenseDate,
          amountPaid: 25_000,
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

  return { tripId, categoryId, expenseIdA, expenseIdB };
}

// ---------------------------------------------------------------------------
// Shared session
// ---------------------------------------------------------------------------

const STORAGE_STATE_PATH = "/tmp/mobile-category-reset-storageState.json";

let sharedToken = "";
let metroAvailable = false;

test.describe("Category Chip Reset", () => {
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
    "category chip resets correctly when switching from expense A (with category) to expense B (no category)",
    async ({ page }) => {
      const { tripId, categoryId, expenseIdA, expenseIdB } = await seedData(
        page,
        sharedToken,
      );

      // Navigate to the trip detail screen.
      await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

      const rowA = page.getByTestId(`expense-row-${expenseIdA}`);
      const rowB = page.getByTestId(`expense-row-${expenseIdB}`);
      const sheet = page.getByTestId("add-expense-sheet");

      await expect(rowA).toBeVisible({ timeout: 20_000 });
      await expect(rowB).toBeVisible({ timeout: 10_000 });

      // ── open expense A ────────────────────────────────────────────────────────
      await rowA.click();
      await expect(sheet).toBeVisible({ timeout: 10_000 });
      // The edit-mode title confirms the sheet opened for an existing expense.
      await expect(page.getByText("ແກ້ໄຂຄ່າໃຊ້ຈ່າຍ")).toBeVisible({ timeout: 5_000 });

      // The named-category chip must be selected; the null chip must not be.
      const catChipA = page.getByTestId(`category-chip-${categoryId}`);
      const nullChip = page.getByTestId("category-chip-null");

      await expect(catChipA).toBeVisible({ timeout: 5_000 });
      await expect(catChipA).toHaveAttribute("aria-selected", "true");
      await expect(nullChip).toHaveAttribute("aria-selected", "false");

      // ── dismiss the sheet ─────────────────────────────────────────────────────
      await page.getByTestId("close-expense-sheet").click();
      await expect(sheet).toBeHidden({ timeout: 5_000 });

      // ── open expense B ────────────────────────────────────────────────────────
      await rowB.click();
      await expect(sheet).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText("ແກ້ໄຂຄ່າໃຊ້ຈ່າຍ")).toBeVisible({ timeout: 5_000 });

      // After switching to expense B (no category), the null "ທົ່ວໄປ" chip must
      // now be selected and the named-category chip from expense A must NOT be —
      // confirming the state was reset on remount, not carried over.
      await expect(nullChip).toHaveAttribute("aria-selected", "true");
      await expect(catChipA).toHaveAttribute("aria-selected", "false");
    },
  );
});
