import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { DESTINATION_LIST } from "../src/constants/destinations";

/**
 * E2E coverage for the merged "Edit plan info" dialog on the external trip
 * detail page (artifacts/expense-tracker/src/pages/external/detail.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The edit-plan dialog was merged with the exchange-rate editor: one dialog
 * now edits name, destination (Radix Select inside a Dialog), dates, total
 * cash, and the exchange-rate list.  The header "Edit" button opens an
 * Edit/Delete chooser dialog first.  Unit tests cover this with mocked Radix
 * Select/Dialog components, so portal/pointer-interaction regressions (Select
 * dropdown inside a Dialog portal, native date inputs, rate-row editing)
 * would slip through — a real-browser run is the only thing that catches
 * them.
 *
 * Strategy
 * --------
 * We sign in as a regular employee once (beforeAll, saved to storageState),
 * then per-test we:
 *   1. Intercept GET /api/me to return isExternal:true.
 *   2. Intercept the external trips endpoints with a *stateful* mock: POST
 *      /api/external/trips builds the trip state from the submitted payload,
 *      and PATCH /api/external/trips/:id mutates it, so the React Query
 *      invalidate → refetch cycle renders updated data exactly as in
 *      production.
 *   3. Drive the real UI: the create form (including the extra-currency row),
 *      the Edit → Edit plan chooser, and the merged dialog.
 *
 * Covered
 *   ✓ full journey: create a plan with an extra currency, open Edit → Edit
 *     plan, change destination + total cash + a rate, save → header text,
 *     rate badge, and cash line all update
 *   ✓ dialog pre-populates name, dates, destination, total cash, and rates
 *   ✓ end date before start date is blocked client-side (no PATCH)
 *   ✓ non-owner sees neither the Edit button nor the chooser
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "ext-edit-plan-clerk-state.json",
);

const TRIP_ID = 77_777;

/** Canonical destination entries (labels come from the shared constant, never hardcoded). */
const THAILAND = DESTINATION_LIST.find((d) => d.code === "TH")!;
const VIETNAM = DESTINATION_LIST.find((d) => d.code === "VN")!;

type RateRow = { currency: string; rate: number };
type CashRow = { currency: string; amount: number };

type TripState = {
  tripName: string;
  destination: string | null;
  startDate: string;
  endDate: string;
  baseCurrency: string;
  exchangeRates: RateRow[];
  cashAmounts: CashRow[] | null;
  totalCash: number | null;
};

/**
 * Mirror of the server's kip derivation: LAK is 1:1, every other currency
 * multiplies by its configured rate. The client NEVER sends totalCash — the
 * mock (like the real server) derives it strictly from cashAmounts.
 */
function deriveTotalLak(entries: CashRow[], rates: RateRow[]): number {
  return entries.reduce((sum, e) => {
    const rate =
      e.currency === "LAK"
        ? 1
        : rates.find((r) => r.currency === e.currency)?.rate ?? 0;
    return sum + e.amount * rate;
  }, 0);
}

function makeTripPayload(
  state: TripState,
  opts: { isOwner: boolean; permission: "OWNER" | "EDIT" | "VIEW" },
) {
  return {
    trip: {
      id: TRIP_ID,
      tripName: state.tripName,
      destination: state.destination,
      startDate: state.startDate,
      endDate: state.endDate,
      baseCurrency: state.baseCurrency,
      exchangeRates: state.exchangeRates,
      cashAmounts: state.cashAmounts,
      totalCash: state.totalCash,
      permission: opts.permission,
      isOwner: opts.isOwner,
    },
    activities: [],
    expenses: [],
    summary: {
      plannedTotal: 0,
      actualTotal: 0,
      byActivity: [],
      byCategory: [],
      currencyTotals: [],
    },
  };
}

const EXTERNAL_USER = {
  id: 1,
  fullName: "External E2E User",
  department: "ບຸກຄົນພາຍນອກ",
  isExternal: true,
  status: "ACTIVE",
  needsProfileUpdate: false,
  role: "EMPLOYEE",
};

test.describe("External trip: merged edit-plan dialog (web)", () => {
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

  /**
   * Wire the stateful API mocks.
   *
   * `state` is initialised from `initialState`, replaced by the POST handler
   * (create form), and mutated by the PATCH handler (edit dialog), so a
   * subsequent GET (triggered by React Query invalidation) always returns the
   * current state — just like the real backend.
   */
  async function setupMocks(
    page: Parameters<typeof signInAs>[0],
    initialState: TripState,
    opts: { isOwner: boolean; permission: "OWNER" | "EDIT" | "VIEW" } = {
      isOwner: true,
      permission: "OWNER",
    },
  ) {
    let state: TripState = { ...initialState };
    let patchCount = 0;
    let lastCreateBody: Record<string, unknown> | null = null;
    let lastPatchBody: Record<string, unknown> | null = null;

    await page.route("**/api/me", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(EXTERNAL_USER),
      }),
    );

    await page.route("**/api/external/trips", (route) => {
      const method = route.request().method();
      if (method === "POST") {
        let body: Record<string, unknown> = {};
        try {
          body = JSON.parse(route.request().postData() ?? "{}") as Record<
            string,
            unknown
          >;
        } catch {
          // ignore parse failures
        }
        lastCreateBody = body;
        // Strict modern contract: the create form submits per-currency
        // cashAmounts; the kip total is derived server-side. Deliberately NO
        // lenient body.totalCash fallback — a client regression back to the
        // legacy key must surface as a failing test, not be silently accepted.
        const rates = (body.exchangeRates as RateRow[]) ?? [];
        const cash = (body.cashAmounts as CashRow[]) ?? null;
        state = {
          tripName: (body.tripName as string) ?? "Untitled",
          destination: (body.destination as string | null) ?? null,
          startDate: (body.startDate as string) ?? "2026-08-01",
          endDate: (body.endDate as string) ?? "2026-08-05",
          baseCurrency: (body.baseCurrency as string) ?? "LAK",
          exchangeRates: rates,
          cashAmounts: cash && cash.length > 0 ? cash : null,
          totalCash:
            cash && cash.length > 0 ? deriveTotalLak(cash, rates) : null,
        };
        route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ id: TRIP_ID }),
        });
        return;
      }
      if (method === "GET") {
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify([]),
        });
        return;
      }
      route.continue();
    });

    await page.route(`**/api/external/trips/${TRIP_ID}`, (route) => {
      const method = route.request().method();

      if (method === "GET") {
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(makeTripPayload(state, opts)),
        });
        return;
      }

      if (method === "PATCH") {
        patchCount += 1;
        let body: Record<string, unknown> = {};
        try {
          body = JSON.parse(route.request().postData() ?? "{}") as Record<
            string,
            unknown
          >;
        } catch {
          // ignore parse failures
        }
        lastPatchBody = body;
        if (body.tripName !== undefined) state.tripName = body.tripName as string;
        if (body.destination !== undefined)
          state.destination = body.destination as string | null;
        if (body.startDate !== undefined) state.startDate = body.startDate as string;
        if (body.endDate !== undefined) state.endDate = body.endDate as string;
        if (body.exchangeRates !== undefined)
          state.exchangeRates = body.exchangeRates as RateRow[];
        // Strict modern contract (mirror of the server): PATCH carries a
        // cashAmounts breakdown, never a client-computed totalCash. Empty
        // array clears the stored cash; a rates-only PATCH re-derives the
        // kip total from the stored breakdown.
        if (body.cashAmounts !== undefined) {
          const entries = (body.cashAmounts as CashRow[]) ?? [];
          if (entries.length === 0) {
            state.cashAmounts = null;
            state.totalCash = null;
          } else {
            state.cashAmounts = entries;
            state.totalCash = deriveTotalLak(entries, state.exchangeRates);
          }
        } else if (
          body.exchangeRates !== undefined &&
          state.cashAmounts &&
          state.cashAmounts.length > 0
        ) {
          state.totalCash = deriveTotalLak(
            state.cashAmounts,
            state.exchangeRates,
          );
        }
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true }),
        });
        return;
      }

      route.continue();
    });

    return {
      patchCount: () => patchCount,
      lastCreateBody: () => lastCreateBody,
      lastPatchBody: () => lastPatchBody,
      getState: () => state,
    };
  }

  async function openDetailPage(
    page: Parameters<typeof signInAs>[0],
    tripName: string,
  ) {
    await page.goto(`/external/trips/${TRIP_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText(tripName)).toBeVisible({ timeout: 20_000 });
  }

  /** Header "Edit" button → chooser dialog → "Edit plan info" → merged dialog. */
  async function openEditPlanDialog(page: Parameters<typeof signInAs>[0]) {
    await page.getByTestId("button-edit-trip").click();
    await expect(page.getByTestId("dialog-edit-chooser")).toBeVisible({
      timeout: 5_000,
    });
    await page.getByTestId("button-edit-plan").click();
    await expect(page.getByTestId("dialog-edit-plan")).toBeVisible({
      timeout: 5_000,
    });
  }

  // ── tests ────────────────────────────────────────────────────────────────────

  test("create a plan with an extra currency, then edit destination + total cash + rate and see the header/badges update", async ({
    page,
  }) => {
    const mocks = await setupMocks(page, {
      tripName: "placeholder",
      destination: null,
      startDate: "2026-08-01",
      endDate: "2026-08-05",
      baseCurrency: "LAK",
      exchangeRates: [],
      cashAmounts: null,
      totalCash: null,
    });

    // ── 1. Create the plan through the real form ─────────────────────────────
    await page.goto("/external/trips/new", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("input-external-trip-name")).toBeVisible({
      timeout: 20_000,
    });

    await page.getByTestId("input-external-trip-name").fill("E2E Edit Plan Trip");
    await page.getByTestId("input-external-start-date").fill("2026-08-01");
    await page.getByTestId("input-external-end-date").fill("2026-08-05");

    // Destination: real Radix Select on the create form.
    await page.getByTestId("select-external-destination").click();
    await page
      .getByRole("option", { name: new RegExp(THAILAND.labelEn) })
      .click();

    // Extra currency row: add and pin it to USD with an explicit rate.
    await page.getByTestId("button-add-currency").click();
    await expect(page.getByTestId("select-extra-currency-0")).toBeVisible();
    await page.getByTestId("select-extra-currency-0").click();
    await page.getByRole("option", { name: /USD/ }).click();
    await page.getByTestId("input-extra-rate-0").fill("21000");

    // Total cash (in the base currency, LAK here).
    await page.getByTestId("input-total-cash").fill("5000000");

    await page.getByTestId("button-submit-external-trip").click();

    // Redirect to the detail page of the created trip.
    await expect(page).toHaveURL(new RegExp(`/external/trips/${TRIP_ID}`), {
      timeout: 15_000,
    });
    await expect(
      page.locator("h1").filter({ hasText: "E2E Edit Plan Trip" }),
    ).toBeVisible({ timeout: 20_000 });

    // Header shows the created destination, rate badge, and cash line.
    await expect(page.getByText(THAILAND.label)).toBeVisible();
    await expect(page.getByText("1 USD = 21,000 ₭")).toBeVisible();
    await expect(page.getByTestId("text-total-cash")).toContainText("5,000,000");

    // The create body follows the modern contract: per-currency cashAmounts
    // only — the legacy client-computed totalCash key must never be sent.
    const created = mocks.lastCreateBody()!;
    expect(created.cashAmounts).toEqual([
      { currency: "LAK", amount: 5_000_000 },
    ]);
    expect(created).not.toHaveProperty("totalCash");

    // ── 2. Edit → Edit plan: destination + total cash + rate ─────────────────
    await openEditPlanDialog(page);

    // Pre-populated fields reflect the created plan.
    await expect(page.getByTestId("input-edit-plan-name")).toHaveValue(
      "E2E Edit Plan Trip",
    );
    await expect(page.getByTestId("select-edit-destination")).toContainText(
      THAILAND.label,
    );
    await expect(page.getByTestId("input-rate-USD")).toHaveValue("21000");

    // Change the destination via the Radix Select rendered inside the Dialog
    // portal — the exact interaction the mocked unit tests cannot exercise.
    await page.getByTestId("select-edit-destination").click();
    await page
      .getByRole("option", { name: new RegExp(VIETNAM.labelEn) })
      .click();
    await expect(page.getByTestId("select-edit-destination")).toContainText(
      VIETNAM.label,
    );

    // Change the total cash.
    await page.getByTestId("input-edit-total-cash").fill("8000000");

    // Change the USD rate in the inline rate list.
    await page.getByTestId("input-rate-USD").fill("22000");

    await page.getByTestId("button-save-plan").click();

    // Dialog closes, exactly one PATCH with the changed fields.
    await expect(page.getByTestId("dialog-edit-plan")).toBeHidden({
      timeout: 10_000,
    });
    expect(mocks.patchCount()).toBe(1);
    const patch = mocks.lastPatchBody()!;
    expect(patch.destination).toBe(VIETNAM.label);
    // Cash edits travel as the per-currency breakdown; the kip total is
    // derived server-side, so the legacy key must be absent from the PATCH.
    expect(patch.cashAmounts).toEqual([
      { currency: "LAK", amount: 8_000_000 },
    ]);
    expect(patch).not.toHaveProperty("totalCash");
    expect(patch.exchangeRates).toEqual([{ currency: "USD", rate: 22000 }]);

    // ── 3. Header/badges reflect the saved edit after refetch ────────────────
    await expect(page.getByText(VIETNAM.label)).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByText(THAILAND.label)).not.toBeVisible();
    await expect(page.getByText("1 USD = 22,000 ₭")).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByTestId("text-total-cash")).toContainText(
      "8,000,000",
      { timeout: 10_000 },
    );
  });

  test("dialog pre-populates name, dates, destination, total cash, and rate rows", async ({
    page,
  }) => {
    await setupMocks(page, {
      tripName: "Prepop Trip",
      destination: THAILAND.label,
      startDate: "2026-06-10",
      endDate: "2026-06-15",
      baseCurrency: "LAK",
      exchangeRates: [{ currency: "USD", rate: 21_500 }],
      cashAmounts: [{ currency: "LAK", amount: 3_000_000 }],
      totalCash: 3_000_000,
    });
    await openDetailPage(page, "Prepop Trip");
    await openEditPlanDialog(page);

    await expect(page.getByTestId("input-edit-plan-name")).toHaveValue(
      "Prepop Trip",
    );
    await expect(page.getByTestId("input-edit-plan-start")).toHaveValue(
      "2026-06-10",
    );
    await expect(page.getByTestId("input-edit-plan-end")).toHaveValue(
      "2026-06-15",
    );
    await expect(page.getByTestId("select-edit-destination")).toContainText(
      THAILAND.label,
    );
    await expect(page.getByTestId("input-edit-total-cash")).toHaveValue(
      /^3,?000,?000$/,
    );
    await expect(page.getByTestId("input-rate-USD")).toHaveValue("21500");
  });

  test("end date before start date is blocked client-side and sends no PATCH", async ({
    page,
  }) => {
    const mocks = await setupMocks(page, {
      tripName: "Date Order Test",
      destination: null,
      startDate: "2026-08-10",
      endDate: "2026-08-15",
      baseCurrency: "LAK",
      exchangeRates: [],
      cashAmounts: null,
      totalCash: null,
    });
    await openDetailPage(page, "Date Order Test");
    await openEditPlanDialog(page);

    // Set end date before start date.
    await page.getByTestId("input-edit-plan-end").fill("2026-08-05");

    // Save is enabled (only blank fields disable it) — click it.
    const saveBtn = page.getByTestId("button-save-plan");
    await expect(saveBtn).toBeEnabled();
    await saveBtn.click();

    // Dialog must stay open because the validation rejected the save.
    await expect(page.getByTestId("dialog-edit-plan")).toBeVisible({
      timeout: 3_000,
    });
    expect(mocks.patchCount()).toBe(0);
  });

  test("non-owner does not see the Edit button (no chooser reachable)", async ({
    page,
  }) => {
    await setupMocks(
      page,
      {
        tripName: "Read-only Trip",
        destination: null,
        startDate: "2026-09-01",
        endDate: "2026-09-03",
        baseCurrency: "LAK",
        exchangeRates: [],
        cashAmounts: null,
        totalCash: null,
      },
      { isOwner: false, permission: "VIEW" },
    );
    await openDetailPage(page, "Read-only Trip");

    await expect(page.getByTestId("button-edit-trip")).not.toBeVisible();
    await expect(page.getByTestId("badge-view-only")).toBeVisible();
  });
});
