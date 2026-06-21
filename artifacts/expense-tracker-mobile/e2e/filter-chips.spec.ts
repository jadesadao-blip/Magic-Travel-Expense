import { test, expect, type Page } from "@playwright/test";
import { toIso, describeMetroOnly } from "./helpers";

/**
 * E2E coverage for the filter chip bar on the TripsScreen home page.
 *
 * These tests run against the Expo Metro dev server (the mobile app's web
 * rendering via react-native-web). They are skipped automatically when Metro
 * is not running (see `describeMetroOnly`).
 *
 * Chips under test (FILTERS constant in index.tsx):
 *   filter-chip-all          — ທັງໝົດ        shows every trip
 *   filter-chip-active       — ກຳລັງເດີນທາງ  status === "ACTIVE"
 *   filter-chip-submitted    — ລໍຖ້າອະນຸມັດ  status === "SUBMITTED"
 *   filter-chip-cleared      — ສະສາງສຳເລັດ   status === "CLEARED"
 *   filter-chip-rejected     — ຕ້ອງແກ້ໄຂ     status === "REJECTED"
 *   filter-chip-over_budget  — ເກີນງົບ        hasOverBudget === true
 *
 * testIDs used (added to index.tsx Pressable components):
 *   filter-chip-{value.toLowerCase()}   — each chip Pressable
 *   trip-card-{id}                       — each TripCard Pressable
 *
 * The home screen is at "/" (Expo Router tabs index route). Tests navigate
 * there after seeding trips via the API, then tap each chip and assert that
 * the relevant trip card testID is visible or hidden.
 *
 * Status seeding strategy:
 *   ACTIVE    → POST /trips then POST /trips/:id/status { status: "ACTIVE" }
 *   SUBMITTED → DRAFT → ACTIVE → SUBMITTED (two status transitions)
 *   CLEARED / REJECTED → not reachable as a plain employee; tests for those
 *               chips assert that seeded ACTIVE/SUBMITTED cards are NOT shown
 *               (proving the filter is wired correctly), and check the empty
 *               state when the result set is empty.
 *   OVER_BUDGET → trip with category budget 50 000 LAK + expense 100 000 LAK;
 *               the server derives hasOverBudget:true automatically.
 *
 * Run locally:
 *   E2E_BASE_URL=http://localhost:8082 pnpm --filter @workspace/expense-tracker-mobile test:e2e
 */

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

// ---------------------------------------------------------------------------
// Seed / teardown helpers
// ---------------------------------------------------------------------------

async function seedTrip(
  page: Page,
  token: string,
  tripName: string,
  withCategory = false,
): Promise<{ tripId: number; categoryId: number | null }> {
  const today = toIso(0);
  return page.evaluate(
    async ({ token, apiOrigin, tripName, today, withCategory }) => {
      const res = await fetch(`${apiOrigin}/api/trips`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tripName,
          destination: "Vientiane",
          startDate: today,
          endDate: today,
          baseCurrency: "LAK",
          exchangeRates: [],
          categories: withCategory
            ? [{ categoryName: "ອາຫານ", allocatedAmount: 50_000, currency: "LAK" }]
            : [],
        }),
      });
      if (!res.ok) throw new Error(`POST /api/trips failed: ${res.status}`);
      const json = (await res.json()) as {
        id: number;
        categories: Array<{ id: number }>;
      };
      return {
        tripId: json.id,
        categoryId: withCategory ? json.categories[0].id : null,
      };
    },
    { token, apiOrigin: API_ORIGIN, tripName, today, withCategory },
  );
}

async function advanceStatus(
  page: Page,
  token: string,
  tripId: number,
  status: string,
): Promise<void> {
  await page.evaluate(
    async ({ token, apiOrigin, tripId, status }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/status`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status }),
      });
      if (!res.ok)
        throw new Error(
          `POST /api/trips/${tripId}/status → ${status} failed: ${res.status}`,
        );
    },
    { token, apiOrigin: API_ORIGIN, tripId, status },
  );
}

async function seedExpense(
  page: Page,
  token: string,
  tripId: number,
  categoryId: number,
  amountPaid: number,
): Promise<void> {
  const today = toIso(0);
  await page.evaluate(
    async ({ token, apiOrigin, tripId, categoryId, amountPaid, today }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/expenses`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description: "Filter chip e2e expense",
          expenseDate: today,
          amountPaid,
          currency: "LAK",
          exchangeRate: 1,
          isNoBill: false,
          categoryId,
        }),
      });
      if (!res.ok)
        throw new Error(
          `POST /api/trips/${tripId}/expenses failed: ${res.status}`,
        );
    },
    { token, apiOrigin: API_ORIGIN, tripId, categoryId, amountPaid, today },
  );
}

async function deleteTrip(
  page: Page,
  token: string,
  tripId: number,
): Promise<void> {
  await page.evaluate(
    async ({ token, apiOrigin, tripId }) => {
      await fetch(`${apiOrigin}/api/trips/${tripId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
    },
    { token, apiOrigin: API_ORIGIN, tripId },
  );
}

/**
 * Navigate to the Expo home screen (trips list) and wait for it to settle.
 * The home screen is the tabs index at "/".
 */
async function gotoHome(page: Page): Promise<void> {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  // Wait for at least the ALL chip to be present, confirming the screen loaded.
  await expect(page.getByTestId("filter-chip-all")).toBeVisible({
    timeout: 20_000,
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describeMetroOnly("Filter chips — TripsScreen", (ctx) => {
  // --------------------------------------------------------------------------
  // ALL chip — shows every trip regardless of status
  // --------------------------------------------------------------------------

  test("ALL chip shows trips with different statuses", async ({ page }) => {
    const suffix = Date.now();
    const { tripId: activeId } = await seedTrip(
      page,
      ctx.token,
      `FilterAll-Active-${suffix}`,
    );
    await advanceStatus(page, ctx.token, activeId, "ACTIVE");

    const { tripId: submittedId } = await seedTrip(
      page,
      ctx.token,
      `FilterAll-Submitted-${suffix}`,
    );
    await advanceStatus(page, ctx.token, submittedId, "ACTIVE");
    await advanceStatus(page, ctx.token, submittedId, "SUBMITTED");

    try {
      await gotoHome(page);

      // ALL is the default selected chip — tap it explicitly to be certain.
      await page.getByTestId("filter-chip-all").click();

      await expect(page.getByTestId(`trip-card-${activeId}`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByTestId(`trip-card-${submittedId}`)).toBeVisible({
        timeout: 5_000,
      });
    } finally {
      await deleteTrip(page, ctx.token, activeId);
      await deleteTrip(page, ctx.token, submittedId);
    }
  });

  // --------------------------------------------------------------------------
  // ACTIVE chip — shows only trips with status === "ACTIVE"
  // --------------------------------------------------------------------------

  test("ACTIVE chip shows ACTIVE trips and hides SUBMITTED trips", async ({
    page,
  }) => {
    const suffix = Date.now();
    const { tripId: activeId } = await seedTrip(
      page,
      ctx.token,
      `FilterActive-Active-${suffix}`,
    );
    await advanceStatus(page, ctx.token, activeId, "ACTIVE");

    const { tripId: submittedId } = await seedTrip(
      page,
      ctx.token,
      `FilterActive-Submitted-${suffix}`,
    );
    await advanceStatus(page, ctx.token, submittedId, "ACTIVE");
    await advanceStatus(page, ctx.token, submittedId, "SUBMITTED");

    try {
      await gotoHome(page);
      await page.getByTestId("filter-chip-active").click();

      // ACTIVE trip should be visible.
      await expect(page.getByTestId(`trip-card-${activeId}`)).toBeVisible({
        timeout: 15_000,
      });
      // SUBMITTED trip must not appear in the ACTIVE filter.
      await expect(page.getByTestId(`trip-card-${submittedId}`)).toBeHidden({
        timeout: 5_000,
      });
    } finally {
      await deleteTrip(page, ctx.token, activeId);
      await deleteTrip(page, ctx.token, submittedId);
    }
  });

  // --------------------------------------------------------------------------
  // SUBMITTED chip — shows only trips with status === "SUBMITTED"
  // --------------------------------------------------------------------------

  test("SUBMITTED chip shows SUBMITTED trips and hides ACTIVE trips", async ({
    page,
  }) => {
    const suffix = Date.now();
    const { tripId: activeId } = await seedTrip(
      page,
      ctx.token,
      `FilterSubmitted-Active-${suffix}`,
    );
    await advanceStatus(page, ctx.token, activeId, "ACTIVE");

    const { tripId: submittedId } = await seedTrip(
      page,
      ctx.token,
      `FilterSubmitted-Submitted-${suffix}`,
    );
    await advanceStatus(page, ctx.token, submittedId, "ACTIVE");
    await advanceStatus(page, ctx.token, submittedId, "SUBMITTED");

    try {
      await gotoHome(page);
      await page.getByTestId("filter-chip-submitted").click();

      // SUBMITTED trip must be visible.
      await expect(page.getByTestId(`trip-card-${submittedId}`)).toBeVisible({
        timeout: 15_000,
      });
      // ACTIVE trip must not appear in the SUBMITTED filter.
      await expect(page.getByTestId(`trip-card-${activeId}`)).toBeHidden({
        timeout: 5_000,
      });
    } finally {
      await deleteTrip(page, ctx.token, activeId);
      await deleteTrip(page, ctx.token, submittedId);
    }
  });

  // --------------------------------------------------------------------------
  // CLEARED chip — trips with status "CLEARED" require finance approval and
  // cannot be directly seeded by a plain employee.  The test verifies that:
  //   (a) an ACTIVE trip seeded here does NOT appear under the CLEARED filter
  //       (confirming the filter is wired to the data layer correctly), and
  //   (b) when the filtered result is empty, the empty-state is shown.
  // --------------------------------------------------------------------------

  test("CLEARED chip hides ACTIVE trips (and shows empty state when none cleared)", async ({
    page,
  }) => {
    const suffix = Date.now();
    const { tripId: activeId } = await seedTrip(
      page,
      ctx.token,
      `FilterCleared-Active-${suffix}`,
    );
    await advanceStatus(page, ctx.token, activeId, "ACTIVE");

    try {
      await gotoHome(page);
      await page.getByTestId("filter-chip-cleared").click();

      // The seeded ACTIVE trip must not appear under the CLEARED filter.
      await expect(page.getByTestId(`trip-card-${activeId}`)).toBeHidden({
        timeout: 10_000,
      });

      // If no cleared trips exist for this user, the empty state should render.
      const anyCard = page.locator('[data-testid^="trip-card-"]');
      const cardCount = await anyCard.count();
      if (cardCount === 0) {
        await expect(page.getByText("ຍັງບໍ່ມີການເດີນທາງ")).toBeVisible({
          timeout: 5_000,
        });
      }
    } finally {
      await deleteTrip(page, ctx.token, activeId);
    }
  });

  // --------------------------------------------------------------------------
  // REJECTED chip — same rationale as CLEARED: can't seed REJECTED as employee.
  // --------------------------------------------------------------------------

  test("REJECTED chip hides ACTIVE trips (and shows empty state when none rejected)", async ({
    page,
  }) => {
    const suffix = Date.now();
    const { tripId: activeId } = await seedTrip(
      page,
      ctx.token,
      `FilterRejected-Active-${suffix}`,
    );
    await advanceStatus(page, ctx.token, activeId, "ACTIVE");

    try {
      await gotoHome(page);
      await page.getByTestId("filter-chip-rejected").click();

      // The seeded ACTIVE trip must not appear under the REJECTED filter.
      await expect(page.getByTestId(`trip-card-${activeId}`)).toBeHidden({
        timeout: 10_000,
      });

      // If no rejected trips exist, the empty state should render.
      const anyCard = page.locator('[data-testid^="trip-card-"]');
      const cardCount = await anyCard.count();
      if (cardCount === 0) {
        await expect(page.getByText("ຍັງບໍ່ມີການເດີນທາງ")).toBeVisible({
          timeout: 5_000,
        });
      }
    } finally {
      await deleteTrip(page, ctx.token, activeId);
    }
  });

  // --------------------------------------------------------------------------
  // OVER_BUDGET chip — trips where hasOverBudget === true
  //
  // Seeding: create a trip with a 50 000 LAK category budget, then add an
  // expense of 100 000 LAK against that category.  The server derives
  // hasOverBudget:true automatically and includes it in the list response.
  // --------------------------------------------------------------------------

  test("OVER_BUDGET chip shows trips with hasOverBudget:true and hides non-over-budget trips", async ({
    page,
  }) => {
    const suffix = Date.now();

    // Over-budget trip: category budget 50 000 LAK, expense 100 000 LAK.
    const { tripId: overBudgetId, categoryId } = await seedTrip(
      page,
      ctx.token,
      `FilterOverBudget-Over-${suffix}`,
      true,
    );
    await seedExpense(page, ctx.token, overBudgetId, categoryId!, 100_000);

    // Normal ACTIVE trip: no expense added, well within any implicit budget.
    const { tripId: normalId } = await seedTrip(
      page,
      ctx.token,
      `FilterOverBudget-Normal-${suffix}`,
    );
    await advanceStatus(page, ctx.token, normalId, "ACTIVE");

    try {
      await gotoHome(page);
      await page.getByTestId("filter-chip-over_budget").click();

      // Over-budget trip must be visible.
      await expect(page.getByTestId(`trip-card-${overBudgetId}`)).toBeVisible({
        timeout: 15_000,
      });

      // The normal ACTIVE trip (no over-budget category) must not appear.
      await expect(page.getByTestId(`trip-card-${normalId}`)).toBeHidden({
        timeout: 5_000,
      });
    } finally {
      await deleteTrip(page, ctx.token, overBudgetId);
      await deleteTrip(page, ctx.token, normalId);
    }
  });
});
