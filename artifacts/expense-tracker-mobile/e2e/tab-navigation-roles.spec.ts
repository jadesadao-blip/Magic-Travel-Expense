import { test, expect, type Page } from "@playwright/test";
import { describeMetroOnly } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage: every role sees exactly the 3-tab bottom navigation bar
 * (ການເດີນທາງ, ລໍຖ້າ and ໂປຣໄຟລ໌) with no sidebar, drawer, or extra tabs.
 *
 * ## What & Why
 * The navigation shows a fixed 3-tab layout regardless of role (trips, the
 * "waiting" action queue, and profile). Without automated coverage, a future
 * change could accidentally reintroduce role-specific tabs or a sidebar
 * without being caught.
 *
 * ## Roles under test
 * - EMPLOYEE    (magic.employee@example.com)    — default unprivileged user
 * - MANAGER     (magic.manager@example.com)     — trip manager role
 * - FINANCE     (magic.finance@example.com)     — finance / approval role
 * - ADMIN       (magic.admin@example.com)       — top role visible in prod
 * - SUPER_ADMIN (magic.superadmin@example.com)  — seeded test-only super role
 *
 * ## Assertions (per role)
 * 1. The text "ການເດີນທາງ" (trips tab label) is visible.
 * 2. The text "ລໍຖ້າ"      (waiting tab label) is visible.
 * 3. The text "ໂປຣໄຟລ໌"   (profile tab label) is visible.
 * 4. The tab bar contains exactly 3 tab items (role="tab") — no extras.
 * 5. No sidebar or drawer is present (no element with role="navigation"
 *    other than the bottom tab bar itself).
 *
 * ## testIDs (from _layout.tsx)
 * The tabs do not have explicit testIDs; assertions use ARIA role + text.
 * filter-chip-all confirms the TripsScreen has fully mounted before asserting
 * the tab bar.
 *
 * Run locally:
 *   METRO_PORT=8082 pnpm --filter @workspace/expense-tracker-mobile test:e2e \
 *     --grep "tab-navigation"
 */

const TRIPS_TAB_LABEL = t.nav.tabTrips;
const WAITING_TAB_LABEL = t.nav.tabPending;
const PROFILE_TAB_LABEL = t.nav.tabProfile;

/**
 * Navigate to the Expo home screen and wait until the TripsScreen has mounted.
 */
async function gotoHome(page: Page): Promise<void> {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("filter-chip-all")).toBeVisible({
    timeout: 20_000,
  });
}

/**
 * Assert that the bottom tab bar contains exactly the three expected tabs and
 * nothing else. Works for both EMPLOYEE and privileged roles.
 */
async function assertThreeTabs(page: Page): Promise<void> {
  // All three tab labels must be visible.
  await expect(page.getByText(TRIPS_TAB_LABEL).first()).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByText(WAITING_TAB_LABEL).first()).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByText(PROFILE_TAB_LABEL).first()).toBeVisible({
    timeout: 10_000,
  });

  // The tab bar renders each screen as role="tab" on web (expo-router).
  // There must be exactly 3 — no more, no less.
  const tabs = page.locator('[role="tab"]');
  await expect(tabs).toHaveCount(3, { timeout: 10_000 });

  // No sidebar or drawer: there must not be an element with role="navigation"
  // that is NOT the tab bar (expo-router wraps the tab bar in role="tablist",
  // not role="navigation", so any "navigation" landmark would be an extra).
  await expect(page.locator('[role="navigation"]')).toHaveCount(0, {
    timeout: 5_000,
  });
}

// ---------------------------------------------------------------------------
// EMPLOYEE role
// ---------------------------------------------------------------------------

describeMetroOnly(
  "Tab navigation — EMPLOYEE sees exactly 3 tabs",
  (ctx) => {
    void ctx; // token unused; we only need the signed-in page context
    test("bottom tab bar has ການເດີນທາງ, ລໍຖ້າ and ໂປຣໄຟລ໌ — no extras", async ({
      page,
    }) => {
      await gotoHome(page);
      await assertThreeTabs(page);
    });
  },
  // Uses the default EMPLOYEE email (magic.employee@example.com).
);

// ---------------------------------------------------------------------------
// MANAGER role
// ---------------------------------------------------------------------------

describeMetroOnly(
  "Tab navigation — MANAGER sees exactly 3 tabs",
  (ctx) => {
    void ctx;
    test("bottom tab bar has ການເດີນທາງ, ລໍຖ້າ and ໂປຣໄຟລ໌ — no extras", async ({
      page,
    }) => {
      await gotoHome(page);
      await assertThreeTabs(page);
    });
  },
  { email: "magic.manager@example.com" },
);

// ---------------------------------------------------------------------------
// FINANCE role
// ---------------------------------------------------------------------------

describeMetroOnly(
  "Tab navigation — FINANCE sees exactly 3 tabs",
  (ctx) => {
    void ctx;
    test("bottom tab bar has ການເດີນທາງ, ລໍຖ້າ and ໂປຣໄຟລ໌ — no extras", async ({
      page,
    }) => {
      await gotoHome(page);
      await assertThreeTabs(page);
    });
  },
  { email: "magic.finance@example.com" },
);

// ---------------------------------------------------------------------------
// ADMIN role
// ---------------------------------------------------------------------------

describeMetroOnly(
  "Tab navigation — ADMIN sees exactly 3 tabs",
  (ctx) => {
    void ctx;
    test("bottom tab bar has ການເດີນທາງ, ລໍຖ້າ and ໂປຣໄຟລ໌ — no extras", async ({
      page,
    }) => {
      await gotoHome(page);
      await assertThreeTabs(page);
    });
  },
  { email: "magic.admin@example.com" },
);

// ---------------------------------------------------------------------------
// SUPER_ADMIN role
// ---------------------------------------------------------------------------

describeMetroOnly(
  "Tab navigation — SUPER_ADMIN sees exactly 3 tabs",
  (ctx) => {
    void ctx;
    test("bottom tab bar has ການເດີນທາງ, ລໍຖ້າ and ໂປຣໄຟລ໌ — no extras", async ({
      page,
    }) => {
      await gotoHome(page);
      await assertThreeTabs(page);
    });
  },
  { email: "magic.superadmin@example.com" },
);
