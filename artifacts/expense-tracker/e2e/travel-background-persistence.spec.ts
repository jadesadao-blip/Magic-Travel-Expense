import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";

/**
 * Regression tests confirming TravelBackground is rendered as a single,
 * persistent DOM node at the App root level.
 *
 * Strategy:
 *   1. After sign-in, load ONE page with a full navigation, then locate the
 *      background container (aria-hidden fixed div).
 *   2. Stamp it with a custom attribute `data-bg-stamp` using `page.evaluate`.
 *   3. Navigate to other routes by CLICKING real nav links so wouter performs
 *      client-side (SPA) navigation. The document must stay alive — a
 *      `page.goto` full reload would rebuild the DOM and destroy the stamp
 *      regardless of whether the component stays mounted, which is why the
 *      previous version of this spec failed deterministically.
 *   4. Assert the stamped attribute is still present on the background element.
 *
 * If TravelBackground is removed or re-mounted during SPA navigation the stamp
 * disappears and the test fails, which is the intended regression signal.
 *
 * Auth:
 *   magic.admin@example.com  — ADMIN role; uses AdminLayout (sidebar links).
 *   magic.employee@example.com — regular user; uses TopNavLayout (header links).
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

type Page = import("@playwright/test").Page;

/**
 * Stamp the background element with a unique marker attribute so we can
 * verify later that the exact same DOM node is still present (not re-mounted).
 */
async function stampBackground(page: Page): Promise<boolean> {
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
async function backgroundIsStamped(page: Page): Promise<boolean> {
  return page.evaluate((sel: string) => {
    const el = document.querySelector(sel);
    return el?.getAttribute("data-bg-stamp") === "persist-check";
  }, BG_SELECTOR);
}

/**
 * Perform a CLIENT-SIDE navigation by clicking the visible nav link that
 * points at `href`. Never uses page.goto (full reload) after the initial
 * page load — that would rebuild the document and invalidate the test.
 */
async function clickNav(page: Page, href: string): Promise<void> {
  await page.locator(`a[href="${href}"]:visible`).first().click();
  await page.waitForURL(`**${href}`, { timeout: 15_000 });
  await page.waitForSelector("main, h1, table", { timeout: 15_000 });
}

// ─── Admin: employee view → admin view ────────────────────────────────────────

test.describe("TravelBackground persistence — admin sidebar navigation", () => {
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

  test("background container is not re-mounted when navigating /dashboard → /admin/users", async ({
    page,
  }) => {
    // Initial (and only) full-document load
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.locator(BG_SELECTOR).first()).toBeAttached({
      timeout: 10_000,
    });
    // Sidebar links render once the current user has loaded
    await expect(
      page.locator('a[href="/admin/users"]:visible').first(),
    ).toBeVisible({ timeout: 15_000 });

    const stamped = await stampBackground(page);
    expect(stamped, "Background element should be present on /dashboard").toBe(
      true,
    );

    await clickNav(page, "/admin/users");

    const stillStamped = await backgroundIsStamped(page);
    expect(
      stillStamped,
      "TravelBackground must remain mounted (same DOM node) after SPA-navigating to /admin/users. " +
        "If this fails, TravelBackground was removed or re-mounted during navigation.",
    ).toBe(true);
  });

  test("background container is not re-mounted when navigating /admin/users → /dashboard", async ({
    page,
  }) => {
    await page.goto("/admin/users", { waitUntil: "domcontentloaded" });
    await expect(page.locator(BG_SELECTOR).first()).toBeAttached({
      timeout: 10_000,
    });
    await expect(
      page.locator('a[href="/dashboard"]:visible').first(),
    ).toBeVisible({ timeout: 15_000 });

    const stamped = await stampBackground(page);
    expect(
      stamped,
      "Background element should be present on /admin/users",
    ).toBe(true);

    await clickNav(page, "/dashboard");

    const stillStamped = await backgroundIsStamped(page);
    expect(
      stillStamped,
      "TravelBackground must remain mounted (same DOM node) after SPA-navigating back to /dashboard. " +
        "If this fails, TravelBackground was removed or re-mounted during navigation.",
    ).toBe(true);
  });

  test("background container survives multiple SPA navigations", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.locator(BG_SELECTOR).first()).toBeAttached({
      timeout: 10_000,
    });
    await expect(
      page.locator('a[href="/admin/users"]:visible').first(),
    ).toBeVisible({ timeout: 15_000 });

    const stamped = await stampBackground(page);
    expect(stamped, "Background element should be present on /dashboard").toBe(
      true,
    );

    // Navigate through several routes via real sidebar links (SPA-only)
    for (const route of [
      "/admin/users",
      "/dashboard",
      "/trips",
      "/admin/users",
    ]) {
      await clickNav(page, route);

      const stillStamped = await backgroundIsStamped(page);
      expect(
        stillStamped,
        `TravelBackground must remain mounted (same DOM node) after SPA-navigating to ${route}`,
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

  test("background container is not re-mounted when navigating /dashboard → /trips → /settings", async ({
    page,
  }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.locator(BG_SELECTOR).first()).toBeAttached({
      timeout: 10_000,
    });
    await expect(
      page.locator('a[href="/trips"]:visible').first(),
    ).toBeVisible({ timeout: 15_000 });

    const stamped = await stampBackground(page);
    expect(stamped, "Background element should be present on /dashboard").toBe(
      true,
    );

    for (const route of ["/trips", "/settings"]) {
      await clickNav(page, route);

      const stillStamped = await backgroundIsStamped(page);
      expect(
        stillStamped,
        `TravelBackground must remain mounted (same DOM node) after SPA-navigating to ${route}`,
      ).toBe(true);
    }
  });
});
