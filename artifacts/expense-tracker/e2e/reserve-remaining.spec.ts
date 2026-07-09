import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, toIso } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage for the auto-derived "reserve remaining" figure on the trip
 * summary page (`/trips/:id/summary`).
 *
 * Task #64 replaced the old advance-cash disbursements feature with a single
 * number: reserve budget (the one-time `ເງິນແຮ` / `V.`-prefixed category
 * allocation) minus reserve actual spend. It renders in a dedicated card:
 *
 *   - Positive remaining → "ສົ່ງຄືນ" (reserveReturn) label, success styling.
 *   - Negative remaining → "ເງິນບໍ່ພໍ" (reserveShortfall) label, warning styling.
 *   - No reserve category at all → the card is hidden entirely (NOT shown as ₭0).
 *
 * `computeReserveRemaining` (api-server/src/lib/advanceCash.ts) returns `null`
 * when a trip has no reserve category, and the summary page guards the card on
 * `summary.reserveRemaining` being truthy (summary.tsx ~302).
 *
 * The card exposes two stable testids:
 *   - `reserve-remaining-card`  — the whole card container.
 *   - `reserve-remaining-value` — the large headline amount (absolute value).
 *
 * The label copy is sourced from the i18n catalog (`t.tripSummary.reserveReturn`
 * / `t.tripSummary.reserveShortfall`) so a wording change updates both the UI and
 * these assertions in lockstep.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation. A single sign-in is
 * performed in beforeAll and saved as a Playwright storageState snapshot; all
 * tests reuse that snapshot. The DEV quick-login guard is also checked in
 * beforeAll — the suite is skipped entirely if the DEV panel is absent
 * (non-dev / production build).
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "reserve-remaining-clerk-state.json",
);

// Reserve category name that `isAdvanceCashCategory` matches exactly.
const RESERVE_CATEGORY = "ເງິນແຮ";
// A regular, non-reserve category so trips still have ordinary spend.
const REGULAR_CATEGORY = "ອາຫານ";

// LAK money formatting mirrors summary.tsx `formatMoney`:
//   Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }) + " ₭"
function formatMoney(val: number): string {
  return (
    new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(val) +
    " ₭"
  );
}

/**
 * Create a trip with the given categories and return its id. Trips are created
 * in DRAFT status; the summary page and the expense POST route both allow DRAFT.
 */
async function createTrip(
  page: Page,
  prefix: string,
  categories: Array<{ categoryName: string; allocatedAmount: number }>,
): Promise<number> {
  const res = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName: `${prefix} ${Date.now()}`,
    destination: "Vientiane",
    startDate: toIso(-10),
    endDate: toIso(10),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories,
  });
  expect(res.status).toBe(201);
  return res.json!.id;
}

/** Return a map of category name → category id for the trip. */
async function getCategoryIdsByName(
  page: Page,
  tripId: number,
): Promise<Map<string, number>> {
  const res = await apiFetch<{
    categories: Array<{ id: number; categoryName: string }>;
  }>(page, "GET", `/trips/${tripId}`);
  expect(res.status).toBe(200);
  return new Map(res.json!.categories.map((c) => [c.categoryName, c.id]));
}

/** POST a LAK expense attributed to a specific category. */
async function addExpense(
  page: Page,
  tripId: number,
  categoryId: number,
  amount: number,
  description: string,
): Promise<void> {
  const res = await apiFetch(page, "POST", `/trips/${tripId}/expenses`, {
    expenseDate: toIso(0),
    description,
    amountPaid: amount,
    currency: "LAK",
    exchangeRate: 1,
    categoryId,
  });
  expect(res.status).toBe(201);
}

test.describe("Reserve remaining figure on trip summary", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    // DEV-only guard — skip on production bundles.
    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const page = await context.newPage();
    await page.goto("/sign-in", { waitUntil: "domcontentloaded" });
    const devPanelVisible = await page
      .getByText(/DEV ·/)
      .waitFor({ state: "visible", timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    if (!devPanelVisible) {
      await context.close();
      test.skip(true, "DEV quick-login panel not rendered — non-dev build.");
      return;
    }
    await signInAs(page, EMPLOYEE_EMAIL);
    // Ensure profile is complete so the app never redirects to /onboarding.
    await apiFetch(page, "PATCH", "/me", { department: "Finance" });
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Test 1: under-spent reserve → "ສົ່ງຄືນ" (return) with positive amount.
  // ───────────────────────────────────────────────────────────────────────────

  test("shows the reserve-to-return label and amount when the reserve is under-spent", async ({
    page,
  }) => {
    const tripId = await createTrip(page, "Reserve Under E2E", [
      { categoryName: REGULAR_CATEGORY, allocatedAmount: 5_000_000 },
      { categoryName: RESERVE_CATEGORY, allocatedAmount: 2_000_000 },
    ]);

    try {
      const ids = await getCategoryIdsByName(page, tripId);
      const reserveId = ids.get(RESERVE_CATEGORY)!;
      // Spend 500,000 of a 2,000,000 reserve → remaining +1,500,000.
      await addExpense(page, tripId, reserveId, 500_000, "ໃຊ້ເງິນແຮ");

      await page.goto(`/trips/${tripId}/summary`, {
        waitUntil: "domcontentloaded",
      });

      const card = page.getByTestId("reserve-remaining-card");
      await expect(card).toBeVisible({ timeout: 15_000 });
      await expect(card.getByText(t.tripSummary.reserveReturn)).toBeVisible();
      await expect(
        card.getByText(t.tripSummary.reserveShortfall),
      ).toHaveCount(0);

      await expect(page.getByTestId("reserve-remaining-value")).toHaveText(
        formatMoney(1_500_000),
      );
    } finally {
      try {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      } catch {
        // context may already be closed
      }
    }
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Test 2: over-spent reserve → "ເງິນບໍ່ພໍ" (shortfall) with the absolute amount.
  // ───────────────────────────────────────────────────────────────────────────

  test("shows the reserve-shortfall label and absolute amount when the reserve is over-spent", async ({
    page,
  }) => {
    const tripId = await createTrip(page, "Reserve Over E2E", [
      { categoryName: REGULAR_CATEGORY, allocatedAmount: 5_000_000 },
      { categoryName: RESERVE_CATEGORY, allocatedAmount: 1_000_000 },
    ]);

    try {
      const ids = await getCategoryIdsByName(page, tripId);
      const reserveId = ids.get(RESERVE_CATEGORY)!;
      // Spend 1,500,000 of a 1,000,000 reserve → remaining −500,000.
      await addExpense(page, tripId, reserveId, 1_500_000, "ໃຊ້ເງິນແຮເກີນ");

      await page.goto(`/trips/${tripId}/summary`, {
        waitUntil: "domcontentloaded",
      });

      const card = page.getByTestId("reserve-remaining-card");
      await expect(card).toBeVisible({ timeout: 15_000 });
      await expect(card.getByText(t.tripSummary.reserveShortfall)).toBeVisible();
      await expect(card.getByText(t.tripSummary.reserveReturn)).toHaveCount(0);

      // The headline shows the ABSOLUTE remaining, not the signed value.
      await expect(page.getByTestId("reserve-remaining-value")).toHaveText(
        formatMoney(500_000),
      );
    } finally {
      try {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      } catch {
        // context may already be closed
      }
    }
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Test 3: no reserve category → the card is hidden entirely (not shown as ₭0).
  // ───────────────────────────────────────────────────────────────────────────

  test("hides the reserve-remaining card when the trip has no reserve category", async ({
    page,
  }) => {
    const tripId = await createTrip(page, "Reserve None E2E", [
      { categoryName: REGULAR_CATEGORY, allocatedAmount: 5_000_000 },
    ]);

    try {
      const ids = await getCategoryIdsByName(page, tripId);
      const regularId = ids.get(REGULAR_CATEGORY)!;
      await addExpense(page, tripId, regularId, 750_000, "ຄ່າອາຫານ");

      await page.goto(`/trips/${tripId}/summary`, {
        waitUntil: "domcontentloaded",
      });

      // The total budget card must render so we know the page loaded — then the
      // reserve card must be absent (guarded on summary.reserveRemaining === null).
      await expect(
        page.getByText(t.tripSummary.totalBudget).first(),
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("reserve-remaining-card")).toHaveCount(0);
    } finally {
      try {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      } catch {
        // context may already be closed
      }
    }
  });
});
