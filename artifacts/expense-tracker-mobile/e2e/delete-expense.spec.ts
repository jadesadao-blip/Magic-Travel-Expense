import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";

/**
 * E2E coverage for the expense deletion flow in the mobile app.
 *
 * The delete flow is: long-press an expense row → react-native Alert.alert
 * shows a two-option action sheet (Edit / Delete) as a confirm dialog on web
 * (OK = Delete, Cancel = cancel) → user accepts → a second confirm dialog
 * asks for final confirmation → user accepts → the DELETE /api/expenses/:id
 * call fires → on success, queries are invalidated and the row disappears;
 * on failure, an error alert is shown.
 *
 * Auth uses the same backend-ticket path as the web e2e suite: Clerk's
 * front-end password flow returns needs_client_trust in a headless browser
 * so the backend ticket is the only reliable path.
 *
 * Seeding (trip + expense) is done via direct API calls using the Clerk JWT
 * obtained from the signed-in browser session so tests are self-contained and
 * do not leave stale data behind in production.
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

/**
 * Create a trip and a single expense via the API, returning their IDs and the
 * expense description for later assertions.  The token must be a valid Clerk
 * JWT obtained from the signed-in page.
 */
async function seedTripAndExpense(
  page: Page,
  token: string,
): Promise<{ tripId: number; expenseId: number; description: string }> {
  const tripName = `Mobile Delete E2E ${Date.now()}`;
  const description = `Test Expense ${Date.now()}`;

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
          amountPaid: 50000,
          currency: "LAK",
          exchangeRate: 1,
          isNoBill: false,
        }),
      });
      if (!res.ok)
        throw new Error(`POST /api/trips/${tripId}/expenses failed: ${res.status}`);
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
 * Simulate a long-press on a Playwright locator by holding the pointer down
 * for longer than the component's delayLongPress (400 ms).
 */
async function longPress(page: Page, locator: ReturnType<Page["getByTestId"]>) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Could not get bounding box for long-press target");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.waitForTimeout(500); // > 400 ms delayLongPress
  await page.mouse.up();
}

// ---------------------------------------------------------------------------
// Happy path
// ---------------------------------------------------------------------------

test(
  "long-pressing an expense row shows the confirmation dialog and deletes the expense",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId, expenseId, description } = await seedTripAndExpense(
      page,
      token,
    );

    // Navigate to the trip detail screen.
    await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

    const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
    await expect(expenseRow).toBeVisible({ timeout: 20_000 });

    // Verify the description text is visible before deletion.
    await expect(page.getByText(description)).toBeVisible();

    // Collect dialog messages so the test can assert which dialogs appeared.
    const dialogs: Array<{ type: string; message: string }> = [];
    page.on("dialog", async (dialog) => {
      dialogs.push({ type: dialog.type(), message: dialog.message() });
      await dialog.accept();
    });

    await longPress(page, expenseRow);

    // The expense row should disappear once the delete succeeds and the
    // timeline query is invalidated + re-fetched.
    await expect(expenseRow).toBeHidden({ timeout: 20_000 });

    // Two confirm dialogs must have appeared:
    //   1. The action sheet (Edit / Delete) — OK maps to Delete on web.
    //   2. The delete confirmation dialog.
    const confirmDialogs = dialogs.filter((d) => d.type === "confirm");
    expect(confirmDialogs.length).toBeGreaterThanOrEqual(2);

    // The description text is gone from the page.
    await expect(page.getByText(description)).toBeHidden();
  },
);

// ---------------------------------------------------------------------------
// Cancelling the action sheet leaves the row intact
// ---------------------------------------------------------------------------

test(
  "dismissing the action sheet dialog leaves the expense row on the timeline",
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

    // Dismiss the first confirm dialog (the action sheet). On web, dismissing
    // maps to the Cancel button, so no edit or delete action is taken.
    page.on("dialog", async (dialog) => {
      if (dialog.type() === "confirm") {
        await dialog.dismiss();
      } else {
        await dialog.accept();
      }
    });

    await longPress(page, expenseRow);

    // After a brief settle period the row must still be present.
    await page.waitForTimeout(1_500);
    await expect(expenseRow).toBeVisible();
    await expect(page.getByText(description)).toBeVisible();
  },
);

// ---------------------------------------------------------------------------
// Error path
// ---------------------------------------------------------------------------

test(
  "when the delete API call fails the error alert is shown and the row stays",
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

    // Intercept the DELETE request and return a 500 so the mutation's onError
    // callback fires, showing the error alert.
    await page.route(
      `**\/api\/expenses\/${expenseId}`,
      async (route) => {
        if (route.request().method() === "DELETE") {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "Internal Server Error" }),
          });
        } else {
          await route.continue();
        }
      },
    );

    const dialogs: Array<{ type: string; message: string }> = [];
    page.on("dialog", async (dialog) => {
      dialogs.push({ type: dialog.type(), message: dialog.message() });
      await dialog.accept();
    });

    await longPress(page, expenseRow);

    // Give the app time to: show the confirm dialog → accept → fire the (mocked)
    // DELETE → receive the 500 → call onError → show the error alert.
    await page.waitForTimeout(4_000);

    // An alert dialog carrying the Lao error message must have been shown.
    const errorAlert = dialogs.find(
      (d) => d.type === "alert" && d.message.includes("ບໍ່ສາມາດລຶບລາຍຈ່າຍໄດ້"),
    );
    expect(errorAlert).toBeTruthy();

    // The row must still be visible — the delete never completed.
    await expect(expenseRow).toBeVisible();
    await expect(page.getByText(description)).toBeVisible();
  },
);
