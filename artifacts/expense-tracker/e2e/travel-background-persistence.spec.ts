import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";

/**
 * Regression tests confirming TravelBackground is rendered as a single,
 * persistent DOM node at the App root level.
 *
 * Strategy:
 *   1. After sign-in, locate the background container (aria-hidden fixed div).
 *   2. Stamp it with a custom attribute `data-bg-stamp` using `page.evaluate`.
 *   3. Navigate to a different layout/route (employee → admin, or /dashboard → /admin/users).
 *   4. Assert the stamped attribute is still present on the background element.
 *
 * If TravelBackground is removed or re-mounted during navigation the stamp
 * disappears and the test fails, which is the intended regression signal.
 *
 * Auth:
 *   magic.admin@example.com  — ADMIN role; can access both /dashboard (TopNav)
 *                               and /admin/users (AdminLayout sidebar).
 *   magic.employee@example.com — regular user; navigates within TopNavLayout.
 */

const ADMIN_EMAIL = "magic.admin@example.com";
const EMPLOYEE_EMAIL = "magic.employee@example.com";

const ADMIN_STATE = path.join(
  os.tmpdir(),
  "travel-bg-persist-admin-state.json",
);
const EMPLOYEE_STATE = path.join(
  os.tmpdir(),
  "travel-bg-persist-employee-state.json",
);

/** CSS selector that uniquely targets the TravelBackground container. */
const BG_SELECTOR = 'div[aria-hidden="true"].fixed.inset-0';

/**
 * Stamp the background element with a unique marker attribute so we can
 * verify later that the exact same DOM node is still present (not re-mounted).
 */
async function stampBackground(
  page: import("@playwright/test").Page,
): Promise<boolean> {
  return page.evaluate((sel: string) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    el.setAttribute("data-bg-stamp", "persist-check");
    return true;
  }, BG_SELECTOR);
}

/**
 * Return true if the background element is present **and** still carries the
 * stamp we applied before navigation (proving it was not re-mounted).
 */
async function backgroundIsStamped(
  page: import("@playwright/test").Page,
): Promise<boolean> {
  return page.evaluate((sel: string) => {
    const el = document.querySelector(sel);
    return el?.getAttribute("data-bg-stamp") === "persist-check";
  }, BG_SELECTOR);
}

// ─── Admin: employee view → admin view ────────────────────────────────────────

test.describe("TravelBackground persistence — employee → admin layout switch", () => {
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

  test("background container is present and not re-mounted when switching from /dashboard to /admin/users", async ({
    page,
  }) => {
    // Step 1: land on the employee/dashboard route
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    // Wait until the background is rendered (it lives outside Clerk so it
    // should be there immediately, but give the SPA a moment to hydrate).
    await expect(page.locator(BG_SELECTOR).first()).toBeAttached({
      timeout: 10_000,
    });

    // Step 2: stamp the background element
    const stamped = await stampBackground(page);
    expect(stamped, "Background element should be present on /dashboard").toBe(
      true,
    );

    // Step 3: navigate to an admin route (different layout)
    await page.goto("/admin/users", { waitUntil: "domcontentloaded" });

    // Wait for the page to settle — the admin layout renders a table/list
    await page.waitForSelector("h1, table, [role='table'], main", {
      timeout: 15_000,
    });

    // Step 4: verify the stamp is still present (same DOM node, not re-mounted)
    const stillStamped = await backgroundIsStamped(page);
    expect(
      stillStamped,
      "TravelBackground must remain mounted (same DOM node) after navigating to /admin/users. " +
        "If this fails, TravelBackground was removed or re-mounted during navigation.",
    ).toBe(true);
  });

  test("background container is present and not re-mounted when switching from /admin/users back to /dashboard", async ({
    page,
  }) => {
    // Start from admin route
    await page.goto("/admin/users", { waitUntil: "domcontentloaded" });
    await expect(page.locator(BG_SELECTOR).first()).toBeAttached({
      timeout: 10_000,
    });

    const stamped = await stampBackground(page);
    expect(
      stamped,
      "Background element should be present on /admin/users",
    ).toBe(true);

    // Navigate back to the employee route
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("main, h1", { timeout: 15_000 });

    const stillStamped = await backgroundIsStamped(page);
    expect(
      stillStamped,
      "TravelBackground must remain mounted (same DOM node) after navigating back to /dashboard. " +
        "If this fails, TravelBackground was removed or re-mounted during navigation.",
    ).toBe(true);
  });

  test("background container survives multiple navigations across layouts", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.locator(BG_SELECTOR).first()).toBeAttached({
      timeout: 10_000,
    });

    const stamped = await stampBackground(page);
    expect(stamped, "Background element should be present on /dashboard").toBe(
      true,
    );

    // Navigate through several routes across both layouts
    for (const route of [
      "/admin/users",
      "/dashboard",
      "/trips",
      "/admin/users",
    ]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("main, h1, table", { timeout: 15_000 });

      const stillStamped = await backgroundIsStamped(page);
      expect(
        stillStamped,
        `TravelBackground must remain mounted (same DOM node) after navigating to ${route}`,
      ).toBe(true);
    }
  });
});

// ─── Employee: navigation within TopNavLayout ──────────────────────────────────

test.describe("TravelBackground persistence — employee intra-layout navigation", () => {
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

  test("background container is present and not re-mounted when navigating /dashboard → /trips → /settings", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.locator(BG_SELECTOR).first()).toBeAttached({
      timeout: 10_000,
    });

    const stamped = await stampBackground(page);
    expect(stamped, "Background element should be present on /dashboard").toBe(
      true,
    );

    for (const route of ["/trips", "/settings"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("main, h1", { timeout: 15_000 });

      const stillStamped = await backgroundIsStamped(page);
      expect(
        stillStamped,
        `TravelBackground must remain mounted (same DOM node) after navigating to ${route}`,
      ).toBe(true);
    }
  });
});
