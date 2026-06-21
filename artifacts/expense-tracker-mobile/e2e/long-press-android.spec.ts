import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { toIso, checkMetroAvailable } from './helpers';

/**
 * E2E coverage for the Android long-press action sheet on the trip detail screen.
 *
 * On Android the long-press menu uses the custom AndroidActionSheet component
 * which renders a bottom-sheet modal with Pressable buttons (div[role="button"]
 * in the Expo web bundle). Options are:
 *   index 0 → "ແກ້ໄຂ"  (Edit)
 *   index 1 → "ລຶບ"    (Delete)   — destructive
 *   index 2 → "ຍົກເລີກ" (Cancel)   — cancelButtonIndex
 *
 * Because Playwright runs against the Expo web bundle (Platform.OS === "web"),
 * the component reads `globalThis.__testPlatform` to override the platform
 * decision. Tests set this to "android" before triggering the long-press so
 * the Android code branch executes while remaining in the browser environment.
 *
 * Auth and seeding follow the same backend-ticket pattern as the rest of the
 * mobile e2e suite.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

async function seedTripAndExpense(
  page: Page,
  token: string,
): Promise<{ tripId: number; expenseId: number; description: string }> {
  const tripName = `Android Sheet E2E ${Date.now()}`;
  const description = `Android Test Expense ${Date.now()}`;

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
 * Simulate a long-press by holding the pointer down for longer than the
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

/**
 * Force the Android action-sheet code path by injecting the test platform
 * override. Must be called after navigation (the value persists in the window
 * until a page reload).
 */
async function forceAndroidPlatform(page: Page) {
  await page.evaluate(() => {
    (globalThis as unknown as Record<string, string>).__testPlatform =
      "android";
  });
}

// ---------------------------------------------------------------------------
// Shared session
// ---------------------------------------------------------------------------

const STORAGE_STATE_PATH = "/tmp/mobile-long-press-android-storageState.json";

let sharedToken = "";
let metroAvailable = false;

test.describe("Long Press Android Action Sheet", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async () => {
    metroAvailable = await checkMetroAvailable();
  });

  test.beforeEach(async ({}, testInfo) => {
    testInfo.skip(
      !metroAvailable,
      "Expo Metro dev server not running — start Metro or set E2E_BASE_URL=http://localhost:8082",
    );
  });

  test.beforeAll(async ({ browser }) => {
    if (!metroAvailable) return;
    const ctx = await browser.newContext({ storageState: undefined });
    const p = await ctx.newPage();
    await signInAs(p, EMPLOYEE_EMAIL);
    sharedToken = await getClerkToken(p);
    await ctx.storageState({ path: STORAGE_STATE_PATH });
    await ctx.close();
  });

  // ---------------------------------------------------------------------------
  // Sheet renders with the correct options
  // ---------------------------------------------------------------------------

  test(
    "long-press on Android shows the action sheet with Edit, Delete and Cancel buttons",
    async ({ page }) => {
      const { tripId, expenseId } = await seedTripAndExpense(page, sharedToken);

      await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

      const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
      await expect(expenseRow).toBeVisible({ timeout: 20_000 });

      await forceAndroidPlatform(page);
      await longPress(page, expenseRow);

      // The action sheet renders three buttons as actual DOM elements.
      await expect(page.getByRole("button", { name: "ແກ້ໄຂ" })).toBeVisible({
        timeout: 5_000,
      });
      await expect(page.getByRole("button", { name: "ລຶບ" })).toBeVisible();
      await expect(page.getByRole("button", { name: "ຍົກເລີກ" })).toBeVisible();
    },
  );

  // ---------------------------------------------------------------------------
  // Edit option
  // ---------------------------------------------------------------------------

  test(
    "tapping Edit on the Android action sheet opens the edit form",
    async ({ page }) => {
      const { tripId, expenseId, description } = await seedTripAndExpense(
        page,
        sharedToken,
      );

      await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

      const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
      await expect(expenseRow).toBeVisible({ timeout: 20_000 });

      await forceAndroidPlatform(page);
      await longPress(page, expenseRow);

      const editButton = page.getByRole("button", { name: "ແກ້ໄຂ" });
      await expect(editButton).toBeVisible({ timeout: 5_000 });
      await editButton.click();

      // The edit form header "ແກ້ໄຂຄ່າໃຊ້ຈ່າຍ" must appear, and the expense
      // description must still be visible inside the open form.
      await expect(page.getByText("ແກ້ໄຂຄ່າໃຊ້ຈ່າຍ")).toBeVisible({
        timeout: 5_000,
      });
      // The description text appears in the pre-filled input.
      await expect(page.getByText(description).first()).toBeVisible();
    },
  );

  // ---------------------------------------------------------------------------
  // Delete option
  // ---------------------------------------------------------------------------

  test(
    "tapping Delete on the Android action sheet confirms and removes the expense",
    async ({ page }) => {
      const { tripId, expenseId, description } = await seedTripAndExpense(
        page,
        sharedToken,
      );

      await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

      const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
      await expect(expenseRow).toBeVisible({ timeout: 20_000 });

      // Track whether the DELETE API call is made — this proves the full chain
      // (action-sheet button → deferred callback → confirm → mutation) ran.
      let deleteRequestFired = false;
      await page.route(`**\/api\/expenses\/${expenseId}`, async (route) => {
        if (route.request().method() === "DELETE") deleteRequestFired = true;
        await route.continue();
      });

      // react-native-web ships `Alert.alert` as a complete no-op stub, so
      // handleDeletePress → Alert.alert(...) silently does nothing on web.
      // We set globalThis.__testSkipDeleteConfirm so handleDeletePress skips
      // the dialog and fires the delete mutation directly. This flag is only
      // ever set by test code and is never present in production builds.
      await page.evaluate(() => {
        (globalThis as unknown as Record<string, unknown>).__testSkipDeleteConfirm =
          true;
      });

      await forceAndroidPlatform(page);
      await longPress(page, expenseRow);

      const deleteButton = page.getByRole("button", { name: "ລຶບ" });
      await expect(deleteButton).toBeVisible({ timeout: 5_000 });

      // Allow the opening animation (225 ms) to settle so the action sheet is
      // no longer in its `isAnimating` guard when the button is pressed.
      await page.waitForTimeout(350);
      await deleteButton.click();

      // The expense row disappears once DELETE succeeds and queries are invalidated.
      await expect(expenseRow).toBeHidden({ timeout: 20_000 });
      await expect(page.getByText(description)).toBeHidden();

      // Confirm the DELETE HTTP call was actually made (proves the full chain).
      expect(deleteRequestFired).toBe(true);
    },
  );

  // ---------------------------------------------------------------------------
  // Cancel option
  // ---------------------------------------------------------------------------

  test(
    "tapping Cancel on the Android action sheet dismisses it without any action",
    async ({ page }) => {
      const { tripId, expenseId, description } = await seedTripAndExpense(
        page,
        sharedToken,
      );

      await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

      const expenseRow = page.getByTestId(`expense-row-${expenseId}`);
      await expect(expenseRow).toBeVisible({ timeout: 20_000 });

      await forceAndroidPlatform(page);
      await longPress(page, expenseRow);

      const cancelButton = page.getByRole("button", { name: "ຍົກເລີກ" });
      await expect(cancelButton).toBeVisible({ timeout: 5_000 });
      await cancelButton.click();

      // After Cancel the sheet closes and no dialogs appear. The row stays.
      await page.waitForTimeout(1_000);
      await expect(expenseRow).toBeVisible();
      await expect(page.getByText(description)).toBeVisible();

      // The action sheet buttons should no longer be in the DOM.
      await expect(page.getByRole("button", { name: "ແກ້ໄຂ" })).toBeHidden();
      await expect(page.getByRole("button", { name: "ລຶບ" })).toBeHidden();
    },
  );
});
