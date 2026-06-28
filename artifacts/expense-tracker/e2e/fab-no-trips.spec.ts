import { test, expect, type Page } from "@playwright/test";
import {
  createTestUser,
  deleteTestUser,
  createSignInTicket,
} from "./clerk-backend";
import { signInWithTicket } from "./session";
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
 */

let testUserId: string;

test.beforeAll(async () => {
  const suffix = Date.now();
  testUserId = await createTestUser({
    email: `fab-no-trips-${suffix}@example.com`,
    firstName: "NoTrips",
    lastName: "TestUser",
  });
});

test.afterAll(async () => {
  if (testUserId) {
    await deleteTestUser(testUserId);
  }
});

/**
 * Sign in as the test user and complete onboarding via API so the app
 * routes to /dashboard where the FAB is visible.
 */
async function signInAndReachDashboard(page: Page) {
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

  // Navigate explicitly to /dashboard now that the user is ACTIVE.
  // We use goto (not reload) because the initial goto above may have redirected
  // to /onboarding (new users with no department trigger needsOnboarding).
  // A fresh goto always lands on /dashboard for an ACTIVE user.
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await page.waitForURL(/\/dashboard/, { timeout: 45_000 });
}

test("FAB with zero trips shows in-place dialog instead of redirecting", async ({
  page,
}) => {
  await signInAndReachDashboard(page);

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
}) => {
  await signInAndReachDashboard(page);

  const fab = page.getByTestId("fab-add-expense-global");
  await expect(fab).toBeVisible({ timeout: 15_000 });

  const urlBefore = page.url();
  await fab.click();

  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: t.common.cancel }).click();
  await expect(page.getByRole("dialog")).toBeHidden({ timeout: 5_000 });
  expect(page.url()).toBe(urlBefore);
});

test("no-trips dialog CTA navigates to /trips/new", async ({ page }) => {
  await signInAndReachDashboard(page);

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
