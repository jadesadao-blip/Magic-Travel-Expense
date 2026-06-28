import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { createTrip } from "./helpers";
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

  // ─── 4: Bottom tab bar — shortened Lao labels ─────────────────────────────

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
});
