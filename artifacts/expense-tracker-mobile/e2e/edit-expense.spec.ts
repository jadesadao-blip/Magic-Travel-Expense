import { test, expect, type Page } from "@playwright/test";
import { toIso, describeMetroOnly } from './helpers';
import { t } from "./i18n";
import { signInAs } from './session';

/**
 * E2E coverage for the expense edit flow — two interaction paths:
 *
 * PATH A — Long-press menu (Expo web build, requires Metro dev server):
 *   On web, `handleLongPressMenu` calls `globalThis.confirm()` twice:
 *     1. "…ແກ້ໄຂລາຍຈ່າຍນີ້?"  — OK → setEditingExpense (Edit)
 *     2. "…ລຶບລາຍຈ່າຍນີ້?"   — OK → handleDeletePress (Delete)
 *   Accepting the FIRST confirm is the correct way to trigger Edit from the
 *   long-press menu on the Expo web build. These tests target /trip/:id
 *   (Expo Router) and AddExpenseSheet ("ແກ້ໄຂຄ່າໃຊ້ຈ່າຍ").
 *   Requires the Expo Metro dev server (localhost:8082). Excluded from the
 *   one-command suite (test:e2e:all) because Metro is not running in the
 *   standard Replit environment.
 *
 * PATH B — Tap-to-edit (web app, REPLIT_EXPO_DEV_DOMAIN = Vite app):
 *   A simple click on an expense row opens EditExpenseModal pre-filled with
 *   the current values. Saving fires PATCH /api/expenses/:id and React Query
 *   invalidates the timeline. These tests target /trips/:id (web app) and
 *   EditExpenseModal ("ແກ້ໄຂລາຍຈ່າຍ"). Runs in the one-command suite.
 *
 * ─── Runtime note ─────────────────────────────────────────────────────────
 * In Replit, REPLIT_EXPO_DEV_DOMAIN resolves to the Vite web app, NOT the
 * Expo Metro server. Path A tests therefore require Metro to be accessible
 * (e.g. via E2E_BASE_URL=http://localhost:8082). Path B tests run against
 * the web app and pass in the standard Replit environment.
 * ──────────────────────────────────────────────────────────────────────────
 *
 * Auth uses the backend-ticket strategy (signInAs) for all tests.
 * Seeding uses same-origin fetch inside page.evaluate so the Clerk session
 * cookie is forwarded automatically (no explicit Authorization header needed).
 * All seeded trips are deleted in finally-blocks.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

/**
 * Make an authenticated same-origin API call from inside the signed-in page.
 * Uses a relative `/api` path (Vite dev proxy) so the Clerk session cookie
 * is forwarded automatically — no explicit Authorization header needed.
 */
async function apiFetch<T>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: T | null }> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const res = await fetch(`/api${path}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      let json: unknown = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }
      return { status: res.status, json } as { status: number; json: T | null };
    },
    { method, path, body },
  );
}

/** Seed a trip and one expense via the API, returning their IDs and the description. */
async function seedTripAndExpense(
  page: Page,
  description?: string,
  amountPaid = 75_000,
): Promise<{ tripId: number; expenseId: number; description: string }> {
  // Navigate to a valid HTTP origin so relative-URL fetches work
  // (page starts at about:blank when using storageState without explicit goto).
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const tripName = `Mobile Edit E2E ${Date.now()}`;
  const desc = description ?? `Edit Test Expense ${Date.now()}`;

  const tripRes = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Vientiane",
    startDate: toIso(-5),
    endDate: toIso(5),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [],
  });
  expect(tripRes.status).toBe(201);
  const tripId = tripRes.json!.id;

  const expenseRes = await apiFetch<{ id: number }>(
    page,
    "POST",
    `/trips/${tripId}/expenses`,
    {
      description: desc,
      expenseDate: toIso(0),
      amountPaid,
      currency: "LAK",
      exchangeRate: 1,
      isNoBill: false,
    },
  );
  expect(expenseRes.status).toBe(201);
  const expenseId = expenseRes.json!.id;

  return { tripId, expenseId, description: desc };
}

/**
 * Simulate a long-press by holding the pointer for longer than the
 * component's delayLongPress (400 ms).
 */
async function longPress(page: Page, locator: ReturnType<Page["getByTestId"]>) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Could not get bounding box for long-press target");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.waitForTimeout(500);
  await page.mouse.up();
}

// ---------------------------------------------------------------------------
// PATH A — Long-press menu tests (Expo Metro dev server only)
//
// These tests navigate to /trip/:id (Expo Router) and use the AddExpenseSheet
// component. They require the Expo Metro dev server at localhost:8082.
// Run individually with:
//   E2E_BASE_URL=http://localhost:8082 pnpm test:e2e:edit-expense
// ---------------------------------------------------------------------------

describeMetroOnly("Edit Expense — Metro paths", () => {
  test.describe("PATH A — Long-press menu (Metro dev server only)", () => {
    test(
      "long-pressing an expense row and accepting the Edit confirm opens the edit form pre-populated with the expense description",
      async ({ page }) => {
        const { tripId, expenseId, description } = await seedTripAndExpense(page);

        await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

        const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
        await expect(expenseRow).toBeVisible({ timeout: 20_000 });
        await expect(page.getByText(description)).toBeVisible();

        // On the Expo web build, handleLongPressMenu calls globalThis.confirm()
        // for Edit first. Accepting that dialog calls setEditingExpense and opens
        // AddExpenseSheet in edit mode.
        const dialogs: Array<{ type: string; message: string }> = [];
        page.on("dialog", async (dialog) => {
          dialogs.push({ type: dialog.type(), message: dialog.message() });
          await dialog.accept();
        });

        await longPress(page, expenseRow);

        // AddExpenseSheet must appear in edit mode.
        await expect(page.getByText(t.addExpense.editTitle)).toBeVisible({
          timeout: 10_000,
        });

        // Exactly one confirm dialog must have fired — the Edit confirm.
        const confirmDialogs = dialogs.filter((d) => d.type === "confirm");
        expect(confirmDialogs).toHaveLength(1);
        expect(confirmDialogs[0].message).toContain("ແກ້ໄຂລາຍຈ່າຍນີ້");

        // The description input must be pre-filled with the expense's description.
        const descriptionInput = page.getByTestId("expense-description-input");
        await expect(descriptionInput).toBeVisible({ timeout: 5_000 });
        await expect(descriptionInput).toHaveValue(description);
      },
    );

    test(
      "dismissing the Edit confirm from the long-press menu leaves the expense row intact and does not open the edit form",
      async ({ page }) => {
        const { tripId, expenseId, description } = await seedTripAndExpense(page);

        await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

        const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
        await expect(expenseRow).toBeVisible({ timeout: 20_000 });

        // Dismiss every dialog: the Edit confirm is dismissed (no edit), and the
        // subsequent Delete confirm is also dismissed (no delete).
        page.on("dialog", async (dialog) => {
          await dialog.dismiss();
        });

        await longPress(page, expenseRow);
        await page.waitForTimeout(1_500);

        // The row and description text must still be visible — no action was taken.
        await expect(expenseRow).toBeVisible();
        await expect(page.getByText(description)).toBeVisible();

        // The edit sheet must NOT have opened.
        await expect(page.getByText(t.addExpense.editTitle)).toBeHidden();
      },
    );
  });
}, { email: EMPLOYEE_EMAIL });

// ---------------------------------------------------------------------------
// PATH B — Tap-to-edit tests (Vite web app at REPLIT_DEV_DOMAIN)
//
// These tests navigate to /trips/:id (web app route) and interact with
// EditExpenseModal. They do NOT require the Expo Metro dev server and are
// included in the one-command suite (test:e2e:all).
// ---------------------------------------------------------------------------

const PATH_B_STORAGE_STATE = "/tmp/edit-expense-web-storageState.json";

test.describe("Edit Expense — Web app paths", () => {
  test.use({ storageState: PATH_B_STORAGE_STATE });

  test.beforeAll(async ({ browser }) => {
    const bCtx = await browser.newContext({ storageState: undefined });
    const p = await bCtx.newPage();
    await signInAs(p, EMPLOYEE_EMAIL);
    await bCtx.storageState({ path: PATH_B_STORAGE_STATE });
    await bCtx.close();
  });

  test("tapping an expense row opens the edit modal pre-filled with the expense's values", async ({
    page,
  }) => {
    const description = `Pre-fill check ${Date.now()}`;
    const amountPaid = 123_000;
    const { tripId, expenseId } = await seedTripAndExpense(
      page,
      description,
      amountPaid,
    );

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
      await expect(expenseRow).toBeVisible({ timeout: 20_000 });

      // Tap (click) the row — opens EditExpenseModal in edit mode.
      await expenseRow.click();

      // The edit modal is open and shows the edit-specific title.
      await expect(page.getByText(t.external.editExpenseTitle)).toBeVisible({
        timeout: 10_000,
      });

      const saveButton = page.getByTestId("button-save-expense");
      await expect(saveButton).toBeVisible();

      // Description field is pre-filled with the seeded value.
      await expect(page.getByTestId("input-description")).toHaveValue(
        description,
      );

      // Amount field is pre-filled with the seeded amount. The input formats the
      // value with commas (e.g. 123000 → "123,000"), so match against the
      // formatted string rather than the raw number.
      await expect(page.getByTestId("input-amount")).toHaveValue(
        amountPaid.toLocaleString("en-US"),
      );

      // Close the modal before cleanup.
      await page.keyboard.press("Escape");
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("closing the edit modal without saving leaves the expense unchanged", async ({
    page,
  }) => {
    const description = `No-save check ${Date.now()}`;
    const { tripId, expenseId } = await seedTripAndExpense(page, description);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
      await expect(expenseRow).toBeVisible({ timeout: 20_000 });
      // The description may appear in multiple places (e.g. expense row AND a
      // trip-ledger card), so scope the assertion to the expense row itself.
      await expect(expenseRow.getByText(description)).toBeVisible();

      // Open the edit modal.
      await expenseRow.click();
      await expect(page.getByText(t.external.editExpenseTitle)).toBeVisible({
        timeout: 10_000,
      });

      // Modify the description field without saving.
      await page.getByTestId("input-description").fill(
        "This edit should not persist",
      );

      // Dismiss the modal via Escape.
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("button-save-expense")).toBeHidden({
        timeout: 10_000,
      });

      // The timeline still shows the original description (scoped to the expense
      // row to avoid strict-mode failures when description text appears elsewhere).
      await expect(expenseRow.getByText(description)).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText("This edit should not persist")).toBeHidden();

      // Verify via the API that the expense is truly unchanged.
      const timelineRes = await apiFetch<
        Array<{ expenses: Array<{ id: number; description: string }> }>
      >(page, "GET", `/trips/${tripId}/timeline`);
      expect(timelineRes.status).toBe(200);
      const expense = timelineRes
        .json!.flatMap((d) => d.expenses)
        .find((e) => e.id === expenseId);
      expect(expense, "expense must still exist in the timeline API").toBeTruthy();
      expect(expense!.description).toBe(description);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("editing description and amount then saving is reflected in the timeline", async ({
    page,
  }) => {
    const originalDescription = `Original ${Date.now()}`;
    const { tripId, expenseId } = await seedTripAndExpense(
      page,
      originalDescription,
      100_000,
    );

    const updatedDescription = `Updated ${Date.now()}`;
    const updatedAmount = "200000";

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
      await expect(expenseRow).toBeVisible({ timeout: 20_000 });

      // Open the edit modal.
      await expenseRow.click();
      await expect(page.getByText(t.external.editExpenseTitle)).toBeVisible({
        timeout: 10_000,
      });

      const saveButton = page.getByTestId("button-save-expense");
      await expect(saveButton).toBeVisible();

      // Update description and amount.
      await page.getByTestId("input-description").fill(updatedDescription);
      await page.getByTestId("input-amount").fill(updatedAmount);

      // Click save.
      await saveButton.click();

      // The modal closes on a successful save.
      await expect(saveButton).toBeHidden({ timeout: 20_000 });

      // The timeline row now shows the updated description. Scope to the expense
      // row to avoid strict-mode failures when description text also appears in
      // other page components (e.g. TripLedgerCard).
      await expect(expenseRow.getByText(updatedDescription)).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByText(originalDescription)).toBeHidden();

      // The updated amount (₭ 200,000) appears in the timeline.
      await expect(page.getByText(/200,000/).first()).toBeVisible({
        timeout: 10_000,
      });

      // Double-check via the API that the persisted values match.
      const timelineRes = await apiFetch<
        Array<{
          expenses: Array<{ id: number; description: string; amountPaid: number }>;
        }>
      >(page, "GET", `/trips/${tripId}/timeline`);
      expect(timelineRes.status).toBe(200);
      const expense = timelineRes
        .json!.flatMap((d) => d.expenses)
        .find((e) => e.id === expenseId);
      expect(expense, "updated expense must exist in timeline API").toBeTruthy();
      expect(expense!.description).toBe(updatedDescription);
      expect(expense!.amountPaid).toBe(Number(updatedAmount));
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("editing the category and saving is reflected in the expense timeline", async ({
    page,
  }) => {
    // Navigate to a valid HTTP origin so relative-URL fetches work
    // (page starts at about:blank when using storageState without explicit goto).
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const CATEGORY_NAME = "ອາຫານ";
    const description = `Category-edit check ${Date.now()}`;

    // Seed a trip with one category so the picker has an option to select.
    const tripRes = await apiFetch<{
      id: number;
      categories: Array<{ id: number }>;
    }>(page, "POST", "/trips", {
      tripName: `Category Edit E2E ${Date.now()}`,
      destination: "Vientiane",
      startDate: toIso(-5),
      endDate: toIso(5),
      baseCurrency: "LAK",
      exchangeRates: [],
      categories: [
        { categoryName: CATEGORY_NAME, allocatedAmount: 500_000, currency: "LAK" },
      ],
    });
    expect(tripRes.status).toBe(201);
    const tripId = tripRes.json!.id;
    const categoryId = tripRes.json!.categories[0].id;

    // Seed an expense with no category.
    const expenseRes = await apiFetch<{ id: number }>(
      page,
      "POST",
      `/trips/${tripId}/expenses`,
      {
        description,
        expenseDate: toIso(0),
        amountPaid: 50_000,
        currency: "LAK",
        exchangeRate: 1,
        isNoBill: false,
      },
    );
    expect(expenseRes.status).toBe(201);
    const expenseId = expenseRes.json!.id;

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
      await expect(expenseRow).toBeVisible({ timeout: 20_000 });

      // Open the edit modal.
      await expenseRow.click();
      await expect(page.getByText(t.external.editExpenseTitle)).toBeVisible({
        timeout: 10_000,
      });

      // Open the category select and pick the category.
      await page.getByTestId("select-category").click();
      await page.getByRole("option", { name: CATEGORY_NAME }).click();

      // Save.
      const saveButton = page.getByTestId("button-save-expense");
      await saveButton.click();
      await expect(saveButton).toBeHidden({ timeout: 20_000 });

      // Verify via the timeline API that categoryId is persisted.
      const timelineRes = await apiFetch<
        Array<{
          expenses: Array<{ id: number; categoryId: number | null }>;
        }>
      >(page, "GET", `/trips/${tripId}/timeline`);
      expect(timelineRes.status).toBe(200);
      const expense = timelineRes
        .json!.flatMap((d) => d.expenses)
        .find((e) => e.id === expenseId);
      expect(expense, "updated expense must exist in timeline API").toBeTruthy();
      expect(expense!.categoryId).toBe(categoryId);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("editing the currency and saving is reflected in the expense timeline", async ({
    page,
  }) => {
    // Navigate to a valid HTTP origin so relative-URL fetches work
    // (page starts at about:blank when using storageState without explicit goto).
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const description = `Currency-edit check ${Date.now()}`;

    // Seed a trip with a USD exchange rate so USD appears in the currency picker.
    const tripRes = await apiFetch<{ id: number }>(page, "POST", "/trips", {
      tripName: `Currency Edit E2E ${Date.now()}`,
      destination: "Overseas",
      startDate: toIso(-5),
      endDate: toIso(5),
      baseCurrency: "LAK",
      exchangeRates: [{ currency: "USD", rate: 20_000 }],
      categories: [],
    });
    expect(tripRes.status).toBe(201);
    const tripId = tripRes.json!.id;

    // Seed an expense in LAK.
    const expenseRes = await apiFetch<{ id: number }>(
      page,
      "POST",
      `/trips/${tripId}/expenses`,
      {
        description,
        expenseDate: toIso(0),
        amountPaid: 100_000,
        currency: "LAK",
        exchangeRate: 1,
        isNoBill: false,
      },
    );
    expect(expenseRes.status).toBe(201);
    const expenseId = expenseRes.json!.id;

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
      await expect(expenseRow).toBeVisible({ timeout: 20_000 });

      // Open the edit modal.
      await expenseRow.click();
      await expect(page.getByText(t.external.editExpenseTitle)).toBeVisible({
        timeout: 10_000,
      });

      // Open the currency select and switch to USD.
      await page.getByTestId("select-currency").click();
      await page.getByRole("option", { name: "USD" }).click();

      // Save.
      const saveButton = page.getByTestId("button-save-expense");
      await saveButton.click();
      await expect(saveButton).toBeHidden({ timeout: 20_000 });

      // Verify via the timeline API that currency is persisted as USD.
      const timelineRes = await apiFetch<
        Array<{
          expenses: Array<{ id: number; currency: string }>;
        }>
      >(page, "GET", `/trips/${tripId}/timeline`);
      expect(timelineRes.status).toBe(200);
      const expense = timelineRes
        .json!.flatMap((d) => d.expenses)
        .find((e) => e.id === expenseId);
      expect(expense, "updated expense must exist in timeline API").toBeTruthy();
      expect(expense!.currency).toBe("USD");
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});
