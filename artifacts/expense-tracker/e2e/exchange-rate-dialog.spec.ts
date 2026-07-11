import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";

/**
 * E2E coverage for exchange-rate editing on the external trip detail page
 * (`/external/trips/:id`).  Rates are edited inside the merged "Edit plan"
 * dialog, opened directly via the pencil button on the rates badge row.
 *
 * Validation logic under test (web dialog):
 *   - Clearing a rate input makes the per-field error label visible
 *     (`error-rate-{currency}`) and disables the Save button
 *     (`button-save-plan`).
 *   - Typing a valid positive number removes the error label and re-enables
 *     the Save button.
 *   - A successful save round-trip closes the dialog.
 *
 * Auth: magic.employee@example.com (any seeded user works — both the
 * /api/me and external trip GET endpoints are intercepted via page.route(),
 * so the server's guards are never reached).
 *
 * testIDs used:
 *   button-edit-exchange-rates-badge — opens the merged edit-plan dialog
 *   dialog-edit-plan                 — the dialog root element
 *   input-rate-{currency}            — editable rate field for each currency
 *   error-rate-{currency}            — per-field error label (rendered when invalid)
 *   button-save-plan                 — Save button (disabled when any rate invalid)
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "exchange-rate-dialog-clerk-state.json",
);

const MOCK_TRIP_ID = 9900;

const MOCK_TRIP_RESPONSE = {
  trip: {
    id: MOCK_TRIP_ID,
    tripName: "E2E Rate Dialog Test Trip",
    destination: "Bangkok",
    startDate: "2026-06-01",
    endDate: "2026-06-10",
    baseCurrency: "LAK",
    exchangeRates: [{ currency: "USD", rate: 18500 }],
    totalCash: null,
    permission: "OWNER",
    isOwner: true,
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

/**
 * Mock /api/me to return an external user so ExternalAwareApp routes to
 * ExternalRoutes (which has /external/trips/:id) instead of EmployeeRoutes.
 */
const MOCK_EXTERNAL_USER = {
  id: "ext-test-user",
  fullName: "External Tester",
  department: "External",
  role: "EMPLOYEE",
  status: "ACTIVE",
  needsProfileUpdate: false,
  isExternal: true,
};

/** Intercept /api/me and all external trip API calls with deterministic mock data. */
async function mockExternalTripApi(
  page: Parameters<typeof signInAs>[0],
): Promise<void> {
  await page.route(`**/api/me`, (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(MOCK_EXTERNAL_USER),
      });
    } else {
      route.continue();
    }
  });

  await page.route(`**/api/external/trips/${MOCK_TRIP_ID}`, (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(MOCK_TRIP_RESPONSE),
      });
    } else if (
      route.request().method() === "PATCH" ||
      route.request().method() === "PUT"
    ) {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ id: MOCK_TRIP_ID }),
      });
    } else {
      route.continue();
    }
  });
}

test.describe("Exchange rate dialog — web", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test("clearing a rate shows the error label and disables Save; typing a valid rate restores Save", async ({
    page,
  }) => {
    await mockExternalTripApi(page);

    await page.goto(`/external/trips/${MOCK_TRIP_ID}`, {
      waitUntil: "domcontentloaded",
    });

    await expect(
      page.getByText(MOCK_TRIP_RESPONSE.trip.tripName),
    ).toBeVisible({ timeout: 10_000 });

    await page.getByTestId("button-edit-exchange-rates-badge").click();

    const dialog = page.getByTestId("dialog-edit-plan");
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    const rateInput = dialog.getByTestId("input-rate-USD");
    await expect(rateInput).toBeVisible();

    const errorLabel = dialog.getByTestId("error-rate-USD");
    const saveBtn = dialog.getByTestId("button-save-plan");

    await expect(errorLabel).toBeHidden();
    await expect(saveBtn).toBeEnabled();

    await rateInput.clear();

    await expect(errorLabel).toBeVisible({ timeout: 3_000 });
    await expect(saveBtn).toBeDisabled({ timeout: 3_000 });

    await rateInput.fill("18500");

    await expect(errorLabel).toBeHidden({ timeout: 3_000 });
    await expect(saveBtn).toBeEnabled({ timeout: 3_000 });
  });

  test("a zero rate shows the error label and disables Save; correcting it re-enables Save", async ({
    page,
  }) => {
    await mockExternalTripApi(page);

    await page.goto(`/external/trips/${MOCK_TRIP_ID}`, {
      waitUntil: "domcontentloaded",
    });

    await expect(
      page.getByText(MOCK_TRIP_RESPONSE.trip.tripName),
    ).toBeVisible({ timeout: 10_000 });

    await page.getByTestId("button-edit-exchange-rates-badge").click();

    const dialog = page.getByTestId("dialog-edit-plan");
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    const rateInput = dialog.getByTestId("input-rate-USD");
    const errorLabel = dialog.getByTestId("error-rate-USD");
    const saveBtn = dialog.getByTestId("button-save-plan");

    await rateInput.fill("0");

    await expect(errorLabel).toBeVisible({ timeout: 3_000 });
    await expect(saveBtn).toBeDisabled({ timeout: 3_000 });

    await rateInput.fill("25000");

    await expect(errorLabel).toBeHidden({ timeout: 3_000 });
    await expect(saveBtn).toBeEnabled({ timeout: 3_000 });
  });

  test("Save triggers a PATCH and closes the dialog on success", async ({
    page,
  }) => {
    let saveRequestBody: unknown = null;

    await page.route(`**/api/me`, (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(MOCK_EXTERNAL_USER),
        });
      } else {
        route.continue();
      }
    });

    await page.route(`**/api/external/trips/${MOCK_TRIP_ID}`, (route) => {
      if (route.request().method() === "GET") {
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(MOCK_TRIP_RESPONSE),
        });
      } else if (route.request().method() === "PATCH") {
        saveRequestBody = JSON.parse(route.request().postData() ?? "{}");
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ...MOCK_TRIP_RESPONSE.trip,
            exchangeRates: [{ currency: "USD", rate: 20000 }],
          }),
        });
      } else {
        route.continue();
      }
    });

    await page.goto(`/external/trips/${MOCK_TRIP_ID}`, {
      waitUntil: "domcontentloaded",
    });

    await expect(
      page.getByText(MOCK_TRIP_RESPONSE.trip.tripName),
    ).toBeVisible({ timeout: 10_000 });

    await page.getByTestId("button-edit-exchange-rates-badge").click();

    const dialog = page.getByTestId("dialog-edit-plan");
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    const rateInput = dialog.getByTestId("input-rate-USD");
    await rateInput.fill("20000");

    const saveBtn = dialog.getByTestId("button-save-plan");
    await expect(saveBtn).toBeEnabled();
    await saveBtn.click();

    await expect(dialog).toBeHidden({ timeout: 10_000 });

    expect(saveRequestBody).toBeTruthy();
  });
});
