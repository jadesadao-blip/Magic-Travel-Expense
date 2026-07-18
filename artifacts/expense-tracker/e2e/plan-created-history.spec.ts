import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import * as os from "os";
import { createRequire } from "module";
import { signInAs } from "./session";
import { apiFetch, toIso } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage: the "plan created" entry in the Status History section.
 *
 * Verifies against the REAL API that:
 *   1. A freshly created trip renders its creation history row first, labelled
 *      with the i18n plan-created label ("ສ້າງແຜນ (<status>)" via
 *      t.tripDetail.planCreated) — never a hardcoded literal.
 *   2. As the trip walks through the full approval flow
 *      (DRAFT → ACTIVE → SUBMITTED → APPROVED (via the UI approve button)
 *      → CLEARED), the creation entry stays FIRST in the list and every
 *      transition row appears after it.
 *   3. Legacy trips with NO trip_status_history rows (created before the
 *      creation-row convention existed) render the synthesized creation entry
 *      (client-side id -1) with the plan-created label and the owner's name.
 *
 * Auth: magic.admin@example.com (ADMIN — owner, manager and finance in one,
 * so it can drive every transition and see the history card).
 *
 * The legacy scenario is simulated by deleting the trip's history rows
 * directly in the dev database (there is deliberately no API to do this) via
 * the `pg` client that ships with lib/db.
 */

const ADMIN_EMAIL = "magic.admin@example.com";

const STORAGE_STATE_PATH = path.join(
  os.tmpdir(),
  "plan-created-history-clerk-state.json",
);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function ensureProfileComplete(page: Page): Promise<void> {
  const res = await apiFetch(page, "PATCH", "/me", {
    fullName: "ທົດສອບ ຜູ້ດູແລ",
    department: "HR and Administration",
  });
  expect(res.status, "Profile update should succeed").toBe(200);
}

/** Creates a DRAFT trip owned by the signed-in ADMIN and returns its id. */
async function createDraftTrip(page: Page): Promise<number> {
  const res = await apiFetch<{ id: number }>(page, "POST", "/trips", {
    tripName: `PlanCreated E2E ${Date.now()}`,
    destination: "Vientiane",
    startDate: toIso(-5),
    endDate: toIso(5),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [{ categoryName: "ອາຫານ", allocatedAmount: 5_000_000 }],
  });
  expect(res.status, "Create trip should return 201").toBe(201);
  return res.json!.id;
}

/**
 * Deletes all trip_status_history rows for a trip directly in the dev DB,
 * simulating a legacy trip created before creation rows were recorded.
 * Uses lib/db's own `pg` dependency (the e2e package doesn't depend on pg).
 */
async function wipeStatusHistory(tripId: number): Promise<void> {
  const libDbRequire = createRequire(
    path.resolve(process.cwd(), "../../lib/db/package.json"),
  );
  // `pg` is not a dependency of this package (only lib/db's), so no type
  // declarations are visible here — declare the minimal surface we use.
  const { Client } = libDbRequire("pg") as {
    Client: new (config: { connectionString?: string }) => {
      connect(): Promise<void>;
      query(sql: string, params: unknown[]): Promise<unknown>;
      end(): Promise<void>;
    };
  };
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("DELETE FROM trip_status_history WHERE trip_id = $1", [
      tripId,
    ]);
  } finally {
    await client.end();
  }
}

/**
 * Navigates to the trip detail page and waits until it has actually rendered
 * (status badge visible).  The very first load after a fresh storage-state
 * context can intermittently stall on Clerk session hydration and leave the
 * app on a blank loading state — one reload recovers it, so retry once
 * instead of letting a 45 s locator timeout fail the whole spec.
 */
async function gotoTripDetail(page: Page, tripId: number): Promise<void> {
  await page.goto(`/trips/${tripId}`, { waitUntil: "domcontentloaded" });
  const badge = page.getByTestId("trip-status-badge");
  try {
    await expect(badge).toBeVisible({ timeout: 20_000 });
  } catch {
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(
      badge,
      "Trip detail page should render after one reload",
    ).toBeVisible({ timeout: 30_000 });
  }
}

/** All rendered history rows, in DOM (ascending createdAt) order. */
function historyItems(page: Page) {
  return page
    .getByTestId("trip-status-history")
    .locator('[data-testid^="history-item-"]');
}

/**
 * Asserts the FIRST history row is the creation entry rendered with the
 * catalog plan-created label for the given initial status.
 */
async function expectCreationRowFirst(page: Page, initialStatus: string) {
  const first = historyItems(page).first();
  await expect(
    first,
    "Status history should render at least one row",
  ).toBeVisible({ timeout: 45_000 });
  await expect(
    first,
    `First history row should be the plan-created entry (${initialStatus})`,
  ).toContainText(t.tripDetail.planCreated(t.status.badge[initialStatus]));
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

test.describe("Plan-created status history entry", () => {
  test.use({ storageState: STORAGE_STATE_PATH });

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const page = await context.newPage();
    await signInAs(page, ADMIN_EMAIL);
    await context.storageState({ path: STORAGE_STATE_PATH });
    await context.close();
  });

  test("creation entry renders first and stays first through submit → approve → clear", async ({
    page,
  }) => {
    await ensureProfileComplete(page);
    const tripId = await createDraftTrip(page);

    try {
      // ── 1. Fresh DRAFT trip: creation row is the only entry ──
      await gotoTripDetail(page, tripId);
      await expectCreationRowFirst(page, "DRAFT");
      await expect(
        historyItems(page),
        "A fresh trip should have exactly one (creation) history row",
      ).toHaveCount(1);

      // ── 2. Walk to SUBMITTED via the API (owner transitions) ──
      for (const status of ["ACTIVE", "SUBMITTED"] as const) {
        const res = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
          status,
        });
        expect(res.status, `${status} transition should succeed`).toBe(200);
      }

      // ── 3. Approve through the real UI button ──
      await gotoTripDetail(page, tripId);
      await page
        .getByTestId("btn-approve-trip")
        .click({ timeout: 45_000 });
      await expect(
        page
          .getByTestId("trip-status-badge")
          .filter({ hasText: t.status.badge.APPROVED }),
        "Status badge should show APPROVED after UI approval",
      ).toBeVisible({ timeout: 45_000 });

      // Creation entry still first; the three transitions follow it.
      await expectCreationRowFirst(page, "DRAFT");
      await expect(
        historyItems(page),
        "History should now hold creation + 3 transition rows",
      ).toHaveCount(4, { timeout: 15_000 });
      await expect(
        historyItems(page).last(),
        "Newest row should be the approval transition",
      ).toContainText(t.status.badge.APPROVED);

      // ── 4. Clear via the API (finance transition; zero balance → CASH only) ──
      const clearRes = await apiFetch(page, "POST", `/trips/${tripId}/status`, {
        status: "CLEARED",
        paymentMethod: "CASH",
      });
      expect(clearRes.status, "CLEARED transition should succeed").toBe(200);

      await gotoTripDetail(page, tripId);
      await expectCreationRowFirst(page, "DRAFT");
      await expect(
        historyItems(page),
        "History should hold creation + 4 transition rows after clearing",
      ).toHaveCount(5, { timeout: 15_000 });
      await expect(
        historyItems(page).last(),
        "Newest row should be the clearing transition",
      ).toContainText(t.status.badge.CLEARED);
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });

  test("legacy trip with no history rows renders the synthesized creation entry", async ({
    page,
  }) => {
    await ensureProfileComplete(page);
    const tripId = await createDraftTrip(page);

    try {
      // Simulate a legacy trip: remove its history rows directly in the DB.
      await wipeStatusHistory(tripId);

      await gotoTripDetail(page, tripId);

      // The synthesized entry uses the client-side sentinel id -1.
      const synthesized = page.getByTestId("history-item--1");
      await expect(
        synthesized,
        "Synthesized creation entry should render for a history-less trip",
      ).toBeVisible({ timeout: 45_000 });
      await expect(
        synthesized,
        "Synthesized entry should use the plan-created label with the trip's current status",
      ).toContainText(t.tripDetail.planCreated(t.status.badge.DRAFT));

      // It is the one and only row, and it carries the owner's name.
      await expect(historyItems(page)).toHaveCount(1);
      await expect(
        synthesized,
        "Synthesized entry should show the owner's name",
      ).toContainText("ທົດສອບ ຜູ້ດູແລ"); // i18n-data
    } finally {
      await apiFetch(page, "DELETE", `/trips/${tripId}`);
    }
  });
});
