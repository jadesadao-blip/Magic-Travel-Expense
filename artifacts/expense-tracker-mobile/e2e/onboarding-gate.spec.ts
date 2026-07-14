import { test, expect, type Page } from "@playwright/test";
import { describeMetroOnly } from "./helpers";
import { signInAs, getClerkToken } from "./session";
import { t } from "./i18n";

/**
 * E2E coverage: the mobile onboarding gate
 * (`components/OnboardingGate.tsx`, wired in `app/(home)/_layout.tsx` via
 * `needsOnboarding`).
 *
 * ## What & Why
 * A signed-in employee whose profile is incomplete (placeholder/missing name or
 * no department) must be held on the OnboardingGate — not dropped into the tabs
 * — until they finish setup. Task #24 added e2e coverage for the *pending
 * approval* branch that comes right after onboarding, but nothing guards the
 * *onboarding* branch itself end to end. Without this spec a future refactor of
 * the branch selection in `_layout.tsx` could silently let an incomplete
 * profile skip straight into broken tabs.
 *
 * ## Flow under test
 * 1. Sign in as a dedicated employee (magic.onboarding@example.com).
 * 2. Reset the account to an INCOMPLETE profile (placeholder name + empty
 *    department) via PATCH /me, and flip its status to PENDING via the admin
 *    API — the real new-employee starting state.
 * 3. The gate renders: title, the full-name input, the department trigger, and
 *    the save button.
 * 4. Submitting a valid name + department calls PATCH /me, which completes the
 *    profile but does NOT activate the account — self-signups stay PENDING
 *    until an admin approves them. `needsOnboarding` flips false, but the
 *    layout now holds the user on the PendingApprovalGate instead of the tabs.
 * 5. An admin flips the account to ACTIVE via the admin API; tapping "Check
 *    status" refetches GET /me and the layout drops the user into the tabs
 *    (the trips screen filter chip becomes visible).
 *
 * ## Why a dedicated user
 * The spec rewrites the account's name/department and toggles its status, so it
 * uses magic.onboarding@example.com (seeded by scripts/src/seed-test-users.ts
 * with a COMPLETE profile) rather than the shared magic.employee@example.com or
 * the pending-gate's magic.pending@example.com. This keeps profile/status
 * mutation from corrupting other suites.
 *
 * ## Metro-only
 * OnboardingGate is an Expo-native component, so this spec targets the Metro
 * dev server via `describeMetroOnly` and skips gracefully when Metro is not
 * running (mirrors pending-approval-gate.spec.ts).
 *
 * Run locally:
 *   METRO_PORT=8082 pnpm --filter @workspace/expense-tracker-mobile \
 *     run test:e2e:onboarding-gate
 *
 * ## i18n
 * Visible copy is sourced from `t.onboarding.*` (the resolved DEFAULT_LOCALE
 * catalog); only the submitted name/department are literal — that is test DATA,
 * not UI copy.
 */

const ONBOARDING_EMAIL = "magic.onboarding@example.com";
const ADMIN_EMAIL = "magic.admin@example.com";

/**
 * Placeholder name auto-provisioned users start with. Kept byte-identical to
 * `ONBOARDING_PLACEHOLDER` in components/OnboardingGate.tsx — a fullName equal
 * to this counts as "missing", so writing it (with an empty department) resets
 * the account to the incomplete state that trips the gate.
 */
const ONBOARDING_PLACEHOLDER = "ຜູ້ໃຊ້ໃໝ່";

/** Real profile submitted through the gate to complete onboarding. */
const SUBMITTED_FULL_NAME = "ທົດສອບ ລົງທະບຽນສຳເລັດ";
const SUBMITTED_DEPARTMENT = "Finance";

// Node-side API origin (no CORS in Node). Mirrors pending-approval-gate.spec.ts:
// prefer an explicit override, then the proxied Replit web domain, then the
// local API port. Profile resets + status flips run here — never through the
// Metro origin, which has no /api routes.
const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:8080");

async function apiGet<T>(token: string, urlPath: string): Promise<T> {
  const res = await fetch(`${API_ORIGIN}${urlPath}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`GET ${urlPath} failed: ${res.status} ${text}`);
  }
  return res.json() as Promise<T>;
}

async function apiPatch<T>(
  token: string,
  urlPath: string,
  body: unknown,
): Promise<T> {
  const res = await fetch(`${API_ORIGIN}${urlPath}`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`PATCH ${urlPath} failed: ${res.status} ${text}`);
  }
  return res.json() as Promise<T>;
}

describeMetroOnly(
  "Onboarding gate",
  (ctx) => {
    // Admin bearer token used to flip the onboarding user's status. Minted once
    // in beforeAll from a throwaway admin sign-in context.
    const admin = { token: "" };
    // DB id of the onboarding user, discovered from GET /me the first time it
    // is needed. GET /admin/users hides @example.com accounts, so we read the
    // id from the onboarding user's own /me instead.
    let onboardingUserId: number | null = null;

    test.beforeAll(async ({ browser }) => {
      // describeMetroOnly's own beforeAll skips sign-in when Metro is down and
      // leaves ctx.token empty; mirror that here so we do no work when the whole
      // suite is going to skip.
      if (!ctx.token) return;
      const bCtx = await browser.newContext({ storageState: undefined });
      const p = await bCtx.newPage();
      await signInAs(p, ADMIN_EMAIL);
      admin.token = await getClerkToken(p);
      await bCtx.close();
    });

    async function resolveOnboardingUserId(): Promise<number> {
      if (onboardingUserId == null) {
        const me = await apiGet<{ id: number }>(ctx.token, "/api/me");
        onboardingUserId = me.id;
      }
      return onboardingUserId;
    }

    async function setStatus(status: "PENDING" | "ACTIVE"): Promise<void> {
      const id = await resolveOnboardingUserId();
      const updated = await apiPatch<{ status: string }>(
        admin.token,
        `/api/admin/users/${id}/status`,
        { status },
      );
      expect(updated.status).toBe(status);
    }

    /**
     * Put the account into the incomplete-profile state that trips the gate:
     * placeholder name + empty department. Writing the placeholder as fullName
     * satisfies the PATCH /me `min(1)` rule while still counting as "missing"
     * for `needsOnboarding`. PATCH /me never changes the account's status, so
     * it stays whatever the admin API set it to.
     */
    async function resetToIncompleteProfile(): Promise<void> {
      await apiPatch(ctx.token, "/api/me", {
        fullName: ONBOARDING_PLACEHOLDER,
        department: "",
      });
    }

    // Always leave the seeded account with a COMPLETE, ACTIVE profile so a
    // crashed run never strands it in the incomplete/PENDING state for the next
    // suite.
    test.afterAll(async () => {
      if (!ctx.token) return;
      await apiPatch(ctx.token, "/api/me", {
        fullName: SUBMITTED_FULL_NAME,
        department: SUBMITTED_DEPARTMENT,
      });
      if (onboardingUserId != null) {
        await apiPatch(admin.token, `/api/admin/users/${onboardingUserId}/status`, {
          status: "ACTIVE",
        });
      }
    });

    async function openApp(page: Page): Promise<void> {
      await page.goto("/", { waitUntil: "domcontentloaded" });
    }

    test("an incomplete-profile employee sees the onboarding gate with name + department fields", async ({
      page,
    }) => {
      await resetToIncompleteProfile();
      await setStatus("PENDING");
      await openApp(page);

      // Step 1: the account-type choice renders first (mirrors the web
      // onboarding). Both options must be offered to a self-signup.
      await expect(
        page.getByText(t.onboarding.accountTypeTitle).first(),
      ).toBeVisible({ timeout: 20_000 });
      await expect(
        page.getByTestId("onboarding-choose-external"),
      ).toBeVisible({ timeout: 10_000 });

      // Choosing Employee advances to the profile form.
      await page.getByTestId("onboarding-choose-employee").click();

      // Title confirms the gate (not the tabs, not the pending screen) shows.
      await expect(page.getByText(t.onboarding.title).first()).toBeVisible({
        timeout: 20_000,
      });

      // The profile fields the user must complete are present.
      await expect(
        page.getByTestId("onboarding-fullname-input"),
      ).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId("department-trigger")).toBeVisible({
        timeout: 10_000,
      });

      // The submit affordance must be present.
      await expect(page.getByTestId("onboarding-save-btn")).toBeVisible({
        timeout: 10_000,
      });
    });

    test("submitting a valid name + department lands on the pending gate, then reaches the tabs after admin approval", async ({
      page,
    }) => {
      await resetToIncompleteProfile();
      await setStatus("PENDING");
      await openApp(page);

      // Step 1: pick the Employee account type to reach the profile form.
      await expect(
        page.getByTestId("onboarding-choose-employee"),
      ).toBeVisible({ timeout: 20_000 });
      await page.getByTestId("onboarding-choose-employee").click();

      const nameInput = page.getByTestId("onboarding-fullname-input");
      await expect(nameInput).toBeVisible({ timeout: 20_000 });

      // Fill the real name.
      await nameInput.fill(SUBMITTED_FULL_NAME);

      // Pick a department from the picker sheet (matches the visible option
      // label — this is fixture DATA, not UI copy).
      await page.getByTestId("department-trigger").click();
      await page.getByText(SUBMITTED_DEPARTMENT, { exact: true }).click();

      // Submit → PATCH /me completes the profile but the account STAYS
      // PENDING (self-signups need admin approval); the layout must hold the
      // user on the PendingApprovalGate, not drop them into the tabs.
      await page.getByTestId("onboarding-save-btn").click();

      await expect(page.getByText(t.pending.title).first()).toBeVisible({
        timeout: 20_000,
      });
      const checkBtn = page.getByTestId("pending-check-status-btn");
      await expect(checkBtn).toBeVisible({ timeout: 10_000 });
      // The tabs must NOT leak through while the account is still PENDING.
      await expect(page.getByTestId("filter-chip-all")).toHaveCount(0);

      // Admin approves the account while the gate is on screen.
      await setStatus("ACTIVE");

      // Re-checking refetches GET /me (now ACTIVE); the layout drops the user
      // into the tabs, so the trips screen filter chip becomes visible.
      await checkBtn.click();

      await expect(page.getByTestId("filter-chip-all")).toBeVisible({
        timeout: 20_000,
      });
    });
  },
  { email: ONBOARDING_EMAIL },
);
