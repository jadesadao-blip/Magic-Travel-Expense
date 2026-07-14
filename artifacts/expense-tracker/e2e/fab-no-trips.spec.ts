import { test, expect, type Page, type Browser } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import {
  createTestUser,
  deleteTestUser,
  createSignInTicket,
} from "./clerk-backend";
import { signInWithTicket, signInAs } from "./session";
import { apiFetch } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage for the "zero trips" FAB branch in GlobalAddExpense.
 *
 * When the authenticated user owns no trips and clicks the FAB, the app must
 * show an in-place dialog with a "Create Trip" CTA — it must NOT silently
 * redirect the user to /trips/new.
 *
 * A brand-new Clerk user is created per test run (guaranteeing zero trips)
 * and deleted in afterAll to keep the tenant clean.
 *
 * New users are required to complete onboarding before the FAB is visible.
 * We bypass the UI form by calling PATCH /api/users/me directly via apiFetch
 * so the test doesn't depend on a fragile combobox interaction.
 *
 * Self-signups stay PENDING after onboarding until an admin approves them
 * (there is no auto-activation), so after the profile PATCH an admin session
 * flips the account to ACTIVE via PATCH /api/admin/users/:id/status before
 * the dashboard (and its FAB) becomes reachable.
 */

const ADMIN_EMAIL = "magic.admin@example.com";
const ADMIN_STATE = path.join(os.tmpdir(), "fab-no-trips-admin-state.json");

let testUserId: string;

test.beforeAll(async ({ browser }) => {
  const suffix = Date.now();
  testUserId = await createTestUser({
    email: `fab-no-trips-${suffix}@example.com`,
    firstName: "NoTrips",
    lastName: "TestUser",
  });

  // Save an admin session once; each test reuses it to activate the
  // freshly-onboarded account (self-signups stay PENDING until approved).
  const adminCtx = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const adminPage = await adminCtx.newPage();
  await signInAs(adminPage, ADMIN_EMAIL);
  await adminCtx.storageState({ path: ADMIN_STATE });
  await adminCtx.close();
});

test.afterAll(async () => {
  if (testUserId) {
    await deleteTestUser(testUserId);
  }
});

/** Flip the test user's status to ACTIVE via the admin API. */
async function activateUser(browser: Browser, dbUserId: number) {
  const adminCtx = await browser.newContext({ storageState: ADMIN_STATE });
  try {
    const adminPage = await adminCtx.newPage();
    const res = await apiFetch<{ status: string }>(
      adminPage,
      "PATCH",
      `/admin/users/${dbUserId}/status`,
      { status: "ACTIVE" },
    );
    expect(res.status, "Admin activation should return 200").toBe(200);
    expect(res.json!.status, "Returned status should be ACTIVE").toBe(
      "ACTIVE",
    );
  } finally {
    await adminCtx.close();
  }
}

/**
 * Sign in as the test user, complete onboarding via API, and have an admin
 * activate the account so the app routes to /dashboard where the FAB is
 * visible.
 */
async function signInAndReachDashboard(page: Page, browser: Browser) {
  const ticket = await createSignInTicket(testUserId);
  await signInWithTicket(page, ticket);

  // Navigate to /dashboard first so the Clerk session cookie is fully flushed
  // to the browser context.  signInWithTicket ends at /sign-in (it calls
  // Clerk.setActive in JS but doesn't trigger a page navigation), so
  // page.request.fetch calls made immediately afterwards may not yet have the
  // session cookie set.  A full page.goto forces the browser to issue the
  // auth-token exchange and persist the cookie before we call apiFetch.
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

  // Patch the user profile via the API to satisfy the onboarding gate.
  // The PENDING overlay will be visible at this point — that is expected.
  const res = await apiFetch(page, "PATCH", "/me", {
    fullName: "NoTrips TestUser",
    department: "Finance",
  });
  // 200 = updated, 201 = created; both are success.
  expect([200, 201]).toContain(res.status);

  // The account stays PENDING after onboarding — an admin must approve it
  // before the dashboard is reachable. Discover the DB id from the user's own
  // GET /me (the admin list hides @example.com accounts) and activate it.
  const me = await apiFetch<{ id: number }>(page, "GET", "/me");
  expect(me.status, "GET /me should succeed for the test user").toBe(200);
  await activateUser(browser, me.json!.id);

  // Navigate explicitly to /dashboard now that the user is ACTIVE.
  // We use goto (not reload) because the initial goto above may have redirected
  // to /onboarding (new users with no department trigger needsOnboarding).
  // A fresh goto always lands on /dashboard for an ACTIVE user.
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await page.waitForURL(/\/dashboard/, { timeout: 45_000 });
}

test("FAB with zero trips shows in-place dialog instead of redirecting", async ({
  page,
  browser,
}) => {
  await signInAndReachDashboard(page, browser);

  const fab = page.getByTestId("fab-add-expense-global");
  await expect(fab).toBeVisible({ timeout: 15_000 });

  const urlBefore = page.url();
  await fab.click();

  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("no-trips-create-trip-cta")).toBeVisible();
  expect(page.url()).toBe(urlBefore);
});

test("cancel button on no-trips dialog closes it without navigating", async ({
  page,
  browser,
}) => {
  await signInAndReachDashboard(page, browser);

  const fab = page.getByTestId("fab-add-expense-global");
  await expect(fab).toBeVisible({ timeout: 15_000 });

  const urlBefore = page.url();
  await fab.click();

  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: t.common.cancel }).click();
  await expect(page.getByRole("dialog")).toBeHidden({ timeout: 5_000 });
  expect(page.url()).toBe(urlBefore);
});

test("no-trips dialog CTA navigates to /trips/new", async ({ page, browser }) => {
  await signInAndReachDashboard(page, browser);

  const fab = page.getByTestId("fab-add-expense-global");
  await expect(fab).toBeVisible({ timeout: 15_000 });

  await fab.click();

  await expect(page.getByTestId("no-trips-create-trip-cta")).toBeVisible({
    timeout: 10_000,
  });

  await page.getByTestId("no-trips-create-trip-cta").click();

  await page.waitForURL("**/trips/new", { timeout: 45_000 });
  await expect(page).toHaveURL(/\/trips\/new/);
});
