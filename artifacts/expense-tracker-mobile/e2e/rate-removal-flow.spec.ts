import { test, expect } from "@playwright/test";
import { describeMetroOnly } from "./helpers";

/**
 * E2E coverage for the guarded exchange-rate REMOVAL flow on the external trip
 * detail screen (`/(home)/external/[id]`).
 *
 * The rate-removal confirmation ("Remove anyway" / "Keep rate") is driven by
 * `showConfirm`, which on web delegates to the browser-native `confirm()`
 * dialog. Playwright intercepts that dialog via `page.on("dialog", ...)`.
 *
 * What is tested:
 *   1. Tapping the trash icon for a currency that has expenses in use shows the
 *      browser confirm dialog with the correct expense count and currency name.
 *   2. Dismissing the dialog ("Keep rate") leaves the rate row intact in the
 *      editor modal.
 *   3. Accepting the dialog ("Remove anyway") removes the rate row from the
 *      modal and, after saving, the expense-edit sheet shows the "no rate"
 *      warning for that currency.
 *
 * The test does NOT require a real external Clerk account. It:
 *   1. Intercepts GET /api/users/me → { isExternal: true, ... }
 *   2. Intercepts GET /api/external/trips/:id → trip with one USD rate and one
 *      USD expense (so the removal prompt fires for USD).
 *   3. Intercepts PATCH /api/external/trips/:id → 200; subsequent GETs return
 *      the trip without the USD rate so the expense-edit sheet detects the gap.
 *
 * testIDs used:
 *   external-edit-btn                — opens the Edit/Delete chooser
 *   external-chooser-edit-plan       — chooser entry that opens the edit-plan modal (rates inside)
 *   external-remove-rate-{currency}  — trash button per currency row
 *   external-rate-input-{currency}   — rate value input per currency row
 *   external-edit-plan-save          — Save button inside the modal
 *   external-edit-expense-{id}       — edit pencil button per expense row
 *   external-rate-warning            — no-rate warning inside the expense sheet
 */

const MOCK_TRIP_ID = 9902;
const MOCK_EXPENSE_ID = 101;

/**
 * Second fixture trip: no expenses, so removing the USD rate fires NO
 * confirmation dialog and the removal is applied immediately. Used to test
 * that the Save button stays enabled when the rate list becomes empty.
 */
const MOCK_TRIP_ID_EMPTY = 9903;

const MOCK_USER = {
  id: 2,
  clerkId: "user_mock_removal",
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

function makeTripResponse(includeUsdRate: boolean) {
  return {
    trip: {
      id: MOCK_TRIP_ID,
      tripName: "Rate Removal E2E Trip",
      destination: "Bangkok",
      startDate: "2026-06-01",
      endDate: "2026-06-10",
      baseCurrency: "LAK",
      exchangeRates: includeUsdRate ? [{ currency: "USD", rate: 18500 }] : [],
      permission: "EDIT",
      isOwner: true,
    },
    activities: [],
    expenses: [
      {
        id: MOCK_EXPENSE_ID,
        tripId: MOCK_TRIP_ID,
        activityId: null,
        activityName: null,
        category: "Meals",
        expenseDate: "2026-06-02",
        amountPaid: 50,
        currency: "USD",
        exchangeRate: 18500,
        amountLak: 925000,
        remark: null,
        attachments: [],
      },
    ],
    summary: {
      plannedTotal: 2000000,
      actualTotal: 925000,
      byActivity: [],
      byCategory: [],
    },
  };
}

async function installMocks(
  page: import("@playwright/test").Page,
  opts: { rateRemovedAfterPatch?: boolean } = {},
): Promise<void> {
  let patched = false;

  await page.route("**/api/users/me", (route) => {
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_USER),
    });
  });

  await page.route(`**/api/external/trips/${MOCK_TRIP_ID}`, (route) => {
    const method = route.request().method();
    if (method === "GET") {
      const includeRate = !opts.rateRemovedAfterPatch || !patched;
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(makeTripResponse(includeRate)),
      });
    } else if (method === "PATCH" || method === "PUT") {
      patched = true;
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

const MOCK_TRIP_EMPTY_RESPONSE = {
  trip: {
    id: MOCK_TRIP_ID_EMPTY,
    tripName: "Empty Expenses Rate Removal Trip",
    destination: "Tokyo",
    startDate: "2026-08-01",
    endDate: "2026-08-05",
    baseCurrency: "LAK",
    exchangeRates: [{ currency: "USD", rate: 18500 }],
    permission: "EDIT",
    isOwner: true,
  },
  activities: [],
  expenses: [],
  summary: {
    plannedTotal: 0,
    actualTotal: 0,
    byActivity: [],
    byCategory: [],
  },
};

async function installEmptyMocks(
  page: import("@playwright/test").Page,
): Promise<void> {
  await page.route("**/api/users/me", (route) => {
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_USER),
    });
  });

  await page.route(`**/api/external/trips/${MOCK_TRIP_ID_EMPTY}`, (route) => {
    const method = route.request().method();
    if (method === "GET") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(MOCK_TRIP_EMPTY_RESPONSE),
      });
    } else if (method === "PATCH" || method === "PUT") {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ id: MOCK_TRIP_ID_EMPTY }),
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

describeMetroOnly("Rate-removal confirmation — mobile", (_ctx) => {
  test("tapping trash for a used currency shows a confirm dialog containing the expense count and currency", async ({
    page,
  }) => {
    await installMocks(page);
    await page.goto(`/external/${MOCK_TRIP_ID}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Rate Removal E2E Trip")).toBeVisible({ timeout: 15_000 });

    await page.getByTestId("external-edit-btn").click();
    await page.getByTestId("external-chooser-edit-plan").click();
    const rateInput = page.getByTestId("external-rate-input-USD");
    await expect(rateInput).toBeVisible({ timeout: 5_000 });

    let dialogText = "";
    page.once("dialog", (dialog) => {
      dialogText = dialog.message();
      dialog.dismiss();
    });

    await page.getByTestId("external-remove-rate-USD").click();

    await expect(async () => {
      expect(dialogText).toContain("USD");
      expect(dialogText).toMatch(/1/);
    }).toPass({ timeout: 3_000 });
  });

  test('"Keep rate" — dismissing the confirm dialog leaves the rate row in the editor', async ({
    page,
  }) => {
    await installMocks(page);
    await page.goto(`/external/${MOCK_TRIP_ID}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Rate Removal E2E Trip")).toBeVisible({ timeout: 15_000 });

    await page.getByTestId("external-edit-btn").click();
    await page.getByTestId("external-chooser-edit-plan").click();
    const rateInput = page.getByTestId("external-rate-input-USD");
    await expect(rateInput).toBeVisible({ timeout: 5_000 });

    page.once("dialog", (dialog) => {
      dialog.dismiss();
    });

    await page.getByTestId("external-remove-rate-USD").click();

    await expect(rateInput).toBeVisible({ timeout: 3_000 });
  });

  test('"Remove anyway" — accepting the confirm dialog removes the rate row from the editor', async ({
    page,
  }) => {
    await installMocks(page);
    await page.goto(`/external/${MOCK_TRIP_ID}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Rate Removal E2E Trip")).toBeVisible({ timeout: 15_000 });

    await page.getByTestId("external-edit-btn").click();
    await page.getByTestId("external-chooser-edit-plan").click();
    const rateInput = page.getByTestId("external-rate-input-USD");
    await expect(rateInput).toBeVisible({ timeout: 5_000 });

    page.once("dialog", (dialog) => {
      dialog.accept();
    });

    await page.getByTestId("external-remove-rate-USD").click();

    await expect(rateInput).toBeHidden({ timeout: 3_000 });
  });

  test('"Remove anyway" then Save — the expense-edit sheet shows the no-rate warning', async ({
    page,
  }) => {
    await installMocks(page, { rateRemovedAfterPatch: true });
    await page.goto(`/external/${MOCK_TRIP_ID}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Rate Removal E2E Trip")).toBeVisible({ timeout: 15_000 });

    await page.getByTestId("external-edit-btn").click();
    await page.getByTestId("external-chooser-edit-plan").click();
    const rateInput = page.getByTestId("external-rate-input-USD");
    await expect(rateInput).toBeVisible({ timeout: 5_000 });

    page.once("dialog", (dialog) => {
      dialog.accept();
    });

    await page.getByTestId("external-remove-rate-USD").click();
    await expect(rateInput).toBeHidden({ timeout: 3_000 });

    await page.getByTestId("external-edit-plan-save").click();

    await expect(page.getByTestId("external-edit-btn")).toBeVisible({ timeout: 5_000 });

    await page.getByTestId(`external-edit-expense-${MOCK_EXPENSE_ID}`).click();

    await expect(page.getByTestId("external-rate-warning")).toBeVisible({ timeout: 5_000 });
  });
});

describeMetroOnly("Empty-rates save — mobile", (_ctx) => {
  /**
   * Core regression guard for the task: when ALL rates are removed (no
   * confirmation dialog because the trip has no expenses in that currency),
   * the Save button must remain ENABLED — `hasInvalidRate` is false for an
   * empty list because Array.prototype.some() on [] always returns false.
   */
  test("removing the last rate (no expenses) keeps the Save button enabled", async ({
    page,
  }) => {
    await installEmptyMocks(page);

    await page.goto(`/external/${MOCK_TRIP_ID_EMPTY}`, {
      waitUntil: "domcontentloaded",
    });

    await expect(
      page.getByText(MOCK_TRIP_EMPTY_RESPONSE.trip.tripName),
    ).toBeVisible({ timeout: 15_000 });

    await page.getByTestId("external-edit-btn").click();
    await page.getByTestId("external-chooser-edit-plan").click();

    const rateInput = page.getByTestId("external-rate-input-USD");
    await expect(rateInput).toBeVisible({ timeout: 5_000 });

    const saveBtn = page.getByTestId("external-edit-plan-save");
    await expect(saveBtn).not.toBeDisabled();

    await page.getByTestId("external-remove-rate-USD").click();

    await expect(rateInput).toBeHidden({ timeout: 3_000 });

    await expect(saveBtn).not.toBeDisabled({ timeout: 3_000 });
  });

  /**
   * Verifies that saving an empty rate list sends `{ exchangeRates: [] }` in
   * the PATCH body and that the modal closes on a 200 response.
   */
  test("saving with an empty rate list sends exchangeRates:[] and closes the modal", async ({
    page,
  }) => {
    await installEmptyMocks(page);

    await page.goto(`/external/${MOCK_TRIP_ID_EMPTY}`, {
      waitUntil: "domcontentloaded",
    });

    await expect(
      page.getByText(MOCK_TRIP_EMPTY_RESPONSE.trip.tripName),
    ).toBeVisible({ timeout: 15_000 });

    await page.getByTestId("external-edit-btn").click();
    await page.getByTestId("external-chooser-edit-plan").click();

    const rateInput = page.getByTestId("external-rate-input-USD");
    await expect(rateInput).toBeVisible({ timeout: 5_000 });

    const patchBodyPromise = page.waitForRequest(
      (req) =>
        req.url().includes(`/api/external/trips/${MOCK_TRIP_ID_EMPTY}`) &&
        (req.method() === "PATCH" || req.method() === "PUT"),
    );

    await page.getByTestId("external-remove-rate-USD").click();
    await expect(rateInput).toBeHidden({ timeout: 3_000 });

    await page.getByTestId("external-edit-plan-save").click();

    const patchRequest = await patchBodyPromise;
    const body = JSON.parse(patchRequest.postData() ?? "{}") as {
      exchangeRates?: unknown;
    };
    expect(body).toMatchObject({ exchangeRates: [] });

    await expect(page.getByTestId("external-edit-plan-save")).toBeHidden({
      timeout: 5_000,
    });
  });
});
