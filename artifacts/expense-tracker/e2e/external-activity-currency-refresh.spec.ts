import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";

/**
 * E2E coverage for the per-activity foreign-currency chips on the external
 * trip detail page (artifacts/expense-tracker/src/pages/external/detail.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The per-activity currency breakdown chips are derived purely client-side from
 * the fetched `expenses` array.  If cache invalidation fires correctly after an
 * edit or delete, the component re-reads the updated array and the chips
 * refresh.  If invalidation is broken the chips silently show stale totals
 * (or a deleted expense still appears).  Nothing was verifying this path.
 *
 * Strategy
 * --------
 * We sign in as a regular employee once (beforeAll, saved to storageState),
 * then per-test we:
 *   1. Intercept GET /api/me to return isExternal:true so the app renders the
 *      external shell instead of the employee dashboard.
 *   2. Intercept GET /api/external/trips/:id with a mutable closure variable
 *      (`currentExpenses`) so each refetch returns the latest state.
 *   3. Intercept DELETE or PATCH /api/external/expenses/:id to update the
 *      closure and return a success response.
 *   4. Perform the UI action (delete button / edit modal save) and assert the
 *      chip strip reflects the new state.
 *
 * After each mutation the component calls refresh() → invalidateQueries →
 * refetch.  Because our GET mock reads the mutable closure, the second fetch
 * returns the post-mutation data — exactly as production behaves.
 *
 * Covered
 *   ✓ chip appears for a non-LAK expense linked to an activity on initial load
 *   ✓ chip disappears after the expense is deleted
 *   ✓ chip updates its amount after the expense is edited to a new amount
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "ext-activity-currency-refresh-clerk-state.json",
);

/** Fake trip ID guaranteed not to exist in the seeded DB. */
const TRIP_ID = 55_555;
const ACTIVITY_ID = 1;
const EXPENSE_ID = 301;

/** External user stub — makes the app render the external shell. */
const EXTERNAL_USER = {
  id: 1,
  fullName: "External Refresh E2E",
  department: "ບຸກຄົນພາຍນອກ",
  isExternal: true,
  status: "ACTIVE",
  needsProfileUpdate: false,
  role: "EMPLOYEE",
};

function makeActivity(actualLak: number) {
  return {
    id: ACTIVITY_ID,
    tripId: TRIP_ID,
    name: "ຄ່າລົດ", // i18n-data
    plannedAmount: 4_000_000,
    actualLak,
    dayNumber: null,
  };
}

function makeExpense(amountPaid: number) {
  return {
    id: EXPENSE_ID,
    tripId: TRIP_ID,
    activityId: ACTIVITY_ID,
    activityName: "ຄ່າລົດ", // i18n-data
    category: "Transport",
    expenseDate: "2026-06-01",
    amountPaid,
    currency: "USD",
    exchangeRate: 20_000,
    amountLak: amountPaid * 20_000,
    remark: null,
    attachments: [],
  };
}

function makeTripPayload(expenses: ReturnType<typeof makeExpense>[]) {
  const totalLak = expenses.reduce((s, e) => s + e.amountLak, 0);
  return {
    trip: {
      id: TRIP_ID,
      tripName: "Activity Currency Refresh Test",
      destination: "Bangkok",
      startDate: "2026-06-01",
      endDate: "2026-06-05",
      baseCurrency: "LAK",
      exchangeRates: [{ currency: "USD", rate: 20_000 }],
      permission: "EDIT",
      isOwner: true,
    },
    activities: [makeActivity(totalLak)],
    expenses,
    summary: {
      plannedTotal: 5_000_000,
      actualTotal: totalLak,
      byActivity: [],
      byCategory: [],
      currencyTotals: [],
    },
  };
}

/** Wire the user + list intercepts that every test needs. */
async function setupCommonMocks(page: Parameters<typeof signInAs>[0]) {
  await page.route("**/api/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(EXTERNAL_USER),
    }),
  );

  await page.route("**/api/external/trips", (route) => {
    if (route.request().method() !== "GET") {
      route.continue();
      return;
    }
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([]),
    });
  });
}

/** Navigate to the detail page and wait for the trip title to appear. */
async function openDetailPage(page: Parameters<typeof signInAs>[0]) {
  await page.goto(`/external/trips/${TRIP_ID}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Activity Currency Refresh Test")).toBeVisible({
    timeout: 20_000,
  });
}

test.describe("External trip detail: per-activity currency chip refresh (web)", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const page = await ctx.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  // ── initial render ─────────────────────────────────────────────────────────

  test("USD chip appears under the activity when a linked USD expense exists", async ({
    page,
  }) => {
    await setupCommonMocks(page);

    const expenses = [makeExpense(50)];

    await page.route(`**/api/external/trips/${TRIP_ID}`, (route) => {
      if (route.request().method() !== "GET") {
        route.continue();
        return;
      }
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(makeTripPayload(expenses)),
      });
    });

    await openDetailPage(page);

    // The activity row should contain a "USD 50" chip.
    const activityRow = page.getByTestId(`row-activity-${ACTIVITY_ID}`);
    await expect(activityRow.getByText("USD 50")).toBeVisible({ timeout: 5_000 });
  });

  // ── delete ─────────────────────────────────────────────────────────────────

  test("chip disappears after the linked expense is deleted", async ({ page }) => {
    // Mutable state — starts with one USD 50 expense; DELETE clears it.
    let currentExpenses = [makeExpense(50)];

    await setupCommonMocks(page);

    // GET: always reads the current mutable store.
    await page.route(`**/api/external/trips/${TRIP_ID}`, (route) => {
      if (route.request().method() !== "GET") {
        route.continue();
        return;
      }
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(makeTripPayload(currentExpenses)),
      });
    });

    // DELETE: remove the expense from the store and return 200.
    await page.route(`**/api/external/expenses/${EXPENSE_ID}`, (route) => {
      if (route.request().method() === "DELETE") {
        currentExpenses = [];
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({}),
        });
        return;
      }
      route.continue();
    });

    await openDetailPage(page);

    // Chip is present before deletion.
    const activityRow = page.getByTestId(`row-activity-${ACTIVITY_ID}`);
    await expect(activityRow.getByText("USD 50")).toBeVisible({ timeout: 5_000 });

    // Auto-confirm the browser confirm() dialog.
    await page.evaluate(() => {
      (window as unknown as { confirm: () => boolean }).confirm = () => true;
    });

    // Click delete on the expense row.
    await page.getByTestId(`button-delete-expense-${EXPENSE_ID}`).click();

    // After deletion + query invalidation + refetch, the chip must be gone.
    await expect(activityRow.getByText("USD 50")).not.toBeVisible({
      timeout: 10_000,
    });
    // The chip container for this activity must now be empty.
    const chip = activityRow.locator("span.rounded-full");
    await expect(chip).toHaveCount(0, { timeout: 5_000 });
  });

  // ── edit ──────────────────────────────────────────────────────────────────

  test("chip updates to the new amount after the linked expense is edited", async ({
    page,
  }) => {
    // Mutable state — starts at USD 50; PATCH changes it to USD 120.
    let currentExpenses = [makeExpense(50)];

    await setupCommonMocks(page);

    // GET: always reads the current mutable store.
    await page.route(`**/api/external/trips/${TRIP_ID}`, (route) => {
      if (route.request().method() !== "GET") {
        route.continue();
        return;
      }
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(makeTripPayload(currentExpenses)),
      });
    });

    // PATCH: update the expense store to USD 120 and respond with the new row.
    await page.route(`**/api/external/expenses/${EXPENSE_ID}`, (route) => {
      if (route.request().method() === "PATCH") {
        currentExpenses = [makeExpense(120)];
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(currentExpenses[0]),
        });
        return;
      }
      route.continue();
    });

    await openDetailPage(page);

    // Initial chip: USD 50.
    const activityRow = page.getByTestId(`row-activity-${ACTIVITY_ID}`);
    await expect(activityRow.getByText("USD 50")).toBeVisible({ timeout: 5_000 });

    // Open the edit modal for the expense.
    await page.getByTestId(`button-edit-expense-${EXPENSE_ID}`).click();

    // Wait for the expense amount field (pre-populated by the modal).
    await expect(page.getByTestId("input-external-amount")).toBeVisible({
      timeout: 5_000,
    });

    // Change the amount to 120.
    await page.getByTestId("input-external-amount").fill("120");

    // Save — triggers PATCH → refresh() → invalidation → refetch.
    await page.getByTestId("button-external-save-expense").click();

    // Chip must now show the updated amount.
    await expect(activityRow.getByText("USD 120")).toBeVisible({
      timeout: 10_000,
    });
    // Old chip value must be gone.
    await expect(activityRow.getByText("USD 50")).not.toBeVisible();
  });
});
