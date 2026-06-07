import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";

/**
 * E2E coverage for the expense edit flow triggered from the long-press menu.
 *
 * On web, `handleLongPressMenu` calls `globalThis.confirm()` twice in sequence:
 *   1. "…ແກ້ໄຂລາຍຈ່າຍນີ້?"  — OK → setEditingExpense (Edit), Cancel → go to (2)
 *   2. "…ລຶບລາຍຈ່າຍນີ້?"   — OK → handleDeletePress (Delete)
 *
 * Accepting the FIRST confirm dialog is therefore the correct way to trigger
 * the Edit action from the long-press menu on the Expo web build.
 *
 * Auth uses the backend-ticket strategy (same as delete-expense.spec.ts).
 * Seeding is done via direct API calls with the Clerk JWT from the signed-in
 * page session so each test is fully self-contained.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

function toIso(daysFromToday: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

async function seedTripAndExpense(
  page: Page,
  token: string,
): Promise<{ tripId: number; expenseId: number; description: string }> {
  const tripName = `Mobile Edit E2E ${Date.now()}`;
  const description = `Edit Test Expense ${Date.now()}`;

  const { tripId } = await page.evaluate(
    async ({ token, apiOrigin, tripName, startDate, endDate }) => {
      const res = await fetch(`${apiOrigin}/api/trips`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tripName,
          destination: "Vientiane",
          startDate,
          endDate,
          baseCurrency: "LAK",
          exchangeRates: [],
          categories: [],
        }),
      });
      if (!res.ok) throw new Error(`POST /api/trips failed: ${res.status}`);
      const json = (await res.json()) as { id: number };
      return { tripId: json.id };
    },
    {
      token,
      apiOrigin: API_ORIGIN,
      tripName,
      startDate: toIso(-5),
      endDate: toIso(5),
    },
  );

  const { expenseId } = await page.evaluate(
    async ({ token, apiOrigin, tripId, description, expenseDate }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/expenses`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description,
          expenseDate,
          amountPaid: 75000,
          currency: "LAK",
          exchangeRate: 1,
          isNoBill: false,
        }),
      });
      if (!res.ok)
        throw new Error(
          `POST /api/trips/${tripId}/expenses failed: ${res.status}`,
        );
      const json = (await res.json()) as { id: number };
      return { expenseId: json.id };
    },
    {
      token,
      apiOrigin: API_ORIGIN,
      tripId,
      description,
      expenseDate: toIso(0),
    },
  );

  return { tripId, expenseId, description };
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
// Happy path: long-press → accept first confirm (Edit) → edit form pre-filled
// ---------------------------------------------------------------------------

test(
  "long-pressing an expense row and accepting the Edit confirm opens the edit form pre-populated with the expense description",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId, expenseId, description } = await seedTripAndExpense(
      page,
      token,
    );

    await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

    const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
    await expect(expenseRow).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(description)).toBeVisible();

    // On the Expo web build, handleLongPressMenu calls globalThis.confirm()
    // for Edit first.  Accepting that dialog calls setEditingExpense and opens
    // AddExpenseSheet in edit mode.  No second dialog fires because the Delete
    // confirm is only reached when the Edit confirm is dismissed.
    const dialogs: Array<{ type: string; message: string }> = [];
    page.on("dialog", async (dialog) => {
      dialogs.push({ type: dialog.type(), message: dialog.message() });
      await dialog.accept();
    });

    await longPress(page, expenseRow);

    // AddExpenseSheet must appear in edit mode.
    await expect(
      page.getByText("ແກ້ໄຂຄ່າໃຊ້ຈ່າຍ"),
    ).toBeVisible({ timeout: 10_000 });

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

// ---------------------------------------------------------------------------
// Dismiss path: dismissing the Edit confirm does not open the edit form
// ---------------------------------------------------------------------------

test(
  "dismissing the Edit confirm from the long-press menu leaves the expense row intact and does not open the edit form",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId, expenseId, description } = await seedTripAndExpense(
      page,
      token,
    );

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
    await expect(page.getByText("ແກ້ໄຂຄ່າໃຊ້ຈ່າຍ")).toBeHidden();
  },
);
