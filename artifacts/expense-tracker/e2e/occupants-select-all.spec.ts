import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, createTrip, addExpenseViaFab, openAddExpenseModal } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage for the "ເລືອກທຸກຄົນ" / "ລ້າງທັງໝົດ" (Select All / Clear All)
 * button on the accommodation occupant picker in:
 *   - ExpenseEntryModal  (Add expense, data-testid="occupants-select-all")
 *   - EditExpenseModal   (Edit expense, data-testid="occupants-select-all")
 *
 * Each test creates a trip that includes:
 *   - A "ຄ່າທີ່ພັກ" (accommodation) budget category (the name that triggers
 *     isAccommodation() in both modal components).
 *   - Two inline participants (userId: null) so the select-all button is
 *     rendered and has meaningful names to select/clear.
 *
 * Verifications per test:
 *   1. Button label starts as "ເລືອກທຸກຄົນ" (no occupants selected).
 *   2. Clicking selects all participants → label flips to "ລ້າງທັງໝົດ"
 *      and the occupant trigger shows the participants' names.
 *   3. Clicking again clears the selection → label returns to "ເລືອກທຸກຄົນ"
 *      and the trigger reverts to the empty placeholder.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation. A single sign-in is
 * performed in beforeAll and the storageState is reused across tests.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "occupants-select-all-clerk-state.json",
);

const PARTICIPANT_A = "Alice Occupant";
const PARTICIPANT_B = "Bob Occupant";

const TRIP_PARTICIPANTS = [
  { userId: null, userName: PARTICIPANT_A, role: "MEMBER", accommodationRate: 150_000 },
  { userId: null, userName: PARTICIPANT_B, role: "MEMBER", accommodationRate: 150_000 },
];

const TRIP_CATEGORIES = [
  { categoryName: "ຄ່າທີ່ພັກ", allocatedAmount: 1_000_000 },
  { categoryName: "ອາຫານ", allocatedAmount: 500_000 },
];

test.describe("Occupant Select-All button", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    // Explicitly use an empty storage state so beforeAll always starts with a
    // fresh Clerk context, even on re-runs where the state file already exists.
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  // ---------------------------------------------------------------------------
  // Add Expense modal (ExpenseEntryModal)
  // ---------------------------------------------------------------------------

  test("Add modal: select-all button selects all participants, second click clears them", async ({
    page,
  }) => {
    // Navigate first so page.evaluate fetch() has a real base URL (not about:blank).
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const { tripId } = await createTrip(page, {
      prefix: "SelectAll Add E2E",
      categories: TRIP_CATEGORIES,
      navigate: false,
    });

    // Add participants directly via the trip update endpoint.
    const patchRes = await apiFetch(page, "PATCH", `/trips/${tripId}`, {
      participants: TRIP_PARTICIPANTS,
    });
    expect(patchRes.status, "PATCH /trips/:id should succeed").toBe(200);

    try {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: /SelectAll Add E2E/ })).toBeVisible();

      await openAddExpenseModal(page);

      // Select the accommodation category so the occupant section appears.
      await page.getByTestId("select-category").click();
      await page.getByRole("option", { name: "ຄ່າທີ່ພັກ" }).click(); // i18n-data: seeded category name

      // The select-all button is now visible and shows the "select all" label.
      const selectAllBtn = page.getByTestId("occupants-select-all");
      await expect(selectAllBtn).toBeVisible({ timeout: 5_000 });
      await expect(selectAllBtn).toHaveText(t.modalExpense.selectAll);

      // --- First click: select all ---
      await selectAllBtn.click();

      await expect(selectAllBtn).toHaveText(t.modalExpense.clearAll);

      // The trigger summary should now show both participant names.
      const trigger = page.getByTestId("occupants-trigger");
      await expect(trigger).toContainText(PARTICIPANT_A);
      await expect(trigger).toContainText(PARTICIPANT_B);

      // --- Second click: clear all ---
      await selectAllBtn.click();

      await expect(selectAllBtn).toHaveText(t.modalExpense.selectAll);

      // Trigger reverts to the empty placeholder.
      await expect(trigger).toContainText(t.modalExpense.selectOccupants);

      // Close the modal without saving.
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("button-save-expense")).toBeHidden({
        timeout: 10_000,
      });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  // ---------------------------------------------------------------------------
  // Edit Expense modal (EditExpenseModal)
  // ---------------------------------------------------------------------------

  test("Edit modal: select-all button selects all participants, second click clears them", async ({
    page,
  }) => {
    // Navigate first so page.evaluate fetch() has a real base URL (not about:blank).
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const { tripId } = await createTrip(page, {
      prefix: "SelectAll Edit E2E",
      categories: TRIP_CATEGORIES,
      navigate: false,
    });

    const patchRes = await apiFetch(page, "PATCH", `/trips/${tripId}`, {
      participants: TRIP_PARTICIPANTS,
    });
    expect(patchRes.status, "PATCH /trips/:id should succeed").toBe(200);

    try {
      // Create a regular (ອາຫານ) expense via the UI so we have a row to open.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await addExpenseViaFab(page, "EditSelectAll expense", "100000", "ອາຫານ");

      // Fetch the new expense's id from the timeline.
      const timeline = await apiFetch<
        Array<{ expenses: Array<{ id: number }> }>
      >(page, "GET", `/trips/${tripId}/timeline`);
      expect(timeline.status).toBe(200);
      const expenses = timeline.json!.flatMap((d) => d.expenses);
      expect(expenses.length).toBeGreaterThan(0);
      const expenseId = expenses[0].id;

      // Open the Edit modal for that expense.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await page.getByTestId(`expense-row-${expenseId}`).click();

      // Row click opens the read-only detail view first; click the pencil
      // button to switch into edit mode.
      const editButton = page.getByTestId("button-edit-expense");
      await expect(editButton).toBeVisible();
      await editButton.click();

      await expect(page.getByText(t.modalEdit.editTitle)).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId("button-save-expense")).toBeVisible();

      // Switch the category to accommodation to reveal the occupant section.
      await page.getByTestId("select-category").click();
      await page.getByRole("option", { name: "ຄ່າທີ່ພັກ" }).click(); // i18n-data: seeded category name

      // The select-all button should now be visible with the "select all" label.
      const selectAllBtn = page.getByTestId("occupants-select-all");
      await expect(selectAllBtn).toBeVisible({ timeout: 5_000 });
      await expect(selectAllBtn).toHaveText(t.modalEdit.selectAll);

      // --- First click: select all ---
      await selectAllBtn.click();

      await expect(selectAllBtn).toHaveText(t.modalEdit.clearAll);

      // The trigger should show both participants.
      const trigger = page.getByTestId("occupants-trigger");
      await expect(trigger).toContainText(PARTICIPANT_A);
      await expect(trigger).toContainText(PARTICIPANT_B);

      // --- Second click: clear all ---
      await selectAllBtn.click();

      await expect(selectAllBtn).toHaveText(t.modalEdit.selectAll);

      // Trigger reverts to the empty placeholder.
      await expect(trigger).toContainText(t.modalEdit.selectOccupantsPlaceholder);

      // Close the modal without saving.
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("button-save-expense")).toBeHidden({
        timeout: 10_000,
      });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});
