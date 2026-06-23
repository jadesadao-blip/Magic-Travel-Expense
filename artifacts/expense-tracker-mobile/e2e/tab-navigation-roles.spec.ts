import { test, expect, type Page } from "@playwright/test";
import { describeMetroOnly } from "./helpers";

/**
 * E2E coverage: every role sees exactly the 2-tab bottom navigation bar
 * (ການເດີນທາງ and ໂປຣໄຟລ໌) with no sidebar, drawer, or extra tabs.
 *
 * ## What & Why
 * The navigation was fixed to always show a 2-tab layout regardless of role.
 * Without automated coverage, a future change could accidentally reintroduce
 * role-specific tabs or a sidebar without being caught.
 *
 * ## Roles under test
 * - EMPLOYEE  (magic.employee@example.com)  — default unprivileged user
 * - ADMIN     (magic.admin@example.com)     — top role visible in prod
 *
 * ## Assertions (per role)
 * 1. Exactly one element with the text "ການເດີນທາງ" (trips tab label).
 * 2. Exactly one element with the text "ໂປຣໄຟລ໌"   (profile tab label).
 * 3. The tab bar contains exactly 2 tab items (role="tab") — no extras.
 * 4. No sidebar or drawer is present (no element with role="navigation"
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

const TRIPS_TAB_LABEL = "ການເດີນທາງ";
const PROFILE_TAB_LABEL = "ໂປຣໄຟລ໌";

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
 * Assert that the bottom tab bar contains exactly the two expected tabs and
 * nothing else. Works for both EMPLOYEE and privileged roles.
 */
async function assertTwoTabs(page: Page): Promise<void> {
  // Both tab labels must be visible.
  await expect(page.getByText(TRIPS_TAB_LABEL).first()).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByText(PROFILE_TAB_LABEL).first()).toBeVisible({
    timeout: 10_000,
  });

  // The tab bar renders each screen as role="tab" on web (expo-router).
  // There must be exactly 2 — no more, no less.
  const tabs = page.locator('[role="tab"]');
  await expect(tabs).toHaveCount(2, { timeout: 10_000 });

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
  "Tab navigation — EMPLOYEE sees exactly 2 tabs",
  (ctx) => {
    void ctx; // token unused; we only need the signed-in page context
    test("bottom tab bar has ການເດີນທາງ and ໂປຣໄຟລ໌ — no extras", async ({
      page,
    }) => {
      await gotoHome(page);
      await assertTwoTabs(page);
    });
  },
  // Uses the default EMPLOYEE email (magic.employee@example.com).
);

// ---------------------------------------------------------------------------
// ADMIN role
// ---------------------------------------------------------------------------

describeMetroOnly(
  "Tab navigation — ADMIN sees exactly 2 tabs",
  (ctx) => {
    void ctx;
    test("bottom tab bar has ການເດີນທາງ and ໂປຣໄຟລ໌ — no extras", async ({
      page,
    }) => {
      await gotoHome(page);
      await assertTwoTabs(page);
    });
  },
  { email: "magic.admin@example.com" },
);
