import { test, expect } from "@playwright/test";
import { signInAs } from "./session";
import { apiFetch, toIso } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage for the filter chip bar on the web trips list page (/trips).
 *
 * Chips under test (FILTER_TABS + over-budget toggle in list.tsx):
 *   filter-chip-all          — ທັງໝົດ        shows every trip
 *   filter-chip-active       — ກຳລັງເດີນທາງ  status === "ACTIVE"
 *   filter-chip-submitted    — ລໍຖ້າອະນຸມັດ  status === "SUBMITTED"
 *   filter-chip-approved     — ລໍຖ້າສະສາງ    status === "APPROVED"
 *   filter-chip-cleared      — ສະສາງສຳເລັດ   status === "CLEARED"
 *   filter-chip-rejected     — ຕ້ອງແກ້ໄຂ     status === "REJECTED"
 *   filter-chip-over_budget  — ເກີນງົບ        hasOverBudget === true
 *
 * testIDs added to list.tsx:
 *   filter-chip-{value.toLowerCase()}  — each chip/toggle button
 *   trip-card-{id}                     — each trip card wrapper div
 *
 * Status seeding strategy:
 *   ACTIVE    → POST /trips then POST /trips/:id/status { status: "ACTIVE" }
 *   SUBMITTED → DRAFT → ACTIVE → SUBMITTED (two transitions)
 *   CLEARED / REJECTED / APPROVED → not reachable as a plain employee; tests for
 *               those chips assert that seeded ACTIVE/SUBMITTED cards are NOT shown
 *               (proving the filter is wired correctly), and check the empty state.
 *   OVER_BUDGET → trip with category budget 50 000 LAK + expense 100 000 LAK;
 *               the server derives hasOverBudget:true automatically.
 *
 * All API calls use the cookie-based apiFetch helper (same-origin, inherits the
 * signed-in browser session) — no explicit tokens needed.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const ADMIN_EMAIL = "magic.admin@example.com";

interface TripJson {
  id: number;
  categories: Array<{ id: number }>;
}

interface ExpenseJson {
  id: number;
}

async function seedTripWeb(
  page: Parameters<typeof apiFetch>[0],
  name: string,
  withCategory = false,
): Promise<{ tripId: number; categoryId: number | null }> {
  const today = toIso(0);
  const res = await apiFetch<TripJson>(page, "POST", "/trips", {
    tripName: name,
    destination: "Vientiane",
    startDate: today,
    endDate: today,
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: withCategory
      ? [{ categoryName: "ອາຫານ", allocatedAmount: 50_000, currency: "LAK" }]
      : [],
  });
  if (res.status !== 201) throw new Error(`POST /api/trips failed: ${res.status}`);
  return {
    tripId: res.json!.id,
    categoryId: withCategory ? res.json!.categories[0].id : null,
  };
}

async function advanceStatusWeb(
  page: Parameters<typeof apiFetch>[0],
  tripId: number,
  status: string,
): Promise<void> {
  const res = await apiFetch(page, "POST", `/trips/${tripId}/status`, { status });
  if (res.status !== 200)
    throw new Error(`POST /api/trips/${tripId}/status → ${status} failed: ${res.status}`);
}

async function seedExpenseWeb(
  page: Parameters<typeof apiFetch>[0],
  tripId: number,
  categoryId: number,
  amountPaid: number,
): Promise<number> {
  const today = toIso(0).slice(0, 10);
  const res = await apiFetch<ExpenseJson>(page, "POST", `/trips/${tripId}/expenses`, {
    description: "Filter chip e2e expense",
    expenseDate: today,
    amountPaid,
    currency: "LAK",
    exchangeRate: 1,
    isNoBill: false,
    categoryId,
  });
  if (res.status !== 201)
    throw new Error(`POST /api/trips/${tripId}/expenses failed: ${res.status}`);
  return res.json!.id;
}

async function deleteTripWeb(
  page: Parameters<typeof apiFetch>[0],
  tripId: number,
): Promise<void> {
  await apiFetch(page, "DELETE", `/trips/${tripId}`);
}

/**
 * Navigate to the trips list page and wait for the ALL chip to confirm loading.
 */
async function gotoTrips(page: Parameters<typeof apiFetch>[0]): Promise<void> {
  await page.goto("/trips", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("filter-chip-all")).toBeVisible({ timeout: 45_000 });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe("Filter chips — web trips list", () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
  });

  // --------------------------------------------------------------------------
  // ALL chip — shows every trip regardless of status
  // --------------------------------------------------------------------------

  test("ALL chip shows trips with different statuses", async ({ page }) => {
    const suffix = Date.now();
    const { tripId: activeId } = await seedTripWeb(page, `WebFilterAll-Active-${suffix}`);
    await advanceStatusWeb(page, activeId, "ACTIVE");

    const { tripId: submittedId } = await seedTripWeb(
      page,
      `WebFilterAll-Submitted-${suffix}`,
    );
    await advanceStatusWeb(page, submittedId, "ACTIVE");
    await advanceStatusWeb(page, submittedId, "SUBMITTED");

    try {
      await gotoTrips(page);

      await page.getByTestId("filter-chip-all").click();

      await expect(page.getByTestId(`trip-card-${activeId}`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByTestId(`trip-card-${submittedId}`)).toBeVisible({
        timeout: 5_000,
      });
    } finally {
      await deleteTripWeb(page, activeId);
      await deleteTripWeb(page, submittedId);
    }
  });

  // --------------------------------------------------------------------------
  // ACTIVE chip — shows only trips with status === "ACTIVE"
  // --------------------------------------------------------------------------

  test("ACTIVE chip shows ACTIVE trips and hides SUBMITTED trips", async ({ page }) => {
    const suffix = Date.now();
    const { tripId: activeId } = await seedTripWeb(
      page,
      `WebFilterActive-Active-${suffix}`,
    );
    await advanceStatusWeb(page, activeId, "ACTIVE");

    const { tripId: submittedId } = await seedTripWeb(
      page,
      `WebFilterActive-Submitted-${suffix}`,
    );
    await advanceStatusWeb(page, submittedId, "ACTIVE");
    await advanceStatusWeb(page, submittedId, "SUBMITTED");

    try {
      await gotoTrips(page);
      await page.getByTestId("filter-chip-active").click();

      await expect(page.getByTestId(`trip-card-${activeId}`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByTestId(`trip-card-${submittedId}`)).toBeHidden({
        timeout: 5_000,
      });
    } finally {
      await deleteTripWeb(page, activeId);
      await deleteTripWeb(page, submittedId);
    }
  });

  // --------------------------------------------------------------------------
  // SUBMITTED chip — shows only trips with status === "SUBMITTED"
  // --------------------------------------------------------------------------

  test("SUBMITTED chip shows SUBMITTED trips and hides ACTIVE trips", async ({ page }) => {
    const suffix = Date.now();
    const { tripId: activeId } = await seedTripWeb(
      page,
      `WebFilterSubmitted-Active-${suffix}`,
    );
    await advanceStatusWeb(page, activeId, "ACTIVE");

    const { tripId: submittedId } = await seedTripWeb(
      page,
      `WebFilterSubmitted-Submitted-${suffix}`,
    );
    await advanceStatusWeb(page, submittedId, "ACTIVE");
    await advanceStatusWeb(page, submittedId, "SUBMITTED");

    try {
      await gotoTrips(page);
      await page.getByTestId("filter-chip-submitted").click();

      await expect(page.getByTestId(`trip-card-${submittedId}`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByTestId(`trip-card-${activeId}`)).toBeHidden({
        timeout: 5_000,
      });
    } finally {
      await deleteTripWeb(page, activeId);
      await deleteTripWeb(page, submittedId);
    }
  });

  // --------------------------------------------------------------------------
  // CLEARED chip — requires finance approval, can't be seeded as employee.
  // Verifies that ACTIVE trips are hidden and empty state is shown if no
  // cleared trips exist.
  // --------------------------------------------------------------------------

  test("CLEARED chip hides ACTIVE trips (and shows empty state when none cleared)", async ({
    page,
  }) => {
    const suffix = Date.now();
    const { tripId: activeId } = await seedTripWeb(
      page,
      `WebFilterCleared-Active-${suffix}`,
    );
    await advanceStatusWeb(page, activeId, "ACTIVE");

    try {
      await gotoTrips(page);
      await page.getByTestId("filter-chip-cleared").click();

      await expect(page.getByTestId(`trip-card-${activeId}`)).toBeHidden({
        timeout: 10_000,
      });

      const anyCard = page.locator('[data-testid^="trip-card-"]');
      const cardCount = await anyCard.count();
      if (cardCount === 0) {
        await expect(
          page.getByRole("heading", { name: t.tripsList.emptyTitle }),
        ).toBeVisible({ timeout: 5_000 });
      }
    } finally {
      await deleteTripWeb(page, activeId);
    }
  });

  // --------------------------------------------------------------------------
  // REJECTED chip — same rationale as CLEARED.
  // --------------------------------------------------------------------------

  test("REJECTED chip hides ACTIVE trips (and shows empty state when none rejected)", async ({
    page,
  }) => {
    const suffix = Date.now();
    const { tripId: activeId } = await seedTripWeb(
      page,
      `WebFilterRejected-Active-${suffix}`,
    );
    await advanceStatusWeb(page, activeId, "ACTIVE");

    try {
      await gotoTrips(page);
      await page.getByTestId("filter-chip-rejected").click();

      await expect(page.getByTestId(`trip-card-${activeId}`)).toBeHidden({
        timeout: 10_000,
      });

      const anyCard = page.locator('[data-testid^="trip-card-"]');
      const cardCount = await anyCard.count();
      if (cardCount === 0) {
        await expect(
          page.getByRole("heading", { name: t.tripsList.emptyTitle }),
        ).toBeVisible({ timeout: 5_000 });
      }
    } finally {
      await deleteTripWeb(page, activeId);
    }
  });

  // --------------------------------------------------------------------------
  // OVER_BUDGET toggle — trips where hasOverBudget === true
  //
  // Seeding: create a trip with a 50 000 LAK category budget, then add an
  // expense of 100 000 LAK against that category.  The server derives
  // hasOverBudget:true automatically and includes it in the list response.
  // --------------------------------------------------------------------------

  test("OVER_BUDGET chip shows trips with hasOverBudget:true and hides non-over-budget trips", async ({
    page,
  }) => {
    const suffix = Date.now();

    const { tripId: overBudgetId, categoryId } = await seedTripWeb(
      page,
      `WebFilterOverBudget-Over-${suffix}`,
      true,
    );
    await seedExpenseWeb(page, overBudgetId, categoryId!, 100_000);

    const { tripId: normalId } = await seedTripWeb(
      page,
      `WebFilterOverBudget-Normal-${suffix}`,
    );
    await advanceStatusWeb(page, normalId, "ACTIVE");

    try {
      await gotoTrips(page);
      await page.getByTestId("filter-chip-over_budget").click();

      await expect(page.getByTestId(`trip-card-${overBudgetId}`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByTestId(`trip-card-${normalId}`)).toBeHidden({
        timeout: 5_000,
      });
    } finally {
      await deleteTripWeb(page, overBudgetId);
      await deleteTripWeb(page, normalId);
    }
  });
});

// ---------------------------------------------------------------------------
// APPROVED chip — requires manager/admin to approve a SUBMITTED trip.
//
// Strategy: sign in as ADMIN (who can create, submit, and approve a trip in a
// single session), advance DRAFT→ACTIVE→SUBMITTED→APPROVED, then verify the
// APPROVED filter chip shows the trip and the ACTIVE chip hides it.
// ---------------------------------------------------------------------------

test.describe("Filter chips — APPROVED chip (manager approval flow)", () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, ADMIN_EMAIL);
  });

  test("APPROVED chip shows APPROVED trips and hides ACTIVE trips", async ({ page }) => {
    const suffix = Date.now();

    const { tripId: approvedId } = await seedTripWeb(
      page,
      `WebFilterApproved-Approved-${suffix}`,
    );
    await advanceStatusWeb(page, approvedId, "ACTIVE");
    await advanceStatusWeb(page, approvedId, "SUBMITTED");
    await advanceStatusWeb(page, approvedId, "APPROVED");

    const { tripId: activeId } = await seedTripWeb(
      page,
      `WebFilterApproved-Active-${suffix}`,
    );
    await advanceStatusWeb(page, activeId, "ACTIVE");

    try {
      await gotoTrips(page);
      await page.getByTestId("filter-chip-approved").click();

      await expect(page.getByTestId(`trip-card-${approvedId}`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByTestId(`trip-card-${activeId}`)).toBeHidden({
        timeout: 5_000,
      });

      await page.getByTestId("filter-chip-active").click();

      await expect(page.getByTestId(`trip-card-${activeId}`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByTestId(`trip-card-${approvedId}`)).toBeHidden({
        timeout: 5_000,
      });
    } finally {
      await deleteTripWeb(page, approvedId);
      await deleteTripWeb(page, activeId);
    }
  });
});
