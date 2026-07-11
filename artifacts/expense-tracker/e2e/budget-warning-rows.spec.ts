import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import * as fs from "fs";
import { signInAs } from "./session";
import { todayString } from "@workspace/dates";
import { t } from "./i18n";

/**
 * E2E coverage for the per-participant budget-warning rows rendered in the
 * destructive toast after an expense creation or edit.
 *
 * The `budgetWarning.rows` field is populated when a trip has multiple budget
 * categories that share the same `categoryName` but have distinct `subItem`
 * values (e.g. one row per participant).  When the GROUP total exceeds the
 * combined allocation, the API returns individual overage rows for each
 * sub-item that is itself over its own allocation.
 *
 * The toast renders each row as:
 *   • {subItem}: ໃຊ້ {actual} / ງົບ {allocated} (+{pct}%)
 *
 * IMPORTANT — displayCategories deduplication:
 * ExpenseEntryModal's `displayCategories` memo filters out duplicate
 * categoryNames (keeps only the FIRST occurrence per name).  When two budget
 * categories share the same `categoryName` (which is how per-participant rows
 * are modelled), the picker only shows ONE option for that name, and it always
 * resolves to the first category created (category A, SUB_ITEM_A).  This is
 * why all UI-driven expenses in these tests land on category A, while category
 * B's spending is seeded via the API directly.
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * needs_client_trust guard in headless automation.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "budget-warning-rows-clerk-state.json",
);

const CATEGORY_NAME = "ຄ່ານ້ຳມັນ";
const SUB_ITEM_A = "ສົມໃຈ";
const SUB_ITEM_B = "ບົວຄຳ";
const PER_ROW_BUDGET = 80_000;
const TOAST_TITLE = t.modalExpense.overBudgetTitle(CATEGORY_NAME);

/** Regex-escape arbitrary catalog text so it can be embedded in a RegExp. */
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The "used" label that prefixes the budget-warning summary/row lines, sourced
 * from the catalog template so the wording stays in lockstep with the UI.
 * `overBudgetSummary("§", "", 0)` → "ໃຊ້ § / ງົບ  (+0%)" → "ໃຊ້".
 */
const USED_LABEL = escapeRe(
  t.modalExpense.overBudgetSummary("\u0000", "", 0).split("\u0000")[0].trim(),
);

function toUtcIso(daysFromToday: number): string {
  const [y, m, d] = todayString().split("-").map(Number);
  const dt = new Date(y, m - 1, d + daysFromToday);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}T00:00:00.000Z`;
}

async function apiFetch<T>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: T | null }> {
  const response = await page.request.fetch(`/api${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    data: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json: T | null = null;
  try {
    json = (await response.json()) as T;
  } catch {
    json = null;
  }
  return { status: response.status(), json };
}

/**
 * Create a trip with two budget categories sharing the same `categoryName` but
 * distinct `subItem` values.  Returns the tripId and both category IDs so that
 * pre-seeding expenses via the API is straightforward.
 */
async function createTripWithSubItemCategories(page: Page): Promise<{
  tripId: number;
  categoryIdA: number;
  categoryIdB: number;
}> {
  const tripName = `Budget Warning Rows E2E ${Date.now()}`;
  const res = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Vientiane",
    startDate: toUtcIso(-5),
    endDate: toUtcIso(5),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [
      { categoryName: CATEGORY_NAME, subItem: SUB_ITEM_A, allocatedAmount: PER_ROW_BUDGET },
      { categoryName: CATEGORY_NAME, subItem: SUB_ITEM_B, allocatedAmount: PER_ROW_BUDGET },
    ],
  });
  expect(res.status).toBe(201);
  const tripId = res.json!.id;

  const detail = await apiFetch<{
    categories: Array<{ id: number; categoryName: string; subItem: string | null }>;
  }>(page, "GET", `/trips/${tripId}`);
  expect(detail.status).toBe(200);
  const cats = detail.json!.categories.filter((c) => c.categoryName === CATEGORY_NAME);
  expect(cats.length).toBe(2);

  const catA = cats.find((c) => c.subItem === SUB_ITEM_A);
  const catB = cats.find((c) => c.subItem === SUB_ITEM_B);
  expect(catA).toBeDefined();
  expect(catB).toBeDefined();

  return { tripId, categoryIdA: catA!.id, categoryIdB: catB!.id };
}

test.describe("Budget warning rows (per-participant breakdown)", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    // Reset any leftover state file from a previous run so the fresh context
    // doesn't inherit an already-signed-in session.  Without this, Playwright's
    // test.use({ storageState }) causes browser.newContext() to load the old
    // cookies and Clerk rejects the ticket with "already signed in".
    fs.writeFileSync(STORAGE_STATE_PATH, JSON.stringify({ cookies: [], origins: [] }));

    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await signInAs(page, EMPLOYEE_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test(
    "POST new expense: per-participant overage rows show subItem, actual, allocated and overage%",
    async ({ page }) => {
      // Navigate before any apiFetch call — page.evaluate requires a valid origin,
      // not about:blank (see metro-e2e-skip pattern in project memory).
      await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

      const { tripId, categoryIdA } = await createTripWithSubItemCategories(page);

      try {
        // Pre-seed 90,000 for SUB_ITEM_A (categoryIdA) via the API.
        // After this: A=90,000 actual (>80,000 individual budget), group=90,000 (<160,000 combined).
        const seedRes = await apiFetch<{ id: number }>(
          page,
          "POST",
          `/trips/${tripId}/expenses`,
          {
            description: "Pre-seeded fuel A",
            amountPaid: 90_000,
            currency: "LAK",
            exchangeRate: 1,
            expenseDate: toUtcIso(0),
            categoryId: categoryIdA,
          },
        );
        expect(seedRes.status).toBe(201);

        // Navigate to the trip and add a second expense through the UI.
        // displayCategories deduplicates by name → only ONE "ຄ່ານ້ຳMmm" option in the
        // picker, always resolving to category A (the first created).
        // After submit: A=190,000 actual; group=190,000 > 160,000 combined → warning fires.
        //
        // Expected SUB_ITEM_A row values:
        //   actualLak=190,000  allocatedLak=80,000
        //   overage=110,000    overagePercent=Math.round(110000/80000 * 10000)/100 = 137.5
        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
        await expect(page.getByTestId("fab-add-expense-global")).toBeVisible({
          timeout: 45_000,
        });
        await page.getByTestId("fab-add-expense-global").click();
        await expect(page.getByTestId("button-save-expense")).toBeVisible({
          timeout: 10_000,
        });

        await page.getByTestId("select-category").click();
        await page.getByRole("option", { name: CATEGORY_NAME }).first().click();

        await page.getByTestId("input-amount").fill("100000");
        await page.getByTestId("input-description").fill("Over-budget fuel via UI");
        await page.getByTestId("button-save-expense").click();

        await expect(page.getByTestId("button-save-expense")).toBeHidden({
          timeout: 45_000,
        });

        // 1. The destructive budget-warning toast title must appear.
        await expect(
          page.getByText(TOAST_TITLE, { exact: true }).first(),
        ).toBeVisible({ timeout: 10_000 });

        // 2. The group-level summary line must show the combined actual (190,000),
        //    combined allocation (160,000), and the group overage percent (18.75%).
        //    Format: "ໃຊ້ {actual} / ງົB {allocated} (+{pct}%)"
        await expect(
          page.getByText(new RegExp(`${USED_LABEL}.*190,000.*160,000.*\\+18\\.75%`)).first(),
        ).toBeVisible({ timeout: 5_000 });

        // 3. The per-participant row for SUB_ITEM_A must display all four fields:
        //    subItem name, actual amount (190,000), allocated amount (80,000),
        //    and individual overage percent (+137.5%).
        //    Format: "• {subItem}: ໃຊ້ {actual} / ງົB {allocated} (+{pct}%)"
        await expect(
          page.getByText(
            new RegExp(`• ${SUB_ITEM_A}:.*190,000.*80,000.*\\+137\\.5%`),
          ).first(),
        ).toBeVisible({ timeout: 5_000 });

        // SUB_ITEM_B has 0 actual (<80,000 alloc), so its row must NOT appear.
        await expect(
          page.getByText(new RegExp(`• ${SUB_ITEM_B}:`)),
        ).toBeHidden({ timeout: 3_000 });
      } finally {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      }
    },
  );

  test(
    "PATCH edit expense: per-participant rows for all over-budget sub-items show correct values",
    async ({ page }) => {
      await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

      const { tripId, categoryIdA, categoryIdB } = await createTripWithSubItemCategories(page);

      try {
        // Pre-seed 90,000 for SUB_ITEM_B via API.
        // After this: B=90,000 actual (>80,000 individual budget); group=90,000 (<160,000).
        const seedRes = await apiFetch<{ id: number }>(
          page,
          "POST",
          `/trips/${tripId}/expenses`,
          {
            description: "Pre-seeded fuel B",
            amountPaid: 90_000,
            currency: "LAK",
            exchangeRate: 1,
            expenseDate: toUtcIso(0),
            categoryId: categoryIdB,
          },
        );
        expect(seedRes.status).toBe(201);

        // Add a SMALL expense for SUB_ITEM_A via UI (picker always resolves to A).
        // Group total = 90k + 50k = 140k < 160k → no budget warning fires yet.
        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
        await expect(page.getByTestId("fab-add-expense-global")).toBeVisible({
          timeout: 45_000,
        });
        await page.getByTestId("fab-add-expense-global").click();
        await expect(page.getByTestId("button-save-expense")).toBeVisible({
          timeout: 10_000,
        });

        await page.getByTestId("select-category").click();
        await page.getByRole("option", { name: CATEGORY_NAME }).first().click();

        await page.getByTestId("input-amount").fill("50000");
        await page.getByTestId("input-description").fill("Under-budget fuel A");
        await page.getByTestId("button-save-expense").click();

        await expect(page.getByTestId("button-save-expense")).toBeHidden({
          timeout: 45_000,
        });

        // Confirm no warning appeared after the under-budget create.
        await expect(
          page.getByText(TOAST_TITLE, { exact: true }),
        ).toBeHidden({ timeout: 5_000 });

        // Fetch the expense ID created in the UI step (the one that isn't the seed).
        const timeline = await apiFetch<
          Array<{ expenses: Array<{ id: number }> }>
        >(page, "GET", `/trips/${tripId}/timeline`);
        expect(timeline.status).toBe(200);
        const allExpenses = timeline.json!.flatMap((d) => d.expenses);
        const newExpense = allExpenses.find(
          (e) => e.id !== seedRes.json!.id,
        );
        expect(newExpense, "newly created expense must exist in timeline").toBeTruthy();
        const expenseId = newExpense!.id;

        // Open the edit modal for that expense and bump the amount to 100,000.
        // After save: A=100,000 (>80k), B=90,000 (>80k), group=190,000 (>160k) → warning.
        //
        // Expected row values:
        //   SUB_ITEM_A: actual=100,000  alloc=80,000  pct=25%    (sorted first, higher pct)
        //   SUB_ITEM_B: actual=90,000   alloc=80,000  pct=12.5%
        await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
        await page.getByTestId(`expense-row-${expenseId}`).click();

        // Row click opens the read-only detail view first; click the pencil
        // button to switch into edit mode.
        const editButton = page.getByTestId("button-edit-expense");
        await expect(editButton).toBeVisible();
        await editButton.click();

        await expect(page.getByText(t.modalEdit.editTitle)).toBeVisible({
          timeout: 10_000,
        });

        await page.getByTestId("input-amount").fill("100000");
        await page.getByTestId("button-save-expense").click();

        await expect(page.getByTestId("button-save-expense")).toBeHidden({
          timeout: 45_000,
        });

        // 1. Destructive toast title must appear.
        await expect(
          page.getByText(TOAST_TITLE, { exact: true }).first(),
        ).toBeVisible({ timeout: 10_000 });

        // 2. SUB_ITEM_A row: actual=100,000 / alloc=80,000 / +25%
        await expect(
          page.getByText(
            new RegExp(`• ${SUB_ITEM_A}:.*100,000.*80,000.*\\+25%`),
          ).first(),
        ).toBeVisible({ timeout: 5_000 });

        // 3. SUB_ITEM_B row: actual=90,000 / alloc=80,000 / +12.5%
        await expect(
          page.getByText(
            new RegExp(`• ${SUB_ITEM_B}:.*90,000.*80,000.*\\+12\\.5%`),
          ).first(),
        ).toBeVisible({ timeout: 5_000 });
      } finally {
        await apiFetch(page, "DELETE", `/trips/${tripId}`);
      }
    },
  );
});
