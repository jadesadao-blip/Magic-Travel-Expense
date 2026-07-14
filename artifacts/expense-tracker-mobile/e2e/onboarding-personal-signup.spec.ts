import { test, expect, type Page } from "@playwright/test";
import { describeMetroOnly } from "./helpers";
import { signInAs, getClerkToken } from "./session";
import { t } from "./i18n";

/**
 * E2E coverage: a phone signup that chooses "Personal" in the onboarding gate
 * lands in the personal (external activities) area — NOT the employee tabs.
 *
 * ## What & Why
 * The mobile onboarding gate (`components/OnboardingGate.tsx`) offers an
 * Employee vs Personal choice. Unit tests cover the PATCH /me payload
 * (department = EXTERNAL_DEPT), but nothing proved end to end that after
 * choosing Personal and saving, the server flags the account external and
 * `app/(home)/_layout.tsx` redirects into the external (activities) home
 * instead of the employee tabs. Without this spec, a refactor of the
 * `currentUser.isExternal` redirect could silently strand personal signups on
 * the employee experience.
 *
 * ## Flow under test
 * 1. Sign in as a dedicated user (magic.personalsignup@example.com).
 * 2. Reset the account to an INCOMPLETE profile (placeholder name + empty
 *    department) via PATCH /me, and flip its status to PENDING via the admin
 *    API — the real fresh-signup starting state.
 * 3. The account-type choice renders; pick "Personal" (external).
 * 4. The profile form shows ONLY the name field (no department picker —
 *    personal accounts have no department).
 * 5. Submit the name → PATCH /me stores department = EXTERNAL_DEPT → the
 *    refreshed current user reports isExternal → the layout redirects to
 *    /(home)/external and the external home (activities list) renders.
 * 6. Assert the employee tabs' trips screen is NOT reachable (no filter chip).
 *
 * Note the external redirect fires even while status is PENDING: in
 * `_layout.tsx` the `isExternal` branch runs before the PENDING gate, so a
 * personal signup goes straight to the activities area.
 *
 * ## Why a dedicated user
 * Choosing Personal flips the account external (department = EXTERNAL_DEPT).
 * Sharing magic.onboarding@example.com (owned by the employee-path
 * onboarding-gate spec) would corrupt that suite if a run crashed between
 * flipping external and the afterAll restore. magic.personalsignup is seeded
 * by scripts/src/seed-test-users.ts with a COMPLETE employee profile and is
 * owned exclusively by this spec; afterAll restores the employee department
 * and ACTIVE status.
 *
 * ## Metro-only
 * OnboardingGate is an Expo-native component, so this spec targets the Metro
 * dev server via `describeMetroOnly` and skips gracefully when Metro is not
 * running (mirrors onboarding-gate.spec.ts).
 *
 * Run locally:
 *   pnpm --filter @workspace/expense-tracker-mobile \
 *     run test:e2e:onboarding-personal-signup
 *
 * ## i18n
 * Visible copy is sourced from `t.onboarding.*` (the resolved DEFAULT_LOCALE
 * catalog); only the submitted name and the restored department are literal —
 * that is test DATA, not UI copy.
 */

const PERSONAL_EMAIL = "magic.personalsignup@example.com";
const ADMIN_EMAIL = "magic.admin@example.com";

/**
 * Placeholder name auto-provisioned users start with. Kept byte-identical to
 * `ONBOARDING_PLACEHOLDER` in components/OnboardingGate.tsx — a fullName equal
 * to this counts as "missing", so writing it (with an empty department) resets
 * the account to the incomplete state that trips the gate.
 */
const ONBOARDING_PLACEHOLDER = "ຜູ້ໃຊ້ໃໝ່";

/** Real name submitted through the gate to complete the Personal signup. */
const SUBMITTED_FULL_NAME = "ທົດສອບ ບຸກຄົນສຳເລັດ";

/**
 * Employee profile restored in afterAll. Must match what
 * scripts/src/seed-test-users.ts seeds for this account so other suites always
 * find it in the clean employee state.
 */
const RESTORE_FULL_NAME = "ທົດສອບ ບຸກຄົນສ່ວນຕົວ";
const RESTORE_DEPARTMENT = "HR and Administration";

// Node-side API origin (no CORS in Node). Mirrors onboarding-gate.spec.ts:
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
  "Onboarding gate — Personal signup lands in the personal activities area",
  (ctx) => {
    // Admin bearer token used to flip the user's status. Minted once in
    // beforeAll from a throwaway admin sign-in context.
    const admin = { token: "" };
    // DB id of the personal-signup user, discovered from its own GET /me
    // (GET /admin/users hides @example.com accounts).
    let personalUserId: number | null = null;

    test.beforeAll(async ({ browser }) => {
      // describeMetroOnly's own beforeAll skips sign-in when Metro is down and
      // leaves ctx.token empty; mirror that so we do no work when the whole
      // suite is going to skip.
      if (!ctx.token) return;
      const bCtx = await browser.newContext({ storageState: undefined });
      const p = await bCtx.newPage();
      await signInAs(p, ADMIN_EMAIL);
      admin.token = await getClerkToken(p);
      await bCtx.close();
    });

    async function resolvePersonalUserId(): Promise<number> {
      if (personalUserId == null) {
        const me = await apiGet<{ id: number }>(ctx.token, "/api/me");
        personalUserId = me.id;
      }
      return personalUserId;
    }

    async function setStatus(status: "PENDING" | "ACTIVE"): Promise<void> {
      const id = await resolvePersonalUserId();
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
     * for `needsOnboarding`.
     */
    async function resetToIncompleteProfile(): Promise<void> {
      await apiPatch(ctx.token, "/api/me", {
        fullName: ONBOARDING_PLACEHOLDER,
        department: "",
      });
    }

    // Always restore the seeded account to a COMPLETE, ACTIVE *employee*
    // profile so a crashed run never strands it external (or PENDING) for the
    // next run. This is the critical cleanup: the test itself flips the
    // account external.
    test.afterAll(async () => {
      if (!ctx.token) return;
      await apiPatch(ctx.token, "/api/me", {
        fullName: RESTORE_FULL_NAME,
        department: RESTORE_DEPARTMENT,
      });
      if (personalUserId != null && admin.token) {
        await apiPatch(admin.token, `/api/admin/users/${personalUserId}/status`, {
          status: "ACTIVE",
        });
      }
    });

    async function openApp(page: Page): Promise<void> {
      await page.goto("/", { waitUntil: "domcontentloaded" });
    }

    test("choosing Personal, entering a name and saving lands in the external activities home (not the tabs)", async ({
      page,
    }) => {
      await resetToIncompleteProfile();
      await setStatus("PENDING");
      await openApp(page);

      // Step 1: the account-type choice renders; both options are offered.
      await expect(
        page.getByText(t.onboarding.accountTypeTitle).first(),
      ).toBeVisible({ timeout: 20_000 });
      const externalChoice = page.getByTestId("onboarding-choose-external");
      await expect(externalChoice).toBeVisible({ timeout: 10_000 });
      await externalChoice.click();

      // Step 2: the profile form shows the name input but NO department
      // picker — a personal account has no department to pick.
      const nameInput = page.getByTestId("onboarding-fullname-input");
      await expect(nameInput).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId("department-trigger")).toHaveCount(0);

      await nameInput.fill(SUBMITTED_FULL_NAME);

      // Step 3: save → PATCH /me stores department = EXTERNAL_DEPT; the
      // refreshed current user reports isExternal and the layout redirects to
      // the external (activities) home.
      await page.getByTestId("onboarding-save-btn").click();

      // The external home header avatar/menu is always rendered on the
      // activities screen, regardless of whether the plan list is empty.
      await expect(page.getByTestId("external-profile-menu")).toBeVisible({
        timeout: 30_000,
      });

      // And the employee tabs must NOT be reachable: the trips screen filter
      // chip (the tabs' landing marker) never appears.
      await expect(page.getByTestId("filter-chip-all")).toHaveCount(0);

      // Server-side confirmation: the account is now flagged external.
      const me = await apiGet<{ isExternal: boolean; department: string | null }>(
        ctx.token,
        "/api/me",
      );
      expect(me.isExternal).toBe(true);
    });
  },
  { email: PERSONAL_EMAIL },
);
