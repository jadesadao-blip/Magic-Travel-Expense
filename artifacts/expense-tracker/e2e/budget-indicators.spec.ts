import { test, expect, type Page } from "@playwright/test";
import { signInAs } from "./session";

/**
 * E2E coverage for the budget indicator widgets on the trip detail timeline:
 *
 *   - Status dot color (data-testid="day-status-dot-{n}")
 *   - Remaining / over amount text (data-testid="day-remaining-{n}")
 *   - Mini progress bar fill width (data-testid="day-budget-bar-fill-{n}")
 *
 * Strategy
 * --------
 * A fresh 3-day trip is created via the API so the total budget maps cleanly
 * to a known daily budget (3,000,000 LAK / 3 days = 1,000,000 LAK/day).
 * Three expenses are then seeded — one per day — to produce each status tier:
 *
 *   Day 1 — 500,000 LAK  (50 %)  → good    → bg-emerald-500
 *   Day 2 — 900,000 LAK  (90 %)  → warning → bg-amber-500
 *   Day 3 — 1,200,000 LAK (120%) → over    → bg-destructive
 *
 * Auth uses the backend-ticket path (signInAs) to bypass Clerk's
 * needs_client_trust guard in headless automation.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

const TOTAL_BUDGET = 3_000_000;
const DAILY_BUDGET = 1_000_000;

const DAY_AMOUNTS = [500_000, 900_000, 1_200_000] as const;

function toUtcDateOnly(daysFromToday: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString().split("T")[0];
}

function toUtcIso(daysFromToday: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

async function apiFetch<T>(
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

async function createTrip(page: Page): Promise<number> {
  const tripName = `Budget Indicator E2E ${Date.now()}`;
  const res = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName,
    destination: "Vientiane",
    startDate: toUtcIso(0),
    endDate: toUtcIso(2),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [{ categoryName: "ທົດສອບ", allocatedAmount: TOTAL_BUDGET }],
  });
  expect(res.status).toBe(201);
  return res.json!.id;
}

async function seedExpenses(page: Page, tripId: number): Promise<void> {
  for (let i = 0; i < 3; i++) {
    const res = await apiFetch(page, "POST", `/trips/${tripId}/expenses`, {
      expenseDate: toUtcDateOnly(i),
      description: `Day ${i + 1} expense`,
      amountPaid: DAY_AMOUNTS[i],
      currency: "LAK",
      exchangeRate: 1,
    });
    expect(res.status).toBe(201);
  }
}

test(
  "budget status dots show the correct color class for under-budget, warning, and over-budget days",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);

    const tripId = await createTrip(page);

    try {
      await seedExpenses(page, tripId);

      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await expect(page.getByTestId("day-status-dot-1")).toBeVisible({
        timeout: 20_000,
      });

      // Day 1: 500K / 1M = 50 % → good → emerald dot
      await expect(page.getByTestId("day-status-dot-1")).toHaveClass(
        /bg-emerald-500/,
      );

      // Day 2: 900K / 1M = 90 % → warning → amber dot
      await expect(page.getByTestId("day-status-dot-2")).toHaveClass(
        /bg-amber-500/,
      );

      // Day 3: 1.2M / 1M = 120 % → over → destructive dot
      await expect(page.getByTestId("day-status-dot-3")).toHaveClass(
        /bg-destructive/,
      );
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  },
);

test(
  "remaining amount text matches the expected LAK value for each spend tier",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);

    const tripId = await createTrip(page);

    try {
      await seedExpenses(page, tripId);

      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await expect(page.getByTestId("day-status-dot-1")).toBeVisible({
        timeout: 20_000,
      });

      // Day 1: DAILY_BUDGET - 500K = 500K remaining → formatMoneyCompact → "500K₭"
      await expect(page.getByTestId("day-remaining-1")).toContainText("500K₭");

      // Day 2: DAILY_BUDGET - 900K = 100K remaining → "100K₭"
      await expect(page.getByTestId("day-remaining-2")).toContainText("100K₭");

      // Day 3: DAILY_BUDGET - 1.2M = -200K → abs value displayed → "200K₭"
      await expect(page.getByTestId("day-remaining-3")).toContainText("200K₭");
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  },
);

test(
  "mini progress bar fill width is proportional to daily spend and caps at 100 % when over budget",
  async ({ page }) => {
    await signInAs(page, EMPLOYEE_EMAIL);

    const tripId = await createTrip(page);

    try {
      await seedExpenses(page, tripId);

      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await expect(page.getByTestId("day-status-dot-1")).toBeVisible({
        timeout: 20_000,
      });

      // Day 1: 500K / 1M = 50 %
      await expect(
        page.getByTestId("day-budget-bar-fill-1"),
      ).toHaveAttribute("style", /width: 50%/);

      // Day 2: 900K / 1M = 90 %
      await expect(
        page.getByTestId("day-budget-bar-fill-2"),
      ).toHaveAttribute("style", /width: 90%/);

      // Day 3: 1.2M / 1M = 120 %, capped at 100 %
      await expect(
        page.getByTestId("day-budget-bar-fill-3"),
      ).toHaveAttribute("style", /width: 100%/);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  },
);

test(
  "all three budget indicator types agree on the same seeded data in one pass",
  async ({ page }) => {
    test.setTimeout(120_000);

    await signInAs(page, EMPLOYEE_EMAIL);

    const tripId = await createTrip(page);

    try {
      await seedExpenses(page, tripId);

      await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });

      await expect(page.getByTestId("day-status-dot-1")).toBeVisible({
        timeout: 20_000,
      });

      // ── Day 1 — good (50 %) ──────────────────────────────────────────────
      await expect(page.getByTestId("day-status-dot-1")).toHaveClass(
        /bg-emerald-500/,
      );
      await expect(page.getByTestId("day-remaining-1")).toContainText("500K₭");
      await expect(
        page.getByTestId("day-budget-bar-fill-1"),
      ).toHaveAttribute("style", /width: 50%/);

      // ── Day 2 — warning (90 %) ───────────────────────────────────────────
      await expect(page.getByTestId("day-status-dot-2")).toHaveClass(
        /bg-amber-500/,
      );
      await expect(page.getByTestId("day-remaining-2")).toContainText("100K₭");
      await expect(
        page.getByTestId("day-budget-bar-fill-2"),
      ).toHaveAttribute("style", /width: 90%/);

      // ── Day 3 — over budget (120 %) ──────────────────────────────────────
      await expect(page.getByTestId("day-status-dot-3")).toHaveClass(
        /bg-destructive/,
      );
      await expect(page.getByTestId("day-remaining-3")).toContainText("200K₭");
      await expect(
        page.getByTestId("day-budget-bar-fill-3"),
      ).toHaveAttribute("style", /width: 100%/);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  },
);
