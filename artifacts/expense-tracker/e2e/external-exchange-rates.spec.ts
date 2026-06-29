import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";

/**
 * E2E coverage for the "Edit exchange rates" dialog on the external trip
 * detail page (artifacts/expense-tracker/src/pages/external/detail.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The dialog lets an external-user open rate rows, add new rates, edit
 * existing values, remove rows, and save.  After save the component calls
 * updateTrip.mutateAsync → refresh() → query invalidation, and the chip strip
 * on the detail page must reflect the saved rates.  None of this path had
 * automated e2e coverage.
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
 *   4. Navigate to /external/trips/:id.
 *
 * After a save the component invalidates the trip query which triggers a fresh
 * GET, and because our mock is stateful it returns the mutated currentRates —
 * so the chip strip updates just as it would in production.
 *
 * Covered
 *   ✓ dialog opens with existing rate chips rendered in the form rows
 *   ✓ adding a new currency rate saves correctly → new chip appears
 *   ✓ editing an existing rate value saves correctly → chip shows new value
 *   ✓ removing a rate saves correctly → chip disappears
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
    },
    activities: [],
    expenses: [],
    summary: {
      plannedTotal: 5_000_000,
      actualTotal: 2_000_000,
      byActivity: [],
      byCategory: [],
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

test.describe("External trip: exchange rate editor (web)", () => {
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

  // ── tests ────────────────────────────────────────────────────────────────────

  test("dialog opens with existing rates already populated in form rows", async ({
    page,
  }) => {
    await setupMocks(page, [{ currency: "USD", rate: 20_000 }]);
    await openDetailPage(page);

    // The chip strip shows the initial rate before we open anything.
    await expect(page.getByText(/1 USD = 20,000/)).toBeVisible();

    // Open the dialog.
    await page.getByTestId("button-edit-exchange-rates").click();
    const dialog = page.getByTestId("dialog-exchange-rates");
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    // The existing USD rate must be pre-loaded into its input field.
    await expect(page.getByTestId("input-rate-USD")).toBeVisible();
    const rateValue = await page.getByTestId("input-rate-USD").inputValue();
    expect(parseFloat(rateValue.replace(/,/g, ""))).toBe(20_000);
  });

  test("adding a new currency rate saves correctly and the chip appears", async ({
    page,
  }) => {
    // Start with no rates so we can verify the chip count goes from 0 to 1.
    await setupMocks(page, []);
    await openDetailPage(page);

    // No exchange-rate chips before adding anything.
    await expect(page.getByTestId("button-edit-exchange-rates-badge")).not.toBeVisible();

    // Open dialog.
    await page.getByTestId("button-edit-exchange-rates").click();
    await expect(page.getByTestId("dialog-exchange-rates")).toBeVisible({
      timeout: 5_000,
    });

    // Add USD at 20,000.
    await page.getByTestId("input-new-rate-currency").fill("USD");
    await page.getByTestId("input-new-rate-value").fill("20000");
    await page.getByTestId("button-add-rate").click();

    // The USD row must appear in the editor.
    await expect(page.getByTestId("input-rate-USD")).toBeVisible({
      timeout: 3_000,
    });

    // Save.
    await page.getByTestId("button-save-rates").click();

    // Dialog must close.
    await expect(page.getByTestId("dialog-exchange-rates")).toBeHidden({
      timeout: 10_000,
    });

    // Chip strip must now show the new rate.
    await expect(page.getByText(/1 USD = 20,000/)).toBeVisible({
      timeout: 10_000,
    });
  });

  test("editing an existing rate value saves correctly and chip reflects the new value", async ({
    page,
  }) => {
    await setupMocks(page, [{ currency: "USD", rate: 20_000 }]);
    await openDetailPage(page);

    await expect(page.getByText(/1 USD = 20,000/)).toBeVisible();

    // Open dialog and change the USD rate to 21,500.
    await page.getByTestId("button-edit-exchange-rates").click();
    await expect(page.getByTestId("dialog-exchange-rates")).toBeVisible({
      timeout: 5_000,
    });

    const rateInput = page.getByTestId("input-rate-USD");
    await rateInput.clear();
    await rateInput.fill("21500");

    await page.getByTestId("button-save-rates").click();
    await expect(page.getByTestId("dialog-exchange-rates")).toBeHidden({
      timeout: 10_000,
    });

    // Chip must show the updated value.
    await expect(page.getByText(/1 USD = 21,500/)).toBeVisible({
      timeout: 10_000,
    });
    // The old value must be gone.
    await expect(page.getByText(/1 USD = 20,000/)).not.toBeVisible();
  });

  test("removing a rate saves correctly and chip disappears", async ({
    page,
  }) => {
    await setupMocks(page, [
      { currency: "USD", rate: 20_000 },
      { currency: "THB", rate: 580 },
    ]);
    await openDetailPage(page);

    // Both chips visible initially.
    await expect(page.getByText(/1 USD = 20,000/)).toBeVisible();
    await expect(page.getByText(/1 THB = 580/)).toBeVisible();

    // Open the dialog and remove THB.
    await page.getByTestId("button-edit-exchange-rates").click();
    await expect(page.getByTestId("dialog-exchange-rates")).toBeVisible({
      timeout: 5_000,
    });

    await page.getByTestId("button-remove-rate-THB").click();
    // THB input row must disappear from the editor.
    await expect(page.getByTestId("input-rate-THB")).not.toBeVisible();

    await page.getByTestId("button-save-rates").click();
    await expect(page.getByTestId("dialog-exchange-rates")).toBeHidden({
      timeout: 10_000,
    });

    // USD chip must remain; THB chip must be gone.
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

    await page.getByTestId("button-edit-exchange-rates").click();
    await expect(page.getByTestId("dialog-exchange-rates")).toBeVisible({
      timeout: 5_000,
    });

    const saveBtn = page.getByTestId("button-save-rates");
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

    await page.getByTestId("button-edit-exchange-rates").click();
    await expect(page.getByTestId("dialog-exchange-rates")).toBeVisible({
      timeout: 5_000,
    });

    const saveBtn = page.getByTestId("button-save-rates");
    await expect(saveBtn).toBeEnabled();

    const rateInput = page.getByTestId("input-rate-USD");
    await rateInput.clear();
    await rateInput.fill("0");

    await expect(saveBtn).toBeDisabled();
    await expect(page.getByTestId("error-rate-USD")).toBeVisible();

    expect(mocks.patchCount()).toBe(0);
  });

  test("opening dialog via the badge-strip edit button also works", async ({
    page,
  }) => {
    await setupMocks(page, [{ currency: "USD", rate: 20_000 }]);
    await openDetailPage(page);

    // Use the badge-strip "ແກ້ໄຂ" button instead of the header button.
    await page.getByTestId("button-edit-exchange-rates-badge").click();

    const dialog = page.getByTestId("dialog-exchange-rates");
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    // USD row must be pre-loaded.
    await expect(page.getByTestId("input-rate-USD")).toBeVisible();
  });
});
