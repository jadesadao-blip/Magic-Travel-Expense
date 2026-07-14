import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage: a WEB self-signup that chooses "Personal" in onboarding lands
 * in the external (activities) area — NOT the employee navigation.
 *
 * ## What & Why
 * The mobile Expo app has an equivalent spec
 * (artifacts/expense-tracker-mobile/e2e/onboarding-personal-signup.spec.ts)
 * proving that choosing Personal flips the account external (department =
 * EXTERNAL_DEPT) and routes to the activities home. The web app offers the
 * same choice (OnboardingPage → OnboardingGuard → ExternalRoutes in
 * src/App.tsx), but until this spec nothing proved end to end that a web
 * Personal signup ends up in the external activities area with the employee
 * navigation absent. A refactor of the `user.isExternal` routing branch could
 * silently strand personal signups on the employee experience.
 *
 * ## Flow under test
 * 1. Reset the dedicated account to the fresh-signup state: placeholder name
 *    + empty department (PATCH /me) and status PENDING (admin API) — exactly
 *    how getOrCreateAppUser provisions a brand-new self-signup.
 * 2. Visit a protected route → OnboardingGuard redirects to /onboarding.
 * 3. Choose "Personal" (external): the profile form shows ONLY the name field
 *    (no department picker — personal accounts have no department).
 * 4. Submit the name → PATCH /me stores department = EXTERNAL_DEPT. The
 *    account stays PENDING (PATCH /me never auto-activates), so the
 *    pending-approval screen shows first.
 * 5. An admin activates the account; re-checking must land the user in the
 *    external activities home (plan list) — and the employee navigation
 *    (dashboard nav) must NOT render, on that render AND after a full reload.
 * 6. Server-side confirmation: GET /me reports isExternal.
 *
 * ## Why a dedicated user
 * The spec flips the account external, so sharing a user with any employee
 * spec would corrupt that suite if a run crashed before the afterAll restore.
 * magic.webpersonalsignup@example.com is seeded by
 * scripts/src/seed-test-users.ts with a COMPLETE employee profile and is
 * owned exclusively by this spec. It is deliberately separate from
 * magic.personalsignup (owned by the MOBILE personal-signup spec, which can
 * run concurrently against the same API/DB) and magic.webonboarding (owned by
 * signup-onboarding-pending.spec.ts). afterAll restores the employee
 * department + ACTIVE status.
 *
 * ## Auth
 * Both sign-ins use the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation. Two saved storageState
 * snapshots are used: the signup user's session drives the page under test,
 * while a separate admin session flips the account status via the admin API.
 *
 * ## i18n
 * Visible copy is sourced from `t.pages.onboarding.*` / `t.app.pending.*`
 * (the resolved DEFAULT_LOCALE catalog); the submitted name and the restored
 * department are literal because they are test DATA, not UI copy.
 */

const PERSONAL_EMAIL = "magic.webpersonalsignup@example.com";
const ADMIN_EMAIL = "magic.admin@example.com";

/**
 * Placeholder name auto-provisioned users start with. Kept byte-identical to
 * `ONBOARDING_PLACEHOLDER` in src/App.tsx — a fullName equal to this counts
 * as "missing" for `needsOnboarding`, so writing it (with an empty
 * department) resets the account to the fresh-signup state that trips the
 * onboarding redirect. It is also non-empty, satisfying PATCH /me's
 * min-length rule.
 */
const ONBOARDING_PLACEHOLDER = "ຜູ້ໃຊ້ໃໝ່";

/** Real name submitted through onboarding to complete the Personal signup. */
const SUBMITTED_FULL_NAME = "ທົດສອບ ບຸກຄົນເວັບສຳເລັດ";

/**
 * Employee profile restored in afterAll. Must match what
 * scripts/src/seed-test-users.ts seeds for this account so other suites
 * always find it in the clean employee state.
 */
const RESTORE_FULL_NAME = "ທົດສອບ ບຸກຄົນເວັບ";
const RESTORE_DEPARTMENT = "HR and Administration";

const SIGNUP_STATE_PATH = path.join(
  os.tmpdir(),
  "web-personal-signup-clerk-state.json",
);
const ADMIN_STATE_PATH = path.join(
  os.tmpdir(),
  "web-personal-signup-admin-clerk-state.json",
);

const o = t.pages.onboarding;
const p = t.app.pending;

test.describe("web Personal signup → external activities home", () => {
  test.use({ storageState: SIGNUP_STATE_PATH });

  // DB id of the signup user, discovered once from its own GET /me. The admin
  // status endpoint keys on this id (GET /admin/users hides @example.com
  // accounts, so the id must come from the user itself).
  let signupUserId: number | null = null;

  test.beforeAll(async ({ browser }) => {
    // Signup user's session drives the page under test.
    const signupCtx = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const signupPage = await signupCtx.newPage();
    await signInAs(signupPage, PERSONAL_EMAIL);
    await signupCtx.storageState({ path: SIGNUP_STATE_PATH });

    const me = await apiFetch<{ id: number }>(signupPage, "GET", "/me");
    expect(me.status, "GET /me should succeed for the signup user").toBe(200);
    signupUserId = me.json!.id;
    expect(signupUserId, "Signup user should have a DB id").toBeTruthy();
    await signupCtx.close();

    // Separate admin session used only to flip the account's status.
    const adminCtx = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const adminPage = await adminCtx.newPage();
    await signInAs(adminPage, ADMIN_EMAIL);
    await adminCtx.storageState({ path: ADMIN_STATE_PATH });
    await adminCtx.close();
  });

  // Always restore the seeded account to a COMPLETE, ACTIVE *employee*
  // profile so a crashed run never strands it external (or PENDING) for the
  // next run. This is the critical cleanup: the test itself flips the
  // account external.
  test.afterAll(async ({ browser }) => {
    if (signupUserId == null) return;
    const ctx = await browser.newContext({ storageState: SIGNUP_STATE_PATH });
    try {
      const page = await ctx.newPage();
      await apiFetch(page, "PATCH", "/me", {
        fullName: RESTORE_FULL_NAME,
        department: RESTORE_DEPARTMENT,
      });
    } finally {
      await ctx.close();
    }
    await setSignupStatus(browser, "ACTIVE");
  });

  /**
   * Flip the signup user's status via the admin API, using a throwaway page
   * in the saved admin session so cookies (Clerk) are inherited by apiFetch.
   */
  async function setSignupStatus(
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
        `/admin/users/${signupUserId}/status`,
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

  /** Assert the employee navigation is nowhere in the DOM. */
  async function expectNoEmployeeNav(
    page: import("@playwright/test").Page,
  ): Promise<void> {
    await expect(
      page.getByTestId("nav-desktop-dashboard"),
      "Employee dashboard nav must not render for a personal account",
    ).toHaveCount(0);
  }

  test("choosing Personal, entering a name and saving lands in the external activities home (not the employee nav)", async ({
    page,
    browser,
  }) => {
    // Reset the account to the fresh-signup state: placeholder profile +
    // PENDING status.
    const reset = await apiFetch(page, "PATCH", "/me", {
      fullName: ONBOARDING_PLACEHOLDER,
      department: "",
    });
    expect(reset.status, "Profile reset should succeed").toBe(200);
    await setSignupStatus(browser, "PENDING");

    // A protected route (never "/", which redirects signed-in users straight
    // to /dashboard anyway) is where the OnboardingGuard runs.
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    // Step 1: the account-type choice renders; pick "Personal" (external).
    const externalChoice = page.getByTestId("onboarding-choose-external");
    await expect(
      externalChoice,
      "Onboarding Personal choice should be visible",
    ).toBeVisible({ timeout: 45_000 });
    await externalChoice.click();

    // Step 2: the profile form shows the name input but NO department
    // picker — a personal account has no department to pick.
    await expect(
      page.getByRole("heading", { name: o.title }),
      "Onboarding profile form title should be visible",
    ).toBeVisible();
    await expect(
      page.locator("#department"),
      "Personal onboarding must not show a department picker",
    ).toHaveCount(0);
    await page.locator("#fullName").fill(SUBMITTED_FULL_NAME);

    // Step 3: save → PATCH /me stores department = EXTERNAL_DEPT. The
    // account stays PENDING, so the approval screen shows first.
    await page.getByRole("button", { name: o.saveAndContinue }).click();
    await expect(
      page.getByRole("heading", { name: p.title }),
      "Pending-approval screen should show after saving (no auto-activate)",
    ).toBeVisible({ timeout: 45_000 });
    await expectNoEmployeeNav(page);

    // Server-side confirmation: choosing Personal flagged the account
    // external immediately (before activation).
    const me = await apiFetch<{ isExternal: boolean }>(page, "GET", "/me");
    expect(me.status, "GET /me should succeed after onboarding").toBe(200);
    expect(
      me.json!.isExternal,
      "Account must be flagged external after choosing Personal",
    ).toBe(true);

    // Admin approves → re-check routes the personal user into the external
    // activities home (ExternalRoutes redirects any non-external path to
    // /external), NOT the employee dashboard.
    await setSignupStatus(browser, "ACTIVE");
    await page.getByRole("button", { name: p.checkStatus }).click();
    await expect(
      page.getByTestId("button-new-external-trip"),
      "External activities home should render after approval",
    ).toBeVisible({ timeout: 45_000 });
    await expectNoEmployeeNav(page);

    // A full reload must also land back in the activities area — the routing
    // decision is server-driven (GET /me), not client cache.
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(
      page.getByTestId("button-new-external-trip"),
      "External activities home should survive a reload",
    ).toBeVisible({ timeout: 45_000 });
    await expectNoEmployeeNav(page);
  });
});
