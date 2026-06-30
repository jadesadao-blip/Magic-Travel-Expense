import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { t } from "./i18n";

/**
 * Smoke tests confirming TravelBackground never intercepts pointer events.
 *
 * TravelBackground renders with `pointer-events-none absolute inset-0 z-0`.
 * All interactive layers (header, nav, main, bottom tab bar) sit at `z-10`
 * or higher. These tests confirm that nav links, action buttons, and key
 * interactive elements remain clickable — i.e. `document.elementFromPoint`
 * at the element's centre never returns the background div.
 *
 * Auth: magic.employee@example.com (standard user, TopNavLayout)
 *       magic.admin@example.com    (ADMIN role, AdminLayout)
 *
 * Sessions are captured in beforeAll and reused via storageState so the
 * Clerk ticket exchange only happens once per role.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";
const ADMIN_EMAIL = "magic.admin@example.com";

const EMPLOYEE_STATE = path.join(
  os.tmpdir(),
  "travel-bg-employee-state.json",
);
const ADMIN_STATE = path.join(os.tmpdir(), "travel-bg-admin-state.json");

/** Return the element sitting on top at the centre of `locator`. */
async function topElementAt(
  page: import("@playwright/test").Page,
  locator: import("@playwright/test").Locator,
): Promise<string> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Element has no bounding box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  return page.evaluate(
    ([x, y]) => {
      const el = document.elementFromPoint(x, y);
      return el ? el.outerHTML.slice(0, 200) : "(none)";
    },
    [cx, cy] as [number, number],
  );
}

/** Assert that the element sitting on top at `locator`'s centre is NOT the
 *  TravelBackground container (which carries `aria-hidden="true"`). */
async function assertNotBackground(
  page: import("@playwright/test").Page,
  locator: import("@playwright/test").Locator,
  label: string,
) {
  await expect(locator).toBeVisible();
  const top = await topElementAt(page, locator);
  expect(
    top,
    `${label} must not be covered by TravelBackground`,
  ).not.toMatch(/aria-hidden="true"/);
}

// ─── Employee role (TopNavLayout) ─────────────────────────────────────────────

test.describe("TravelBackground — TopNavLayout (employee)", () => {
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

  test("desktop nav links are not blocked by TravelBackground", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    // Desktop nav items rendered with data-testid nav-desktop-*
    const homeNav = page.getByTestId("nav-desktop-dashboard");
    const tripsNav = page.getByTestId("nav-desktop-trips");

    await assertNotBackground(page, homeNav, "Desktop home nav link");
    await assertNotBackground(page, tripsNav, "Desktop trips nav link");

    // Confirm each link is actually clickable (Playwright throws if covered)
    await tripsNav.click();
    await expect(page).toHaveURL(/\/trips/);
  });

  test("mobile bottom-tab-bar items are not blocked by TravelBackground", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    const homeTab = page.getByTestId("nav-mobile-dashboard");
    const tripsTab = page.getByTestId("nav-mobile-trips");

    await assertNotBackground(page, homeTab, "Mobile home tab");
    await assertNotBackground(page, tripsTab, "Mobile trips tab");

    await tripsTab.click();
    await expect(page).toHaveURL(/\/trips/);
  });

  test("trips-list page buttons are not blocked by TravelBackground", async ({
    page,
  }) => {
    await page.goto("/trips", { waitUntil: "domcontentloaded" });

    // The FAB / new-trip button is one of the key action buttons on this page.
    // Use data-testid="fab-add-expense-global" which is rendered by GlobalAddExpense
    // and appears over the trips list for users with at least one trip.
    const fabBtn = page.getByTestId("fab-add-expense-global");
    if (await fabBtn.isVisible()) {
      await assertNotBackground(page, fabBtn, "FAB add-expense button");
    }

    // Also check create-trip button label via i18n catalog (no raw Lao literals)
    const createTripBtn = page.getByRole("button", { name: t.modalMisc.createTrip }).first();
    if (await createTripBtn.isVisible()) {
      await assertNotBackground(page, createTripBtn, "Create-trip button");
    }

    // Search input on the trips list must be reachable
    const searchInput = page.getByTestId("input-trip-search");
    if (await searchInput.isVisible()) {
      await assertNotBackground(page, searchInput, "Trip search input");
      // Clicking the input should focus it without error
      await searchInput.click();
      await expect(searchInput).toBeFocused();
    }
  });

  test("settings page form inputs are not blocked by TravelBackground", async ({
    page,
  }) => {
    await page.goto("/settings", { waitUntil: "domcontentloaded" });
    // Any visible input on settings is sufficient to prove the layout is clear
    const firstInput = page.locator("input").first();
    if (await firstInput.isVisible()) {
      await assertNotBackground(page, firstInput, "Settings form input");
    }
  });
});

// ─── Admin role (AdminLayout with sidebar) ────────────────────────────────────

test.describe("TravelBackground — AdminLayout (admin)", () => {
  test.use({ storageState: ADMIN_STATE });

  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const page = await ctx.newPage();
    await signInAs(page, ADMIN_EMAIL);
    await ctx.storageState({ path: ADMIN_STATE });
    await ctx.close();
  });

  test("admin sidebar nav items are not blocked by TravelBackground", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    // AdminSidebar links — locate by their accessible role or visible text
    const sidebarLinks = page.locator("nav a, aside a").first();
    if (await sidebarLinks.isVisible()) {
      await assertNotBackground(page, sidebarLinks, "Admin sidebar link");
    }
  });

  test("admin categories page buttons are not blocked by TravelBackground", async ({
    page,
  }) => {
    await page.goto("/admin/categories", { waitUntil: "domcontentloaded" });

    // Any button rendered in the admin content area
    const actionBtn = page.getByRole("button").first();
    if (await actionBtn.isVisible()) {
      await assertNotBackground(page, actionBtn, "Admin page button");
    }
  });

  test("admin users page table rows are not blocked by TravelBackground", async ({
    page,
  }) => {
    await page.goto("/admin/users", { waitUntil: "domcontentloaded" });

    // Table rows / list items must be reachable
    const row = page.locator("table tbody tr, [role='row']").first();
    if (await row.isVisible()) {
      await assertNotBackground(page, row, "Admin users table row");
    }
  });
});
