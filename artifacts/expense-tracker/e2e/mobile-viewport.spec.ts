import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import type { Locator } from "@playwright/test";
import { signInAs } from "./session";
import { apiFetch, createTrip, toIso } from "./helpers";
import { t } from "./i18n";

/**
 * Visual regression tests for mobile-viewport layouts at 390×844 px.
 *
 * Covers the four responsive fixes that were applied to the UI:
 *   1. Filter chips — min-height 44 px (Apple HIG touch target).
 *   2. Filter bar — search / destination inputs stack vertically (full-width)
 *      instead of sitting inline at narrow widths.
 *   3. Category summary table — the wrapping container is horizontally
 *      scrollable because the table's min-w-[480px] overflows 390 px.
 *   4. Bottom tab bar — the finance-role user sees the short Lao labels
 *      (ຜູ້ເບີກ, Excel, Export) that fit at 390 px.
 *
 * Auth uses backend sign-in tickets (signInAs) to bypass Clerk's
 * `needs_client_trust` protection in headless automation.
 * Sessions are captured in beforeAll and reused via Playwright storageState.
 *
 * Test ordering matters: the EMPLOYEE storageState is written by the first
 * describe's beforeAll; the summary describe relies on it having been written
 * before its own beforeAll executes.  With workers:1 and fullyParallel:false
 * (set in playwright.config.ts) tests run in document order, so this is safe.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const FINANCE_EMAIL = "magic.finance@example.com";
const ADMIN_EMAIL = "magic.admin@example.com";

const PHONE_HEIGHT = 844;

/**
 * Shared smoke assertion for any dialog at phone size (390×844):
 *   1. The dialog itself must fit inside the viewport (height ≤ 844, top ≥ 0).
 *   2. The primary action button must be reachable — after scrolling it into
 *      view it must land fully inside the visible viewport.
 *
 * This is the regression guard for the shared dialog component
 * (src/components/ui/dialog.tsx): if a future change to its classes (or to an
 * individual dialog's className) removes the max-height/overflow containment,
 * the action button gets pushed off-screen and these assertions fail.
 */
async function expectDialogActionReachable(
  dialog: Locator,
  action: Locator,
): Promise<void> {
  await expect(dialog).toBeVisible();

  const box = await dialog.boundingBox();
  expect(box, "dialog bounding box").not.toBeNull();
  expect(box!.height).toBeLessThanOrEqual(PHONE_HEIGHT);
  expect(box!.y).toBeGreaterThanOrEqual(0);

  await action.scrollIntoViewIfNeeded();
  await expect(action).toBeVisible();

  const actionBox = await action.boundingBox();
  expect(actionBox, "action button bounding box").not.toBeNull();
  expect(actionBox!.y).toBeGreaterThanOrEqual(0);
  expect(actionBox!.y + actionBox!.height).toBeLessThanOrEqual(PHONE_HEIGHT);
}

const EMPLOYEE_STATE = path.join(
  os.tmpdir(),
  "mobile-viewport-employee-state.json",
);
const FINANCE_STATE = path.join(
  os.tmpdir(),
  "mobile-viewport-finance-state.json",
);

test.describe("Mobile viewport layout (390×844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  // ─── 1 & 2: Trips list page — filter chips & filter bar ───────────────────

  test.describe("Trip list page", () => {
    test.use({ storageState: EMPLOYEE_STATE });

    test.beforeAll(async ({ browser }) => {
      const ctx = await browser.newContext({
        storageState: { cookies: [], origins: [] },
      });
      const page = await ctx.newPage();
      await signInAs(page, EMPLOYEE_EMAIL);
      await ctx.storageState({ path: EMPLOYEE_STATE });
      await ctx.close();
    });

    test("filter chips are at least 44px tall", async ({ page }) => {
      await page.goto("/trips", { waitUntil: "domcontentloaded" });

      const chip = page.getByTestId("filter-chip-all");
      await expect(chip).toBeVisible();

      const box = await chip.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    });

    test("filter bar inputs stack vertically at 390px", async ({ page }) => {
      await page.goto("/trips", { waitUntil: "domcontentloaded" });

      const searchInput = page.getByTestId("input-trip-search");
      const destSelect = page.getByTestId("select-dest-filter");

      await expect(searchInput).toBeVisible();
      await expect(destSelect).toBeVisible();

      const searchBox = await searchInput.boundingBox();
      const destBox = await destSelect.boundingBox();

      expect(searchBox).not.toBeNull();
      expect(destBox).not.toBeNull();

      // At 390px the flex container switches to flex-col (sm:flex-row does not
      // apply below 640px), so each input fills the container width.
      // Page padding is p-4 (16px each side) → content ≈ 358px.
      expect(searchBox!.width).toBeGreaterThanOrEqual(300);
      expect(destBox!.width).toBeGreaterThanOrEqual(300);

      // Both inputs must be stacked: the destination select's top edge (y) must
      // be below the bottom edge of the search input (y + height).
      // Playwright BoundingBox uses x/y, not left/top.
      expect(destBox!.y).toBeGreaterThan(searchBox!.y + searchBox!.height - 4);
    });
  });

  // ─── 3: Trip summary page — category table horizontal scroll ──────────────

  test.describe("Trip summary page", () => {
    test.use({ storageState: EMPLOYEE_STATE });

    let tripId: number;

    test.beforeAll(async ({ browser }) => {
      // EMPLOYEE_STATE was written by the previous describe's beforeAll.
      const ctx = await browser.newContext({ storageState: EMPLOYEE_STATE });
      const page = await ctx.newPage();
      // Navigate first so relative URLs resolve correctly (avoids about:blank
      // "Failed to parse URL" when apiFetch is called first).
      await page.goto("/", { waitUntil: "domcontentloaded" });
      const { tripId: id } = await createTrip(page, { navigate: false });
      tripId = id;
      await ctx.close();
    });

    test("category summary table container is horizontally scrollable", async ({
      page,
    }) => {
      await page.goto(`/trips/${tripId}/summary`, {
        waitUntil: "domcontentloaded",
      });

      const container = page.getByTestId("category-table-container");
      await expect(container).toBeVisible();

      // The table has min-w-[480px] which exceeds the 390px viewport, so the
      // wrapping overflow-x-auto container must be scrollable.
      const isScrollable = await container.evaluate(
        (el) => el.scrollWidth > el.clientWidth,
      );
      expect(isScrollable).toBe(true);
    });
  });

  // ─── 4: Exchange dialog — scroll containment & reachable save button ──────

  test.describe("Exchange dialog (add) at phone size", () => {
    // Self-sufficient auth state so this describe can run standalone via
    // `--grep` without depending on the first describe's beforeAll ordering.
    const EXCHANGE_STATE = path.join(
      os.tmpdir(),
      "mobile-viewport-exchange-state.json",
    );

    test.use({ storageState: EXCHANGE_STATE });

    let tripId: number;
    let tripName: string;

    test.beforeAll(async ({ browser }) => {
      const ctx = await browser.newContext({
        storageState: { cookies: [], origins: [] },
      });
      const page = await ctx.newPage();
      await signInAs(page, EMPLOYEE_EMAIL);
      await ctx.storageState({ path: EXCHANGE_STATE });
      await page.goto("/", { waitUntil: "domcontentloaded" });
      // "ເງິນແຮ" (advance cash) is the trigger for ExchangeLogCard to render.
      const created = await createTrip(page, {
        prefix: "E2E MobileExchange",
        navigate: false,
        categories: [{ categoryName: "ເງິນແຮ", allocatedAmount: 500_000 }],
      });
      tripId = created.tripId;
      tripName = created.tripName;
      const res = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
        status: "ACTIVE",
      });
      expect(res.status).toBe(200);
      await ctx.close();
    });

    test("dialog fits the viewport, scrolls internally, and the save button is reachable", async ({
      page,
    }) => {
      // Instant fake live rate so the form settles without the real network call.
      await page.route("**/api/live-rate**", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ rate: 25000, fetchedAt: Date.now() }),
        }),
      );

      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: tripName })).toBeVisible();

      await page.getByTestId("btn-add-exchange").click();
      const dialog = page.getByTestId("exchange-log-dialog");
      await expect(dialog).toBeVisible();

      // The dialog must be height-constrained to the viewport (was previously
      // unconstrained, so the tall form pushed the save button off-screen with
      // no way to scroll).  Retry until the open animation / async content
      // (live-rate hint) settles — a mid-animation boundingBox can transiently
      // report a negative y.
      await expect(async () => {
        const box = await dialog.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.height).toBeLessThanOrEqual(844);
        expect(box!.y).toBeGreaterThanOrEqual(0);
      }).toPass({ timeout: 10_000 });

      // The form content overflows the constrained dialog at 390×844, so the
      // dialog itself must scroll internally.
      const isScrollable = await dialog.evaluate(
        (el) => el.scrollHeight > el.clientHeight,
      );
      expect(isScrollable).toBe(true);

      // The save button must be reachable by scrolling and land inside the
      // visible viewport.
      const save = page.getByTestId("exchange-log-submit");
      await save.scrollIntoViewIfNeeded();
      await expect(save).toBeVisible();
      const saveBox = await save.boundingBox();
      expect(saveBox).not.toBeNull();
      expect(saveBox!.y).toBeGreaterThanOrEqual(0);
      expect(saveBox!.y + saveBox!.height).toBeLessThanOrEqual(844);

      // Pinch-zoom must no longer be locked by the viewport meta tag.
      const metaContent = await page
        .locator('meta[name="viewport"]')
        .getAttribute("content");
      expect(metaContent ?? "").not.toContain("maximum-scale");
    });
  });

  // ─── 5: Exchange dialog (EDIT) — same constraints as the add dialog ───────

  test.describe("Exchange dialog (edit) at phone size", () => {
    // Self-sufficient auth state so this describe can run standalone via
    // `--grep` without depending on any other describe's beforeAll ordering.
    const EDIT_EXCHANGE_STATE = path.join(
      os.tmpdir(),
      "mobile-viewport-edit-exchange-state.json",
    );

    test.use({ storageState: EDIT_EXCHANGE_STATE });

    let tripId: number;
    let tripName: string;
    const note = `E2E-MOBILE-EDIT-${Date.now()}`;

    test.beforeAll(async ({ browser }) => {
      const ctx = await browser.newContext({
        storageState: { cookies: [], origins: [] },
      });
      const page = await ctx.newPage();
      await signInAs(page, EMPLOYEE_EMAIL);
      await ctx.storageState({ path: EDIT_EXCHANGE_STATE });
      await page.goto("/", { waitUntil: "domcontentloaded" });
      // "ເງິນແຮ" (advance cash) is the trigger for ExchangeLogCard to render.
      const created = await createTrip(page, {
        prefix: "E2E MobileEditExchange",
        navigate: false,
        categories: [{ categoryName: "ເງິນແຮ", allocatedAmount: 500_000 }],
      });
      tripId = created.tripId;
      tripName = created.tripName;
      const res = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
        status: "ACTIVE",
      });
      expect(res.status).toBe(200);

      // Seed an exchange log via the API so the row's edit button exists
      // (100 USD → 2,500,000 VND at 25,000 — passes the ±2% cross-check).
      const createdLog = await apiFetch(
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
      expect(createdLog.status).toBe(201);
      await ctx.close();
    });

    test("edit dialog fits the viewport, scrolls internally, and the save button is reachable", async ({
      page,
    }) => {
      // Instant fake live rate so the form settles without the real network call.
      await page.route("**/api/live-rate**", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ rate: 25000, fetchedAt: Date.now() }),
        }),
      );

      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: tripName })).toBeVisible();

      // The seeded log row must be present; hover so the pencil button shows,
      // then open the edit dialog.
      const row = page.getByText(`· ${note}`);
      await expect(row).toBeVisible({ timeout: 15_000 });
      await row.hover();
      await page.getByTitle(t.common.edit).click();

      const dialog = page.getByTestId("exchange-log-edit-dialog");
      await expect(dialog).toBeVisible();

      // The dialog must be height-constrained to the 844px viewport so the
      // tall edit form cannot push the save button off-screen.  Retry until
      // the open animation / async content settles — a mid-animation
      // boundingBox can transiently report a negative y.
      await expect(async () => {
        const box = await dialog.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.height).toBeLessThanOrEqual(844);
        expect(box!.y).toBeGreaterThanOrEqual(0);
      }).toPass({ timeout: 10_000 });

      // The form content overflows the constrained dialog at 390×844, so the
      // dialog itself must scroll internally.
      const isScrollable = await dialog.evaluate(
        (el) => el.scrollHeight > el.clientHeight,
      );
      expect(isScrollable).toBe(true);

      // The save button must be reachable by scrolling and land inside the
      // visible viewport. Scope to the edit dialog: the add form reuses the
      // same exchange-log-submit testid.
      const save = dialog.getByTestId("exchange-log-submit");
      await save.scrollIntoViewIfNeeded();
      await expect(save).toBeVisible();
      const saveBox = await save.boundingBox();
      expect(saveBox).not.toBeNull();
      expect(saveBox!.y).toBeGreaterThanOrEqual(0);
      expect(saveBox!.y + saveBox!.height).toBeLessThanOrEqual(844);
    });
  });

  // ─── 6: Bottom tab bar — shortened Lao labels ─────────────────────────────

  test.describe("Bottom tab bar labels", () => {
    test.use({ storageState: FINANCE_STATE });

    test.beforeAll(async ({ browser }) => {
      const ctx = await browser.newContext({
        storageState: { cookies: [], origins: [] },
      });
      const page = await ctx.newPage();
      await signInAs(page, FINANCE_EMAIL);
      await ctx.storageState({ path: FINANCE_STATE });
      await ctx.close();
    });

    test("shows ຜູ້ເບີກ, Excel, and Export in the bottom tab bar", async ({
      page,
    }) => {
      await page.goto("/trips", { waitUntil: "domcontentloaded" });

      // For a FINANCE user the first 5 nav items are:
      //   ໜ້າຫຼັກ  ການເດີນທາງ  ຜູ້ເບີກ  Export  Excel
      // The md:hidden bottom bar is visible at 390px; the desktop header is not.
      const advancesTab = page.getByTestId("nav-mobile-advances");
      const exportTab = page.getByTestId("nav-mobile-batch-export");
      const excelTab = page.getByTestId("nav-mobile-financeexport");

      await expect(advancesTab).toBeVisible();
      await expect(exportTab).toBeVisible();
      await expect(excelTab).toBeVisible();

      await expect(advancesTab).toContainText(t.nav.advances);
      await expect(exportTab).toContainText(t.nav.exportBatch);
      await expect(excelTab).toContainText(t.nav.exportExcel);
    });
  });

  // ─── 6: Dialog smoke check — action buttons must stay on-screen ───────────
  //
  // Opens the most-used dialogs at 390×844 and asserts, for each, that the
  // dialog fits the viewport and its primary action button is reachable.
  // The exchange dialog is covered separately by describe #4 above.

  test.describe("Dialog smoke check at phone size", () => {
    // Self-sufficient auth state so this describe can run standalone via
    // `--grep` without depending on other describes' beforeAll ordering.
    const SMOKE_STATE = path.join(
      os.tmpdir(),
      "mobile-viewport-dialog-smoke-state.json",
    );

    test.use({ storageState: SMOKE_STATE });

    let tripId: number;
    let tripName: string;
    let expenseId: number;

    test.beforeAll(async ({ browser }) => {
      const ctx = await browser.newContext({
        storageState: { cookies: [], origins: [] },
      });
      const page = await ctx.newPage();
      await signInAs(page, EMPLOYEE_EMAIL);
      await ctx.storageState({ path: SMOKE_STATE });
      await page.goto("/", { waitUntil: "domcontentloaded" });

      const created = await createTrip(page, {
        prefix: "E2E DialogSmoke",
        navigate: false,
      });
      tripId = created.tripId;
      tripName = created.tripName;

      // Seed one expense so the edit dialog has a row to open against.
      const tripRes = await apiFetch<{
        categories: Array<{ id: number }>;
      }>(page, "GET", `/trips/${tripId}`);
      expect(tripRes.status).toBe(200);
      const categoryId = tripRes.json!.categories[0].id;

      const expRes = await apiFetch(
        page,
        "POST",
        `/trips/${tripId}/expenses`,
        {
          expenseDate: toIso(0),
          description: "Dialog smoke expense",
          amountPaid: 50_000,
          currency: "LAK",
          exchangeRate: 1,
          categoryId,
        },
      );
      expect(expRes.status).toBe(201);

      const timeline = await apiFetch<
        Array<{ expenses: Array<{ id: number }> }>
      >(page, "GET", `/trips/${tripId}/timeline`);
      expect(timeline.status).toBe(200);
      const expenses = timeline.json!.flatMap((d) => d.expenses);
      expect(expenses.length).toBeGreaterThan(0);
      expenseId = expenses[0].id;

      await ctx.close();
    });

    test.afterAll(async ({ browser }) => {
      const ctx = await browser.newContext({ storageState: SMOKE_STATE });
      const page = await ctx.newPage();
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
      await ctx.close();
    });

    test("add-expense dialog fits the viewport and its save button is reachable", async ({
      page,
    }) => {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await expect(
        page.getByRole("heading", { name: tripName }),
      ).toBeVisible();

      // The global FAB is rendered regardless of trip status (see helpers.ts).
      await page.getByTestId("fab-add-expense-global").click();

      await expectDialogActionReachable(
        page.getByTestId("add-expense-sheet"),
        page.getByTestId("button-save-expense"),
      );
    });

    test("edit-expense dialog fits the viewport and its save button is reachable", async ({
      page,
    }) => {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      // Clicking a row opens the read-only detail view first; the pencil
      // button flips it to the edit form.
      await page.getByTestId(`expense-row-${expenseId}`).click();
      await page.getByTestId("button-edit-expense").click();
      await expect(page.getByText(t.modalEdit.editTitle)).toBeVisible();

      await expectDialogActionReachable(
        page.getByTestId("edit-expense-modal"),
        page.getByTestId("button-save-expense"),
      );
    });

    test("create-trip dialog fits the viewport and its primary action is reachable", async ({
      page,
    }) => {
      await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("btn-new-trip")).toBeVisible({
        timeout: 45_000,
      });
      await page.getByTestId("btn-new-trip").click();

      await expectDialogActionReachable(
        page.getByTestId("create-trip-modal"),
        page.getByRole("button", {
          name: t.modalCreateTrip.choiceManualTitle,
        }),
      );
    });
  });

  // ─── 7: Settlement / clearing dialog — action button must stay on-screen ──
  //
  // The clearing dialog only renders for a finance-capable role on an
  // APPROVED trip, so this describe signs in as ADMIN (isFinance+isManager),
  // seeds a trip, and drives it PLANNED → ACTIVE → SUBMITTED → APPROVED via
  // the API before opening the dialog.

  test.describe("Settlement dialog at phone size", () => {
    // Self-sufficient auth state so this describe can run standalone via
    // `--grep` without depending on other describes' beforeAll ordering.
    const SETTLE_STATE = path.join(
      os.tmpdir(),
      "mobile-viewport-settlement-admin-state.json",
    );

    test.use({ storageState: SETTLE_STATE });

    let tripId: number;
    let tripName: string;

    test.beforeAll(async ({ browser }) => {
      const ctx = await browser.newContext({
        storageState: { cookies: [], origins: [] },
      });
      const page = await ctx.newPage();
      await signInAs(page, ADMIN_EMAIL);
      await ctx.storageState({ path: SETTLE_STATE });
      await page.goto("/", { waitUntil: "domcontentloaded" });

      const created = await createTrip(page, {
        prefix: "E2E SettleDialogSmoke",
        navigate: false,
      });
      tripId = created.tripId;
      tripName = created.tripName;

      // Drive the trip to APPROVED so btn-clear-trip renders for ADMIN.
      for (const status of ["ACTIVE", "SUBMITTED", "APPROVED"] as const) {
        const res = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
          status,
        });
        expect(res.status, `${status} transition should succeed`).toBe(200);
      }
      await ctx.close();
    });

    test.afterAll(async ({ browser }) => {
      const ctx = await browser.newContext({ storageState: SETTLE_STATE });
      const page = await ctx.newPage();
      await page.goto("/", { waitUntil: "domcontentloaded" });
      // ADMIN may delete a trip at APPROVED status.
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
      await ctx.close();
    });

    test("clearing dialog fits the viewport and the confirm button is reachable", async ({
      page,
    }) => {
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: tripName })).toBeVisible({
        timeout: 45_000,
      });

      await expect(page.getByTestId("btn-clear-trip")).toBeVisible({
        timeout: 15_000,
      });
      await page.getByTestId("btn-clear-trip").click();

      await expectDialogActionReachable(
        page.getByTestId("clear-trip-dialog"),
        page.getByTestId("btn-confirm-clear"),
      );

      // Selecting a bank transfer adds an extra reference input — the confirm
      // button must remain reachable with the taller form.
      await page.getByTestId("select-payment-method").click();
      await page
        .getByRole("option", { name: t.status.payment.BANK_TRANSFER })
        .click();
      await expect(
        page.getByTestId("clear-bank-reference-input"),
      ).toBeVisible();

      await expectDialogActionReachable(
        page.getByTestId("clear-trip-dialog"),
        page.getByTestId("btn-confirm-clear"),
      );
    });
  });

  // ─── 8: External share dialog — remove buttons must stay on-screen ────────
  //
  // The share dialog only renders on the external plan detail page for the
  // plan owner. Like external.spec.ts, this describe signs in as a regular
  // employee and intercepts the /api/me + external-trip endpoints so the app
  // renders the external shell with a controlled, deliberately long share
  // list (the dialog has no fixed footer — the last row's remove button is
  // its bottom-most action).

  test.describe("External share dialog at phone size", () => {
    const SHARE_STATE = path.join(
      os.tmpdir(),
      "mobile-viewport-share-state.json",
    );

    test.use({ storageState: SHARE_STATE });

    const SHARE_TRIP_ID = 88_888;

    const externalUser = {
      id: 1,
      fullName: "External E2E User",
      department: "ບຸກຄົນພາຍນອກ",
      isExternal: true,
      status: "ACTIVE",
      needsProfileUpdate: false,
      role: "EMPLOYEE",
    };

    const detailPayload = {
      trip: {
        id: SHARE_TRIP_ID,
        tripName: "E2E Share Dialog Trip",
        destination: "Bangkok",
        startDate: "2026-05-01",
        endDate: "2026-05-03",
        baseCurrency: "LAK",
        exchangeRates: [],
        permission: "OWNER",
        isOwner: true,
      },
      activities: [],
      expenses: [],
      summary: {
        plannedTotal: 0,
        actualTotal: 0,
        byActivity: [],
        byCategory: [],
        currencyTotals: [],
      },
    };

    // Owner row + 9 members: enough rows that the un-scrolled list would
    // overflow 844px if the dialog ever lost its max-height containment.
    const LAST_SHARE_USER_ID = 110;
    const shares = [
      {
        userId: 1,
        userName: "External E2E User",
        email: "owner@example.com",
        avatarUrl: null,
        department: "ບຸກຄົນພາຍນອກ",
        permission: "OWNER",
        isOwner: true,
        joinedAt: "2026-05-01T00:00:00.000Z",
      },
      ...Array.from({ length: 9 }, (_, i) => ({
        userId: 102 + i,
        userName: `Share Member ${i + 1}`,
        email: `member${i + 1}@example.com`,
        avatarUrl: null,
        department: null,
        permission: i % 2 === 0 ? "VIEW" : "EDIT",
        isOwner: false,
        joinedAt: "2026-05-01T00:00:00.000Z",
      })),
    ];

    test.beforeAll(async ({ browser }) => {
      const ctx = await browser.newContext({
        storageState: { cookies: [], origins: [] },
      });
      const page = await ctx.newPage();
      await signInAs(page, EMPLOYEE_EMAIL);
      await ctx.storageState({ path: SHARE_STATE });
      await ctx.close();
    });

    test("share dialog fits the viewport and the last remove button is reachable", async ({
      page,
    }) => {
      await page.route("**/api/me", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(externalUser),
        }),
      );
      await page.route("**/api/external/trips", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify([]),
        }),
      );
      await page.route(`**/api/external/trips/${SHARE_TRIP_ID}`, (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(detailPayload),
        }),
      );
      await page.route(
        `**/api/external/trips/${SHARE_TRIP_ID}/shares`,
        (route) =>
          route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify(shares),
          }),
      );

      await page.goto(`/external/trips/${SHARE_TRIP_ID}`, {
        waitUntil: "domcontentloaded",
      });
      await expect(page.getByText("E2E Share Dialog Trip")).toBeVisible({
        timeout: 20_000,
      });

      await page.getByTestId("button-share-plan").click();

      const dialog = page.getByTestId("dialog-share");
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByTestId(`share-row-${LAST_SHARE_USER_ID}`),
      ).toBeAttached();

      await expectDialogActionReachable(
        dialog,
        dialog.getByTestId(`button-remove-share-${LAST_SHARE_USER_ID}`),
      );
    });
  });

  // ─── 9: Batch-export page — no horizontal overflow, export tappable ───────
  //
  // The batch-export page has no dialog, so it needs its own page-level check:
  // nothing on it (filters, preview card, download buttons) may overflow the
  // 390px viewport horizontally, and the primary Excel export button must be
  // enabled and fully tappable inside the visible viewport.

  test.describe("Batch-export page at phone size", () => {
    // Self-sufficient auth state so this describe can run standalone via
    // `--grep` without depending on other describes' beforeAll ordering.
    const EXPORT_STATE = path.join(
      os.tmpdir(),
      "mobile-viewport-batch-export-state.json",
    );

    test.use({ storageState: EXPORT_STATE });

    test.beforeAll(async ({ browser }) => {
      const ctx = await browser.newContext({
        storageState: { cookies: [], origins: [] },
      });
      const page = await ctx.newPage();
      // Batch export is FINANCE/ADMIN-only.
      await signInAs(page, FINANCE_EMAIL);
      await ctx.storageState({ path: EXPORT_STATE });
      await ctx.close();
    });

    test("page has no horizontal overflow and the export button is tappable", async ({
      page,
    }) => {
      // Deterministic non-zero preview so the download buttons are enabled
      // regardless of what trips exist in the test database.
      await page.route("**/api/export/excel/preview**", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            tripCount: 3,
            expenseCount: 12,
            dateRange: { from: "2026-01-01", to: "2026-06-30" },
            statuses: [],
          }),
        }),
      );

      await page.goto("/batch-export", { waitUntil: "domcontentloaded" });

      const excelButton = page.getByTestId("button-download-excel");
      const pdfButton = page.getByTestId("button-download-pdf");
      await expect(excelButton).toBeVisible({ timeout: 20_000 });
      await expect(pdfButton).toBeVisible();

      // Preview settled → count-labelled button, both actions enabled.
      await expect(excelButton).toContainText(
        t.pageBatchExport.downloadExcelCount(3),
      );
      await expect(excelButton).toBeEnabled();

      // 1. No horizontal overflow anywhere on the page: the document must not
      //    be wider than the 390px viewport (a wide table/filter row would
      //    push scrollWidth past clientWidth).
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement;
        return {
          scrollWidth: doc.scrollWidth,
          clientWidth: doc.clientWidth,
          bodyScrollWidth: document.body.scrollWidth,
        };
      });
      expect(
        overflow.scrollWidth,
        "documentElement.scrollWidth must not exceed the viewport",
      ).toBeLessThanOrEqual(overflow.clientWidth);
      expect(
        overflow.bodyScrollWidth,
        "body.scrollWidth must not exceed the viewport",
      ).toBeLessThanOrEqual(overflow.clientWidth);

      // 2. The primary export action must be tappable: after scrolling it
      //    into view it must sit fully inside the 390×844 viewport and meet
      //    the 44px Apple-HIG touch-target height.
      await excelButton.scrollIntoViewIfNeeded();
      const box = await excelButton.boundingBox();
      expect(box, "excel button bounding box").not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(PHONE_HEIGHT);
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    });
  });
});
