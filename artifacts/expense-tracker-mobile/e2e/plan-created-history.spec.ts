import { test, expect, type Page } from "@playwright/test";
import * as path from "path";
import { createRequire } from "module";
import { toIso, describeMetroOnly } from "./helpers";
import { t } from "./i18n";

/**
 * E2E coverage: the "plan created" entry in the trip detail Status History
 * section of the Expo mobile app (`app/(home)/trip/[id].tsx`).
 *
 * Mirrors the web suite's `plan-created-history.spec.ts` against the REAL API:
 *
 *   1. A freshly created trip renders its creation history row FIRST,
 *      labelled with the i18n plan-created label
 *      ("ສ້າງແຜນ (<status>)" via t.tripDetail.planCreated) — never a
 *      hardcoded literal.
 *   2. As the trip walks through the full approval flow
 *      (DRAFT → ACTIVE → SUBMITTED → APPROVED → CLEARED via the API), the
 *      creation entry stays FIRST and every transition row appears after it.
 *   3. Legacy trips with NO trip_status_history rows (created before the
 *      creation-row convention existed) render the synthesized creation
 *      entry (client-side sentinel id -1) with the plan-created label and
 *      the owner's name.
 *
 * Auth: magic.superadmin@example.com — SUPER_ADMIN satisfies both the
 * manager and finance gates, so it can force every transition via the API
 * without cross-account coordination (same pattern as
 * settlement-payment-details.spec.ts).
 *
 * The legacy scenario is simulated by deleting the trip's history rows
 * directly in the dev database (there is deliberately no API to do this)
 * via the `pg` client that ships with lib/db — same approach as the web
 * spec's wipeStatusHistory helper.
 *
 * testIDs used (app/(home)/trip/[id].tsx):
 *   trip-status-history — Status History card wrapper
 *   history-item-{id}   — one wrapper per rendered history row
 *                         (id -1 = synthesized creation entry)
 */

const SUPER_ADMIN_EMAIL = "magic.superadmin@example.com";

const API_ORIGIN =
  process.env.API_ORIGIN ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:5000");

// ---------------------------------------------------------------------------
// API helpers
// ---------------------------------------------------------------------------

async function apiJson<T>(
  token: string,
  method: string,
  apiPath: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(`${API_ORIGIN}${apiPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok)
    throw new Error(`${method} ${apiPath} failed: ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

/** Creates a DRAFT trip owned by the signed-in SUPER_ADMIN, returns its id. */
async function createDraftTrip(token: string): Promise<number> {
  const trip = await apiJson<{ id: number }>(token, "POST", "/api/trips", {
    tripName: `PlanCreated Mobile E2E ${Date.now()}`,
    destination: "Vientiane",
    startDate: toIso(-5),
    endDate: toIso(5),
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [{ categoryName: "ອາຫານ", allocatedAmount: 5_000_000 }],
  });
  expect(trip.id, "Created trip should have a numeric id").toBeTruthy();
  return trip.id;
}

async function deleteTrip(token: string, tripId: number): Promise<void> {
  await fetch(`${API_ORIGIN}/api/trips/${tripId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

/**
 * Deletes all trip_status_history rows for a trip directly in the dev DB,
 * simulating a legacy trip created before creation rows were recorded.
 * Uses lib/db's own `pg` dependency (this package doesn't depend on pg).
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

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------

/** Navigates to the trip detail screen and waits for the history card. */
async function gotoTripDetail(page: Page, tripId: number): Promise<void> {
  await page.goto(`/trip/${tripId}`, { waitUntil: "domcontentloaded" });
  await expect(
    page.getByTestId("trip-status-history"),
    "Status History card should render on the trip detail screen",
  ).toBeVisible({ timeout: 30_000 });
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
  ).toBeVisible({ timeout: 30_000 });
  await expect(
    first,
    `First history row should be the plan-created entry (${initialStatus})`,
  ).toContainText(
    t.tripDetail.planCreated(t.tripDetail.statusLabels[initialStatus]),
  );
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describeMetroOnly(
  "Plan-created status history entry — mobile",
  (ctx) => {
    test("creation entry renders first and stays first through submit → approve → clear", async ({
      page,
    }) => {
      const tripId = await createDraftTrip(ctx.token);

      try {
        // ── 1. Fresh DRAFT trip: creation row is the only entry ──
        await gotoTripDetail(page, tripId);
        await expectCreationRowFirst(page, "DRAFT");
        await expect(
          historyItems(page),
          "A fresh trip should have exactly one (creation) history row",
        ).toHaveCount(1);

        // ── 2. Walk the full approval flow via the API (SUPER_ADMIN can
        //       drive every transition; CLEARED needs a payment method) ──
        for (const status of ["ACTIVE", "SUBMITTED", "APPROVED"] as const) {
          await apiJson(ctx.token, "POST", `/api/trips/${tripId}/status`, {
            status,
          });
        }
        await apiJson(ctx.token, "POST", `/api/trips/${tripId}/status`, {
          status: "CLEARED",
          paymentMethod: "CASH",
        });

        // ── 3. Reload: creation entry still FIRST, transitions after it ──
        await gotoTripDetail(page, tripId);
        await expectCreationRowFirst(page, "DRAFT");
        await expect(
          historyItems(page),
          "History should hold creation + 4 transition rows after clearing",
        ).toHaveCount(5, { timeout: 15_000 });
        await expect(
          historyItems(page).last(),
          "Newest row should be the clearing transition",
        ).toContainText(t.tripDetail.statusLabels.CLEARED);
      } finally {
        await deleteTrip(ctx.token, tripId);
      }
    });

    test("legacy trip with no history rows renders the synthesized creation entry", async ({
      page,
    }) => {
      const tripId = await createDraftTrip(ctx.token);

      try {
        // The owner's display name, as the synthesized entry will render it.
        const trip = await apiJson<{ ownerName: string | null }>(
          ctx.token,
          "GET",
          `/api/trips/${tripId}`,
        );

        // Simulate a legacy trip: remove its history rows directly in the DB.
        await wipeStatusHistory(tripId);

        await gotoTripDetail(page, tripId);

        // The synthesized entry uses the client-side sentinel id -1.
        const synthesized = page.getByTestId("history-item--1");
        await expect(
          synthesized,
          "Synthesized creation entry should render for a history-less trip",
        ).toBeVisible({ timeout: 30_000 });
        await expect(
          synthesized,
          "Synthesized entry should use the plan-created label with the trip's current status",
        ).toContainText(
          t.tripDetail.planCreated(t.tripDetail.statusLabels.DRAFT),
        );

        // It is the one and only row, and it carries the owner's name.
        await expect(historyItems(page)).toHaveCount(1);
        if (trip.ownerName) {
          await expect(
            synthesized,
            "Synthesized entry should show the owner's name",
          ).toContainText(trip.ownerName);
        }
      } finally {
        await deleteTrip(ctx.token, tripId);
      }
    });
  },
  { email: SUPER_ADMIN_EMAIL },
);
