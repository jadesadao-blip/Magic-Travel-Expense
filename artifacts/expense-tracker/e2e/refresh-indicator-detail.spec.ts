import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { signInAs } from "./session";
import { apiFetch, createTrip, addExpenseViaFab } from "./helpers";
import { t } from "./i18n";

/**
 * E2E test for the trip *detail* page's refresh indicators — the companion to
 * refresh-indicator.spec.ts (which covers the trips *list* page).
 *
 * The detail page wires TWO independent hooks off the same trip query:
 *
 *   1. useLastRefreshed(isFetchingTrip, tripUpdatedAt) → <RefreshIndicator>
 *      Renders a spinner (svg.animate-spin) while the trip query is in-flight,
 *      then a "ໄໝ່ສຸດ"/"Xs ago" timestamp once it settles.  The list-page test
 *      already exercises this hook, so here it is only used as the in-flight
 *      signal.
 *
 *   2. useRefetchIndicator(isFetchingTrip, isLoadingTrip) → justRefetched
 *      THIS is the hook under test.  It returns `false` normally and flips to
 *      `true` for exactly 2 seconds *after* a background refetch settles
 *      (prevFetching && !isFetching).  Its value drives the emerald "updated"
 *      dot in the page header:
 *
 *        <span aria-label="ອັບເດດໃໝ່"
 *              class="… transition-opacity duration-700
 *                     ${justRefetched ? 'opacity-100' : 'opacity-0'}" />
 *
 *      The dot is always in the DOM (only its opacity class toggles), so
 *      Playwright's toBeVisible() can't observe the change — we assert on the
 *      opacity-100 / opacity-0 class instead.
 *
 * Why this matters: useRefetchIndicator is distinct from useLastRefreshed and
 * is not covered anywhere else.  A regression in its 2-second timer, or in how
 * justRefetched flows into the dot's className, would silently leave the
 * "updated" pulse either stuck on or never appearing.  Unit tests mock the hook
 * entirely, so only a real browser run catches the full chain:
 *
 *   edit an expense → trip query invalidated → background refetch
 *     → isFetchingTrip true  → spinner shows (useLastRefreshed)
 *       → refetch settles    → justRefetched=true → dot gets opacity-100
 *         → 2 s timer fires  → justRefetched=false → dot gets opacity-0
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * `needs_client_trust` guard in headless automation; a single sign-in is saved
 * as a storageState snapshot and reused by the test.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "refresh-indicator-detail-e2e-clerk-state.json",
);

const TRIP_CATEGORIES = [
  { categoryName: "ອາຫານ", allocatedAmount: 2_000_000 },
];

/**
 * Create one expense on `tripId` through the UI and return its id (read back
 * from the timeline API).  Mirrors the helper in edit-expense.spec.ts.
 */
async function createExpenseViaUi(
  page: Page,
  tripId: number,
  description: string,
  amount = "100000",
): Promise<number> {
  await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
  await addExpenseViaFab(page, description, amount);

  const timeline = await apiFetch<
    Array<{ expenses: Array<{ id: number }> }>
  >(page, "GET", `/trips/${tripId}/timeline`);
  expect(timeline.status).toBe(200);
  const expenses = timeline.json!.flatMap((d) => d.expenses);
  expect(expenses.length).toBeGreaterThan(0);
  return expenses[0].id;
}

/**
 * The budget/ledger section header on the detail page:
 *   <div class="flex items-center gap-2 …">
 *     <h3>ສ່ວນທຸລະກຳ</h3>
 *     <RefreshIndicator {...tripRefresh} />   ← spinner lives here while fetching
 *   </div>
 * We anchor on the heading and walk up to its parent so spinner assertions are
 * scoped to a stable container (other RefreshIndicators exist on the page).
 */
function getBudgetSectionHeader(page: Page) {
  return page.getByText(t.tripDetail.transactionSection, { exact: true }).locator("xpath=..");
}

test.describe("RefreshIndicator + useRefetchIndicator — trip detail page", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test("editing an expense shows the in-flight spinner, then flashes the 'updated' dot for ~2 s", async ({
    page,
  }) => {
    // Establish the app origin before any apiFetch: page.evaluate runs relative
    // fetch("/api/…") in the page context, which fails on about:blank.
    await page.goto("/trips", { waitUntil: "domcontentloaded" });

    const { tripId } = await createTrip(page, {
      prefix: "Refresh Detail E2E",
      categories: TRIP_CATEGORIES,
      navigate: false,
    });

    try {
      const expenseId = await createExpenseViaUi(
        page,
        tripId,
        "Refresh-indicator source expense",
      );

      // ── Phase 1: open the detail page and let it fully settle ───────────────
      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      const sectionHeader = getBudgetSectionHeader(page);
      await expect(sectionHeader).toBeVisible({ timeout: 10_000 });

      const spinner = sectionHeader.locator("svg.animate-spin");
      // Wait for the initial trip query to finish so no spinner is showing and
      // justRefetched is false before we trigger the background refetch.
      await expect(spinner).toBeHidden({ timeout: 10_000 });

      // The emerald "updated" dot exists in the DOM at all times; confirm it is
      // currently off (opacity-0) so the later opacity-100 assertion is meaningful.
      const updatedDot = page.getByLabel(t.tripDetail.newUpdate);
      await expect(updatedDot).toHaveClass(/opacity-0/);

      // ── Phase 2: delay the NEXT trip-detail GET so the in-flight state lasts ─
      //
      // Match only GET /api/trips/:id (and its query string) — NOT
      // /api/trips/:id/timeline or /summary — so the spinner that is bound to
      // the trip query (isFetchingTrip) stays visible long enough to assert.
      // The delay pauses BEFORE route.continue() — never route.fetch()+
      // fulfill(), which replays the request from Playwright's request
      // context and races Clerk's __session cookie rotation into
      // intermittent 401s (see refresh-indicator.spec.ts).
      let delayedOnce = false;
      await page.route(/\/api\/trips\/\d+(\?.*)?$/, async (route) => {
        if (!delayedOnce && route.request().method() === "GET") {
          delayedOnce = true;
          await new Promise((r) => setTimeout(r, 1_000));
        }
        await route.continue();
      });

      // ── Phase 3: edit the expense, which invalidates the trip query ──────────
      //
      // EditExpenseModal.onSuccess calls invalidateQueries(getGetTripQueryKey),
      // which triggers the background refetch that drives both indicators.
      await page.getByTestId(`expense-row-${expenseId}`).click();

      // Row click opens the read-only detail view first; click the pencil
      // button to switch into edit mode.
      const editButton = page.getByTestId("button-edit-expense");
      await expect(editButton).toBeVisible();
      await editButton.click();

      await expect(page.getByText(t.modalEdit.editTitle)).toBeVisible();

      const saveButton = page.getByTestId("button-save-expense");
      await expect(saveButton).toBeVisible();
      await page.getByTestId("input-amount").fill("150000");
      await saveButton.click();

      // Modal closes once the update mutation resolves; the invalidation-driven
      // trip refetch (delayed 1 s in Phase 2) starts right after.
      await expect(saveButton).toBeHidden({ timeout: 45_000 });

      // ── Assert: spinner appears while the trip refetch is in-flight ──────────
      await expect(spinner).toBeVisible({ timeout: 5_000 });

      // ── Assert: spinner clears once the refetch settles ─────────────────────
      // Budget: 1 s artificial delay + round-trip + render margin.
      await expect(spinner).toBeHidden({ timeout: 5_000 });

      // ── Assert: useRefetchIndicator flips justRefetched=true → dot lights up ─
      // The dot's class changes to opacity-100 the moment the refetch settles.
      await expect(updatedDot).toHaveClass(/opacity-100/, { timeout: 3_000 });

      // ── Assert: the 2-second timer clears it back to opacity-0 ──────────────
      // This is the core regression guard: if the setTimeout(…, 2000) breaks or
      // the return value stops flowing into the className, the dot would stay
      // lit and this assertion would time out.  Budget = 2.1 s (the 2 s timer +
      // 0.1 s) plus a small render margin; a stuck-on dot fails well inside it.
      await expect(updatedDot).toHaveClass(/opacity-0/, { timeout: 2_500 });
    } finally {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});
