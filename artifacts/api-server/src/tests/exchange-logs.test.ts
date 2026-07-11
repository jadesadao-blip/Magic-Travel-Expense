/**
 * Integration tests for the exchange log CRUD endpoints.
 *
 * Covers:
 *   GET  /api/trips/:tripId/exchange-logs
 *        — returns logs DESC, includes summary by toCurrency
 *        — non-owner EMPLOYEE → 403
 *        — MANAGER / FINANCE can read
 *   POST /api/trips/:tripId/exchange-logs
 *        — valid body → 201 with log row
 *        — trip status != ACTIVE → 400
 *        — fromCurrency == toCurrency → 400
 *        — toAmount outside ±2% tolerance → 400
 *        — non-owner → 403
 *   PATCH /api/trips/:tripId/exchange-logs/:logId
 *        — valid partial update → 200 with updated row
 *        — trip status SUBMITTED → 400
 *        — cross-check failure → 400
 *        — non-owner → 403
 *        — unknown logId → 404
 *   DELETE /api/trips/:tripId/exchange-logs/:logId
 *        — owner on ACTIVE trip → 204
 *        — DRAFT status allowed
 *        — SUBMITTED status → 400
 *        — non-owner → 403
 *        — unknown logId → 404
 *
 * All DB interactions are stubbed. No real Postgres calls are made.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: { id: 1, role: "EMPLOYEE" as string },

  // What loadTripWithOwner returns (null → 404)
  tripRow: null as null | { trip: Record<string, unknown>; ownerName: string },

  // For GET: rows returned from the exchange logs SELECT
  logRows: [] as Record<string, unknown>[],

  // For POST: row returned from the exchange log INSERT RETURNING
  insertedLogRow: null as null | Record<string, unknown>,

  // For PATCH: existing log (select #2), and updated row (update returning)
  existingLogRow: null as null | Record<string, unknown>,
  updatedLogRow: null as null | Record<string, unknown>,

  // For DELETE: row returned by delete.returning()
  deletedRow: null as null | Record<string, unknown>,

  // Call counters
  selectCallCount: 0,
  insertCallCount: 0,
  updateCallCount: 0,
  deleteCallCount: 0,

  // Captured insert/update values for assertion
  capturedInsertValues: null as unknown,
  capturedUpdateValues: null as unknown,
}));

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock("pino-http", () => ({
  default: () => (req: any, _res: any, next: any) => {
    req.log = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
    next();
  },
}));

vi.mock("../lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: () => ({ userId: "test_clerk_user" }),
  clerkClient: {},
}));

vi.mock("../lib/auth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.appUser = {
      id: state.requestingUser.id,
      role: state.requestingUser.role,
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: null,
    };
    next();
  },
  canSeeAllTrips: (user: any) =>
    ["PRESIDENT", "FINANCE", "ADMIN", "SUPER_ADMIN"].includes(user.role),
  isSuperAdmin: (user: any) => user.role === "SUPER_ADMIN",
  canManageAllTrips: (user: any) =>
    user.role === "ADMIN" || user.role === "SUPER_ADMIN",
}));

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            innerJoin: function () {
              return {
                where: function () {
                  state.selectCallCount++;
                  // select #1 is always loadTripWithOwner (innerJoin path)
                  const result = state.tripRow ? [state.tripRow] : [];
                  return Promise.resolve(result);
                },
              };
            },
            where: function () {
              state.selectCallCount++;
              if (state.selectCallCount === 1) {
                // loadTripWithOwner (no innerJoin variant — shouldn't happen here)
                return Promise.resolve(state.tripRow ? [state.tripRow] : []);
              }
              // select #2: could be GET (.orderBy) or PATCH (.limit)
              return {
                // GET exchange logs — .where().orderBy()
                orderBy: (..._args: unknown[]) =>
                  Promise.resolve(state.logRows),
                // PATCH existing log lookup — .where().limit()
                limit: (_n: number) =>
                  Promise.resolve(state.existingLogRow ? [state.existingLogRow] : []),
              };
            },
          };
        },
      };
    },

    insert: function (_table: unknown) {
      return {
        values: function (values: unknown) {
          state.insertCallCount++;
          state.capturedInsertValues = values;
          return {
            returning: () =>
              Promise.resolve(state.insertedLogRow ? [state.insertedLogRow] : []),
          };
        },
      };
    },

    update: function (_table: unknown) {
      return {
        set: function (values: unknown) {
          state.updateCallCount++;
          state.capturedUpdateValues = values;
          return {
            where: function () {
              return {
                returning: () =>
                  Promise.resolve(state.updatedLogRow ? [state.updatedLogRow] : []),
              };
            },
          };
        },
      };
    },

    delete: function (_table: unknown) {
      return {
        where: function () {
          state.deleteCallCount++;
          return {
            returning: () =>
              Promise.resolve(state.deletedRow ? [state.deletedRow] : []),
          };
        },
      };
    },
  },

  tripsTable: {},
  usersTable: {},
  exchangeLogsTable: {},
  budgetCategoriesTable: {},
  activitiesTable: {},
  dailyExpensesTable: {},
  attachmentsTable: {},
  tripSettlementsTable: {},
  advanceCashRecordsTable: {},
  tripStatusHistoryTable: {},
  tripTemplatesTable: {},
  perDiemRecordsTable: {},
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
  exportLogsTable: { __name: "exportLogsTable" },
  notificationsTable: { __name: "notificationsTable" },
  aiJobsTable: { __name: "aiJobsTable" },
  companySettingsTable: { __name: "companySettingsTable" },
  externalExchangesTable: {},
} satisfies DbMockModule));

// ---------------------------------------------------------------------------
// Import app AFTER mocks
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeTripRow(ownerId = 1, status = "ACTIVE") {
  return {
    trip: {
      id: 10,
      ownerId,
      tripName: "Test Trip",
      destination: "Bangkok",
      startDate: "2025-06-01",
      endDate: "2025-06-10",
      baseCurrency: "LAK",
      status,
      exchangeRates: [],
      participants: [],
      approverId: null,
      advanceAmount: 0,
      noBillLimitLak: null,
      planEdited: false,
      perDiemEnabled: true,
      rejectionNote: null,
      deletedAt: null,
      deletedById: null,
      createdAt: "2025-06-01T00:00:00Z",
      updatedAt: "2025-06-01T00:00:00Z",
    },
    ownerName: "Alice",
  };
}

function makeLogRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    tripId: 10,
    exchangeDate: "2025-06-05",
    fromCurrency: "LAK",
    fromAmount: 1000000,
    toCurrency: "THB",
    toAmount: 2000,
    exchangeRate: 0.002,
    receiptUrl: null,
    notes: null,
    createdAt: "2025-06-05T09:00:00Z",
    ...overrides,
  };
}

const TRIP_ROUTE = "/api/trips/10/exchange-logs";
const LOG_ROUTE = "/api/trips/10/exchange-logs/7";

const VALID_POST_BODY = {
  exchangeDate: "2025-06-05",
  fromCurrency: "LAK",
  fromAmount: 1000000,
  toCurrency: "THB",
  toAmount: 2000,
  exchangeRate: 0.002,
};

// ---------------------------------------------------------------------------
// Test setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  state.requestingUser = { id: 1, role: "EMPLOYEE" };
  state.tripRow = null;
  state.logRows = [];
  state.insertedLogRow = null;
  state.existingLogRow = null;
  state.updatedLogRow = null;
  state.deletedRow = null;
  state.selectCallCount = 0;
  state.insertCallCount = 0;
  state.updateCallCount = 0;
  state.deleteCallCount = 0;
  state.capturedInsertValues = null;
  state.capturedUpdateValues = null;
});

// ---------------------------------------------------------------------------
// GET /trips/:tripId/exchange-logs
// ---------------------------------------------------------------------------

describe("GET /api/trips/:tripId/exchange-logs", () => {
  it("returns 200 with logs array and summary when owner requests", async () => {
    state.tripRow = makeTripRow(1);
    const log1 = makeLogRow({ toCurrency: "THB", toAmount: 2000, fromAmount: 1000000 });
    const log2 = makeLogRow({ id: 8, toCurrency: "THB", toAmount: 3000, fromAmount: 1500000, exchangeDate: "2025-06-04" });
    const log3 = makeLogRow({ id: 9, toCurrency: "USD", toAmount: 50, fromAmount: 900000, exchangeDate: "2025-06-03" });
    state.logRows = [log1, log2, log3];

    const res = await request(app).get(TRIP_ROUTE).set("Authorization", "Bearer test");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.logs)).toBe(true);
    expect(res.body.logs).toHaveLength(3);
    expect(Array.isArray(res.body.summary)).toBe(true);

    const thbSummary = res.body.summary.find((s: any) => s.toCurrency === "THB");
    expect(thbSummary).toBeDefined();
    expect(thbSummary.transactionCount).toBe(2);
    expect(thbSummary.totalToAmount).toBeCloseTo(5000);

    const usdSummary = res.body.summary.find((s: any) => s.toCurrency === "USD");
    expect(usdSummary).toBeDefined();
    expect(usdSummary.transactionCount).toBe(1);
  });

  it("returns 200 with empty logs and summary when no logs exist", async () => {
    state.tripRow = makeTripRow(1);
    state.logRows = [];

    const res = await request(app).get(TRIP_ROUTE).set("Authorization", "Bearer test");

    expect(res.status).toBe(200);
    expect(res.body.logs).toEqual([]);
    expect(res.body.summary).toEqual([]);
  });

  it("allows MANAGER to read logs for a trip they don't own", async () => {
    state.requestingUser = { id: 99, role: "MANAGER" };
    state.tripRow = makeTripRow(1);
    state.logRows = [makeLogRow()];

    const res = await request(app).get(TRIP_ROUTE).set("Authorization", "Bearer test");
    expect(res.status).toBe(200);
    expect(res.body.logs).toHaveLength(1);
  });

  it("allows FINANCE to read logs", async () => {
    state.requestingUser = { id: 99, role: "FINANCE" };
    state.tripRow = makeTripRow(1);
    state.logRows = [];

    const res = await request(app).get(TRIP_ROUTE).set("Authorization", "Bearer test");
    expect(res.status).toBe(200);
  });

  it("returns 403 for non-owner EMPLOYEE", async () => {
    state.requestingUser = { id: 99, role: "EMPLOYEE" };
    state.tripRow = makeTripRow(1);

    const res = await request(app).get(TRIP_ROUTE).set("Authorization", "Bearer test");
    expect(res.status).toBe(403);
  });

  it("returns 404 for unknown trip", async () => {
    state.tripRow = null;

    const res = await request(app).get(TRIP_ROUTE).set("Authorization", "Bearer test");
    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// POST /trips/:tripId/exchange-logs
// ---------------------------------------------------------------------------

describe("POST /api/trips/:tripId/exchange-logs", () => {
  it("creates a log and returns 201 for trip owner on ACTIVE trip", async () => {
    state.tripRow = makeTripRow(1, "ACTIVE");
    state.insertedLogRow = makeLogRow();

    const res = await request(app)
      .post(TRIP_ROUTE)
      .set("Authorization", "Bearer test")
      .send(VALID_POST_BODY);

    expect(res.status).toBe(201);
    expect(res.body.id).toBe(7);
    expect(state.capturedInsertValues).toMatchObject({
      tripId: 10,
      fromCurrency: "LAK",
      toCurrency: "THB",
    });
  });

  it("rejects when trip status is DRAFT (not ACTIVE)", async () => {
    state.tripRow = makeTripRow(1, "DRAFT");

    const res = await request(app)
      .post(TRIP_ROUTE)
      .set("Authorization", "Bearer test")
      .send(VALID_POST_BODY);

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/ACTIVE/);
  });

  it("rejects when trip status is SUBMITTED", async () => {
    state.tripRow = makeTripRow(1, "SUBMITTED");

    const res = await request(app)
      .post(TRIP_ROUTE)
      .set("Authorization", "Bearer test")
      .send(VALID_POST_BODY);

    expect(res.status).toBe(400);
  });

  it("rejects when fromCurrency equals toCurrency", async () => {
    state.tripRow = makeTripRow(1, "ACTIVE");

    const res = await request(app)
      .post(TRIP_ROUTE)
      .set("Authorization", "Bearer test")
      .send({ ...VALID_POST_BODY, fromCurrency: "THB", toCurrency: "THB" });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/fromCurrency/);
  });

  it("rejects when toAmount is outside ±2% of fromAmount × exchangeRate", async () => {
    state.tripRow = makeTripRow(1, "ACTIVE");

    const res = await request(app)
      .post(TRIP_ROUTE)
      .set("Authorization", "Bearer test")
      .send({
        ...VALID_POST_BODY,
        toAmount: 2100, // expected = 1000000 × 0.002 = 2000; 2100 is 5% off → reject
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/±2%|2%/);
  });

  it("accepts toAmount within ±2% tolerance", async () => {
    state.tripRow = makeTripRow(1, "ACTIVE");
    state.insertedLogRow = makeLogRow({ toAmount: 2010 });

    const res = await request(app)
      .post(TRIP_ROUTE)
      .set("Authorization", "Bearer test")
      .send({
        ...VALID_POST_BODY,
        toAmount: 2010, // 0.5% deviation — within tolerance
      });

    expect(res.status).toBe(201);
  });

  it("returns 403 for non-owner (even FINANCE)", async () => {
    state.requestingUser = { id: 99, role: "FINANCE" };
    state.tripRow = makeTripRow(1, "ACTIVE");

    const res = await request(app)
      .post(TRIP_ROUTE)
      .set("Authorization", "Bearer test")
      .send(VALID_POST_BODY);

    expect(res.status).toBe(403);
  });

  it("creates a log and returns 201 for an ADMIN who does not own the trip", async () => {
    state.requestingUser = { id: 99, role: "ADMIN" };
    state.tripRow = makeTripRow(1, "ACTIVE");
    state.insertedLogRow = makeLogRow();

    const res = await request(app)
      .post(TRIP_ROUTE)
      .set("Authorization", "Bearer test")
      .send(VALID_POST_BODY);

    expect(res.status).toBe(201);
  });

  it("rejects an ADMIN creating a log on a LOCKED (SUBMITTED) trip", async () => {
    state.requestingUser = { id: 99, role: "ADMIN" };
    state.tripRow = makeTripRow(1, "SUBMITTED");

    const res = await request(app)
      .post(TRIP_ROUTE)
      .set("Authorization", "Bearer test")
      .send(VALID_POST_BODY);

    expect(res.status).toBe(400);
  });

  it("allows a SUPER_ADMIN to create a log on a LOCKED (SUBMITTED) trip (lock bypass)", async () => {
    state.requestingUser = { id: 99, role: "SUPER_ADMIN" };
    state.tripRow = makeTripRow(1, "SUBMITTED");
    state.insertedLogRow = makeLogRow();

    const res = await request(app)
      .post(TRIP_ROUTE)
      .set("Authorization", "Bearer test")
      .send(VALID_POST_BODY);

    expect(res.status).toBe(201);
  });

  it("returns 404 for unknown trip", async () => {
    state.tripRow = null;

    const res = await request(app)
      .post(TRIP_ROUTE)
      .set("Authorization", "Bearer test")
      .send(VALID_POST_BODY);

    expect(res.status).toBe(404);
  });

  it("returns 400 for missing required fields", async () => {
    state.tripRow = makeTripRow(1, "ACTIVE");

    const res = await request(app)
      .post(TRIP_ROUTE)
      .set("Authorization", "Bearer test")
      .send({ fromCurrency: "LAK" }); // missing required fields

    expect(res.status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// PATCH /trips/:tripId/exchange-logs/:logId
// ---------------------------------------------------------------------------

describe("PATCH /api/trips/:tripId/exchange-logs/:logId", () => {
  it("updates a log and returns 200 for owner on ACTIVE trip", async () => {
    state.tripRow = makeTripRow(1, "ACTIVE");
    state.existingLogRow = makeLogRow();
    state.updatedLogRow = makeLogRow({ notes: "Updated" });

    const res = await request(app)
      .patch(LOG_ROUTE)
      .set("Authorization", "Bearer test")
      .send({ notes: "Updated" });

    expect(res.status).toBe(200);
    expect(res.body.notes).toBe("Updated");
  });

  it("updates a log on DRAFT trip (allowed)", async () => {
    state.tripRow = makeTripRow(1, "DRAFT");
    state.existingLogRow = makeLogRow();
    state.updatedLogRow = makeLogRow({ notes: "Corrected" });

    const res = await request(app)
      .patch(LOG_ROUTE)
      .set("Authorization", "Bearer test")
      .send({ notes: "Corrected" });

    expect(res.status).toBe(200);
  });

  it("rejects when trip status is SUBMITTED", async () => {
    state.tripRow = makeTripRow(1, "SUBMITTED");

    const res = await request(app)
      .patch(LOG_ROUTE)
      .set("Authorization", "Bearer test")
      .send({ notes: "Updated" });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/ACTIVE|DRAFT/);
  });

  it("rejects an ADMIN editing a log on a LOCKED (SUBMITTED) trip", async () => {
    state.requestingUser = { id: 99, role: "ADMIN" };
    state.tripRow = makeTripRow(1, "SUBMITTED");
    state.existingLogRow = makeLogRow();

    const res = await request(app)
      .patch(LOG_ROUTE)
      .set("Authorization", "Bearer test")
      .send({ notes: "Updated" });

    expect(res.status).toBe(400);
  });

  it("allows a SUPER_ADMIN to edit a log on a LOCKED (SUBMITTED) trip (lock bypass)", async () => {
    state.requestingUser = { id: 99, role: "SUPER_ADMIN" };
    state.tripRow = makeTripRow(1, "SUBMITTED");
    state.existingLogRow = makeLogRow();
    state.updatedLogRow = makeLogRow({ notes: "Updated" });

    const res = await request(app)
      .patch(LOG_ROUTE)
      .set("Authorization", "Bearer test")
      .send({ notes: "Updated" });

    expect(res.status).toBe(200);
  });

  it("rejects cross-check failure on PATCH (merges with existing values)", async () => {
    state.tripRow = makeTripRow(1, "ACTIVE");
    state.existingLogRow = makeLogRow(); // existing: fromAmount=1000000, rate=0.002 → expected toAmount≈2000

    const res = await request(app)
      .patch(LOG_ROUTE)
      .set("Authorization", "Bearer test")
      .send({ toAmount: 2200 }); // 10% off the existing expected → reject

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/±2%|2%/);
  });

  it("returns 403 for non-owner", async () => {
    state.requestingUser = { id: 99, role: "EMPLOYEE" };
    state.tripRow = makeTripRow(1, "ACTIVE");

    const res = await request(app)
      .patch(LOG_ROUTE)
      .set("Authorization", "Bearer test")
      .send({ notes: "Hacked" });

    expect(res.status).toBe(403);
  });

  it("returns 404 when log does not exist", async () => {
    state.tripRow = makeTripRow(1, "ACTIVE");
    state.existingLogRow = null;

    const res = await request(app)
      .patch(LOG_ROUTE)
      .set("Authorization", "Bearer test")
      .send({ notes: "Missing" });

    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// DELETE /trips/:tripId/exchange-logs/:logId
// ---------------------------------------------------------------------------

describe("DELETE /api/trips/:tripId/exchange-logs/:logId", () => {
  it("deletes log and returns 204 for owner on ACTIVE trip", async () => {
    state.tripRow = makeTripRow(1, "ACTIVE");
    state.deletedRow = { id: 7 };

    const res = await request(app)
      .delete(LOG_ROUTE)
      .set("Authorization", "Bearer test");

    expect(res.status).toBe(204);
    expect(state.deleteCallCount).toBe(1);
  });

  it("allows delete on DRAFT trip", async () => {
    state.tripRow = makeTripRow(1, "DRAFT");
    state.deletedRow = { id: 7 };

    const res = await request(app)
      .delete(LOG_ROUTE)
      .set("Authorization", "Bearer test");

    expect(res.status).toBe(204);
  });

  it("rejects delete when trip status is SUBMITTED", async () => {
    state.tripRow = makeTripRow(1, "SUBMITTED");

    const res = await request(app)
      .delete(LOG_ROUTE)
      .set("Authorization", "Bearer test");

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/ACTIVE|DRAFT/);
  });

  it("rejects an ADMIN deleting a log on a LOCKED (SUBMITTED) trip", async () => {
    state.requestingUser = { id: 99, role: "ADMIN" };
    state.tripRow = makeTripRow(1, "SUBMITTED");

    const res = await request(app)
      .delete(LOG_ROUTE)
      .set("Authorization", "Bearer test");

    expect(res.status).toBe(400);
  });

  it("allows a SUPER_ADMIN to delete a log on a LOCKED (SUBMITTED) trip (lock bypass)", async () => {
    state.requestingUser = { id: 99, role: "SUPER_ADMIN" };
    state.tripRow = makeTripRow(1, "SUBMITTED");
    state.deletedRow = { id: 7 };

    const res = await request(app)
      .delete(LOG_ROUTE)
      .set("Authorization", "Bearer test");

    expect(res.status).toBe(204);
  });

  it("rejects delete when trip status is APPROVED", async () => {
    state.tripRow = makeTripRow(1, "APPROVED");

    const res = await request(app)
      .delete(LOG_ROUTE)
      .set("Authorization", "Bearer test");

    expect(res.status).toBe(400);
  });

  it("returns 403 for non-owner", async () => {
    state.requestingUser = { id: 99, role: "EMPLOYEE" };
    state.tripRow = makeTripRow(1, "ACTIVE");

    const res = await request(app)
      .delete(LOG_ROUTE)
      .set("Authorization", "Bearer test");

    expect(res.status).toBe(403);
  });

  it("returns 404 when log does not exist (delete returns empty)", async () => {
    state.tripRow = makeTripRow(1, "ACTIVE");
    state.deletedRow = null;

    const res = await request(app)
      .delete(LOG_ROUTE)
      .set("Authorization", "Bearer test");

    expect(res.status).toBe(404);
  });

  it("returns 404 for unknown trip", async () => {
    state.tripRow = null;

    const res = await request(app)
      .delete(LOG_ROUTE)
      .set("Authorization", "Bearer test");

    expect(res.status).toBe(404);
  });
});
