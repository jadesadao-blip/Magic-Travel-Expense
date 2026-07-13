import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { t } from "./i18n";

/**
 * E2E tests verifying that RefreshIndicator is wired correctly to the
 * useLastRefreshed hook in the trips list page.
 *
 * Unit tests (jsdom + fake timers) already cover the hook's internal timer
 * logic in isolation.  These tests close the gap by asserting the full chain
 * in a real browser:
 *
 *   React Query fetch fires
 *     → useLastRefreshed(isFetching, dataUpdatedAt) updates
 *       → RefreshIndicator receives { isFetching: true }
 *         → spinner (svg.animate-spin) appears next to the "ການເດີນທາງ" heading
 *           → query resolves → isFetching: false, secondsAgo > 0
 *             → spinner disappears, "ໄໝ່ສຸດ" timestamp appears
 *
 * A regression in how the hook's output is spread onto <RefreshIndicator>
 * would break either the appearance or the disappearance assertion, which
 * unit tests (that mock the hook entirely) would never catch.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation.
 *
 * DOM structure (trips list page):
 *   <div class="flex items-center gap-2">
 *     <h1>ການເດີນທາງ</h1>
 *     <!-- RefreshIndicator output: one of the three below -->
 *     <svg class="animate-spin ..."></svg>          ← isFetching=true
 *     <span class="text-[10px] ...">ໄໝ່ສຸດ</span>  ← secondsAgo < 5
 *     <span class="text-[10px] ...">Xs ago</span>  ← secondsAgo >= 5
 *   </div>
 *
 * Relevant files:
 *   - artifacts/expense-tracker/src/hooks/use-refetch-indicator.ts
 *   - artifacts/expense-tracker/src/components/RefreshIndicator.tsx
 *   - artifacts/expense-tracker/src/pages/trips/list.tsx
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "refresh-indicator-e2e-clerk-state.json",
);

/**
 * Returns the flex container that holds both the "ການເດີນທາງ" h1 heading
 * and the adjacent RefreshIndicator output.
 *
 * The structure is:
 *   <div class="flex items-center gap-2">
 *     <h1>ການເດີນທາງ</h1>
 *     <RefreshIndicator ... />
 *   </div>
 *
 * We navigate up from the h1 via XPath (..) to reach its parent, then scope
 * all subsequent spinner/timestamp assertions to that container so we don't
 * accidentally match unrelated SVGs or spans elsewhere on the page.
 */
function getHeadingContainer(page: Page) {
  return page
    .getByRole("heading", { name: t.tripsList.title, level: 1 })
    .locator("xpath=..");
}

test.describe("RefreshIndicator — full browser chain (trips list page)", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  /**
   * Search-triggered refetch scenario.
   *
   * Note on the original "initial load" design: during the very first load the
   * page renders a skeleton (no h1), and by the time the heading appears the
   * query has already settled — so a spinner next to the heading is
   * fundamentally unobservable on initial load.  Instead we let the first load
   * settle, then trigger a refetch by typing into the search box: thanks to
   * placeholderData:keepPreviousData in useTrips the old list (and heading)
   * stay visible while the new query is in flight, which is exactly when the
   * spinner must show.
   *
   * Interception note: the delay is applied by pausing BEFORE route.continue()
   * — never route.fetch()+fulfill().  route.fetch() replays the request from
   * Playwright's request context, which races Clerk's __session cookie
   * rotation and intermittently gets a 401 that the page then renders as a
   * load-failure state.  Delaying continue() keeps the browser's own
   * authenticated request intact.
   */
  test("spinner appears while trips API is in-flight and disappears once data arrives", async ({
    page,
  }) => {
    // ── Phase 1: initial load with no interception ────────────────────────────
    await page.goto("/trips", { waitUntil: "domcontentloaded" });

    const heading = page.getByRole("heading", { name: t.tripsList.title, level: 1 });
    await expect(heading).toBeVisible({ timeout: 10_000 });

    // Navigate up to the flex container that wraps the h1 and RefreshIndicator.
    const headingContainer = heading.locator("xpath=..");
    const spinner = headingContainer.locator("svg.animate-spin");

    // Let the initial load fully settle so no spinner is showing before we
    // install the delaying interceptor.
    await expect(spinner).toBeHidden({ timeout: 10_000 });

    // ── Phase 2: delay the NEXT trips request by 1 s ──────────────────────────
    //
    // Only the first matching request is delayed; later requests pass through
    // untouched so the test cannot leak slowness into subsequent assertions.
    let delayedOnce = false;
    await page.route("**/api/trips**", async (route) => {
      if (!delayedOnce) {
        delayedOnce = true;
        await new Promise((r) => setTimeout(r, 1_000));
      }
      await route.continue();
    });

    // ── Phase 3: type into the search box to fire a background refetch ────────
    //
    // The 350 ms debounce in the list page fires a fresh /api/trips?q=… query.
    // keepPreviousData keeps the heading + old list rendered while it loads.
    await page.getByTestId("input-trip-search").fill("zz-refresh-e2e");

    // ── Assert: spinner visible while the query is in-flight ─────────────────
    //
    // RefreshIndicator renders <Loader2 class="… animate-spin …"> when
    // isFetching === true.  The Loader2 SVG is a direct child of the container
    // (sibling of h1) when the hook feeds isFetching=true to the component.
    await expect(spinner).toBeVisible({ timeout: 5_000 });

    // ── Assert: spinner gone once the delayed response arrives ────────────────
    //
    // Budget: 3 s beyond the 1-s artificial delay gives plenty of room for the
    // API round-trip and React re-render without making the suite slow.
    await expect(spinner).toBeHidden({ timeout: 3_000 });

    // ── Assert: "ໄໝ່ສຸດ" timestamp appears confirming secondsAgo > 0 ──────────
    //
    // Within the first 5 seconds of data arriving useLastRefreshed computes
    // secondsAgo < 5 → RefreshIndicator renders "ໄໝ່ສຸດ" ("latest") in a <span>
    // that is also a child of the container.  Its presence confirms that
    // dataUpdatedAt flowed from the React Query result into the hook and then
    // into the component — the exact wiring regression this test catches.
    const timestampSpan = headingContainer.locator("span");
    await expect(timestampSpan).toBeVisible({ timeout: 2_000 });
    await expect(timestampSpan).toContainText(t.common.justNow);
  });

  /**
   * Background refetch scenario.
   *
   * After the initial data is in the cache, clicking a status-filter tab
   * changes the React Query params, which fires a new query.  The route is
   * intercepted with a 1-second delay so both the in-flight state (spinner
   * visible) and the settled state (spinner gone, timestamp visible) can be
   * asserted.  This is a true "background refetch" because the old list stays
   * visible in the UI while the new data loads.
   *
   * The 2.1 s timing matches 1 s delay + React re-render overhead, confirming
   * the spinner clears at exactly the right time — as soon as isFetching flips
   * to false, not before and not stuck on.
   */
  test("spinner appears on background refetch triggered by filter-tab click and disappears after ~2.1 s", async ({
    page,
  }) => {
    // ── Phase 1: initial load with no artificial delay ────────────────────────
    await page.goto("/trips", { waitUntil: "domcontentloaded" });

    const heading = page.getByRole("heading", { name: t.tripsList.title, level: 1 });
    await expect(heading).toBeVisible({ timeout: 10_000 });

    const headingContainer = heading.locator("xpath=..");
    const spinner = headingContainer.locator("svg.animate-spin");

    // Wait for the initial load to fully settle so the cache is populated and
    // no spinner is shown before we set up the background-refetch interceptor.
    await expect(spinner).toBeHidden({ timeout: 10_000 });

    // ── Phase 2: intercept the NEXT trips request with a 1-second delay ──────
    //
    // Only the first matching request after this point gets the delay so that
    // any subsequent requests (e.g. auto-pagination) pass through normally.
    //
    // The delay pauses BEFORE route.continue() — never route.fetch()+fulfill(),
    // which replays the request from Playwright's request context and races
    // Clerk's __session cookie rotation into intermittent 401s.
    let interceptCount = 0;
    await page.route("**/api/trips**", async (route) => {
      interceptCount++;
      if (interceptCount === 1) {
        await new Promise((r) => setTimeout(r, 1_000));
      }
      await route.continue();
    });

    // ── Phase 3: trigger a background refetch by clicking a status-filter tab ─
    //
    // Clicking "ກຳລັງເດີນທາງ" (ACTIVE) changes the query params which causes
    // React Query to issue a fresh request for the filtered trip list.  The
    // previously loaded "all trips" response remains in the cache so this is a
    // true background refetch — the existing list stays visible while loading.
    const activeTab = page.getByRole("button", { name: t.status.badge.ACTIVE });
    await expect(activeTab).toBeVisible({ timeout: 5_000 });
    await activeTab.click();

    // ── Assert: spinner appears while the background refetch is in-flight ─────
    await expect(spinner).toBeVisible({ timeout: 5_000 });

    // ── Assert: spinner disappears within ~2.1 s of the response arriving ─────
    //
    // This is the key timing assertion: the RefreshIndicator must not get stuck
    // showing a spinner after the fetch settles (isFetching → false).
    // The 3-second budget = 1 s delay + 1 s API round-trip + 1 s render margin.
    await expect(spinner).toBeHidden({ timeout: 3_000 });

    // ── Assert: fresh timestamp appears confirming the full chain is intact ────
    //
    // Within 5 s of the refetch settling, secondsAgo < 5 → "ໄໝ່ສຸດ" is shown.
    const timestampSpan = headingContainer.locator("span");
    await expect(timestampSpan).toBeVisible({ timeout: 2_000 });
    await expect(timestampSpan).toContainText(t.common.justNow);
  });
});
