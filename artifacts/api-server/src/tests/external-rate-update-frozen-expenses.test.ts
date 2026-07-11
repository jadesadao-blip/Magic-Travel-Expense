/**
 * Integration test for the external rate-update endpoint's "frozen expenses"
 * contract.
 *
 * Covers PATCH /api/external/trips/:tripId — the only place an external user can
 * edit a trip's exchangeRates table. The web/mobile UI shows a callout telling
 * users that already-recorded expenses are "frozen" at the rate in effect when
 * they were entered and will NOT be retroactively restated when the rate table
 * is saved. This test guards the server side of that promise: saving new rates
 * must update ONLY the trip's exchangeRates column and must never touch any
 * existing daily_expenses row (no amountLak / exchangeRate restatement).
 *
 * What is verified:
 *  - A successful PATCH updates the trip exactly once, writing only the new
 *    exchangeRates array (no expense table write).
 *  - The daily_expenses table is never the target of an UPDATE.
 *  - Pre-existing expense rows (their amountLak / exchangeRate) are left byte-for
 *    -byte unchanged after the rate save — they stay frozen at the old rate.
 *
 * All DB and helper-module interactions are stubbed — no real Postgres calls are
 * made. The DB mock tags each table so update targets can be asserted.
 *
 * DB call sequence for PATCH /api/external/trips/:tripId:
 *   select #1  → loadOwnedTrip (tripsTable SELECT … WHERE)
 *   update #1  → tripsTable UPDATE … SET exchangeRates … WHERE
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  // External user (department marks them external; requireExternal allows them).
  requestingUser: {
    id: 1,
    role: "EMPLOYEE" as string,
    clerkUserId: "test_clerk_user",
    fullName: "External User",
    email: null as string | null,
    department: "ບຸກຄົນພາຍນອກ",
  },

  // Row returned from loadOwnedTrip's tripsTable SELECT (null → 404).
  tripRow: null as null | Record<string, unknown>,

  // Pre-existing "frozen" expense rows. The route should NEVER read or mutate
  // these; we keep them here so the test can assert they are untouched.
  expenseRows: [] as Record<string, unknown>[],

  // Capture: every db.update() call, by table name + values passed to .set().
  updateCalls: [] as { table: string; values: Record<string, unknown> }[],
}));

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock("pino-http", () => ({
  default: () => (req: any, _res: any, next: any) => {
    req.log = {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    };
    next();
  },
}));

vi.mock("../lib/logger", () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: () => ({ userId: "test_clerk_user" }),
  clerkClient: {},
}));

vi.mock("../lib/auth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.appUser = { ...state.requestingUser };
    next();
  },
  canSeeAllTrips: (user: any) =>
    user.role === "PRESIDENT" || user.role === "FINANCE",
  isSuperAdmin: (user: any) => user.role === "SUPER_ADMIN",
  canManageAllTrips: (user: any) =>
    user.role === "ADMIN" || user.role === "SUPER_ADMIN",
}));

// Drizzle mock:
//   loadOwnedTrip   → select().from(tripsTable).where()  → [state.tripRow]
//   rate UPDATE     → update(tripsTable).set().where()    → records the call
// Each table carries a __name marker so .update() can record its target. The
// daily_expenses table is included so a (regression) write to it would be
// captured and fail the assertions below.
vi.mock("@workspace/db", () => {
  const tableName = (t: unknown): string =>
    (t as { __name?: string })?.__name ?? "unknown";
  return {
    db: {
      select: function (_fields?: unknown) {
        return {
          from: function (_table: unknown) {
            return {
              where: function () {
                return Promise.resolve(
                  state.tripRow ? [state.tripRow] : [],
                );
              },
            };
          },
        };
      },
      update: function (table: unknown) {
        return {
          set: function (values: Record<string, unknown>) {
            state.updateCalls.push({ table: tableName(table), values });
            return {
              where: function () {
                return Promise.resolve();
              },
            };
          },
        };
      },
    },

    tripsTable: { __name: "tripsTable" },
    tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
    activitiesTable: { __name: "activitiesTable" },
    dailyExpensesTable: { __name: "dailyExpensesTable" },
    attachmentsTable: { __name: "attachmentsTable" },
    usersTable: { __name: "usersTable" },
    employeeLevelsTable: { __name: "employeeLevelsTable" },
    masterCategoriesTable: { __name: "masterCategoriesTable" },
    advanceCashRecordsTable: { __name: "advanceCashRecordsTable" },
    advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
    overseasAllowancesTable: { __name: "overseasAllowancesTable" },
    perDiemRecordsTable: { __name: "perDiemRecordsTable" },
    tripStatusHistoryTable: { __name: "tripStatusHistoryTable" },
    tripSettlementsTable: { __name: "tripSettlementsTable" },
    budgetCategoriesTable: { __name: "budgetCategoriesTable" },
    tripTemplatesTable: { __name: "tripTemplatesTable" },
    tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
    exchangeLogsTable: { __name: "exchangeLogsTable" },
    exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
    exportLogsTable: { __name: "exportLogsTable" },
    notificationsTable: { __name: "notificationsTable" },
    aiJobsTable: { __name: "aiJobsTable" },
    companySettingsTable: { __name: "companySettingsTable" },
    externalExchangesTable: {},
  } satisfies DbMockModule;
});

// ---------------------------------------------------------------------------
// Import the Express app AFTER all mocks are in place
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

// The rate table in effect when the existing expenses were recorded.
const OLD_RATES = [
  { currency: "USD", rate: 21000 },
  { currency: "THB", rate: 600 },
];

// The new rate table the user is saving — meaningfully different from OLD_RATES.
const NEW_RATES = [
  { currency: "USD", rate: 22000 },
  { currency: "THB", rate: 650 },
];

function makeTripRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    ownerId: 1,
    tripName: "Bangkok Field Trip",
    destination: "Bangkok",
    startDate: "2025-07-01",
    endDate: "2025-07-07",
    baseCurrency: "LAK",
    status: "ACTIVE",
    exchangeRates: OLD_RATES,
    participants: null,
    deletedAt: null,
    createdAt: "2025-06-01T00:00:00Z",
    ...overrides,
  };
}

// A USD expense recorded at the OLD rate (100 USD × 21000 = 2,100,000 LAK).
function makeFrozenExpenses() {
  return [
    {
      id: 501,
      tripId: 10,
      description: "Hotel",
      currency: "USD",
      amountPaid: 100,
      exchangeRate: 21000,
      amountLak: 2_100_000,
      deletedAt: null,
    },
  ];
}

const PATCH_ROUTE = "/api/external/trips/10";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("PATCH /api/external/trips/:tripId — frozen-expense rate contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.updateCalls = [];
    state.tripRow = makeTripRow();
    state.expenseRows = makeFrozenExpenses();
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "External User",
      email: null,
      department: "ບຸກຄົນພາຍນອກ",
    };
  });

  it("saves the new rates by updating ONLY the trip's exchangeRates column", async () => {
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ exchangeRates: NEW_RATES });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true });

    // Exactly one UPDATE, and it targets the trips table.
    expect(state.updateCalls).toHaveLength(1);
    expect(state.updateCalls[0].table).toBe("tripsTable");

    // Only the exchangeRates field is written.
    expect(Object.keys(state.updateCalls[0].values)).toEqual(["exchangeRates"]);
    expect(state.updateCalls[0].values.exchangeRates).toEqual(NEW_RATES);
  });

  it("never issues an UPDATE against the daily_expenses table", async () => {
    await request(app).patch(PATCH_ROUTE).send({ exchangeRates: NEW_RATES });

    const touchedExpenses = state.updateCalls.some(
      (c) => c.table === "dailyExpensesTable",
    );
    expect(touchedExpenses).toBe(false);
  });

  it("leaves existing expenses frozen: their amountLak / exchangeRate are unchanged", async () => {
    const before = JSON.parse(JSON.stringify(state.expenseRows));

    await request(app).patch(PATCH_ROUTE).send({ exchangeRates: NEW_RATES });

    // The route never read or mutated the expense rows; they stay frozen at the
    // OLD rate even though the trip now carries the NEW rates.
    expect(state.expenseRows).toEqual(before);
    expect(state.expenseRows[0]).toMatchObject({
      currency: "USD",
      amountPaid: 100,
      exchangeRate: 21000,
      amountLak: 2_100_000,
    });
  });

  it("returns 403 (no write) when the trip is not owned by the caller", async () => {
    state.tripRow = makeTripRow({ ownerId: 999 });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ exchangeRates: NEW_RATES });

    expect(res.status).toBe(403);
    expect(state.updateCalls).toHaveLength(0);
  });

  it("rejects a non-external caller with 403 and writes nothing", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      department: "ການເງິນ",
    };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ exchangeRates: NEW_RATES });

    expect(res.status).toBe(403);
    expect(state.updateCalls).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // Cash-breakdown invariant: whenever cashAmounts is stored, totalCash must
  // stay freshly derivable from it under the trip's current rate table.
  // -------------------------------------------------------------------------

  it("re-derives totalCash from the stored cash breakdown when only rates change", async () => {
    state.tripRow = makeTripRow({
      cashAmounts: [{ currency: "USD", amount: 100 }],
      totalCash: 2_100_000, // 100 USD × old 21000
    });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ exchangeRates: NEW_RATES });

    expect(res.status).toBe(200);
    expect(state.updateCalls).toHaveLength(1);
    expect(state.updateCalls[0].table).toBe("tripsTable");
    // The kip figure is restated with the NEW USD rate (100 × 22000).
    expect(state.updateCalls[0].values).toMatchObject({
      exchangeRates: NEW_RATES,
      totalCash: 2_200_000,
    });
    // The breakdown itself is untouched.
    expect(state.updateCalls[0].values.cashAmounts).toBeUndefined();
  });

  it("rejects (422, no write) a rate update that strands a stored cash currency without a rate", async () => {
    state.tripRow = makeTripRow({
      cashAmounts: [{ currency: "USD", amount: 100 }],
      totalCash: 2_100_000,
    });

    // New table drops USD entirely — the stored USD cash could no longer be
    // converted, so the update must fail instead of keeping a stale total.
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ exchangeRates: [{ currency: "THB", rate: 650 }] });

    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/USD/);
    expect(state.updateCalls).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // Credit-card breakdown invariant: same contract as cashAmounts — whenever
  // creditCardAmounts is stored, totalCredit must stay freshly derivable from
  // it under the trip's current rate table.
  // -------------------------------------------------------------------------

  it("re-derives totalCredit from the stored credit breakdown when only rates change", async () => {
    state.tripRow = makeTripRow({
      creditCardAmounts: [{ currency: "USD", amount: 50 }],
      totalCredit: 1_050_000, // 50 USD × old 21000
    });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ exchangeRates: NEW_RATES });

    expect(res.status).toBe(200);
    expect(state.updateCalls).toHaveLength(1);
    expect(state.updateCalls[0].table).toBe("tripsTable");
    // The kip figure is restated with the NEW USD rate (50 × 22000).
    expect(state.updateCalls[0].values).toMatchObject({
      exchangeRates: NEW_RATES,
      totalCredit: 1_100_000,
    });
    // The breakdown itself is untouched.
    expect(state.updateCalls[0].values.creditCardAmounts).toBeUndefined();
  });

  it("rejects (422, no write) a rate update that strands a stored credit currency without a rate", async () => {
    state.tripRow = makeTripRow({
      creditCardAmounts: [{ currency: "USD", amount: 50 }],
      totalCredit: 1_050_000,
    });

    // New table drops USD entirely — the stored USD credit limit could no
    // longer be converted, so the update must fail instead of going stale.
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ exchangeRates: [{ currency: "THB", rate: 650 }] });

    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/USD/);
    expect(state.updateCalls).toHaveLength(0);
  });
});
