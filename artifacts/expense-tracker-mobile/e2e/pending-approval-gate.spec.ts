import { test, expect, type Page } from "@playwright/test";
import { describeMetroOnly } from "./helpers";
import { signInAs, getClerkToken } from "./session";
import { t } from "./i18n";

/**
 * E2E coverage: the mobile "waiting for admin approval" screen
 * (`components/PendingApprovalGate.tsx`).
 *
 * ## What & Why
 * A signed-in employee whose profile is complete but whose account is still
 * PENDING must see the approval-gate screen — not the (broken) tabs — until an
 * admin activates them. Task #18 added the component with unit coverage of the
 * layout branch, but nothing guards the real end-to-end flow. Without this
 * spec a future refactor of the onboarding/pending flow in
 * `app/(home)/_layout.tsx` could silently drop a PENDING user back into the
 * tabs where every API call fails with no explanation.
 *
 * ## Flow under test
 * 1. Sign in as a dedicated PENDING employee (magic.pending@example.com).
 * 2. An admin flips the user's status to PENDING via the admin API.
 * 3. The gate renders: title, the user's name + department, and the
 *    "Check status" button (testID `pending-check-status-btn`).
 * 4. The admin activates the user (status → ACTIVE); tapping "Check status"
 *    refetches GET /me, the shared React Query cache flips to ACTIVE, and the
 *    layout drops the user into the tabs (filter-chip-all becomes visible).
 *
 * ## Why a dedicated user
 * The spec toggles the account's status, so it uses magic.pending@example.com
 * (seeded by scripts/src/seed-test-users.ts) rather than the shared
 * magic.employee@example.com. This keeps status toggling from corrupting other
 * suites that sign in as the employee expecting an ACTIVE account.
 *
 * ## Metro-only
 * PendingApprovalGate is an Expo-native component, so this spec targets the
 * Metro dev server via `describeMetroOnly` and skips gracefully when Metro is
 * not running (mirrors tab-navigation-roles.spec.ts).
 *
 * Run locally:
 *   METRO_PORT=8082 pnpm --filter @workspace/expense-tracker-mobile \
 *     run test:e2e:pending-approval-gate
 *
 * ## i18n
 * Visible copy is sourced from `t.pending.*` (the resolved DEFAULT_LOCALE
 * catalog); only the seeded name/department are literal — that is test DATA,
 * not UI copy.
 */

const PENDING_EMAIL = "magic.pending@example.com";
const ADMIN_EMAIL = "magic.admin@example.com";

/** Seeded profile for magic.pending (see scripts/src/seed-test-users.ts). */
const SEEDED_FULL_NAME = "ທົດສອບ ລໍຖ້າອະນຸມັດ";
const SEEDED_DEPARTMENT = "HR and Administration";

// Node-side API origin (no CORS in Node). Mirrors over-budget-badge.spec.ts:
// prefer an explicit override, then the proxied Replit web domain, then the
// local API port. Status flips run here — never through the Metro origin, which
// has no /api routes.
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
  "Pending approval gate",
  (ctx) => {
    // Admin bearer token used to flip the pending user's status. Minted once in
    // beforeAll from a throwaway admin sign-in context.
    const admin = { token: "" };
    // DB id of the pending user, discovered from GET /me the first time it is
    // needed. GET /admin/users hides @example.com accounts, so we read the id
    // from the pending user's own /me instead.
    let pendingUserId: number | null = null;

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

    async function resolvePendingUserId(): Promise<number> {
      if (pendingUserId == null) {
        const me = await apiGet<{ id: number }>(ctx.token, "/api/me");
        pendingUserId = me.id;
      }
      return pendingUserId;
    }

    async function setPendingStatus(
      status: "PENDING" | "ACTIVE",
    ): Promise<void> {
      const id = await resolvePendingUserId();
      const updated = await apiPatch<{ status: string }>(
        admin.token,
        `/api/admin/users/${id}/status`,
        { status },
      );
      expect(updated.status).toBe(status);
    }

    // Always leave the seeded account ACTIVE so a crashed run never strands it
    // in PENDING for the next suite.
    test.afterAll(async () => {
      if (!ctx.token || pendingUserId == null) return;
      await apiPatch(admin.token, `/api/admin/users/${pendingUserId}/status`, {
        status: "ACTIVE",
      });
    });

    async function openApp(page: Page): Promise<void> {
      await page.goto("/", { waitUntil: "domcontentloaded" });
    }

    test("a PENDING employee sees the approval gate with their name and department", async ({
      page,
    }) => {
      await setPendingStatus("PENDING");
      await openApp(page);

      // Title confirms the gate (not the tabs, not onboarding) is showing.
      await expect(page.getByText(t.pending.title).first()).toBeVisible({
        timeout: 20_000,
      });

      // The seeded name and department are surfaced so the user knows which
      // account is awaiting approval.
      await expect(page.getByText(SEEDED_FULL_NAME).first()).toBeVisible({
        timeout: 10_000,
      });
      await expect(page.getByText(SEEDED_DEPARTMENT).first()).toBeVisible({
        timeout: 10_000,
      });

      // The re-check affordance must be present.
      await expect(
        page.getByTestId("pending-check-status-btn"),
      ).toBeVisible({ timeout: 10_000 });
    });

    test("re-checking after activation moves the user into the tabs", async ({
      page,
    }) => {
      await setPendingStatus("PENDING");
      await openApp(page);

      const checkBtn = page.getByTestId("pending-check-status-btn");
      await expect(checkBtn).toBeVisible({ timeout: 20_000 });

      // Admin activates the account while the gate is on screen.
      await setPendingStatus("ACTIVE");

      // Re-checking refetches GET /me (now ACTIVE); the layout drops the user
      // into the tabs, so the trips screen filter chip becomes visible.
      await checkBtn.click();

      await expect(page.getByTestId("filter-chip-all")).toBeVisible({
        timeout: 20_000,
      });
    });
  },
  { email: PENDING_EMAIL },
);
