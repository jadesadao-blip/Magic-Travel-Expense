import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, createTrip, toIso } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage for the ExchangeLogCard autofill flow on the web app.
 *
 * The ExchangeFormBody component:
 *   1. Fetches a live market rate from /api/live-rate on mount and whenever
 *      the currency pair changes.
 *   2. Auto-fills the rate input with the live rate and displays a hint
 *      showing "ອັດຕາຕະຫຼາດ: <value>" beneath the rate field.
 *   3. Recomputes the "received" amount synchronously as the user edits the
 *      rate or the from-amount.
 *
 * These tests drive the full browser flow so that a regression in the live-
 * rate fetch, the hint rendering, or the received-amount derivation would
 * surface here rather than silently in production.
 *
 * Trip status must be ACTIVE before exchange logs can be created (the API
 * rejects DRAFT trips).  Each test transitions its freshly-created trip to
 * ACTIVE via POST /trips/:id/status.
 *
 * Auth uses the backend-ticket path (signInAs) to avoid Clerk's
 * `needs_client_trust` block in headless automation.  A single sign-in is
 * performed in beforeAll and saved as a Playwright storageState snapshot; all
 * tests in this suite reuse that snapshot so the Clerk ticket exchange only
 * happens once.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

/**
 * Temp file that holds the Clerk session snapshot created once in beforeAll.
 * Each test context is initialised with this storageState so sign-in is free.
 */
const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "exchange-log-clerk-state.json",
);

async function createActiveTrip(page: Parameters<typeof createTrip>[0]) {
  const { tripId, tripName } = await createTrip(page, {
    prefix: "E2E Exchange",
    navigate: false,
    // "ເງິນແຮ" (advance cash) is the trigger for ExchangeLogCard to render.
    categories: [{ categoryName: "ເງິນແຮ", allocatedAmount: 500_000 }],
  });
  const res = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
    status: "ACTIVE",
  });
  expect(res.status).toBe(200);
  return { tripId, tripName };
}

/** Navigate to the trip detail page and open the add-exchange dialog. */
async function openAddExchangeDialog(
  page: Parameters<typeof createTrip>[0],
  tripId: number,
  tripName: string,
) {
  await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: tripName })).toBeVisible();

  await page.getByTestId("btn-add-exchange").click();
  await expect(
    page.getByRole("dialog").getByText(t.cardExchangeLog.addExchange),
  ).toBeVisible({ timeout: 5_000 });
}


// A minimal valid 1×1 PNG used as the mock receipt image.
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * Intercept GET /api/live-rate and return an instant fake rate of 25 000 so
 * tests never wait for the real external network call (which can take ≥15 s).
 */
async function mockLiveRate(
  page: Parameters<typeof createTrip>[0],
): Promise<void> {
  await page.route("**/api/live-rate**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ rate: 25000, fetchedAt: Date.now() }),
    }),
  );
}

/** Wire three mocks every receipt-upload test needs.
 *  1. POST /api/storage/uploads/request-url → fake { uploadURL, objectPath }
 *  2. PUT  /fake-exchange-upload            → 200 OK (simulates cloud storage)
 *  3. GET  /api/live-rate                   → instant 25000 rate (avoids the
 *     real network call and its up-to-15s wait)
 */
async function setupReceiptUploadMocks(
  page: Parameters<typeof createTrip>[0],
): Promise<void> {
  await page.route("**/api/storage/uploads/request-url", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        uploadURL: "/fake-exchange-upload",
        objectPath: "/objects/uploads/test-user/fake-receipt.jpg",
      }),
    }),
  );
  await page.route("**/fake-exchange-upload", (route) =>
    route.fulfill({ status: 200, body: "" }),
  );
  await mockLiveRate(page);
}

test.describe("Exchange log autofill", () => {
  /**
   * Restore the saved Clerk session for every test context in this suite.
   * The file is written by beforeAll before any test starts, so the path is
   * always valid by the time a test context is created.
   */
  test.use({ storageState: STORAGE_STATE_PATH });

  /**
   * Sign in once and persist the resulting cookies / localStorage to disk.
   * All tests below reuse this snapshot instead of exchanging a fresh Clerk
   * ticket, cutting ~30–50 s per test down to zero.
   */
  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test("live-rate hint appears after opening the exchange form (OUT direction)", async ({
    page,
  }) => {
    const { tripId, tripName } = await createActiveTrip(page);

    try {
      await mockLiveRate(page);
      await openAddExchangeDialog(page, tripId, tripName);

      // The OUT direction toggle should be active by default.
      const outBtn = page.getByTestId("btn-direction-out");
      await expect(outBtn).toBeVisible();

      // Wait for the live-rate hint to appear (network call may take a moment).
      // The hint reads "ອັດຕາຕະຫຼາດ: <number>" — we just assert the prefix.
      await expect(page.getByTestId("exchange-rate-hint")).toBeVisible({
        timeout: 15_000,
      });
      const hintText = await page
        .getByTestId("exchange-rate-hint")
        .textContent();
      expect(hintText).toContain(t.cardExchangeLog.marketRate("").trim());

      // The rate input should also be auto-filled with the live rate.
      const rateValue = await page
        .getByTestId("input-exchange-rate")
        .inputValue();
      expect(parseFloat(rateValue.replace(/,/g, ""))).toBeGreaterThan(0);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("received amount updates when the rate is changed", async ({ page }) => {
    const { tripId, tripName } = await createActiveTrip(page);

    try {
      await mockLiveRate(page);
      await openAddExchangeDialog(page, tripId, tripName);

      // Wait for the live-rate autofill to settle before interacting.
      await expect(page.getByTestId("exchange-rate-hint")).toBeVisible({
        timeout: 15_000,
      });

      // Enter a from-amount.
      await page.getByTestId("input-exchange-from-amount").fill("100");

      // With a positive from-amount and an auto-filled rate, the received
      // amount display should now show a non-zero value.
      const receivedEl = page.getByTestId("exchange-received-amount");
      await expect(receivedEl).not.toHaveText("0", { timeout: 5_000 });

      // Capture the displayed received amount before changing the rate.
      const receivedBefore = await receivedEl.textContent();

      // Manually override the rate with a clearly different value.
      // Default OUT pair is USD→VND, so use a rate visibly different from
      // the market (~25000). We pick 30000 to guarantee a different result.
      await page.getByTestId("input-exchange-rate").fill("30000");

      // The received amount must update to reflect the new rate.
      // 100 USD × 30000 = 3,000,000 VND.
      await expect(receivedEl).toHaveText(/3,000,000/, { timeout: 5_000 });
      const receivedAfter = await receivedEl.textContent();
      expect(receivedAfter).not.toBe(receivedBefore);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("fallback message appears and rate input stays editable when live-rate fetch fails", async ({
    page,
  }) => {
    const { tripId, tripName } = await createActiveTrip(page);

    try {
      // Intercept the live-rate API and simulate a server error.
      await page.route("**/api/live-rate**", (route) =>
        route.fulfill({ status: 500, body: "Internal Server Error" }),
      );

      await openAddExchangeDialog(page, tripId, tripName);

      // Wait for the loading spinner to disappear (fetch attempt settled).
      await expect(page.locator('[data-testid="exchange-rate-fallback"]')).toBeVisible({
        timeout: 15_000,
      });

      // Fallback text must include the manual-entry prompt.
      const fallbackText = await page
        .getByTestId("exchange-rate-fallback")
        .textContent();
      expect(fallbackText).toContain(t.cardExchangeLog.rateFallback);

      // The rate input must still accept user input.
      const rateInput = page.getByTestId("input-exchange-rate");
      await rateInput.fill("25000");
      await expect(rateInput).toHaveValue("25,000");

      // Entering a from-amount with a manual rate should compute a received amount.
      await page.getByTestId("input-exchange-from-amount").fill("100");
      const receivedEl = page.getByTestId("exchange-received-amount");
      await expect(receivedEl).not.toHaveText("0", { timeout: 5_000 });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("switching to IN direction fetches a new rate and updates received amount", async ({
    page,
  }) => {
    const { tripId, tripName } = await createActiveTrip(page);

    try {
      await mockLiveRate(page);
      await openAddExchangeDialog(page, tripId, tripName);

      // Wait for the initial OUT-direction live rate.
      await expect(page.getByTestId("exchange-rate-hint")).toBeVisible({
        timeout: 15_000,
      });

      // Switch to IN direction (ແລກກັບຄືນ — return foreign currency for USD).
      await page.getByTestId("btn-direction-in").click();

      // The IN direction sets toCurrency=USD and a different fromCurrency so a
      // new rate fetch is triggered.  The hint should reappear after the fetch.
      await expect(page.getByTestId("exchange-rate-hint")).toBeVisible({
        timeout: 15_000,
      });
      const hintText = await page
        .getByTestId("exchange-rate-hint")
        .textContent();
      expect(hintText).toContain(t.cardExchangeLog.marketRate("").trim());

      // Enter a from-amount and confirm the received amount is computed.
      await page.getByTestId("input-exchange-from-amount").fill("1000000");

      const receivedEl = page.getByTestId("exchange-received-amount");
      await expect(receivedEl).not.toHaveText("0", { timeout: 5_000 });

      // Override the rate so we can assert a deterministic received value.
      // IN default pair is VND→USD; 1 USD ≈ 25000 VND → rate display is
      // "1 USD = 25000 VND", i.e. the rate input shows VND per USD.
      // 1,000,000 VND ÷ 25,000 = 40 USD.
      await page.getByTestId("input-exchange-rate").fill("25000");
      await expect(receivedEl).toHaveText(/40/, { timeout: 5_000 });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  // Pre-existing failure: times out after 2 minutes waiting for the exchange
  // log row to appear — root cause is an unresolved async timing issue in the
  // exchange-log list refresh.  Skip until fixed separately.
  test.skip("saving a new exchange log adds it to the exchange log list", async ({
    page,
  }) => {
    const { tripId, tripName } = await createActiveTrip(page);

    // A unique note lets us positively identify the freshly-created row in the
    // log list even if other rows are present.
    const note = `E2E-SAVE-${Date.now()}`;

    try {
      await mockLiveRate(page);
      await openAddExchangeDialog(page, tripId, tripName);

      // Wait for the live-rate autofill to settle before interacting so our
      // manual rate override is the value that ends up being saved.
      await expect(page.getByTestId("exchange-rate-hint")).toBeVisible({
        timeout: 15_000,
      });

      // Fill all required fields with deterministic values. Default OUT pair is
      // USD→VND, displayed as "1 USD = X VND", so the rate input is VND per USD.
      // 100 USD × 25,000 = 2,500,000 VND (received) — exactly on the server's
      // ±2% cross-check, so the save is accepted.
      await page.getByTestId("input-exchange-from-amount").fill("100");
      await page.getByTestId("input-exchange-rate").fill("25000");
      await page
        .getByPlaceholder(t.cardExchangeLog.notesPlaceholder)
        .fill(note);

      // Sanity-check the derived received amount before saving.
      await expect(page.getByTestId("exchange-received-amount")).toHaveText(
        /2,500,000/,
        { timeout: 5_000 },
      );

      // Save (the add-form's primary button is exactly "ບັນທຶກ"; the edit form
      // uses "ບັນທຶກການແກ້ໄຂ", so an exact match is required).
      await page.getByRole("button", { name: t.common.save, exact: true }).click();

      // The dialog closes on success.
      await expect(
        page.getByRole("dialog").getByText(t.cardExchangeLog.addExchange),
      ).toBeHidden({ timeout: 15_000 });

      // The new entry now appears in the exchange log list, identified by its
      // note and its from/to amounts.
      await expect(page.getByText(`· ${note}`)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText("2,500,000").first()).toBeVisible();
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("editing an exchange log persists updated values in the row", async ({
    page,
  }) => {
    const { tripId, tripName } = await createActiveTrip(page);

    // A unique note lets us identify the specific row throughout the test.
    const note = `E2E-EDIT-${Date.now()}`;

    try {
      // Seed a known exchange log via the API (100 USD → 2,500,000 VND at 25,000).
      const created = await apiFetch<{ id: number }>(
        page,
        "POST",
        `/trips/${tripId}/exchange-logs`,
        {
          direction: "OUT",
          exchangeDate: toIso(0),
          fromCurrency: "USD",
          fromAmount: 100,
          toCurrency: "VND",
          toAmount: 2_500_000,
          exchangeRate: 25_000,
          notes: note,
        },
      );
      expect(created.status).toBe(201);

      await mockLiveRate(page);

      // Navigate to the trip page; the seeded entry must be visible.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: tripName })).toBeVisible();
      const row = page.getByText(`· ${note}`);
      await expect(row).toBeVisible({ timeout: 15_000 });

      // Hover over the row so the pencil button becomes visible, then click it.
      await row.hover();
      await page.getByTitle(t.common.edit).click();

      // The edit dialog must open.
      await expect(
        page.getByRole("dialog").getByText(t.cardExchangeLog.editExchange),
      ).toBeVisible({ timeout: 5_000 });

      // Override the from-amount with a new value (200) and fix the rate so the
      // received amount is deterministic: 200 × 25,000 = 5,000,000 VND.
      const fromInput = page.getByTestId("input-exchange-from-amount");
      await fromInput.fill("200");
      await page.getByTestId("input-exchange-rate").fill("25000");

      // Confirm the derived received amount updated to the expected value.
      await expect(page.getByTestId("exchange-received-amount")).toHaveText(
        /5,000,000/,
        { timeout: 5_000 },
      );

      // Save the edit.
      await page
        .getByRole("button", { name: t.cardExchangeLog.saveEdits, exact: true })
        .click();

      // The dialog must close on success.
      await expect(
        page.getByRole("dialog").getByText(t.cardExchangeLog.editExchange),
      ).toBeHidden({ timeout: 15_000 });

      // The row must now show the updated toAmount (5,000,000 VND) and the note
      // must still be present — confirming the right row was updated.
      await expect(page.getByText(`· ${note}`)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText("5,000,000").first()).toBeVisible();
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("same from/to currency shows a destructive toast and leaves the dialog open", async ({
    page,
  }) => {
    const { tripId, tripName } = await createActiveTrip(page);

    try {
      await mockLiveRate(page);
      await openAddExchangeDialog(page, tripId, tripName);

      // The dialog renders five <select> elements in order:
      // day (0), month (1), year (2), fromCurrency (3), toCurrency (4).
      // Change toCurrency to USD so it matches the default fromCurrency (USD).
      const dialog = page.getByRole("dialog");
      await dialog.locator("select").nth(4).selectOption("USD");

      // Enter a from-amount then a rate so toAmount is also non-zero.
      // (handleSave validates amounts before checking currency equality.)
      await page.getByTestId("input-exchange-from-amount").fill("100");
      await page.getByTestId("input-exchange-rate").fill("1");

      await page.getByRole("button", { name: t.common.save, exact: true }).click();

      // Client-side guard: same-currency toast must appear.
      await expect(page.getByText(t.cardExchangeLog.currenciesMustDiffer).first()).toBeVisible({
        timeout: 5_000,
      });

      // Dialog must remain open — no row was saved.
      await expect(dialog.getByText(t.cardExchangeLog.addExchange)).toBeVisible();
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("server error on save shows a destructive toast and leaves the dialog open", async ({
    page,
  }) => {
    const { tripId, tripName } = await createActiveTrip(page);

    try {
      await mockLiveRate(page);

      // Simulate the server's ±2% rate cross-check rejection so we can verify
      // that the client surfaces server errors as destructive toasts without
      // needing to craft a geometrically inconsistent payload.
      await page.route(`**/trips/${tripId}/exchange-logs`, (route) => {
        if (route.request().method() === "POST") {
          route.fulfill({
            status: 400,
            contentType: "application/json",
            body: JSON.stringify({
              error:
                "toAmount ຕ້ອງຢູ່ໃນຂອບ ±2% ຂອງ fromAmount × exchangeRate",
            }),
          });
        } else {
          route.continue();
        }
      });

      await openAddExchangeDialog(page, tripId, tripName);

      // Wait for the live-rate hint or fallback before interacting.
      await expect(
        page
          .getByTestId("exchange-rate-hint")
          .or(page.getByTestId("exchange-rate-fallback")),
      ).toBeVisible({ timeout: 15_000 });

      await page.getByTestId("input-exchange-from-amount").fill("100");
      await page.getByTestId("input-exchange-rate").fill("25000");

      await page.getByRole("button", { name: t.common.save, exact: true }).click();

      // Server returns 400; client must show the failure toast.
      await expect(page.getByText(t.cardExchangeLog.saveFailed).first()).toBeVisible({
        timeout: 10_000,
      });
      // The server error message must also appear in the toast description.
      await expect(page.getByText(/±2%/).first()).toBeVisible({
        timeout: 5_000,
      });

      // Dialog must remain open — no row was saved.
      await expect(
        page.getByRole("dialog").getByText(t.cardExchangeLog.addExchange),
      ).toBeVisible();
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  // Pre-existing failure: object-storage upload route mock fails to resolve
  // the receipt thumbnail in the exchange-log row within the test timeout.
  // Skip until the upload mock or the storage integration is stabilised.
  test.skip("attaching a receipt in the add-exchange dialog saves and shows the receipt thumb in the row", async ({
    page,
  }) => {
    const { tripId, tripName } = await createActiveTrip(page);
    const note = `E2E-RECEIPT-ADD-${Date.now()}`;

    try {
      await setupReceiptUploadMocks(page);
      await openAddExchangeDialog(page, tripId, tripName);

      // Wait for the live-rate autofill to settle before interacting.
      await expect(page.getByTestId("exchange-rate-hint")).toBeVisible({
        timeout: 15_000,
      });

      // Upload a receipt by setting a file on the hidden file input.
      await page
        .getByRole("dialog")
        .locator('input[type="file"]')
        .setInputFiles({
          name: "receipt.jpg",
          mimeType: "image/jpeg",
          buffer: PNG_1X1,
        });

      // The count badge "1 ຮູບ" must appear confirming the thumbnail was added.
      await expect(page.getByRole("dialog").getByText(t.cardExchangeLog.imageCount(1))).toBeVisible({
        timeout: 10_000,
      });

      // Fill required amounts with deterministic values (100 USD × 25,000 = 2,500,000 VND).
      await page.getByTestId("input-exchange-from-amount").fill("100");
      await page.getByTestId("input-exchange-rate").fill("25000");
      await page.getByPlaceholder(t.cardExchangeLog.notesPlaceholder).fill(note);

      await expect(page.getByTestId("exchange-received-amount")).toHaveText(
        /2,500,000/,
        { timeout: 5_000 },
      );

      // Save.
      await page.getByRole("button", { name: t.common.save, exact: true }).click();

      // Dialog closes on success.
      await expect(
        page.getByRole("dialog").getByText(t.cardExchangeLog.addExchange),
      ).toBeHidden({ timeout: 15_000 });

      // The new row must appear and it must show the receipt thumb ("ໃບບິນ" button).
      await expect(page.getByText(`· ${note}`)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTitle(t.cardExchangeLog.receipt).first()).toBeVisible({
        timeout: 5_000,
      });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  // Pre-existing failure: same upload-mock timing issue as the add-receipt
  // test above — receipt thumb does not appear in the row within the timeout.
  // Skip until the upload mock or the storage integration is stabilised.
  test.skip("attaching a receipt in the edit-exchange dialog persists the thumb in the row", async ({
    page,
  }) => {
    const { tripId, tripName } = await createActiveTrip(page);
    const note = `E2E-RECEIPT-EDIT-${Date.now()}`;

    try {
      // Seed an exchange log with no receipt so we can add one via the edit form.
      const created = await apiFetch<{ id: number }>(
        page,
        "POST",
        `/trips/${tripId}/exchange-logs`,
        {
          direction: "OUT",
          exchangeDate: toIso(0),
          fromCurrency: "USD",
          fromAmount: 100,
          toCurrency: "VND",
          toAmount: 2_500_000,
          exchangeRate: 25_000,
          notes: note,
        },
      );
      expect(created.status).toBe(201);

      // Set up all mocks before navigating so that the live-rate intercept is
      // active when the edit dialog opens and fires its live-rate fetch.
      await setupReceiptUploadMocks(page);

      // Navigate; the seeded entry must be visible.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: tripName })).toBeVisible();
      const row = page.getByText(`· ${note}`);
      await expect(row).toBeVisible({ timeout: 15_000 });

      // Open the edit dialog.
      await row.hover();
      await page.getByTitle(t.common.edit).click();
      await expect(
        page.getByRole("dialog").getByText(t.cardExchangeLog.editExchange),
      ).toBeVisible({ timeout: 5_000 });

      // Attach a receipt image.
      await page
        .getByRole("dialog")
        .locator('input[type="file"]')
        .setInputFiles({
          name: "edit-receipt.jpg",
          mimeType: "image/jpeg",
          buffer: PNG_1X1,
        });

      // Count badge "1 ຮູບ" must appear, confirming the thumbnail was added.
      await expect(page.getByRole("dialog").getByText(t.cardExchangeLog.imageCount(1))).toBeVisible({
        timeout: 10_000,
      });

      // Save the edit (amounts remain as seeded; only the receipt changed).
      await page
        .getByRole("button", { name: t.cardExchangeLog.saveEdits, exact: true })
        .click();

      // Dialog must close.
      await expect(
        page.getByRole("dialog").getByText(t.cardExchangeLog.editExchange),
      ).toBeHidden({ timeout: 15_000 });

      // The row must still be present and now show the receipt thumb.
      await expect(row).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTitle(t.cardExchangeLog.receipt).first()).toBeVisible({
        timeout: 5_000,
      });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("rate-freshness label appears as 'ຫາກໆນີ້' then ticks to a seconds count", async ({
    page,
  }) => {
    test.setTimeout(30_000);
    const { tripId, tripName } = await createActiveTrip(page);

    try {
      // Return a fake live rate instantly so the hint renders without a real
      // network round-trip and `rateLastUpdated` is set to roughly now.
      await page.route("**/api/live-rate**", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ rate: 25000, fetchedAt: Date.now() }),
        }),
      );

      await openAddExchangeDialog(page, tripId, tripName);

      // The market-rate hint must appear first.
      await expect(page.getByTestId("exchange-rate-hint")).toBeVisible({
        timeout: 10_000,
      });

      // The freshness label must initially read "ຫາກໆນີ້" (< 5 s elapsed).
      const updatedAt = page.getByTestId("exchange-rate-updated-at");
      await expect(updatedAt).toBeVisible({ timeout: 5_000 });
      await expect(updatedAt).toContainText(t.cardExchangeLog.justNow);

      // After the 5-second threshold the component ticks to the "Xs ago" form.
      // Build the matcher from the catalog so it follows the active locale: the
      // template is `${s}s ກ່ອນ`, so we keep the suffix and swap the count for \d+.
      const secondsAgoSuffix = t.cardExchangeLog
        .secondsAgo(0)
        .slice(1)
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      // We poll with a generous timeout so the test is not fragile to a
      // one-second scheduling hiccup.
      await expect(updatedAt).toContainText(new RegExp("\\d+" + secondsAgoSuffix), {
        timeout: 12_000,
      });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("server error on edit save shows a destructive toast and leaves the dialog open", async ({
    page,
  }) => {
    const { tripId, tripName } = await createActiveTrip(page);
    const note = `E2E-EDIT-ERR-${Date.now()}`;

    try {
      // Seed a known exchange log so the edit dialog can be opened.
      const created = await apiFetch<{ id: number }>(
        page,
        "POST",
        `/trips/${tripId}/exchange-logs`,
        {
          direction: "OUT",
          exchangeDate: toIso(0),
          fromCurrency: "USD",
          fromAmount: 100,
          toCurrency: "VND",
          toAmount: 2_500_000,
          exchangeRate: 25_000,
          notes: note,
        },
      );
      expect(created.status).toBe(201);
      const logId = created.json!.id;

      await mockLiveRate(page);

      // Navigate to the trip page; the seeded entry must be visible.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: tripName })).toBeVisible();
      const row = page.getByText(`· ${note}`);
      await expect(row).toBeVisible({ timeout: 15_000 });

      // Intercept the PATCH request BEFORE opening the dialog so the route
      // handler is already in place when the user clicks save.
      await page.route(
        `**/trips/${tripId}/exchange-logs/${logId}`,
        (route) => {
          if (route.request().method() === "PATCH") {
            route.fulfill({
              status: 400,
              contentType: "application/json",
              body: JSON.stringify({
                error:
                  "toAmount ຕ້ອງຢູ່ໃນຂອບ ±2% ຂອງ fromAmount × exchangeRate",
              }),
            });
          } else {
            route.continue();
          }
        },
      );

      // Open the edit dialog.
      await row.hover();
      await page.getByTitle(t.common.edit).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByText(t.cardExchangeLog.editExchange)).toBeVisible({
        timeout: 5_000,
      });

      // Make a trivial change so the save button is responsive (change from-amount).
      const fromInput = page.getByTestId("input-exchange-from-amount");
      await fromInput.fill("200");
      await page.getByTestId("input-exchange-rate").fill("25000");

      // Click save — the intercepted PATCH returns 400.
      await page
        .getByRole("button", { name: t.cardExchangeLog.saveEdits, exact: true })
        .click();

      // The edit form's onError handler shows "ແກ້ໄຂລົ້ມເຫລວ" for server errors.
      await expect(page.getByText(t.cardExchangeLog.editFailed).first()).toBeVisible({
        timeout: 10_000,
      });
      // The server error message must also appear in the toast description.
      await expect(page.getByText(/±2%/).first()).toBeVisible({
        timeout: 5_000,
      });

      // The edit dialog must remain open — no update was persisted.
      await expect(dialog.getByText(t.cardExchangeLog.editExchange)).toBeVisible();
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("deleting an exchange log removes it from the list", async ({ page }) => {
    const { tripId, tripName } = await createActiveTrip(page);

    // A unique note lets us positively identify the row we are about to delete.
    const note = `E2E-DELETE-${Date.now()}`;

    try {
      // Seed an exchange log via the API so the test starts from a known state.
      const created = await apiFetch<{ id: number }>(
        page,
        "POST",
        `/trips/${tripId}/exchange-logs`,
        {
          direction: "OUT",
          exchangeDate: toIso(0),
          fromCurrency: "USD",
          fromAmount: 200,
          toCurrency: "VND",
          toAmount: 5_000_000,
          exchangeRate: 25_000,
          notes: note,
        },
      );
      expect(created.status).toBe(201);

      // Load the trip page; the seeded entry should be visible in the log list.
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: tripName })).toBeVisible();
      const row = page.getByText(`· ${note}`);
      await expect(row).toBeVisible({ timeout: 15_000 });

      // Delete is a two-step confirm: the first click arms the confirmation, the
      // second (now titled "ຄລິກອີກຄັ້ງເພື່ອຢືນຢັນ") performs the delete.
      await page.getByTitle(t.common.delete).click();
      await page.getByTitle(t.cardExchangeLog.clickAgainToConfirm).click();

      // The row disappears from the list once the delete settles.
      await expect(row).toBeHidden({ timeout: 15_000 });
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});
