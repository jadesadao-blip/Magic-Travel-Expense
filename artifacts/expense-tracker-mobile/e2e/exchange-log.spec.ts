import { test, expect, type Page } from "@playwright/test";
import { signInAs, getClerkToken } from "./session";
import { todayString } from "@workspace/dates";
import { toIso } from './helpers';

/**
 * E2E coverage for the exchange log flow in the mobile app.
 *
 * Covered paths:
 *   1. Navigate  — tap the "ແລກເງິນ" button on the trip detail screen and
 *                  land on the exchange log screen.
 *   2. Create    — open the bottom sheet, fill in from/to amounts, save, and
 *                  verify the new row appears.
 *   3. Edit      — long-press an existing row (Android sheet), tap "ແກ້ໄຂ",
 *                  and verify the sheet re-opens in edit mode.
 *   4. Delete    — long-press a row (web confirm path), accept both dialogs,
 *                  and verify the row disappears.
 *
 * Long-press edit path:
 *   On web Platform.OS === "web" the handleLongPress function in
 *   exchange-log.tsx routes to a single window.confirm() that can only trigger
 *   a delete.  To test the edit branch we set globalThis.__testPlatform =
 *   "android" which makes the component render the AndroidActionSheet with
 *   "ແກ້ໄຂ" / "ລຶບ" / "ຍົກເລີກ" buttons, exactly as the expense-list tests do.
 *
 * Long-press delete path:
 *   On web two window.confirm() dialogs fire in sequence:
 *     1. `{from} → {to}\n\nລຶບລາຍການນີ້?`   — the web-only "are you sure" gate
 *     2. `ລຶບການແລກເງິນ\n{from} → {to} …`   — the showConfirm() inside handleDeletePress
 *   The test accepts both dialogs and asserts the row disappears.
 *
 * These tests target the Expo Metro dev server.  Run them with:
 *   E2E_BASE_URL=http://localhost:8082 pnpm test:e2e:exchange-log
 *
 * Auth uses the same backend-ticket strategy (signInAs) as the rest of the
 * mobile e2e suite.  API seeding uses an absolute API_ORIGIN + Bearer token.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

// ---------------------------------------------------------------------------
// Seed helpers
// ---------------------------------------------------------------------------

async function seedTrip(
  page: Page,
  token: string,
): Promise<{ tripId: number }> {
  const tripName = `Exchange Log E2E ${Date.now()}`;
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
    { token, apiOrigin: API_ORIGIN, tripName, startDate: toIso(-5), endDate: toIso(5) },
  );
  return { tripId };
}

async function seedExchangeLog(
  page: Page,
  token: string,
  tripId: number,
  overrides: { fromCurrency?: string; toCurrency?: string } = {},
): Promise<{ logId: number }> {
  const { logId } = await page.evaluate(
    async ({ token, apiOrigin, tripId, exchangeDate, fromCurrency, toCurrency }) => {
      const res = await fetch(`${apiOrigin}/api/trips/${tripId}/exchange-logs`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          exchangeDate,
          fromCurrency,
          fromAmount: 100,
          toCurrency,
          toAmount: 1_850_000,
          exchangeRate: 18_500,
          notes: null,
        }),
      });
      if (!res.ok)
        throw new Error(
          `POST /api/trips/${tripId}/exchange-logs failed: ${res.status}`,
        );
      const json = (await res.json()) as { id: number };
      return { logId: json.id };
    },
    {
      token,
      apiOrigin: API_ORIGIN,
      tripId,
      exchangeDate: todayString(),
      fromCurrency: overrides.fromCurrency ?? "USD",
      toCurrency: overrides.toCurrency ?? "LAK",
    },
  );
  return { logId };
}

async function deleteTrip(page: Page, token: string, tripId: number): Promise<void> {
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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Simulate a long-press by holding the pointer down longer than
 * the component's delayLongPress (400 ms).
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

/**
 * Force the Android action-sheet code path in exchange-log.tsx by injecting
 * the test-platform override. Must be called after navigation.
 */
async function forceAndroidPlatform(page: Page) {
  await page.evaluate(() => {
    (globalThis as unknown as Record<string, string>).__testPlatform = "android";
  });
}

// ---------------------------------------------------------------------------
// 1. Navigation
// ---------------------------------------------------------------------------

test(
  "tapping the ແລກເງິນ button on the trip detail screen opens the exchange log screen",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId } = await seedTrip(page, token);

    try {
      await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });

      const btn = page.getByTestId("btn-exchange-log");
      await expect(btn).toBeVisible({ timeout: 20_000 });
      await btn.click();

      // The exchange log screen renders the "ລາຍການທັງໝົດ" section heading.
      await expect(page.getByText("ລາຍການທັງໝົດ")).toBeVisible({ timeout: 15_000 });

      // The FAB button for adding a log entry must be present.
      await expect(page.getByTestId("add-exchange-log-fab")).toBeVisible({
        timeout: 5_000,
      });
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);

// ---------------------------------------------------------------------------
// 2. Create
// ---------------------------------------------------------------------------

test(
  "tapping the add FAB, filling in amounts, and saving creates a new exchange log row",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId } = await seedTrip(page, token);

    try {
      await page.goto(`/trip/exchange-log?tripId=${tripId}`, {
        waitUntil: "domcontentloaded",
      });

      await expect(page.getByTestId("add-exchange-log-fab")).toBeVisible({
        timeout: 20_000,
      });

      // Open the bottom sheet.
      await page.getByTestId("add-exchange-log-fab").click();

      const sheet = page.getByTestId("exchange-log-sheet");
      await expect(sheet).toBeVisible({ timeout: 10_000 });

      // The sheet should show "ບັນທຶກການແລກເງິນ" (create mode title).
      await expect(page.getByText("ບັນທຶກການແລກເງິນ")).toBeVisible({
        timeout: 5_000,
      });

      // Fill in from-amount (USD → LAK default currencies are pre-selected).
      await page.getByTestId("exchange-from-amount").fill("50");
      await page.getByTestId("exchange-to-amount").fill("925000");

      // Submit.
      await page.getByTestId("exchange-log-submit").click();

      // Sheet should close after a successful save.
      await expect(sheet).toBeHidden({ timeout: 15_000 });

      // The new row must appear in the list.  The row shows "USD → LAK".
      await expect(page.getByText("USD → LAK")).toBeVisible({ timeout: 15_000 });
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);

// ---------------------------------------------------------------------------
// 3. Edit via long-press (Android action sheet)
// ---------------------------------------------------------------------------

test(
  "long-pressing an exchange log row and choosing ແກ້ໄຂ opens the sheet in edit mode",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId } = await seedTrip(page, token);
    const { logId } = await seedExchangeLog(page, token, tripId);

    try {
      await page.goto(`/trip/exchange-log?tripId=${tripId}`, {
        waitUntil: "domcontentloaded",
      });

      const logRow = page.getByTestId(`exchange-log-row-${logId}`);
      await expect(logRow).toBeVisible({ timeout: 20_000 });

      // Force the Android action-sheet branch so an actual DOM menu appears.
      await forceAndroidPlatform(page);
      await longPress(page, logRow);

      // The action sheet must render Edit, Delete and Cancel options.
      const editButton = page.getByRole("button", { name: "ແກ້ໄຂ" });
      await expect(editButton).toBeVisible({ timeout: 5_000 });
      await expect(page.getByRole("button", { name: "ລຶບ" })).toBeVisible();
      await expect(page.getByRole("button", { name: "ຍົກເລີກ" })).toBeVisible();

      // Tap Edit.
      await editButton.click();

      // The sheet must open in edit mode ("ແກ້ໄຂການແລກເງິນ" title).
      await expect(page.getByText("ແກ້ໄຂການແລກເງິນ")).toBeVisible({
        timeout: 5_000,
      });

      // The from-amount field must be pre-filled with the seeded value.
      await expect(page.getByTestId("exchange-from-amount")).toHaveValue("100");
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);

// ---------------------------------------------------------------------------
// 4. Delete with confirmation
// ---------------------------------------------------------------------------

test(
  "long-pressing an exchange log row and confirming both dialogs deletes the entry",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId } = await seedTrip(page, token);
    const { logId } = await seedExchangeLog(page, token, tripId);

    try {
      await page.goto(`/trip/exchange-log?tripId=${tripId}`, {
        waitUntil: "domcontentloaded",
      });

      const logRow = page.getByTestId(`exchange-log-row-${logId}`);
      await expect(logRow).toBeVisible({ timeout: 20_000 });

      // On the web Platform.OS branch handleLongPress calls window.confirm()
      // directly (no Android sheet).  Accepting that confirm calls
      // handleDeletePress which calls showConfirm() — a second confirm.
      // Accept every dialog automatically.
      const dialogs: string[] = [];
      page.on("dialog", async (dialog) => {
        dialogs.push(dialog.message());
        await dialog.accept();
      });

      await longPress(page, logRow);

      // After both confirms the row must disappear.
      await expect(logRow).toBeHidden({ timeout: 20_000 });

      // Two confirm dialogs must have fired.
      const confirmDialogs = dialogs.filter((m) =>
        m.includes("USD") || m.includes("LAK") || m.includes("ລຶບ"),
      );
      expect(confirmDialogs.length).toBeGreaterThanOrEqual(2);
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);

// ---------------------------------------------------------------------------
// 5. Double-submit guard (withInFlightGuard)
// ---------------------------------------------------------------------------

test(
  "submitting the exchange-log form twice in quick succession only creates one entry",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId } = await seedTrip(page, token);

    try {
      await page.goto(`/trip/exchange-log?tripId=${tripId}`, {
        waitUntil: "domcontentloaded",
      });

      // Intercept POST requests to count how many actually reach the server.
      // Add an 800 ms delay so the in-flight guard has time to block the
      // second synchronous click before the first request resolves.
      let postCount = 0;
      await page.route(`**/api/trips/${tripId}/exchange-logs`, async (route) => {
        if (route.request().method() === "POST") {
          postCount++;
          await new Promise<void>((resolve) => setTimeout(resolve, 800));
        }
        await route.continue();
      });

      await expect(page.getByTestId("add-exchange-log-fab")).toBeVisible({
        timeout: 20_000,
      });
      await page.getByTestId("add-exchange-log-fab").click();

      const sheet = page.getByTestId("exchange-log-sheet");
      await expect(sheet).toBeVisible({ timeout: 10_000 });

      // Fill in from-amount and to-amount (USD → LAK defaults).
      await page.getByTestId("exchange-from-amount").fill("50");
      await page.getByTestId("exchange-to-amount").fill("925000");

      // Fire two synchronous clicks on the submit button from within the
      // browser JS context.  React has not yet re-rendered with
      // `disabled={isSubmitting}`, so both clicks reach the Pressable's
      // onPress handler — but withInFlightGuard sets `inFlight = true`
      // synchronously on the first invocation, making the second a no-op.
      await page.evaluate(() => {
        const btn = document.querySelector(
          '[data-testid="exchange-log-submit"]',
        ) as HTMLElement | null;
        if (!btn) throw new Error("submit button not found");
        btn.click();
        btn.click();
      });

      // Wait for the sheet to close (first request succeeded).
      await expect(sheet).toBeHidden({ timeout: 15_000 });

      // Despite two rapid clicks, exactly one POST must have reached the server.
      expect(postCount).toBe(1);

      // Exactly one "USD → LAK" row must appear in the list.
      const rows = page.getByText("USD → LAK");
      await expect(rows).toHaveCount(1, { timeout: 10_000 });
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);

// ---------------------------------------------------------------------------
// 6. Dismiss the Android action sheet without taking action
// ---------------------------------------------------------------------------

test(
  "tapping ຍົກເລີກ on the Android action sheet closes it and leaves the row intact",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);
    const token = await getClerkToken(page);
    const { tripId } = await seedTrip(page, token);
    const { logId } = await seedExchangeLog(page, token, tripId);

    try {
      await page.goto(`/trip/exchange-log?tripId=${tripId}`, {
        waitUntil: "domcontentloaded",
      });

      const logRow = page.getByTestId(`exchange-log-row-${logId}`);
      await expect(logRow).toBeVisible({ timeout: 20_000 });

      await forceAndroidPlatform(page);
      await longPress(page, logRow);

      const cancelButton = page.getByRole("button", { name: "ຍົກເລີກ" });
      await expect(cancelButton).toBeVisible({ timeout: 5_000 });
      await cancelButton.click();

      // Sheet closes and no action is taken — row is still present.
      await page.waitForTimeout(1_000);
      await expect(logRow).toBeVisible();

      // The action sheet buttons should no longer be in the DOM.
      await expect(page.getByRole("button", { name: "ແກ້ໄຂ" })).toBeHidden();
      await expect(page.getByRole("button", { name: "ລຶບ" })).toBeHidden();
    } finally {
      await deleteTrip(page, token, tripId);
    }
  },
);
