import { test, expect } from "@playwright/test";
import { describeMetroOnly } from "./helpers";

/**
 * E2E coverage for the exchange-rate editor modal on the external trip detail
 * screen in the Expo mobile app (`/(home)/external/[id]`).
 *
 * Validation logic under test (mobile modal):
 *   - Clearing a rate input makes the per-field error label visible
 *     (`external-rate-error-{currency}`) and disables the Save button
 *     (`external-edit-plan-save`).
 *   - Typing a valid positive number removes the error label and re-enables
 *     the Save button.
 *
 * The test does NOT require an actual external user. Instead it:
 *   1. Intercepts GET /api/me to return { isExternal: true, ... } so the
 *      home-layout guard permits navigation into the external screen.
 *   2. Intercepts GET /api/external/trips/:id to return a deterministic mock
 *      trip with one USD exchange rate.
 *   3. Intercepts PATCH /api/external/trips/:id to return 200 for the save.
 *
 * testIDs used:
 *   external-edit-btn               — opens the Edit/Delete chooser
 *   external-chooser-edit-plan      — chooser entry that opens the edit-plan modal
 *   external-rate-input-{currency}  — editable rate field for each currency
 *   external-rate-error-{currency}  — per-field error label (visible when invalid)
 *   external-edit-plan-save         — Save button (disabled when any rate invalid)
 */

const MOCK_TRIP_ID = 9901;

const MOCK_USER = {
  id: 1,
  clerkId: "user_mock",
  email: "magic.employee@example.com",
  firstName: "Magic",
  lastName: "Employee",
  fullName: "Magic Employee",
  nickName: null,
  gender: null,
  department: "ບຸກຄົນພາຍນອກ",
  employeeId: null,
  employeeLevelId: null,
  role: "EMPLOYEE",
  isExternal: true,
  status: "ACTIVE",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const MOCK_TRIP_RESPONSE = {
  trip: {
    id: MOCK_TRIP_ID,
    tripName: "Mobile E2E Rate Dialog Test",
    destination: "Bangkok",
    startDate: "2026-06-01",
    endDate: "2026-06-10",
    baseCurrency: "LAK",
    permission: "OWNER",
    isOwner: true,
    exchangeRates: [{ currency: "USD", rate: 18500 }],
  },
  activities: [],
  expenses: [],
  summary: {
    plannedTotal: 0,
    actualTotal: 0,
    byActivity: [],
    byCategory: [],
    // The detail screen maps over this unconditionally — omitting it
    // crashes the screen into the ErrorBoundary.
    currencyTotals: [],
  },
};

/**
 * Install page-level route intercepts that fake the external-user profile and
 * external trip data so the mobile app can render the external detail screen
 * without a real external Clerk account.
 */
async function installExternalMocks(
  page: import("@playwright/test").Page,
): Promise<void> {
  // NOTE: the mobile api-client fetches the profile at `/api/me` (see
  // lib/api-client-react generated client), NOT `/api/users/me`.
  await page.route("**/api/me", (route) => {
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_USER),
    });
  });

  await page.route(`**/api/external/trips/${MOCK_TRIP_ID}`, (route) => {
    const method = route.request().method();
    if (method === "GET") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(MOCK_TRIP_RESPONSE),
      });
    } else if (method === "PATCH" || method === "PUT") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ id: MOCK_TRIP_ID }),
      });
    } else {
      route.continue();
    }
  });

  await page.route("**/api/external/trips", (route) => {
    if (route.request().method() === "GET") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
    } else {
      route.continue();
    }
  });
}

describeMetroOnly("Exchange rate modal — mobile", (ctx) => {
  test("clearing a rate shows the error label and disables Save; typing a valid rate restores Save", async ({
    page,
  }) => {
    await installExternalMocks(page);

    await page.goto(`/external/${MOCK_TRIP_ID}`, {
      waitUntil: "domcontentloaded",
    });

    await expect(page.getByText(MOCK_TRIP_RESPONSE.trip.tripName)).toBeVisible({
      timeout: 15_000,
    });

    await page.getByTestId("external-edit-btn").click();
    await page.getByTestId("external-chooser-edit-plan").click();

    const rateInput = page.getByTestId("external-rate-input-USD");
    await expect(rateInput).toBeVisible({ timeout: 5_000 });

    const errorLabel = page.getByTestId("external-rate-error-USD");
    const saveBtn = page.getByTestId("external-edit-plan-save");

    await expect(errorLabel).toBeHidden();
    await expect(saveBtn).not.toBeDisabled();

    await rateInput.clear();

    await expect(errorLabel).toBeVisible({ timeout: 3_000 });
    await expect(saveBtn).toBeDisabled({ timeout: 3_000 });

    await page.evaluate((selector) => {
      const el = document.querySelector(`[data-testid="${selector}"], [testid="${selector}"]`) as HTMLInputElement | null;
      if (!el) return;
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      nativeInputValueSetter?.call(el, "18500");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, "external-rate-input-USD");

    await rateInput.fill("18500");

    await expect(errorLabel).toBeHidden({ timeout: 3_000 });
    await expect(saveBtn).not.toBeDisabled({ timeout: 3_000 });
  });

  test("a zero rate shows the error label and disables Save; a positive rate clears the error", async ({
    page,
  }) => {
    await installExternalMocks(page);

    await page.goto(`/external/${MOCK_TRIP_ID}`, {
      waitUntil: "domcontentloaded",
    });

    await expect(page.getByText(MOCK_TRIP_RESPONSE.trip.tripName)).toBeVisible({
      timeout: 15_000,
    });

    await page.getByTestId("external-edit-btn").click();
    await page.getByTestId("external-chooser-edit-plan").click();

    const rateInput = page.getByTestId("external-rate-input-USD");
    await expect(rateInput).toBeVisible({ timeout: 5_000 });

    const errorLabel = page.getByTestId("external-rate-error-USD");
    const saveBtn = page.getByTestId("external-edit-plan-save");

    await rateInput.fill("0");

    await expect(errorLabel).toBeVisible({ timeout: 3_000 });
    await expect(saveBtn).toBeDisabled({ timeout: 3_000 });

    await rateInput.fill("25000");

    await expect(errorLabel).toBeHidden({ timeout: 3_000 });
    await expect(saveBtn).not.toBeDisabled({ timeout: 3_000 });
  });
});
