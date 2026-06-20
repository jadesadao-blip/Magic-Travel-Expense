import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { toIso } from "./helpers";

/**
 * E2E coverage for the budget-overage alert in the mobile app.
 *
 * When a new expense pushes a category over its allocated budget the API
 * returns a `budgetWarning` payload and AddExpenseSheet calls showAlert(),
 * which on web fires window.alert() — captured by Playwright as a dialog event.
 *
 * Two test paths are covered:
 *
 * CREATE path
 * -----------
 * 1. Create a 1-day trip with a single "ອາຫານ" category allocated 100 000 LAK.
 * 2. Seed a prior expense of 90 000 LAK against that category (90% consumed).
 * 3. Open the Expo trip-detail screen (/trip/:id) and tap the FAB.
 * 4. Tap "ບໍ່ມີໃບບິນ" to switch from SELECT → MANUAL mode (form fields render).
 * 5. Fill in description, 20 000 LAK amount, required remark, and category.
 * 6. Submit — category total becomes 110 000 / 100 000 LAK (+10%).
 * 7. Assert the budget-warning alert fires and mentions "ເກີນງົບ" and the
 *    category name "ອາຫານ".
 *
 * EDIT path
 * ---------
 * 1. Create the same trip + category; seed ONE expense of 90 000 LAK (90%).
 * 2. Long-press the expense row — accept the Edit confirm, dismiss the Delete
 *    confirm — so AddExpenseSheet opens in edit mode (isEditMode=true).
 *    AddExpenseSheet initialises directly in MANUAL mode when isEditMode=true,
 *    so all form fields are immediately visible without a mode-switch tap.
 * 3. Change the amount from 90 000 to 110 000 LAK.
 * 4. Submit — category total becomes 110 000 / 100 000 LAK (+10%).
 * 5. Assert the budget-warning alert fires and mentions "ເກີນງົບ" and the
 *    category name "ອາຫານ".
 *
 * Runs against the Expo Metro dev server:
 *   E2E_BASE_URL=http://localhost:8082 pnpm test:e2e:budget-warning
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

async function seedBudgetTrip(
  page: Page,
  token: string,
): Promise<{ tripId: number; categoryId: number }> {
  const tripName = `Budget Warning E2E ${Date.now()}`;
  const today = toIso(0);

  return page.evaluate(
    async ({ token, apiOrigin, tripName, today }) => {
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
          categories: [
            { categoryName: "ອາຫານ", allocatedAmount: 100_000, currency: "LAK" },
          ],
        }),
      });
      if (!res.ok) throw new Error(`POST /api/trips failed: ${res.status}`);
      const json = (await res.json()) as {
        id: number;
        categories: Array<{ id: number }>;
      };
      return { tripId: json.id, categoryId: json.categories[0].id };
    },
    { token, apiOrigin: API_ORIGIN, tripName, today },
  );
}

async function seedExpense(
  page: Page,
  token: string,
  tripId: number,
  categoryId: number,
  amountPaid: number,
): Promise<void> {
  await seedExpenseWithId(page, token, tripId, categoryId, amountPaid);
}

/**
 * Seeds an expense and returns its ID so the test can target its row by
 * `expense-row-${expenseId}`.
 */
async function seedExpenseWithId(
  page: Page,
  token: string,
  tripId: number,
  categoryId: number,
  amountPaid: number,
): Promise<number> {
  return page.evaluate(
    async ({ token, apiOrigin, tripId, categoryId, amountPaid, expenseDate }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/expenses`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description: "Budget test expense",
          expenseDate,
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
      const json = (await res.json()) as { id: number };
      return json.id;
    },
    {
      token,
      apiOrigin: API_ORIGIN,
      tripId,
      categoryId,
      amountPaid,
      expenseDate: toIso(0),
    },
  );
}

/**
 * Simulate a long-press by holding the pointer down longer than the
 * component's delayLongPress (400 ms).
 */
async function longPress(
  page: Page,
  locator: ReturnType<Page["getByTestId"]>,
): Promise<void> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Could not get bounding box for long-press target");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.waitForTimeout(500);
  await page.mouse.up();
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

test(
  "fires a budget-overage alert when an expense pushes a category over its budget",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId, categoryId } = await seedBudgetTrip(page, token);

    try {
      // 90 000 LAK seeds 90 % of the 100 000 LAK budget.
      await seedExpense(page, token, tripId, categoryId, 90_000);

      // Navigate to the Expo trip-detail screen.
      await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

      // FAB being visible confirms the timeline has fully loaded.
      const fab = page.getByTestId("add-expense-fab");
      await expect(fab).toBeVisible({ timeout: 20_000 });

      // Open AddExpenseSheet.
      await fab.click();
      await expect(page.getByTestId("add-expense-sheet")).toBeVisible({
        timeout: 10_000,
      });

      // AddExpenseSheet opens in SELECT mode — switch to MANUAL by tapping
      // the "ບໍ່ມີໃບບິນ" (no-bill / manual entry) option.
      await page.getByText("ບໍ່ມີໃບບິນ").click();

      // Wait for MANUAL mode form fields to appear.
      const descInput = page.getByTestId("expense-description-input");
      await expect(descInput).toBeVisible({ timeout: 5_000 });

      // Use the React native-input-setter pattern to reliably trigger
      // onChangeText in React Native Web controlled inputs. Simply calling
      // fill() or pressSequentially() can silently fail because the inline
      // FormFields component re-mounts on every parent state change, which
      // replaces the DOM element before React processes the event.
      await page.evaluate((value) => {
        const el = document.querySelector('[data-testid="expense-description-input"]') as HTMLInputElement | null;
        if (!el) throw new Error("expense-description-input not found");
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        setter?.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }, "Over-budget expense");

      // Fill in amount — 20 000 LAK pushes the total to 110 000 (110 %).
      await page.evaluate((value) => {
        const el = document.querySelector('[placeholder="0.00"]') as HTMLInputElement | null;
        if (!el) throw new Error("amount input not found");
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        setter?.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }, "20000");

      // The remark field is required when isNoBill=true (validation line ~314).
      // It uses multiline={true} so RNW renders it as a <textarea>; use the
      // HTMLTextAreaElement setter so the call is not an illegal invocation.
      await page.evaluate((value) => {
        const el = document.querySelector('[placeholder="ລະບຸເຫດຜົນທີ່ບໍ່ມີໃບບິນ"]') as HTMLTextAreaElement | HTMLInputElement | null;
        if (!el) throw new Error("remark input not found");
        const proto = el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
        setter?.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }, "test reason");

      // Select the category.
      await page.getByTestId(`category-chip-${categoryId}`).click();

      // Register a one-shot dialog handler before submitting so we cannot miss it.
      const dialogPromise = new Promise<string>((resolve) => {
        page.once("dialog", async (dialog) => {
          const msg = dialog.message();
          await dialog.dismiss();
          resolve(msg);
        });
      });

      // Submit the expense.
      await page.getByText("ບັນທຶກ").click();

      // Wait up to 15 s for the budget-warning alert to fire.
      const alertMessage = await Promise.race([
        dialogPromise,
        new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error("Budget-warning alert did not appear within 15 s"),
              ),
            15_000,
          ),
        ),
      ]);

      // The alert text in web mode is "${title}: ${message}" (see utils/alert.ts).
      // Expected shape: "⚠️ ເກີນງົບ: ອາຫານ: ໃຊ້ 110,000 ₭ / ງົບ 100,000 ₭ (+10%)"
      expect(alertMessage).toContain("ເກີນງົບ");
      expect(alertMessage).toContain("ອາຫານ");
      expect(alertMessage).toContain("+10%");
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);

test(
  "fires a budget-overage alert when editing an expense pushes a category over its budget",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId, categoryId } = await seedBudgetTrip(page, token);

    try {
      // Seed a single expense of 90 000 LAK (90 % of the 100 000 LAK budget).
      // This is the expense we will edit — increasing its amount past the limit.
      const expenseId = await seedExpenseWithId(
        page,
        token,
        tripId,
        categoryId,
        90_000,
      );

      // Navigate to the Expo trip-detail screen.
      await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

      // The expense row must be visible before we interact with it.
      const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
      await expect(expenseRow).toBeVisible({ timeout: 20_000 });

      // Force the Android code path so handleLongPressMenu renders the
      // AndroidActionSheet with real DOM buttons instead of firing web
      // confirm() dialogs. The web branch only asks about deletion, offering
      // no Edit path via dialogs. Setting __testPlatform = "android" makes
      // setAndroidSheet() run, which renders the ["ແກ້ໄຂ", "ລຶບ", "ຍົກເລີກ"]
      // action sheet as clickable DOM buttons.
      await page.evaluate(() => {
        (globalThis as unknown as Record<string, string>).__testPlatform =
          "android";
      });

      // Long-press the expense row to open the Android action sheet.
      await longPress(page, expenseRow);

      // Tap the Edit button to open AddExpenseSheet in edit mode.
      const editButton = page.getByRole("button", { name: "ແກ້ໄຂ" });
      await expect(editButton).toBeVisible({ timeout: 5_000 });
      // Allow the opening animation to settle before clicking.
      await page.waitForTimeout(350);
      await editButton.click();

      // AddExpenseSheet opens directly in MANUAL mode when isEditMode=true
      // (mode initialises to "MANUAL" — no "ບໍ່ມີໃບບິນ" tap needed).
      await expect(page.getByText("ແກ້ໄຂຄ່າໃຊ້ຈ່າຍ")).toBeVisible({
        timeout: 10_000,
      });

      const amountInput = page.locator('[placeholder="0.00"]');
      await expect(amountInput).toBeVisible({ timeout: 5_000 });

      // Change the amount to 110 000 LAK — pushes the category total to
      // 110 000 / 100 000 LAK (+10 %). Use the React native-input-setter
      // pattern to reliably trigger onChangeText in React Native Web controlled
      // inputs (fill/pressSequentially can silently fail due to FormFields
      // remounting on every parent state change).
      await page.evaluate((value) => {
        const el = document.querySelector('[placeholder="0.00"]') as HTMLInputElement | null;
        if (!el) throw new Error("amount input not found");
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        setter?.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }, "110000");

      // Register a one-shot dialog handler before submitting.
      const dialogPromise = new Promise<string>((resolve) => {
        page.once("dialog", async (dialog) => {
          const msg = dialog.message();
          await dialog.dismiss();
          resolve(msg);
        });
      });

      // Submit the edited expense.
      await page.getByText("ບັນທຶກ").click();

      // Wait up to 15 s for the budget-warning alert to fire.
      const alertMessage = await Promise.race([
        dialogPromise,
        new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error(
                  "Budget-warning alert (edit path) did not appear within 15 s",
                ),
              ),
            15_000,
          ),
        ),
      ]);

      // Expected shape: "⚠️ ເກີນງົບ: ອາຫານ: ໃຊ້ 110,000 ₭ / ງົບ 100,000 ₭ (+10%)"
      expect(alertMessage).toContain("ເກີນງົບ");
      expect(alertMessage).toContain("ອາຫານ");
      expect(alertMessage).toContain("+10%");
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);
