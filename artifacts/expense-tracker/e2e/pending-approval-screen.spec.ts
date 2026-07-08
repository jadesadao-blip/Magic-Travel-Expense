import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage: the web "waiting for admin approval" screen
 * (`PendingApprovalScreen`, the OnboardingGuard branch in `src/App.tsx`).
 *
 * ## What & Why
 * A signed-in employee whose profile is complete but whose account is still
 * PENDING must see the approval screen — never the (broken) employee pages —
 * until an admin activates them. The web PendingApprovalScreen mirrors the
 * mobile PendingApprovalGate (covered separately) but had no end-to-end guard.
 * Without this spec a future refactor of the web onboarding/pending flow could
 * silently drop a PENDING user into pages where every API call fails with no
 * explanation.
 *
 * ## Flow under test
 * 1. Sign in as a dedicated PENDING employee (magic.pending@example.com).
 * 2. An admin flips the user's status to PENDING via the admin API.
 * 3. Navigating to a protected route (/dashboard) renders the pending screen:
 *    title, the user's name + department, and the "Check status" button.
 * 4. The admin activates the user (status -> ACTIVE); clicking "Check status"
 *    refetches GET /me, the shared React Query cache flips to ACTIVE, the
 *    OnboardingGuard drops the user into the app, and the dashboard nav appears.
 *
 * ## Why a dedicated user
 * The spec toggles the account's status, so it uses magic.pending@example.com
 * (seeded by scripts/src/seed-test-users.ts with a COMPLETE profile so it never
 * trips the onboarding gate) rather than the shared magic.employee@example.com.
 * This keeps status toggling from corrupting other suites that sign in as the
 * employee expecting an ACTIVE account.
 *
 * ## Auth
 * Both sign-ins use the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation. Two saved storageState
 * snapshots are used: the pending user's session drives the page under test,
 * while a separate admin session flips the account status via the admin API.
 *
 * ## i18n
 * Visible copy is sourced from `t.app.pending.*` (the resolved DEFAULT_LOCALE
 * catalog); only the seeded name/department are literal — that is test DATA,
 * not UI copy.
 */

const PENDING_EMAIL = "magic.pending@example.com";
const ADMIN_EMAIL = "magic.admin@example.com";

/** Seeded profile for magic.pending (see scripts/src/seed-test-users.ts). */
const SEEDED_FULL_NAME = "ທົດສອບ ລໍຖ້າອະນຸມັດ";
const SEEDED_DEPARTMENT = "HR and Administration";

const PENDING_STATE_PATH = path.join(
  os.tmpdir(),
  "web-pending-user-clerk-state.json",
);
const ADMIN_STATE_PATH = path.join(
  os.tmpdir(),
  "web-pending-admin-clerk-state.json",
);

const p = t.app.pending;

test.describe("web pending-approval screen", () => {
  test.use({ storageState: PENDING_STATE_PATH });

  // DB id of the pending user, discovered once from its own GET /me. The admin
  // status endpoint keys on this id.
  let pendingUserId: number | null = null;

  test.beforeAll(async ({ browser }) => {
    // Pending user's session drives the page under test.
    const pendingCtx = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const pendingPage = await pendingCtx.newPage();
    await signInAs(pendingPage, PENDING_EMAIL);
    await pendingCtx.storageState({ path: PENDING_STATE_PATH });

    // Ensure the account has a COMPLETE profile so the ProfileSetupGate /
    // onboarding branches never pre-empt the pending screen. Seeded users are
    // not guaranteed a filled department in every dev DB, and PATCH /me also
    // clears needsProfileUpdate. Sets the exact name/department the screen
    // surfaces so the later assertions match.
    const profileRes = await apiFetch(pendingPage, "PATCH", "/me", {
      fullName: SEEDED_FULL_NAME,
      department: SEEDED_DEPARTMENT,
    });
    expect(
      profileRes.status,
      "Completing the pending user's profile should succeed",
    ).toBe(200);

    // Resolve the pending user's own DB id from /me (admin/users hides
    // @example.com accounts, so we read the id from the user itself).
    const me = await apiFetch<{ id: number }>(pendingPage, "GET", "/me");
    expect(me.status, "GET /me should succeed for the pending user").toBe(200);
    pendingUserId = me.json!.id;
    expect(pendingUserId, "Pending user should have a DB id").toBeTruthy();
    await pendingCtx.close();

    // Separate admin session used only to flip the pending account's status.
    const adminCtx = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const adminPage = await adminCtx.newPage();
    await signInAs(adminPage, ADMIN_EMAIL);
    await adminCtx.storageState({ path: ADMIN_STATE_PATH });
    await adminCtx.close();
  });

  // Always leave the seeded account ACTIVE so a crashed run never strands it in
  // PENDING for the next suite.
  test.afterAll(async ({ browser }) => {
    if (pendingUserId == null) return;
    await setPendingStatus(browser, "ACTIVE");
  });

  /**
   * Flip the pending user's status via the admin API, using a throwaway page in
   * the saved admin session so cookies (Clerk) are inherited by apiFetch.
   */
  async function setPendingStatus(
    browser: import("@playwright/test").Browser,
    status: "PENDING" | "ACTIVE",
  ): Promise<void> {
    const adminCtx = await browser.newContext({
      storageState: ADMIN_STATE_PATH,
    });
    try {
      const adminPage = await adminCtx.newPage();
      const res = await apiFetch<{ status: string }>(
        adminPage,
        "PATCH",
        `/admin/users/${pendingUserId}/status`,
        { status },
      );
      expect(
        res.status,
        `Admin status flip to ${status} should return 200`,
      ).toBe(200);
      expect(res.json!.status, "Returned status should match").toBe(status);
    } finally {
      await adminCtx.close();
    }
  }

  test("a PENDING employee sees the approval screen with their name and department", async ({
    page,
    browser,
  }) => {
    await setPendingStatus(browser, "PENDING");

    // A protected route (never "/", which redirects signed-in users straight to
    // /dashboard) is where the OnboardingGuard runs and renders the screen.
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    // Title confirms the pending screen (not the dashboard, not onboarding).
    await expect(
      page.getByRole("heading", { name: p.title }),
      "Pending screen title should be visible",
    ).toBeVisible({ timeout: 45_000 });

    // The status heading reinforces the account is awaiting approval.
    await expect(
      page.getByText(p.statusHeading),
      "PENDING status heading should be visible",
    ).toBeVisible();

    // The seeded name and department are surfaced so the user knows which
    // account is awaiting approval.
    await expect(
      page.getByText(SEEDED_FULL_NAME),
      "Seeded full name should be rendered on the pending screen",
    ).toBeVisible();
    await expect(
      page.getByText(SEEDED_DEPARTMENT),
      "Seeded department should be rendered on the pending screen",
    ).toBeVisible();

    // The re-check affordance must be present.
    await expect(
      page.getByRole("button", { name: p.checkStatus }),
      "Check-status button should be visible",
    ).toBeVisible();
  });

  test("re-checking after activation moves the user into the app", async ({
    page,
    browser,
  }) => {
    await setPendingStatus(browser, "PENDING");
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    const checkBtn = page.getByRole("button", { name: p.checkStatus });
    await expect(
      checkBtn,
      "Check-status button should be visible before activation",
    ).toBeVisible({ timeout: 45_000 });

    // Admin activates the account while the pending screen is on screen.
    await setPendingStatus(browser, "ACTIVE");

    // Re-checking refetches GET /me (now ACTIVE); the OnboardingGuard drops the
    // user into the app, so the dashboard nav becomes visible.
    await checkBtn.click();

    await expect(
      page.getByTestId("nav-desktop-dashboard"),
      "Dashboard nav should appear after re-checking an activated account",
    ).toBeVisible({ timeout: 45_000 });

    // The pending screen must be gone.
    await expect(
      page.getByRole("heading", { name: p.title }),
      "Pending screen title should be gone after activation",
    ).toBeHidden();
  });
});
