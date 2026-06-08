import { test, expect, type Page } from "@playwright/test";
import { signInAs } from "./session";

/**
 * E2E coverage for the expense editing flow via EditExpenseModal.
 *
 * The new EditExpenseModal replaces the narrow ReassignCategoryModal and allows
 * editing description, amount, date, currency, remark, budget amount, and
 * category on an existing expense. These tests drive the full browser flow:
 *
 *   sign in → create trip (API) → create expense (UI) → click expense row
 *   → edit fields in EditExpenseModal → save → verify timeline update
 *
 * Auth uses the same backend-ticket path as other e2e specs (`signInAs`) to
 * avoid Clerk's `needs_client_trust` block in headless automation.
 *
 * Trips and expenses are cleaned up after each test via the DELETE endpoint so
 * they don't accumulate in the shared dev database.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

function toIso(daysFromToday: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

/** Make an authenticated same-origin API call from inside the signed-in page. */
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

/** Create a trip via the API and return its id and name. */
async function createTrip(
  page: Page,
): Promise<{ tripId: number; tripName: string }> {
  const tripName = `Edit E2E Trip ${Date.now()}`;
  const res = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Vientiane",
    startDate: toIso(-10),
    endDate: toIso(10),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [
      { categoryName: "ອາຫານ", allocatedAmount: 2_000_000 },
      { categoryName: "ທ່ອງທ່ຽວ", allocatedAmount: 1_000_000 },
    ],
  });
  expect(res.status).toBe(201);
  return { tripId: res.json!.id, tripName };
}

/**
 * Create an expense via the trip detail page UI modal and return the new
 * expense's id (resolved from the timeline API after the modal closes).
 */
async function createExpenseViaUi(
  page: Page,
  tripId: number,
  description: string,
  amount = "100000",
): Promise<number> {
  await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

  // Open the add-expense modal via the global FAB (always visible regardless of
  // trip status; btn-add-expense only renders when status === "ACTIVE").
  await page.getByTestId("fab-add-expense-global").click();

  const saveButton = page.getByTestId("button-save-expense");
  await expect(saveButton).toBeVisible();

  await page.getByTestId("input-description").fill(description);
  await page.getByTestId("input-amount").fill(amount);

  // Assign the expense to the first budget category.
  await page.getByTestId("select-category").click();
  await page.getByRole("option").first().click();

  await saveButton.click();

  // Wait for the modal to close (mutation succeeded and invalidation fired).
  await expect(saveButton).toBeHidden({ timeout: 20_000 });

  // Resolve the newly-created expense id from the timeline API.
  const timeline = await apiFetch<
    Array<{ expenses: Array<{ id: number; expenseDate: string }> }>
  >(page, "GET", `/trips/${tripId}/timeline`);
  expect(timeline.status).toBe(200);
  const expenses = timeline.json!.flatMap((d) => d.expenses);
  expect(expenses.length).toBeGreaterThan(0);
  return expenses[0].id;
}

test("editing description, amount, and date is reflected in the timeline", async ({
  page,
}) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  const { tripId } = await createTrip(page);

  try {
    const expenseId = await createExpenseViaUi(
      page,
      tripId,
      "Original description",
    );

    // Navigate to the trip detail page and click the expense row to open
    // EditExpenseModal.
    await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
    await page.getByTestId(`expense-row-${expenseId}`).click();

    // Confirm EditExpenseModal is open (distinct title from create modal).
    await expect(page.getByText("ແກ້ໄຂລາຍຈ່າຍ")).toBeVisible();

    const saveButton = page.getByTestId("button-save-expense");
    await expect(saveButton).toBeVisible();

    // Edit description.
    const newDescription = `Edited expense ${Date.now()}`;
    await page.getByTestId("input-description").fill(newDescription);

    // Edit amount.
    await page.getByTestId("input-amount").fill("200000");

    // Edit date to yesterday (within the -10/+10 trip range).
    const yesterday = toIso(-1).split("T")[0];
    await page.getByTestId("input-date").fill(yesterday);

    await saveButton.click();

    // Modal closes on success.
    await expect(saveButton).toBeHidden({ timeout: 20_000 });

    // The timeline now shows the updated description and the new amount.
    await expect(page.getByText(newDescription)).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/200,000/).first()).toBeVisible();

    // Verify via the timeline API that the date change was persisted.
    const timeline = await apiFetch<
      Array<{ expenses: Array<{ id: number; expenseDate: string }> }>
    >(page, "GET", `/trips/${tripId}/timeline`);
    expect(timeline.status).toBe(200);
    const updated = timeline
      .json!.flatMap((d) => d.expenses)
      .find((e) => e.id === expenseId);
    expect(updated, "updated expense in timeline").toBeTruthy();
    // The stored expenseDate should start with the yesterday date string we set.
    expect(updated!.expenseDate.startsWith(yesterday)).toBe(true);
  } finally {
    await apiFetch(page, "DELETE", `/trips/${tripId}`);
  }
});

test("switching to no-bill mode and saving shows the ບໍ່ມີບິນ badge on the expense row", async ({
  page,
}) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  const { tripId } = await createTrip(page);

  try {
    const expenseId = await createExpenseViaUi(
      page,
      tripId,
      "No-bill mode expense",
    );

    // Navigate to the trip and open the edit modal.
    await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
    await page.getByTestId(`expense-row-${expenseId}`).click();

    await expect(page.getByText("ແກ້ໄຂລາຍຈ່າຍ")).toBeVisible();

    // Switch to no-bill mode.
    await page.getByTestId("tab-nobill").click();

    // Fill in the required remark field.
    await page.getByTestId("input-remark").fill("ຊື້ດ້ວຍເງິນສົດ ບໍ່ໄດ້ຮັບໃບບິນ");

    const saveButton = page.getByTestId("button-save-expense");
    await saveButton.click();

    // Modal closes on success.
    await expect(saveButton).toBeHidden({ timeout: 20_000 });

    // The expense row now shows the ບໍ່ມີບິນ badge.
    const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
    await expect(expenseRow).toBeVisible({ timeout: 15_000 });
    await expect(expenseRow.getByText("ບໍ່ມີບິນ")).toBeVisible();

    // Confirm the API also reflects isNoBill = true.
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
  await signInAs(page, EMPLOYEE_EMAIL);

  const { tripId } = await createTrip(page);

  try {
    const expenseId = await createExpenseViaUi(
      page,
      tripId,
      "No-remark validation expense",
    );

    // Navigate to the trip and open the edit modal.
    await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
    await page.getByTestId(`expense-row-${expenseId}`).click();

    await expect(page.getByText("ແກ້ໄຂລາຍຈ່າຍ")).toBeVisible();

    // Switch to no-bill mode but leave the remark empty.
    await page.getByTestId("tab-nobill").click();
    await page.getByTestId("input-remark").fill("");

    const saveButton = page.getByTestId("button-save-expense");
    await saveButton.click();

    // The modal must stay open (validation blocked the save).
    await expect(saveButton).toBeVisible();

    // A destructive toast with the remark-required message must appear.
    await expect(page.getByText("ກະລຸນາປ້ອນໝາຍເຫດ").first()).toBeVisible({
      timeout: 5_000,
    });

    // Dismiss the modal so cleanup can run.
    await page.keyboard.press("Escape");
  } finally {
    await apiFetch(page, "DELETE", `/trips/${tripId}`);
  }
});

test("category reassignment through the edit modal is persisted", async ({
  page,
}) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  const { tripId } = await createTrip(page);

  try {
    // Create an expense assigned to the first category ("ອາຫານ").
    const expenseId = await createExpenseViaUi(
      page,
      tripId,
      "Reassign category expense",
    );

    // Navigate to the trip and open the edit modal for that expense.
    await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
    await page.getByTestId(`expense-row-${expenseId}`).click();

    await expect(page.getByText("ແກ້ໄຂລາຍຈ່າຍ")).toBeVisible();

    const saveButton = page.getByTestId("button-save-expense");
    await expect(saveButton).toBeVisible();

    // Switch to the second category ("ທ່ອງທ່ຽວ").
    await page.getByTestId("select-category").click();
    await page.getByRole("option").nth(1).click();

    await saveButton.click();

    // Modal closes on success.
    await expect(saveButton).toBeHidden({ timeout: 20_000 });

    // The expense row is still visible in the timeline after reassignment.
    await expect(page.getByTestId(`expense-row-${expenseId}`)).toBeVisible({
      timeout: 15_000,
    });

    // Verify via the timeline API that the category was persisted.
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
  await signInAs(page, EMPLOYEE_EMAIL);

  const { tripId } = await createTrip(page);

  // The description and amount used when creating the expense.
  const originalDescription = `Pre-fill test ${Date.now()}`;
  const originalAmount = "123000";

  // Today as YYYY-MM-DD (UTC) — this is what the modal's date input will show
  // because the create form defaults to today and the trip range includes today.
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const todayStr = today.toISOString().split("T")[0];

  try {
    const expenseId = await createExpenseViaUi(
      page,
      tripId,
      originalDescription,
      originalAmount,
    );

    // Navigate to the trip detail page and open the edit modal.
    await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
    await page.getByTestId(`expense-row-${expenseId}`).click();

    await expect(page.getByText("ແກ້ໄຂລາຍຈ່າຍ")).toBeVisible();

    const saveButton = page.getByTestId("button-save-expense");
    await expect(saveButton).toBeVisible();

    // Assert pre-filled values WITHOUT making any edits.
    await expect(page.getByTestId("input-description")).toHaveValue(
      originalDescription,
    );
    await expect(page.getByTestId("input-amount")).toHaveValue(originalAmount);
    await expect(page.getByTestId("input-date")).toHaveValue(todayStr);
  } finally {
    await apiFetch(page, "DELETE", `/trips/${tripId}`);
  }
});

test("edit modal resets its state correctly when switching between expense rows", async ({
  page,
}) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  const { tripId } = await createTrip(page);

  const descriptionA = `Reset-test A ${Date.now()}`;
  const descriptionB = `Reset-test B ${Date.now()}`;
  const amountA = "111000";
  const amountB = "999000";

  try {
    // Create expense A first so it appears at index 0 in the timeline.
    const expenseIdA = await createExpenseViaUi(
      page,
      tripId,
      descriptionA,
      amountA,
    );

    // Create expense B — it will appear at index 0 after creation because the
    // timeline returns newest-first; resolve both ids from the API.
    await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
    await page.getByTestId("fab-add-expense-global").click();
    const saveButton = page.getByTestId("button-save-expense");
    await expect(saveButton).toBeVisible();
    await page.getByTestId("input-description").fill(descriptionB);
    await page.getByTestId("input-amount").fill(amountB);
    // Pick the *second* category so A and B have distinct categories.
    await page.getByTestId("select-category").click();
    await page.getByRole("option").nth(1).click();
    await saveButton.click();
    await expect(saveButton).toBeHidden({ timeout: 20_000 });

    const timeline = await apiFetch<
      Array<{ expenses: Array<{ id: number }> }>
    >(page, "GET", `/trips/${tripId}/timeline`);
    expect(timeline.status).toBe(200);
    const allExpenses = timeline.json!.flatMap((d) => d.expenses);
    const expenseIdB = allExpenses.find((e) => e.id !== expenseIdA)!.id;
    expect(expenseIdB).toBeTruthy();

    // Navigate back to the trip detail page so both rows are in the DOM.
    await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

    // --- Open expense A ---
    await page.getByTestId(`expense-row-${expenseIdA}`).click();
    await expect(page.getByText("ແກ້ໄຂລາຍຈ່າຍ")).toBeVisible();
    await expect(page.getByTestId("button-save-expense")).toBeVisible();

    await expect(page.getByTestId("input-description")).toHaveValue(
      descriptionA,
    );
    await expect(page.getByTestId("input-amount")).toHaveValue(amountA);
    // Expense A was created with the first category.
    await expect(page.getByTestId("select-category")).toContainText("ອາຫານ");

    // Close the modal via the Escape key.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("button-save-expense")).toBeHidden({
      timeout: 10_000,
    });

    // --- Open expense B ---
    await page.getByTestId(`expense-row-${expenseIdB}`).click();
    await expect(page.getByText("ແກ້ໄຂລາຍຈ່າຍ")).toBeVisible();
    await expect(page.getByTestId("button-save-expense")).toBeVisible();

    // The modal must show expense B's values, not the stale values from expense A.
    await expect(page.getByTestId("input-description")).toHaveValue(
      descriptionB,
    );
    await expect(page.getByTestId("input-amount")).toHaveValue(amountB);
    // Expense B was created with the second category — must not show A's category.
    await expect(page.getByTestId("select-category")).toContainText("ທ່ອງທ່ຽວ");
  } finally {
    await apiFetch(page, "DELETE", `/trips/${tripId}`);
  }
});
