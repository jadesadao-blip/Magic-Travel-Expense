import { test, expect } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage: a fresh self-signup must WAIT on the pending-approval screen
 * after completing onboarding — never land in the app — until an admin
 * approves the account.
 *
 * ## What & Why
 * Task #144 made both Employee and External/Personal self-signups stay PENDING
 * after completing onboarding (PATCH /me no longer auto-activates). Unit tests
 * cover the server route and the onboarding form in isolation, but nothing
 * proved the full journey end to end: a signed-in user with a fresh-signup
 * profile completes the two-step onboarding and must land on the
 * PendingApprovalScreen (the OnboardingGuard branch in src/App.tsx), staying
 * there across re-checks and reloads, until an admin flips the account to
 * ACTIVE — at which point the employee reaches the dashboard and the
 * external user reaches the external plan list.
 *
 * ## Flow under test (per path)
 * 1. Reset the dedicated account to the fresh-signup state: placeholder name +
 *    empty department (PATCH /me) and status PENDING (admin API) — exactly how
 *    getOrCreateAppUser provisions a brand-new self-signup.
 * 2. Visit a protected route: the OnboardingGuard redirects to /onboarding.
 * 3. Step 1: pick the account type (Employee / External).
 * 4. Step 2: fill the profile and submit (PATCH /me).
 * 5. The pending-approval screen renders — NOT the dashboard, NOT the external
 *    plan list — and re-checking or reloading while still PENDING keeps it.
 * 6. An admin activates the account; re-checking then drops the employee on
 *    the dashboard and the external user on the external plan list.
 *
 * ## Why a dedicated user
 * The spec rewrites the account's name/department and toggles its status, so
 * it uses magic.webonboarding@example.com (seeded by
 * scripts/src/seed-test-users.ts with a COMPLETE profile so it never trips
 * other suites). It is deliberately separate from:
 *   - magic.pending@example.com — owned by pending-approval-screen.spec.ts,
 *     which asserts that user's seeded name and must never see it reset; and
 *   - magic.onboarding@example.com — owned by the MOBILE onboarding-gate spec,
 *     which can run concurrently with this suite.
 *
 * ## Auth
 * Both sign-ins use the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation. Two saved storageState
 * snapshots are used: the signup user's session drives the page under test,
 * while a separate admin session flips the account status via the admin API.
 *
 * ## i18n
 * Visible copy is sourced from `t.pages.onboarding.*` / `t.app.pending.*`
 * (the resolved DEFAULT_LOCALE catalog); the submitted name and department are
 * literal because they are test DATA, not UI copy.
 */

const SIGNUP_EMAIL = "magic.webonboarding@example.com";
const ADMIN_EMAIL = "magic.admin@example.com";

/**
 * Placeholder name auto-provisioned users start with. Kept byte-identical to
 * `ONBOARDING_PLACEHOLDER` in src/App.tsx — a fullName equal to this counts as
 * "missing" for `needsOnboarding`, so writing it (with an empty department)
 * resets the account to the fresh-signup state that trips the onboarding
 * redirect. It is also non-empty, satisfying the PATCH /me min-length rule.
 */
const ONBOARDING_PLACEHOLDER = "ຜູ້ໃຊ້ໃໝ່";

/** Real profile submitted through the onboarding form (test DATA). */
const SUBMITTED_FULL_NAME = "ທົດສອບ ລົງທະບຽນເວັບ";
const SUBMITTED_DEPARTMENT = "Finance";

/** Seeded department restored in afterAll (see scripts/src/seed-test-users.ts). */
const SEEDED_DEPARTMENT = "HR and Administration";

const SIGNUP_STATE_PATH = path.join(
  os.tmpdir(),
  "web-signup-onboarding-clerk-state.json",
);
const ADMIN_STATE_PATH = path.join(
  os.tmpdir(),
  "web-signup-onboarding-admin-clerk-state.json",
);

const o = t.pages.onboarding;
const p = t.app.pending;

test.describe("self-signup onboarding → pending approval", () => {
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
    await signInAs(signupPage, SIGNUP_EMAIL);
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

  // Always leave the seeded account with a COMPLETE employee profile and
  // ACTIVE status so a crashed run never strands it in the fresh-signup state
  // for the next suite.
  test.afterAll(async ({ browser }) => {
    if (signupUserId == null) return;
    const ctx = await browser.newContext({ storageState: SIGNUP_STATE_PATH });
    try {
      const page = await ctx.newPage();
      await apiFetch(page, "PATCH", "/me", {
        fullName: SUBMITTED_FULL_NAME,
        department: SEEDED_DEPARTMENT,
      });
    } finally {
      await ctx.close();
    }
    await setSignupStatus(browser, "ACTIVE");
  });

  /**
   * Flip the signup user's status via the admin API, using a throwaway page in
   * the saved admin session so cookies (Clerk) are inherited by apiFetch.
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

  /**
   * Put the account into the fresh-signup state: placeholder name + empty
   * department (PATCH /me) and PENDING status (admin API). This mirrors
   * exactly how a brand-new self-signup is provisioned server-side, so the
   * OnboardingGuard redirects to /onboarding on the next protected-route
   * visit.
   */
  async function resetToFreshSignup(
    page: import("@playwright/test").Page,
    browser: import("@playwright/test").Browser,
  ): Promise<void> {
    const res = await apiFetch(page, "PATCH", "/me", {
      fullName: ONBOARDING_PLACEHOLDER,
      department: "",
    });
    expect(
      res.status,
      "Resetting the signup user's profile should succeed",
    ).toBe(200);
    await setSignupStatus(browser, "PENDING");
  }

  /**
   * Drive the browser to onboarding step 2 for the given account type:
   * protected route → guard redirect → step-1 choice.
   */
  async function openOnboardingAs(
    page: import("@playwright/test").Page,
    type: "employee" | "external",
  ): Promise<void> {
    // A protected route (never "/", which redirects signed-in users straight
    // to /dashboard anyway) is where the OnboardingGuard runs.
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    // Step 1: the account-type choice must appear (guard redirected to
    // /onboarding — not the dashboard, not the pending screen).
    const choice = page.getByTestId(`onboarding-choose-${type}`);
    await expect(
      choice,
      "Onboarding account-type choice should be visible",
    ).toBeVisible({ timeout: 45_000 });
    await choice.click();

    // Step 2: the profile form.
    await expect(
      page.getByRole("heading", { name: o.title }),
      "Onboarding profile form title should be visible",
    ).toBeVisible();
  }

  /** Assert the pending-approval screen is shown and app content is not. */
  async function expectPendingScreen(
    page: import("@playwright/test").Page,
  ): Promise<void> {
    await expect(
      page.getByRole("heading", { name: p.title }),
      "Pending-approval screen title should be visible",
    ).toBeVisible({ timeout: 45_000 });
    await expect(
      page.getByText(p.statusHeading),
      "PENDING status heading should be visible",
    ).toBeVisible();
    // Neither the employee dashboard nav nor the external plan list may leak
    // through while the account is PENDING.
    await expect(
      page.getByTestId("nav-desktop-dashboard"),
      "Employee dashboard nav must not render while PENDING",
    ).toHaveCount(0);
    await expect(
      page.getByTestId("button-new-external-trip"),
      "External plan list must not render while PENDING",
    ).toHaveCount(0);
  }

  test("an Employee self-signup lands on the pending screen and reaches the dashboard only after approval", async ({
    page,
    browser,
  }) => {
    await resetToFreshSignup(page, browser);
    await openOnboardingAs(page, "employee");

    // Fill the employee profile: name + department.
    await page.locator("#fullName").fill(SUBMITTED_FULL_NAME);
    await page.locator("#department").click();
    await page
      .getByRole("option", { name: SUBMITTED_DEPARTMENT, exact: true })
      .click();
    await page.getByRole("button", { name: o.saveAndContinue }).click();

    // Onboarding completes, but the account is still PENDING → the approval
    // screen must show instead of any app content.
    await expectPendingScreen(page);

    // Re-checking while STILL PENDING must keep the user on the screen.
    await page.getByRole("button", { name: p.checkStatus }).click();
    await expectPendingScreen(page);

    // A full reload must also come back to the pending screen (the status is
    // server-side, not client cache).
    await page.reload({ waitUntil: "domcontentloaded" });
    await expectPendingScreen(page);

    // Admin approves → re-check drops the employee onto the dashboard.
    await setSignupStatus(browser, "ACTIVE");
    await page.getByRole("button", { name: p.checkStatus }).click();
    await expect(
      page.getByTestId("nav-desktop-dashboard"),
      "Dashboard nav should appear after approval",
    ).toBeVisible({ timeout: 45_000 });
    await expect(
      page.getByRole("heading", { name: p.title }),
      "Pending screen must be gone after approval",
    ).toBeHidden();
  });

  test("an External self-signup lands on the pending screen and reaches the plan list only after approval", async ({
    page,
    browser,
  }) => {
    await resetToFreshSignup(page, browser);
    await openOnboardingAs(page, "external");

    // External path asks only for a name — no department field.
    await expect(
      page.locator("#department"),
      "External onboarding must not show a department picker",
    ).toHaveCount(0);
    await page.locator("#fullName").fill(SUBMITTED_FULL_NAME);
    await page.getByRole("button", { name: o.saveAndContinue }).click();

    // Onboarding completes (department becomes the external marker), but the
    // account is still PENDING → the approval screen must show instead of the
    // external plan list.
    await expectPendingScreen(page);

    // Reload while still PENDING must come back to the pending screen.
    await page.reload({ waitUntil: "domcontentloaded" });
    await expectPendingScreen(page);

    // Admin approves → re-check routes the external user to the plan list
    // (ExternalRoutes redirects any non-external path to /external).
    await setSignupStatus(browser, "ACTIVE");
    await page.getByRole("button", { name: p.checkStatus }).click();
    await expect(
      page.getByTestId("button-new-external-trip"),
      "External plan list should appear after approval",
    ).toBeVisible({ timeout: 45_000 });
    await expect(
      page.getByRole("heading", { name: p.title }),
      "Pending screen must be gone after approval",
    ).toBeHidden();
  });
});
