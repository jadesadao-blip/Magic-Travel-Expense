import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, toIso, createTrip, addExpenseViaFab, openAddExpenseModal } from "./helpers";
import { todayString } from "@workspace/dates";
import { t } from "./i18n";

/**
 * E2E coverage for the expense editing flow via EditExpenseModal.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.  A single sign-in is
 * performed in beforeAll and saved as a Playwright storageState snapshot; all
 * tests in this suite reuse that snapshot so the Clerk ticket exchange only
 * happens once.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "edit-expense-clerk-state.json",
);

const EDIT_TRIP_CATEGORIES = [
  { categoryName: "ອາຫານ", allocatedAmount: 2_000_000 },
  { categoryName: "ທ່ອງທ່ຽວ", allocatedAmount: 1_000_000 },
];

async function createExpenseViaUi(
  page: Page,
  tripId: number,
  description: string,
  amount = "100000",
): Promise<number> {
  await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

  await addExpenseViaFab(page, description, amount);

  const timeline = await apiFetch<
    Array<{ expenses: Array<{ id: number; expenseDate: string }> }>
  >(page, "GET", `/trips/${tripId}/timeline`);
  expect(timeline.status).toBe(200);
  const expenses = timeline.json!.flatMap((d) => d.expenses);
  expect(expenses.length).toBeGreaterThan(0);
  return expenses[0].id;
}

test.describe("Edit expense", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test("editing description, amount, and date is reflected in the timeline", async ({
    page,
  }) => {
    const { tripId } = await createTrip(page, {
      prefix: "Edit E2E Trip",
      categories: EDIT_TRIP_CATEGORIES,
      navigate: false,
    });

    try {
      const expenseId = await createExpenseViaUi(
        page,
        tripId,
        "Original description",
      );

      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await page.getByTestId(`expense-row-${expenseId}`).click();

      await expect(page.getByText(t.modalEdit.editTitle)).toBeVisible();

      const saveButton = page.getByTestId("button-save-expense");
      await expect(saveButton).toBeVisible();

      const newDescription = `Edited expense ${Date.now()}`;
      await page.getByTestId("input-description").fill(newDescription);

      await page.getByTestId("input-amount").fill("200000");

      const yesterday = toIso(-1).split("T")[0];
      await page.getByTestId("input-date").fill(yesterday);

      await saveButton.click();

      await expect(saveButton).toBeHidden({ timeout: 45_000 });

      await expect(page.getByText(newDescription).first()).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByText(/200,000/).first()).toBeVisible();

      const timeline = await apiFetch<
        Array<{ expenses: Array<{ id: number; expenseDate: string }> }>
      >(page, "GET", `/trips/${tripId}/timeline`);
      expect(timeline.status).toBe(200);
      const updated = timeline
        .json!.flatMap((d) => d.expenses)
        .find((e) => e.id === expenseId);
      expect(updated, "updated expense in timeline").toBeTruthy();
      expect(updated!.expenseDate.startsWith(yesterday)).toBe(true);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("switching to no-bill mode and saving shows the ບໍ່ມີໃບບິນ badge on the expense row", async ({
    page,
  }) => {
    const { tripId } = await createTrip(page, {
      prefix: "Edit E2E Trip",
      categories: EDIT_TRIP_CATEGORIES,
      navigate: false,
    });

    try {
      const expenseId = await createExpenseViaUi(
        page,
        tripId,
        "No-bill mode expense",
      );

      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await page.getByTestId(`expense-row-${expenseId}`).click();

      await expect(page.getByText(t.modalEdit.editTitle)).toBeVisible();

      await page.getByTestId("tab-nobill").click();

      await page.getByTestId("input-remark").fill("ຊື້ດ້ວຍເງິນສົດ ບໍ່ໄດ້ຮັບໃບບິນ");

      const saveButton = page.getByTestId("button-save-expense");
      await saveButton.click();

      await expect(saveButton).toBeHidden({ timeout: 45_000 });

      const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
      await expect(expenseRow).toBeVisible({ timeout: 15_000 });
      await expect(expenseRow.getByTestId(`expense-receipt-badge-${expenseId}`)).toHaveText(t.tripDetail.withoutReceipt);

      const timeline = await apiFetch<
        Array<{ expenses: Array<{ id: number; isNoBill: boolean }> }>
      >(page, "GET", `/trips/${tripId}/timeline`);
      expect(timeline.status).toBe(200);
      const updated = timeline
        .json!.flatMap((d) => d.expenses)
        .find((e) => e.id === expenseId);
      expect(updated, "updated expense in timeline").toBeTruthy();
      expect(updated!.isNoBill).toBe(true);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("saving in no-bill mode without a remark shows a validation error toast", async ({
    page,
  }) => {
    const { tripId } = await createTrip(page, {
      prefix: "Edit E2E Trip",
      categories: EDIT_TRIP_CATEGORIES,
      navigate: false,
    });

    try {
      const expenseId = await createExpenseViaUi(
        page,
        tripId,
        "No-remark validation expense",
      );

      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await page.getByTestId(`expense-row-${expenseId}`).click();

      await expect(page.getByText(t.modalEdit.editTitle)).toBeVisible();

      await page.getByTestId("tab-nobill").click();
      await page.getByTestId("input-remark").fill("");

      const saveButton = page.getByTestId("button-save-expense");
      await saveButton.click();

      await expect(saveButton).toBeVisible();

      await expect(page.getByText(t.modalEdit.enterRemark).first()).toBeVisible({
        timeout: 5_000,
      });

      await page.keyboard.press("Escape");
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("category reassignment through the edit modal is persisted", async ({
    page,
  }) => {
    const { tripId } = await createTrip(page, {
      prefix: "Edit E2E Trip",
      categories: EDIT_TRIP_CATEGORIES,
      navigate: false,
    });

    try {
      const expenseId = await createExpenseViaUi(
        page,
        tripId,
        "Reassign category expense",
      );

      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await page.getByTestId(`expense-row-${expenseId}`).click();

      await expect(page.getByText(t.modalEdit.editTitle)).toBeVisible();

      const saveButton = page.getByTestId("button-save-expense");
      await expect(saveButton).toBeVisible();

      await page.getByTestId("select-category").click();
      await page.getByRole("option").nth(1).click();

      await saveButton.click();

      await expect(saveButton).toBeHidden({ timeout: 45_000 });

      await expect(page.getByTestId(`expense-row-${expenseId}`)).toBeVisible({
        timeout: 15_000,
      });

      const timeline = await apiFetch<
        Array<{ expenses: Array<{ id: number; categoryName: string }> }>
      >(page, "GET", `/trips/${tripId}/timeline`);
      expect(timeline.status).toBe(200);
      const updated = timeline
        .json!.flatMap((d) => d.expenses)
        .find((e) => e.id === expenseId);
      expect(updated, "updated expense found in timeline").toBeTruthy();
      expect(updated!.categoryName).toBe("ທ່ອງທ່ຽວ");
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("edit modal pre-fills with the existing expense values before any edits", async ({
    page,
  }) => {
    const { tripId } = await createTrip(page, {
      prefix: "Edit E2E Trip",
      categories: EDIT_TRIP_CATEGORIES,
      navigate: false,
    });

    const originalDescription = `Pre-fill test ${Date.now()}`;
    const originalAmount = "123000";

    const todayStr = todayString();

    try {
      const expenseId = await createExpenseViaUi(
        page,
        tripId,
        originalDescription,
        originalAmount,
      );

      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await page.getByTestId(`expense-row-${expenseId}`).click();

      await expect(page.getByText(t.modalEdit.editTitle)).toBeVisible();

      const saveButton = page.getByTestId("button-save-expense");
      await expect(saveButton).toBeVisible();

      await expect(page.getByTestId("input-description")).toHaveValue(
        originalDescription,
      );
      await expect(page.getByTestId("input-amount")).toHaveValue("123,000");
      await expect(page.getByTestId("input-date")).toHaveValue(todayStr);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("edit modal resets its state correctly when switching between expense rows", async ({
    page,
  }) => {
    const { tripId } = await createTrip(page, {
      prefix: "Edit E2E Trip",
      categories: EDIT_TRIP_CATEGORIES,
      navigate: false,
    });

    const descriptionA = `Reset-test A ${Date.now()}`;
    const descriptionB = `Reset-test B ${Date.now()}`;
    const amountA = "111000";
    const amountB = "999000";

    try {
      const expenseIdA = await createExpenseViaUi(
        page,
        tripId,
        descriptionA,
        amountA,
      );

      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await openAddExpenseModal(page);
      await page.getByTestId("input-description").fill(descriptionB);
      await page.getByTestId("input-amount").fill(amountB);
      await page.getByTestId("select-category").click();
      await page.getByRole("option").nth(1).click();
      await page.getByTestId("button-save-expense").click();
      await expect(page.getByTestId("button-save-expense")).toBeHidden({
        timeout: 45_000,
      });

      const timeline = await apiFetch<
        Array<{ expenses: Array<{ id: number }> }>
      >(page, "GET", `/trips/${tripId}/timeline`);
      expect(timeline.status).toBe(200);
      const allExpenses = timeline.json!.flatMap((d) => d.expenses);
      const expenseIdB = allExpenses.find((e) => e.id !== expenseIdA)!.id;
      expect(expenseIdB).toBeTruthy();

      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await page.getByTestId(`expense-row-${expenseIdA}`).click();
      await expect(page.getByText(t.modalEdit.editTitle)).toBeVisible();
      await expect(page.getByTestId("button-save-expense")).toBeVisible();

      await expect(page.getByTestId("input-description")).toHaveValue(
        descriptionA,
      );
      await expect(page.getByTestId("input-amount")).toHaveValue("111,000");
      await expect(page.getByTestId("select-category")).toContainText("ອາຫານ"); // i18n-data: seeded category name

      await page.keyboard.press("Escape");
      await expect(page.getByTestId("button-save-expense")).toBeHidden({
        timeout: 10_000,
      });

      await page.getByTestId(`expense-row-${expenseIdB}`).click();
      await expect(page.getByText(t.modalEdit.editTitle)).toBeVisible();
      await expect(page.getByTestId("button-save-expense")).toBeVisible();

      await expect(page.getByTestId("input-description")).toHaveValue(
        descriptionB,
      );
      await expect(page.getByTestId("input-amount")).toHaveValue("999,000");
      await expect(page.getByTestId("select-category")).toContainText("ທ່ອງທ່ຽວ"); // i18n-data: seeded category name
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});
