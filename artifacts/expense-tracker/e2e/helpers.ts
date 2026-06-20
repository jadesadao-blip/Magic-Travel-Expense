import { expect, type Page } from "@playwright/test";
import { todayString } from "@workspace/dates";

/**
 * Returns an ISO-8601 date string offset from today by `daysFromToday`.
 *
 * Uses `todayString()` (local-timezone date) as the base to avoid the UTC
 * off-by-one-day bug: `new Date()` in UTC-negative timezones can return
 * tomorrow's UTC date during the final hours of the local day.
 */
export function toIso(daysFromToday: number): string {
  const [y, m, d] = todayString().split("-").map(Number);
  const dt = new Date(y, m - 1, d + daysFromToday);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}T00:00:00.000Z`;
}

/**
 * Make an authenticated same-origin API call from inside the signed-in page.
 *
 * Runs via `page.evaluate` so the request inherits the browser session's
 * cookies/headers — this is the correct way to call the API as the logged-in
 * user in Playwright tests without having to manage auth tokens separately.
 */
export async function apiFetch<T>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: T | null }> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const res = await fetch(`/api${path}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      let json: unknown = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }
      return { status: res.status, json } as { status: number; json: T | null };
    },
    { method, path, body },
  );
}

/**
 * Create a trip via the API and return its id, name, and current page URL.
 *
 * Options:
 *   - `prefix`     Trip name prefix (default `"E2E Trip"`). Timestamp is
 *                  appended so each run produces a unique name.
 *   - `categories` Budget categories to create (default: one ອາຫານ category
 *                  with 5 000 000 LAK).
 *   - `navigate`   When `true` (default) the function navigates `page` to the
 *                  new trip's detail page and waits for its heading to appear.
 *                  Set to `false` when the caller manages navigation itself.
 */
export async function createTrip(
  page: Page,
  options: {
    prefix?: string;
    categories?: Array<{ categoryName: string; allocatedAmount: number }>;
    navigate?: boolean;
  } = {},
): Promise<{ tripId: number; tripName: string; url: string }> {
  const {
    prefix = "E2E Trip",
    categories = [{ categoryName: "ອາຫານ", allocatedAmount: 5_000_000 }],
    navigate = true,
  } = options;

  const tripName = `${prefix} ${Date.now()}`;
  const res = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Vientiane",
    startDate: toIso(-10),
    endDate: toIso(10),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories,
  });
  expect(res.status).toBe(201);
  const tripId = res.json!.id;

  if (navigate) {
    await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: tripName })).toBeVisible();
  }

  return { tripId, tripName, url: page.url() };
}

/**
 * Opens the add-expense modal by clicking the global FAB (`fab-add-expense-global`).
 *
 * WHY THIS HELPER EXISTS
 * ----------------------
 * The trip detail page also renders a status-gated add button (`btn-add-expense`)
 * that is only present when `trip.status === "ACTIVE"`.  Trips created via the
 * API start in **DRAFT** status, so clicking that button in e2e tests produces a
 * confusing timeout that manifests as a "page.evaluate: Target page, context or
 * browser has been closed" error in the `finally` cleanup block — not at the
 * actual line that failed.  The global FAB (`fab-add-expense-global`) is always
 * rendered on the trip detail page regardless of trip status, making it the safe
 * choice for all automated tests.
 *
 * Always prefer this helper (or `addExpenseViaFab`) over any inline
 * `getByTestId("btn-add-expense")` call in e2e specs.
 */
export async function openAddExpenseModal(page: Page): Promise<void> {
  await page.getByTestId("fab-add-expense-global").click();
  await expect(page.getByTestId("button-save-expense")).toBeVisible();
}

/**
 * Adds a standard (no-receipt) expense via the global FAB on the trip detail
 * page that is already open in `page`.
 *
 * Fills `description` and `amount`, picks a budget category, saves, and waits
 * for the modal to close.
 *
 * @param categoryText - Optional exact category name to select (e.g. "ອາຫານ").
 *   When the trip contains an advance-cash category ("ເງິນແຮ" / "V.*") you
 *   MUST pass a non-advance-cash name here — picking the advance-cash option
 *   opens a sub-category picker that prevents the form from saving with a
 *   simple click.  When omitted the first available option is selected, which
 *   preserves backward compatibility for trips with only regular categories.
 *
 * Uses `fab-add-expense-global` (not `btn-add-expense`) so the helper works for
 * trips in any status — see `openAddExpenseModal` for the full explanation.
 */
export async function addExpenseViaFab(
  page: Page,
  description: string,
  amount: string,
  categoryText?: string,
): Promise<void> {
  await openAddExpenseModal(page);

  await page.getByTestId("input-description").fill(description);
  await page.getByTestId("input-amount").fill(amount);

  await page.getByTestId("select-category").click();
  if (categoryText) {
    await page.getByRole("option", { name: categoryText }).click();
  } else {
    await page.getByRole("option").first().click();
  }

  await page.getByTestId("button-save-expense").click();
  await expect(page.getByTestId("button-save-expense")).toBeHidden({
    timeout: 20_000,
  });
}
