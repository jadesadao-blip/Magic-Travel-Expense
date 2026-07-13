import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";

/**
 * E2E coverage for exchange-rate editing on the external trip detail page
 * (artifacts/expense-tracker/src/pages/external/detail.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The standalone exchange-rate dialog was merged into the "Edit plan info"
 * dialog: rate rows are now edited inline in `dialog-edit-plan` (opened via
 * the header Edit button → chooser → "Edit plan info", or via the badge-strip
 * edit button). After save the component calls updateTrip.mutateAsync →
 * refresh() → query invalidation, and the rate badge strip on the detail page
 * must reflect the saved rates. A real-browser run is the only thing that
 * catches portal/pointer regressions in this flow.
 *
 * Strategy
 * --------
 * We sign in as a regular employee once (beforeAll, saved to storageState),
 * then per-test we:
 *   1. Intercept GET /api/me to return isExternal:true so the app renders the
 *      external shell instead of the employee dashboard.
 *   2. Intercept GET /api/external/trips/:id to return a fake trip whose
 *      exchangeRates we control via a closure variable (currentRates).
 *   3. Intercept PATCH /api/external/trips/:id to update currentRates from the
 *      request body and return { ok: true }.
 *   4. Navigate to /external/trips/:id and drive the edit-plan dialog.
 *
 * After a save the component invalidates the trip query which triggers a fresh
 * GET, and because our mock is stateful it returns the mutated currentRates —
 * so the badge strip updates just as it would in production.
 *
 * Covered
 *   ✓ dialog opens with existing rate values pre-loaded in the form rows
 *   ✓ adding a new currency rate saves correctly → new badge appears
 *   ✓ editing an existing rate value saves correctly → badge shows new value
 *   ✓ removing a rate saves correctly → badge disappears
 *   ✓ clearing / zeroing an existing rate disables save and fires no PATCH
 *   ✓ the badge-strip edit button also opens the edit-plan dialog
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "ext-rates-clerk-state.json",
);

/**
 * A high fake trip ID that will not exist in the real DB.  All requests to
 * this trip ID are intercepted by page.route() so no DB hit occurs.
 */
const TRIP_ID = 88_888;

/** Builds the full fake API response for GET /api/external/trips/:id. */
function makeTripPayload(rates: Array<{ currency: string; rate: number }>) {
  return {
    trip: {
      id: TRIP_ID,
      tripName: "E2E External Rate Test",
      destination: "Bangkok",
      startDate: "2026-04-01",
      endDate: "2026-04-05",
      baseCurrency: "LAK",
      exchangeRates: rates,
      permission: "OWNER",
      isOwner: true,
    },
    activities: [],
    expenses: [],
    exchanges: [],
    summary: {
      plannedTotal: 5_000_000,
      actualTotal: 2_000_000,
      byActivity: [],
      byCategory: [],
      currencyTotals: [],
      cashBalances: [],
    },
  };
}

/** Fake current-user response that makes the web app render the external shell. */
const EXTERNAL_USER = {
  id: 1,
  fullName: "External E2E User",
  department: "ບຸກຄົນພາຍນອກ",
  isExternal: true,
  status: "ACTIVE",
  needsProfileUpdate: false,
  role: "EMPLOYEE",
};

test.describe("External trip: exchange rate editing in the edit-plan dialog (web)", () => {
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
   * Wire the three API mocks every test needs.
   *
   * `currentRates` is closed over so the PATCH handler mutates it and the
   * subsequent GET (triggered by React Query invalidation) returns updated data.
   */
  async function setupMocks(
    page: Parameters<typeof signInAs>[0],
    initialRates: Array<{ currency: string; rate: number }>,
  ) {
    const currentRates: Array<{ currency: string; rate: number }> =
      initialRates.map((r) => ({ ...r }));
    let patchCount = 0;

    // Make the web app treat this session as an external user.
    await page.route("**/api/me", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(EXTERNAL_USER),
      }),
    );

    // External trips list (ExternalLayout nav may request it).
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

    // Detail endpoint — stateful GET + PATCH.
    await page.route(`**/api/external/trips/${TRIP_ID}`, (route) => {
      const method = route.request().method();

      if (method === "GET") {
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(makeTripPayload(currentRates)),
        });
        return;
      }

      if (method === "PATCH") {
        patchCount += 1;
        let body: { exchangeRates?: Array<{ currency: string; rate: number }> } =
          {};
        try {
          body = JSON.parse(route.request().postData() ?? "{}") as typeof body;
        } catch {
          // ignore parse failures
        }
        if (body.exchangeRates) {
          currentRates.splice(0, currentRates.length, ...body.exchangeRates);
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

    return { patchCount: () => patchCount };
  }

  /** Navigate to the external trip detail page and wait for it to render. */
  async function openDetailPage(page: Parameters<typeof signInAs>[0]) {
    await page.goto(`/external/trips/${TRIP_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText("E2E External Rate Test")).toBeVisible({
      timeout: 20_000,
    });
  }

  /**
   * Open the merged edit-plan dialog via the header "Edit" button → chooser →
   * "Edit plan info". Works even when the trip has no rates yet (the
   * badge-strip edit button only renders once at least one rate exists).
   */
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

  test("dialog opens with existing rates already populated in form rows", async ({
    page,
  }) => {
    await setupMocks(page, [{ currency: "USD", rate: 20_000 }]);
    await openDetailPage(page);

    // The badge strip shows the initial rate before we open anything.
    await expect(page.getByText(/1 USD = 20,000/)).toBeVisible();

    await openEditPlanDialog(page);

    // The existing USD rate must be pre-loaded into its input field.
    await expect(page.getByTestId("input-rate-USD")).toBeVisible();
    const rateValue = await page.getByTestId("input-rate-USD").inputValue();
    expect(parseFloat(rateValue.replace(/,/g, ""))).toBe(20_000);
  });

  test("adding a new currency rate saves correctly and the badge appears", async ({
    page,
  }) => {
    // Start with no rates so we can verify the badge strip goes from absent
    // to showing the new rate.
    await setupMocks(page, []);
    await openDetailPage(page);

    // No badge strip (and no badge-strip edit button) before adding anything.
    await expect(
      page.getByTestId("button-edit-exchange-rates-badge"),
    ).not.toBeVisible();

    await openEditPlanDialog(page);

    // Add USD at 20,000.
    await page.getByTestId("input-new-rate-currency").fill("USD");
    await page.getByTestId("input-new-rate-value").fill("20000");
    await page.getByTestId("button-add-rate").click();

    // The USD row must appear in the editor.
    await expect(page.getByTestId("input-rate-USD")).toBeVisible({
      timeout: 3_000,
    });

    // Save.
    await page.getByTestId("button-save-plan").click();

    // Dialog must close.
    await expect(page.getByTestId("dialog-edit-plan")).toBeHidden({
      timeout: 10_000,
    });

    // Badge strip must now show the new rate.
    await expect(page.getByText(/1 USD = 20,000/)).toBeVisible({
      timeout: 10_000,
    });
  });

  test("editing an existing rate value saves correctly and badge reflects the new value", async ({
    page,
  }) => {
    await setupMocks(page, [{ currency: "USD", rate: 20_000 }]);
    await openDetailPage(page);

    await expect(page.getByText(/1 USD = 20,000/)).toBeVisible();

    await openEditPlanDialog(page);

    const rateInput = page.getByTestId("input-rate-USD");
    await rateInput.clear();
    await rateInput.fill("21500");

    await page.getByTestId("button-save-plan").click();
    await expect(page.getByTestId("dialog-edit-plan")).toBeHidden({
      timeout: 10_000,
    });

    // Badge must show the updated value.
    await expect(page.getByText(/1 USD = 21,500/)).toBeVisible({
      timeout: 10_000,
    });
    // The old value must be gone.
    await expect(page.getByText(/1 USD = 20,000/)).not.toBeVisible();
  });

  test("removing a rate saves correctly and badge disappears", async ({
    page,
  }) => {
    await setupMocks(page, [
      { currency: "USD", rate: 20_000 },
      { currency: "THB", rate: 580 },
    ]);
    await openDetailPage(page);

    // Both badges visible initially.
    await expect(page.getByText(/1 USD = 20,000/)).toBeVisible();
    await expect(page.getByText(/1 THB = 580/)).toBeVisible();

    await openEditPlanDialog(page);

    // No expenses use THB (mock returns expenses: []), so removal is
    // immediate — no remap confirmation step appears.
    await page.getByTestId("button-remove-rate-THB").click();
    // THB input row must disappear from the editor.
    await expect(page.getByTestId("input-rate-THB")).not.toBeVisible();

    await page.getByTestId("button-save-plan").click();
    await expect(page.getByTestId("dialog-edit-plan")).toBeHidden({
      timeout: 10_000,
    });

    // USD badge must remain; THB badge must be gone.
    await expect(page.getByText(/1 USD = 20,000/)).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByText(/1 THB = 580/)).not.toBeVisible();
  });

  test("clearing an existing rate disables save and fires no PATCH", async ({
    page,
  }) => {
    const mocks = await setupMocks(page, [{ currency: "USD", rate: 20_000 }]);
    await openDetailPage(page);

    await expect(page.getByText(/1 USD = 20,000/)).toBeVisible();

    await openEditPlanDialog(page);

    const saveBtn = page.getByTestId("button-save-plan");
    // Save starts enabled because the loaded rate is valid.
    await expect(saveBtn).toBeEnabled();

    // Clear the existing USD rate so the field is blank.
    await page.getByTestId("input-rate-USD").clear();

    // The save button must become disabled and the inline error must show.
    await expect(saveBtn).toBeDisabled();
    await expect(page.getByTestId("error-rate-USD")).toBeVisible();

    // No PATCH may have been fired — nothing should reach the server.
    expect(mocks.patchCount()).toBe(0);
  });

  test("setting an existing rate to zero disables save and fires no PATCH", async ({
    page,
  }) => {
    const mocks = await setupMocks(page, [{ currency: "USD", rate: 20_000 }]);
    await openDetailPage(page);

    await openEditPlanDialog(page);

    const saveBtn = page.getByTestId("button-save-plan");
    await expect(saveBtn).toBeEnabled();

    const rateInput = page.getByTestId("input-rate-USD");
    await rateInput.clear();
    await rateInput.fill("0");

    await expect(saveBtn).toBeDisabled();
    await expect(page.getByTestId("error-rate-USD")).toBeVisible();

    expect(mocks.patchCount()).toBe(0);
  });

  test("opening the dialog via the badge-strip edit button also works", async ({
    page,
  }) => {
    await setupMocks(page, [{ currency: "USD", rate: 20_000 }]);
    await openDetailPage(page);

    // Use the badge-strip edit button instead of the header Edit → chooser.
    await page.getByTestId("button-edit-exchange-rates-badge").click();

    const dialog = page.getByTestId("dialog-edit-plan");
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    // USD row must be pre-loaded.
    await expect(page.getByTestId("input-rate-USD")).toBeVisible();
  });
});
