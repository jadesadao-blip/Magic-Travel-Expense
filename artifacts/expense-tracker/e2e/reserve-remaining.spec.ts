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
// A second reserve category — `isAdvanceCashCategory` also matches the "V."
// section prefix. Used for the mixed-currency collapse test.
const RESERVE_CATEGORY_V = "V. ເງິນແຮສຳຮອງ";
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

// Foreign-currency formatting mirrors summary.tsx `fmtOrig`:
//   getCurrencySymbol(cur) + Intl.NumberFormat("en-US", { max: 2, min: 0 })
// USD uses the "$" symbol and up to 2 decimals (trailing zeros trimmed).
function fmtUsd(val: number): string {
  return (
    "$" +
    new Intl.NumberFormat("en-US", {
      maximumFractionDigits: 2,
      minimumFractionDigits: 0,
    }).format(val)
  );
}

/**
 * Create a trip with the given categories and return its id. Trips are created
 * in DRAFT status; the summary page and the expense POST route both allow DRAFT.
 *
 * Categories may carry a non-LAK `currency`; the server snapshots the matching
 * rate from `exchangeRates` (rateSnapshot) so allocatedAmountLak = amount×rate.
 */
async function createTrip(
  page: Page,
  prefix: string,
  categories: Array<{
    categoryName: string;
    allocatedAmount: number;
    currency?: string;
  }>,
  exchangeRates: Array<{ currency: string; rate: number }> = [],
): Promise<number> {
  const res = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName: `${prefix} ${Date.now()}`,
    destination: "Vientiane",
    startDate: toIso(-10),
    endDate: toIso(10),
    baseCurrency: "LAK",
    exchangeRates,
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

      // The withdrawal summary card must render so we know the page loaded —
      // then the reserve card must be absent (guarded on
      // summary.reserveRemaining === null). Note: asserting on the
      // totalBudget TEXT is unreliable — the hidden PrintableReport also
      // contains it, and getByText().first() can resolve to that hidden node.
      await expect(page.getByTestId("withdrawal-summary-card")).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByTestId("reserve-remaining-card")).toHaveCount(0);
    } finally {
      try {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      } catch {
        // context may already be closed
      }
    }
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Test 4: foreign-currency (USD) reserve, under-spent → "ສົ່ງຄືນ" with the
  // USD headline amount plus the "≈ <kip>" approximation line.
  //
  // computeReserveRemaining's FCY branch derives an effective rate from
  // budgetLak / budgetOrig, then remainingOrig = remainingLak / rate:
  //   budget  $100 @ ₭20,000  → budgetLak 2,000,000
  //   spend   ₭500,000        → remainingLak 1,500,000 → remainingOrig $75
  // ───────────────────────────────────────────────────────────────────────────

  test("shows the USD headline and kip approximation when a USD reserve is under-spent", async ({
    page,
  }) => {
    const tripId = await createTrip(
      page,
      "Reserve USD Under E2E",
      [
        { categoryName: REGULAR_CATEGORY, allocatedAmount: 5_000_000 },
        {
          categoryName: RESERVE_CATEGORY,
          allocatedAmount: 100,
          currency: "USD",
        },
      ],
      [{ currency: "USD", rate: 20_000 }],
    );

    try {
      const ids = await getCategoryIdsByName(page, tripId);
      const reserveId = ids.get(RESERVE_CATEGORY)!;
      // Spend ₭500,000 of the ₭2,000,000 reserve → remaining ₭1,500,000 = $75.
      await addExpense(page, tripId, reserveId, 500_000, "ໃຊ້ເງິນແຮ USD");

      await page.goto(`/trips/${tripId}/summary`, {
        waitUntil: "domcontentloaded",
      });

      const card = page.getByTestId("reserve-remaining-card");
      await expect(card).toBeVisible({ timeout: 15_000 });
      await expect(card.getByText(t.tripSummary.reserveReturn)).toBeVisible();
      await expect(
        card.getByText(t.tripSummary.reserveShortfall),
      ).toHaveCount(0);

      // Headline is the FOREIGN-currency remaining, not kip.
      await expect(page.getByTestId("reserve-remaining-value")).toHaveText(
        fmtUsd(75),
      );
      // The ≈ kip approximation line accompanies the FCY headline.
      await expect(
        card.getByText(`≈ ${formatMoney(1_500_000)}`),
      ).toBeVisible();
      // The reserve-budget breakdown also renders in USD.
      await expect(card.getByText(fmtUsd(100), { exact: true })).toBeVisible();
      // Reserve spent stays in kip in the breakdown grid. exact:true so this
      // never substring-matches the "≈ 1,500,000 ₭" approximation line.
      await expect(
        card.getByText(formatMoney(500_000), { exact: true }),
      ).toBeVisible();
    } finally {
      try {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      } catch {
        // context may already be closed
      }
    }
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Test 5: foreign-currency (USD) reserve, over-spent → "ເງິນບໍ່ພໍ" with the
  // ABSOLUTE USD shortfall and the ≈ kip line (also absolute).
  //   budget  $100 @ ₭20,000  → budgetLak 2,000,000
  //   spend   ₭2,500,000      → remainingLak −500,000 → remainingOrig −$25
  // ───────────────────────────────────────────────────────────────────────────

  test("shows the absolute USD shortfall and kip approximation when a USD reserve is over-spent", async ({
    page,
  }) => {
    const tripId = await createTrip(
      page,
      "Reserve USD Over E2E",
      [
        { categoryName: REGULAR_CATEGORY, allocatedAmount: 5_000_000 },
        {
          categoryName: RESERVE_CATEGORY,
          allocatedAmount: 100,
          currency: "USD",
        },
      ],
      [{ currency: "USD", rate: 20_000 }],
    );

    try {
      const ids = await getCategoryIdsByName(page, tripId);
      const reserveId = ids.get(RESERVE_CATEGORY)!;
      // Spend ₭2,500,000 of the ₭2,000,000 reserve → remaining −₭500,000 = −$25.
      await addExpense(page, tripId, reserveId, 2_500_000, "ໃຊ້ເງິນແຮ USD ເກີນ");

      await page.goto(`/trips/${tripId}/summary`, {
        waitUntil: "domcontentloaded",
      });

      const card = page.getByTestId("reserve-remaining-card");
      await expect(card).toBeVisible({ timeout: 15_000 });
      await expect(card.getByText(t.tripSummary.reserveShortfall)).toBeVisible();
      await expect(card.getByText(t.tripSummary.reserveReturn)).toHaveCount(0);

      // Headline shows the ABSOLUTE foreign-currency shortfall.
      await expect(page.getByTestId("reserve-remaining-value")).toHaveText(
        fmtUsd(25),
      );
      // ≈ kip approximation is also the absolute value.
      await expect(card.getByText(`≈ ${formatMoney(500_000)}`)).toBeVisible();
    } finally {
      try {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      } catch {
        // context may already be closed
      }
    }
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Test 6: reserve categories in MIXED currencies (USD + LAK) collapse to LAK.
  // computeReserveRemaining sets currency="LAK" when reserve categories span
  // more than one currency, so the card renders the kip figure with NO ≈ line.
  //   "ເງິນແຮ"  $100 @ ₭20,000 → ₭2,000,000
  //   "V. …"    ₭1,000,000
  //   spend     ₭500,000       → remaining ₭2,500,000 (rendered as kip)
  // ───────────────────────────────────────────────────────────────────────────

  test("collapses to a kip figure without the approximation line when reserve currencies are mixed", async ({
    page,
  }) => {
    const tripId = await createTrip(
      page,
      "Reserve Mixed E2E",
      [
        { categoryName: REGULAR_CATEGORY, allocatedAmount: 5_000_000 },
        {
          categoryName: RESERVE_CATEGORY,
          allocatedAmount: 100,
          currency: "USD",
        },
        { categoryName: RESERVE_CATEGORY_V, allocatedAmount: 1_000_000 },
      ],
      [{ currency: "USD", rate: 20_000 }],
    );

    try {
      const ids = await getCategoryIdsByName(page, tripId);
      const reserveId = ids.get(RESERVE_CATEGORY)!;
      // Spend ₭500,000 of the combined ₭3,000,000 reserve → remaining ₭2,500,000.
      await addExpense(page, tripId, reserveId, 500_000, "ໃຊ້ເງິນແຮປະສົມ");

      await page.goto(`/trips/${tripId}/summary`, {
        waitUntil: "domcontentloaded",
      });

      const card = page.getByTestId("reserve-remaining-card");
      await expect(card).toBeVisible({ timeout: 15_000 });
      await expect(card.getByText(t.tripSummary.reserveReturn)).toBeVisible();

      // Mixed currencies → the headline falls back to kip…
      await expect(page.getByTestId("reserve-remaining-value")).toHaveText(
        formatMoney(2_500_000),
      );
      // …and the ≈ approximation line must NOT render (fcy === false).
      await expect(card.getByText(/≈/)).toHaveCount(0);
      // No dollar amount anywhere in the card either.
      await expect(card.getByText(/\$/)).toHaveCount(0);
    } finally {
      try {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      } catch {
        // context may already be closed
      }
    }
  });
});
