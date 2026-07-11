/**
 * Integration tests for the trip status history endpoint and status-change handler.
 *
 * Covers:
 *   GET  /api/trips/:tripId/history  — access control + ordered history rows
 *   POST /api/trips/:tripId/status   — audit row insertion + rejection note capture
 *
 * What is verified:
 *   GET /history
 *     - EMPLOYEE non-owner receives 403
 *     - Owner receives 200 with history rows
 *     - MANAGER receives 200
 *     - FINANCE receives 200
 *     - PRESIDENT receives 200
 *     - SUPER_ADMIN (non-owner) receives 200
 *     - Rows are returned in ascending (oldest → newest) order
 *     - Unknown trip returns 404
 *
 *   POST /status
 *     - A history row is inserted for every successful status transition
 *     - The inserted row captures fromStatus, toStatus, changedById, changedByName
 *     - Rejection notes are stored in the `note` column
 *     - Non-rejection transitions store null in the `note` column
 *     - REJECTED transition without a reason returns 400 (no insert)
 *     - Forbidden transition returns 403 (no insert)
 *     - EMPLOYEE (trip owner) attempting CLEARED receives 403
 *     - PRESIDENT (non-finance) attempting CLEARED receives 403
 *
 *   POST /status — notification payloads
 *     - SUBMITTED notifies the approver (correct userId, type, title, message)
 *     - No notification when approverId is null
 *     - No notification when approverId equals the acting user
 *     - APPROVED notifies the trip owner (correct userId, type, title, message)
 *     - REJECTED notifies the trip owner with reason embedded in message
 *     - No notification when the acting user is also the trip owner (APPROVED)
 *     - CLEARED notifies the trip owner with type TRIP_CLEARED
 *     - No notification when clearing and the acting user is also the owner
 *     - RESUBMITTED (REJECTED → ACTIVE) notifies the approver with type TRIP_RESUBMITTED
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: {
    id: 1,
    role: "EMPLOYEE" as string,
    clerkUserId: "test_clerk_user",
    fullName: "Test User",
    email: null as string | null,
  },

  // Returned from loadTripWithOwner (null → 404)
  tripWithOwner: null as null | {
    trip: Record<string, unknown>;
    ownerName: string;
  },

  // Returned from the second non-innerJoin select (history or categories)
  secondSelectResult: [] as Record<string, unknown>[],

  // Returned from the tripsTable UPDATE … RETURNING
  updatedTripRow: null as null | Record<string, unknown>,

  // Captures what was passed to db.insert(tripStatusHistoryTable).values(...)
  insertedHistoryValues: null as Record<string, unknown> | null,

  // Captures what was passed to db.insert(notificationsTable).values(...)
  insertedNotificationValues: null as Record<string, unknown> | null,

  // Spent total (LAK) returned from spentByTrips; drives settlement amount.
  tripSpentLak: 0,

  // Advance cash total (LAK) returned from advance_cash_records aggregate query.
  advanceTotalLak: 0,
  // Reserve (ເງິນແຮ / "V."-prefixed) budget categories returned by the
  // budgetCategoriesTable select the CLEARED path uses to derive advanceAmountLak.
  reserveCategories: [] as Array<{
    categoryName: string;
    allocatedAmount: number;
    rateSnapshot: number | null;
  }>,

  // Captures what was passed to db.insert(tripSettlementsTable).values(...)
  insertedSettlementValues: null as Record<string, unknown> | null,

  // Returned from the mocked calculateTripSettlement (CLEARED path)
  settlementResult: {
    advance_usd: 0,
    exchanged_usd: 0,
    remaining_usd: 0,
    advance_fcy: 0,
    spent_fcy: 0,
    remaining_fcy: 0,
    returned_fcy_as_usd: 0,
    returned_fcy_amount: 0,
    total_returned_usd: 0,
    net_expense_usd: 0,
    fcy_code: null as string | null,
  } as Record<string, unknown>,

  // Call counters reset in beforeEach
  selectCallCount: 0,
  updateCallCount: 0,
  insertCallCount: 0,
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
    req.appUser = { ...state.requestingUser };
    next();
  },
  canSeeAllTrips: (user: any) =>
    ["MANAGER", "PRESIDENT", "FINANCE", "ADMIN", "SUPER_ADMIN"].includes(user.role),
  isSuperAdmin: (user: any) => user.role === "SUPER_ADMIN",
}));

vi.mock("../lib/tripPermissions", () => ({
  getTripRole: async (_tripId: number, userId: number) => {
    if (state.tripWithOwner && state.tripWithOwner.trip.ownerId === userId) return "OWNER";
    return null;
  },
  canEditExpenses: () => true,
  canSubmitTrip: () => false,
}));

vi.mock("../lib/tripData", () => ({
  budgetByTrips: async (tripIds: number[]) => {
    const m = new Map<number, number>();
    for (const id of tripIds) m.set(id, 0);
    return m;
  },
  spentByTrips: async (tripIds: number[]) => {
    const m = new Map<number, number>();
    for (const id of tripIds) m.set(id, state.tripSpentLak);
    return m;
  },
  spentByCategories: async () => new Map<number, number>(),
  serializeTrip: (trip: any, ownerName: string, totalBudget: number, totalSpent: number) => ({
    id: trip.id,
    tripName: trip.tripName,
    destination: trip.destination,
    startDate: trip.startDate,
    endDate: trip.endDate,
    baseCurrency: trip.baseCurrency,
    status: trip.status,
    ownerId: trip.ownerId,
    ownerName,
    totalBudget,
    totalSpent,
    exchangeRates: trip.exchangeRates ?? [],
    createdAt: trip.createdAt,
    planEdited: trip.planEdited ?? false,
  }),
  serializeCategory: (cat: any, spent: number) => ({
    id: cat.id,
    tripId: cat.tripId,
    categoryName: cat.categoryName,
    subItem: cat.subItem ?? null,
    currency: cat.currency ?? "LAK",
    allocatedAmount: cat.allocatedAmount,
    allocatedAmountLak: cat.allocatedAmount,
    spentAmount: spent,
    remaining: cat.allocatedAmount - spent,
  }),
  serializeExpense: vi.fn(),
  attachmentsByExpenses: async () => new Map(),
  lakRate: () => 1,
}));

// The CLEARED path calls calculateTripSettlement to build the multi-currency
// breakdown. Mock it so tests can assert the stored record mirrors its output.
vi.mock("../services/settlementCalculator", () => ({
  calculateTripSettlement: async () => state.settlementResult,
}));

// ---------------------------------------------------------------------------
// DB mock
//
// SELECT call routing:
//   - Any select that chains through .innerJoin() → loadTripWithOwner (select #1)
//   - Any select that chains .from().where().orderBy() directly → state.secondSelectResult
//   - Any select that chains .from().where() directly (no orderBy) → [] (e.g. usersTable managerId)
//   - Any select that chains .from().where().limit(1) → [] (fallback approver lookup)
//
// This covers:
//   GET  /history  → select #1 loadTripWithOwner, then select #2 history rows
//   POST /status   → select #1 loadTripWithOwner, (SUBMITTED: usersTable selects), update,
//                    insert history, (CLEARED: delete + insert settlement)
//
// INSERT routing:
//   - tripSettlementsTable inserts are no-ops (not counted/recorded); only
//     tripStatusHistoryTable inserts are tracked in state.insertCallCount /
//     state.insertedHistoryValues.
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (table: any) {
          // The CLEARED path derives advanceAmountLak from the reserve BUDGET
          // categories (ເງິນແຮ / "V."-prefixed) via a plain
          // select().from(budgetCategoriesTable).where(...) — branch on the
          // table so only that query receives reserve rows; every other direct
          // -await select keeps its prior empty/ignored shape.
          const directRows =
            table && table.__table === "budgetCategories"
              ? state.reserveCategories
              : [{ total: state.advanceTotalLak }];
          return {
            // Path used by loadTripWithOwner
            innerJoin: function (_other: unknown, _on: unknown) {
              return {
                where: function () {
                  state.selectCallCount++;
                  return Promise.resolve(
                    state.tripWithOwner ? [state.tripWithOwner] : [],
                  );
                },
              };
            },
            // Path used by history select, categories select, and direct usersTable selects.
            // Returns a thenable (so direct await works) that also exposes .orderBy() and .limit().
            where: function () {
              return {
                // Direct await → the reserve budget-category select receives
                // state.reserveCategories; other direct-await queries (e.g.
                // usersTable managerId lookup) receive [{ total }] and ignore
                // the `total` field, so they behave as if no row was found.
                then(
                  onFulfilled: (v: unknown[]) => unknown,
                  onRejected?: (e: unknown) => unknown,
                ) {
                  return Promise.resolve(directRows).then(onFulfilled, onRejected);
                },
                catch(onRejected: (e: unknown) => unknown) {
                  return Promise.resolve(directRows).catch(onRejected);
                },
                finally(onFinally: () => void) {
                  return Promise.resolve(directRows).finally(onFinally);
                },
                // Chained by history / categories queries
                orderBy: function () {
                  state.selectCallCount++;
                  return Promise.resolve(state.secondSelectResult);
                },
                // Chained by fallback approver lookup (.where().limit(1))
                limit: function () {
                  return Promise.resolve([]);
                },
              };
            },
          };
        },
      };
    },

    update: function (_table: unknown) {
      return {
        set: function (_values: unknown) {
          return {
            where: function () {
              return {
                returning: function () {
                  state.updateCallCount++;
                  return Promise.resolve(
                    state.updatedTripRow ? [state.updatedTripRow] : [],
                  );
                },
              };
            },
          };
        },
      };
    },

    // Route insert calls based on which table is being written to:
    //   - tripSettlementsTable  → no-op (not counted or recorded)
    //   - notificationsTable    → captured in state.insertedNotificationValues
    //   - everything else       → counted in state.insertCallCount and recorded
    //                             in state.insertedHistoryValues (history table)
    insert: function (table: any) {
      return {
        values: function (values: unknown) {
          if (table.__table === "notifications") {
            state.insertedNotificationValues = values as Record<string, unknown>;
          } else if (table.__table === "tripSettlements") {
            state.insertedSettlementValues = values as Record<string, unknown>;
          } else {
            state.insertCallCount++;
            state.insertedHistoryValues = values as Record<string, unknown>;
          }
          return Promise.resolve([]);
        },
      };
    },

    // Used by CLEARED path to delete the previous settlement record before re-inserting.
    delete: function (_table: unknown) {
      return {
        where: function () {
          return Promise.resolve([]);
        },
      };
    },

    // The status route wraps the trip UPDATE + history INSERT (+ settlement
    // delete/insert for CLEARED) in db.transaction(). Invoke the callback with
    // the same db mock as the transaction handle so the chained
    // update/insert/delete stubs above are reused (and their state side
    // effects — updateCallCount, insertedHistoryValues, insertedSettlementValues
    // — still fire).
    transaction: async function (cb: (tx: unknown) => unknown) {
      return cb(this);
    },
  },

  tripsTable: {},
  usersTable: {},
  budgetCategoriesTable: { __table: "budgetCategories" },
  activitiesTable: {},
  dailyExpensesTable: {},
  attachmentsTable: {},
  exchangeLogsTable: {},
  tripStatusHistoryTable: {},
  tripSettlementsTable: { __table: "tripSettlements" },
  tripCollaboratorsTable: { __table: "tripCollaborators", role: "role", tripId: "tripId", userId: "userId" },
  advanceCashRecordsTable: { amountLak: "amountLak", tripId: "tripId", givenById: "givenById", givenAt: "givenAt" },
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  perDiemRecordsTable: { __name: "perDiemRecordsTable" },
  tripTemplatesTable: { __name: "tripTemplatesTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
  exportLogsTable: { __name: "exportLogsTable" },
  notificationsTable: { __table: "notifications" },
  aiJobsTable: { __name: "aiJobsTable" },
  companySettingsTable: { __name: "companySettingsTable" },
  externalExchangesTable: {},
} satisfies DbMockModule));

// ---------------------------------------------------------------------------
// Import the Express app AFTER all mocks are in place
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeTripRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    ownerId: 1,
    tripName: "Test Trip",
    destination: "Vientiane",
    startDate: "2025-10-01",
    endDate: "2025-10-05",
    baseCurrency: "LAK",
    status: "ACTIVE",
    exchangeRates: [],
    rejectionNote: null,
    createdAt: "2025-09-01T00:00:00Z",
    planEdited: false,
    participants: null,
    ...overrides,
  };
}

function makeHistoryRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    tripId: 42,
    fromStatus: "DRAFT",
    toStatus: "ACTIVE",
    changedById: 1,
    changedByName: "Test User",
    note: null,
    createdAt: "2025-09-01T10:00:00Z",
    ...overrides,
  };
}

const HISTORY_ROUTE = "/api/trips/42/history";
const STATUS_ROUTE = "/api/trips/42/status";

// ---------------------------------------------------------------------------
// Tests: GET /api/trips/:tripId/history
// ---------------------------------------------------------------------------

describe("GET /api/trips/:tripId/history", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectCallCount = 0;
    state.updateCallCount = 0;
    state.insertCallCount = 0;
    state.tripSpentLak = 0;
    state.advanceTotalLak = 0;
    state.reserveCategories = [];
    state.tripWithOwner = { trip: makeTripRow(), ownerName: "Test User" };
    state.secondSelectResult = [];
    state.updatedTripRow = null;
    state.insertedHistoryValues = null;
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: null,
    };
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 403 when an EMPLOYEE non-owner requests the history", async () => {
    state.requestingUser = { ...state.requestingUser, id: 99, role: "EMPLOYEE" };

    const res = await request(app).get(HISTORY_ROUTE);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
  });

  it("returns 200 for the trip owner (EMPLOYEE role)", async () => {
    // user id 1 matches ownerId 1
    const res = await request(app).get(HISTORY_ROUTE);

    expect(res.status).toBe(200);
  });

  it("returns 200 for a MANAGER who is not the owner", async () => {
    state.requestingUser = { ...state.requestingUser, id: 99, role: "MANAGER" };

    const res = await request(app).get(HISTORY_ROUTE);

    expect(res.status).toBe(200);
  });

  it("returns 200 for a FINANCE user who is not the owner", async () => {
    state.requestingUser = { ...state.requestingUser, id: 99, role: "FINANCE" };

    const res = await request(app).get(HISTORY_ROUTE);

    expect(res.status).toBe(200);
  });

  it("returns 200 for a PRESIDENT user who is not the owner", async () => {
    state.requestingUser = { ...state.requestingUser, id: 99, role: "PRESIDENT" };

    const res = await request(app).get(HISTORY_ROUTE);

    expect(res.status).toBe(200);
  });

  it("returns 200 for a SUPER_ADMIN who is not the owner", async () => {
    state.requestingUser = { ...state.requestingUser, id: 99, role: "SUPER_ADMIN" };

    const res = await request(app).get(HISTORY_ROUTE);

    expect(res.status).toBe(200);
  });

  it("returns 404 when the trip does not exist", async () => {
    state.tripWithOwner = null;

    const res = await request(app).get(HISTORY_ROUTE);

    expect(res.status).toBe(404);
  });

  // -------------------------------------------------------------------------
  // Response shape and ordering
  // -------------------------------------------------------------------------

  it("returns an empty array when there is no history", async () => {
    state.secondSelectResult = [];

    const res = await request(app).get(HISTORY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("returns all history rows when they exist", async () => {
    state.secondSelectResult = [
      makeHistoryRow({ id: 1, fromStatus: "DRAFT", toStatus: "ACTIVE", createdAt: "2025-09-01T10:00:00Z" }),
      makeHistoryRow({ id: 2, fromStatus: "ACTIVE", toStatus: "SUBMITTED", createdAt: "2025-09-02T09:00:00Z" }),
      makeHistoryRow({ id: 3, fromStatus: "SUBMITTED", toStatus: "APPROVED", createdAt: "2025-09-03T08:00:00Z" }),
    ];

    const res = await request(app).get(HISTORY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(3);
  });

  it("returns rows in oldest-first order (as stored — the DB mock preserves insertion order)", async () => {
    const older = makeHistoryRow({ id: 1, toStatus: "ACTIVE", createdAt: "2025-09-01T08:00:00Z" });
    const newer = makeHistoryRow({ id: 2, toStatus: "SUBMITTED", createdAt: "2025-09-02T09:00:00Z" });
    state.secondSelectResult = [older, newer];

    const res = await request(app).get(HISTORY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body[0].toStatus).toBe("ACTIVE");
    expect(res.body[1].toStatus).toBe("SUBMITTED");
  });

  it("includes the note field in each history row", async () => {
    state.secondSelectResult = [
      makeHistoryRow({ toStatus: "REJECTED", note: "Missing receipts" }),
    ];

    const res = await request(app).get(HISTORY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body[0].note).toBe("Missing receipts");
  });

  it("returns 400 when tripId is not a number", async () => {
    const res = await request(app).get("/api/trips/not-a-number/history");

    expect(res.status).toBe(400);
    expect(state.selectCallCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Tests: POST /api/trips/:tripId/status — audit row insertion
// ---------------------------------------------------------------------------

describe("POST /api/trips/:tripId/status — audit row insertion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectCallCount = 0;
    state.updateCallCount = 0;
    state.insertCallCount = 0;
    state.tripSpentLak = 0;
    state.advanceTotalLak = 0;
    state.reserveCategories = [];
    state.tripWithOwner = {
      trip: makeTripRow({ status: "ACTIVE", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.secondSelectResult = [];
    state.updatedTripRow = makeTripRow({ status: "SUBMITTED" });
    state.insertedHistoryValues = null;
    state.insertedSettlementValues = null;
    state.settlementResult = {
      advance_usd: 0,
      exchanged_usd: 0,
      remaining_usd: 0,
      advance_fcy: 0,
      spent_fcy: 0,
      remaining_fcy: 0,
      returned_fcy_as_usd: 0,
      returned_fcy_amount: 0,
      total_returned_usd: 0,
      net_expense_usd: 0,
      fcy_code: null,
    };
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: null,
    };
  });

  // -------------------------------------------------------------------------
  // History row is written on every successful transition
  // -------------------------------------------------------------------------

  it("inserts a history row when the owner submits the trip", async () => {
    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "SUBMITTED" });

    expect(res.status).toBe(200);
    expect(state.insertCallCount).toBe(1);
    expect(state.insertedHistoryValues).toMatchObject({
      tripId: 42,
      fromStatus: "ACTIVE",
      toStatus: "SUBMITTED",
      changedById: 1,
      changedByName: "Test User",
    });
  });

  it("inserts a history row when a PRESIDENT approves the trip", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 5,
      role: "PRESIDENT",
      fullName: "President User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "SUBMITTED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "APPROVED" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "APPROVED" });

    expect(res.status).toBe(200);
    expect(state.insertCallCount).toBe(1);
    expect(state.insertedHistoryValues).toMatchObject({
      tripId: 42,
      fromStatus: "SUBMITTED",
      toStatus: "APPROVED",
      changedById: 5,
      changedByName: "President User",
    });
  });

  it("inserts a history row when a FINANCE user clears the trip", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 7,
      role: "FINANCE",
      fullName: "Finance User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
    expect(state.insertCallCount).toBe(1);
    expect(state.insertedHistoryValues).toMatchObject({
      tripId: 42,
      fromStatus: "APPROVED",
      toStatus: "CLEARED",
    });
  });

  it("inserts a history row when an ADMIN user clears the trip", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 8,
      role: "ADMIN",
      fullName: "Admin User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
    expect(state.insertCallCount).toBe(1);
    expect(state.insertedHistoryValues).toMatchObject({
      tripId: 42,
      fromStatus: "APPROVED",
      toStatus: "CLEARED",
      changedById: 8,
      changedByName: "Admin User",
    });
  });

  it("inserts a history row when a SUPER_ADMIN user clears the trip", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 9,
      role: "SUPER_ADMIN",
      fullName: "Super Admin User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
    expect(state.insertCallCount).toBe(1);
    expect(state.insertedHistoryValues).toMatchObject({
      tripId: 42,
      fromStatus: "APPROVED",
      toStatus: "CLEARED",
      changedById: 9,
      changedByName: "Super Admin User",
    });
  });

  it("inserts a history row when a SUPER_ADMIN approves the trip", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 9,
      role: "SUPER_ADMIN",
      fullName: "Super Admin User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "SUBMITTED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "APPROVED" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "APPROVED" });

    expect(res.status).toBe(200);
    expect(state.insertCallCount).toBe(1);
    expect(state.insertedHistoryValues).toMatchObject({
      tripId: 42,
      fromStatus: "SUBMITTED",
      toStatus: "APPROVED",
      changedById: 9,
      changedByName: "Super Admin User",
    });
  });

  it("inserts a history row with note when a SUPER_ADMIN rejects the trip", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 9,
      role: "SUPER_ADMIN",
      fullName: "Super Admin User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "SUBMITTED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "REJECTED", rejectionNote: "Missing receipts" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "REJECTED", reason: "Missing receipts" });

    expect(res.status).toBe(200);
    expect(state.insertCallCount).toBe(1);
    expect(state.insertedHistoryValues).toMatchObject({
      tripId: 42,
      fromStatus: "SUBMITTED",
      toStatus: "REJECTED",
      changedById: 9,
      changedByName: "Super Admin User",
      note: "Missing receipts",
    });
  });

  it("rejects clearing with 400 when no payment method is provided", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 7,
      role: "FINANCE",
      fullName: "Finance User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });

    const res = await request(app).post(STATUS_ROUTE).send({ status: "CLEARED" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("rejects a BANK_TRANSFER clearing with 400 when no bank reference is provided", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 7,
      role: "FINANCE",
      fullName: "Finance User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "BANK_TRANSFER" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("rejects a SALARY_DEDUCTION clearing with 400 when no note is provided", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 7,
      role: "FINANCE",
      fullName: "Finance User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "SALARY_DEDUCTION" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("clears with a BANK_TRANSFER when a bank reference is provided", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 7,
      role: "FINANCE",
      fullName: "Finance User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({
        status: "CLEARED",
        paymentMethod: "BANK_TRANSFER",
        bankReference: "TXN-123",
      });

    expect(res.status).toBe(200);
    expect(state.insertedHistoryValues).toMatchObject({
      toStatus: "CLEARED",
    });
  });

  it("rejects a non-zero settlement with 400 when no reference or note is given (CASH)", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 7,
      role: "FINANCE",
      fullName: "Finance User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });
    // Non-zero settlement: spent > advance (advance defaults to 0 in the mock).
    state.tripSpentLak = 500_000;

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("clears a non-zero settlement (CASH) when a payment note is provided", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 7,
      role: "FINANCE",
      fullName: "Finance User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });
    state.tripSpentLak = 500_000;

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({
        status: "CLEARED",
        paymentMethod: "CASH",
        paymentNote: "ຈ່າຍຄືນເງິນສົດ",
      });

    expect(res.status).toBe(200);
    expect(state.insertedHistoryValues).toMatchObject({
      toStatus: "CLEARED",
    });
  });

  it("persists the full multi-currency breakdown when clearing a currency-exchange trip", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 7,
      role: "FINANCE",
      fullName: "Finance User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });
    // A trip with a USD advance exchanged into THB, partially spent, with some
    // THB returned to USD. Mirrors what the settlement preview computes.
    state.settlementResult = {
      advance_usd: 1000,
      exchanged_usd: 800,
      remaining_usd: 200,
      advance_fcy: 28000,
      spent_fcy: 20000,
      remaining_fcy: 3000,
      returned_fcy_as_usd: 140,
      returned_fcy_amount: 5000,
      total_returned_usd: 340,
      net_expense_usd: 660,
      fcy_code: "THB",
    };

    // Zero LAK balance (no spend/advance) so CASH alone satisfies validation.
    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
    // The stored settlement must mirror the calculator output exactly. Numeric
    // columns are written as fixed-precision strings.
    expect(state.insertedSettlementValues).toMatchObject({
      tripId: 42,
      advanceUsd: "1000.00",
      exchangedUsd: "800.00",
      remainingUsd: "200.00",
      advanceFcy: "28000.00",
      spentFcy: "20000.00",
      remainingFcy: "3000.00",
      returnedFcyAsUsd: "140.00",
      returnedUsd: "340.00",
      returnedFcy: "5000.00",
      netExpenseUsd: "660.00",
      fcyCode: "THB",
      // closing rate = returned_fcy_as_usd / returned_fcy_amount = 140/5000
      closingRate: "0.0280",
    });
    // Single-currency fields stay populated for backward compatibility.
    expect(state.insertedSettlementValues).toMatchObject({
      actualTotalLak: expect.any(Number),
      advanceAmountLak: expect.any(Number),
      settlementAmount: expect.any(Number),
      paymentMethod: "CASH",
    });
  });

  it("leaves closing rate null when no foreign currency was returned", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 7,
      role: "FINANCE",
      fullName: "Finance User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });
    state.settlementResult = {
      advance_usd: 500,
      exchanged_usd: 0,
      remaining_usd: 500,
      advance_fcy: 0,
      spent_fcy: 0,
      remaining_fcy: 0,
      returned_fcy_as_usd: 0,
      returned_fcy_amount: 0,
      total_returned_usd: 500,
      net_expense_usd: 0,
      fcy_code: null,
    };

    // Zero LAK balance (no spend/advance) so CASH alone satisfies validation.
    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
    expect(state.insertedSettlementValues).toMatchObject({
      advanceUsd: "500.00",
      remainingUsd: "500.00",
      returnedUsd: "500.00",
      fcyCode: null,
      closingRate: null,
    });
  });

  // -------------------------------------------------------------------------
  // Settlement write-side guards: paymentMethod validation + persistence
  // -------------------------------------------------------------------------

  it("does not write a settlement record when paymentMethod is missing", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 7,
      role: "FINANCE",
      fullName: "Finance User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });
    state.insertedSettlementValues = null;

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED" });

    expect(res.status).toBe(400);
    // No DB writes at all — neither the history row nor the settlement record.
    expect(state.insertCallCount).toBe(0);
    expect(state.insertedSettlementValues).toBeNull();
  });

  it("does not write a settlement record when paymentMethod is invalid", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 7,
      role: "FINANCE",
      fullName: "Finance User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });
    state.insertedSettlementValues = null;

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CHEQUE" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
    expect(state.insertedSettlementValues).toBeNull();
  });

  it("persists the validated BANK_TRANSFER paymentMethod into the settlement record", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 7,
      role: "FINANCE",
      fullName: "Finance User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });
    state.insertedSettlementValues = null;

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({
        status: "CLEARED",
        paymentMethod: "BANK_TRANSFER",
        bankReference: "REF-789",
      });

    expect(res.status).toBe(200);
    // The settlement record must carry the validated paymentMethod verbatim,
    // not a fallback default — guarding against any "fallback to CASH" bug.
    expect(state.insertedSettlementValues).toMatchObject({
      paymentMethod: "BANK_TRANSFER",
      bankReference: "REF-789",
    });
  });

  it("persists the validated SALARY_DEDUCTION paymentMethod into the settlement record", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 7,
      role: "FINANCE",
      fullName: "Finance User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });
    state.insertedSettlementValues = null;

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({
        status: "CLEARED",
        paymentMethod: "SALARY_DEDUCTION",
        paymentNote: "ຫັກເງິນເດືອນເດືອນກໍລະກົດ",
      });

    expect(res.status).toBe(200);
    expect(state.insertedSettlementValues).toMatchObject({
      paymentMethod: "SALARY_DEDUCTION",
      paymentNote: "ຫັກເງິນເດືອນເດືອນກໍລະກົດ",
    });
  });

  // -------------------------------------------------------------------------
  // Advance cash total is correctly reflected in the settlement record
  // -------------------------------------------------------------------------

  it("stores the correct advanceAmountLak and settlementAmount when a non-zero advance exists", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 7,
      role: "FINANCE",
      fullName: "Finance User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED" });
    // Employee's reserve budget (ເງິນແຮ) is 500,000 LAK but spent 1,500,000 LAK,
    // so the settlement amount owed back to finance is 1,000,000 LAK.
    state.tripSpentLak = 1_500_000;
    state.reserveCategories = [
      { categoryName: "ເງິນແຮ", allocatedAmount: 500_000, rateSnapshot: 1 },
    ];

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({
        status: "CLEARED",
        paymentMethod: "CASH",
        paymentNote: "ຈ່າຍຄືນເງິນສົດ",
      });

    expect(res.status).toBe(200);
    // The advance total derived from the reserve budget category must flow
    // through to the stored settlement record unchanged.
    expect(state.insertedSettlementValues).toMatchObject({
      advanceAmountLak: 500_000,
      // settlementAmount = actualTotalLak − advanceAmountLak = 1,500,000 − 500,000
      settlementAmount: 1_000_000,
      actualTotalLak: 1_500_000,
    });
  });

  // -------------------------------------------------------------------------
  // Rejection note is captured in the `note` column
  // -------------------------------------------------------------------------

  it("stores the rejection reason in the note column when a PRESIDENT rejects", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 5,
      role: "PRESIDENT",
      fullName: "President User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "SUBMITTED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "REJECTED", rejectionNote: "Budget exceeded" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "REJECTED", reason: "Budget exceeded" });

    expect(res.status).toBe(200);
    expect(state.insertCallCount).toBe(1);
    expect(state.insertedHistoryValues).toMatchObject({
      toStatus: "REJECTED",
      note: "Budget exceeded",
    });
  });

  it("stores null in the note column for non-rejection transitions", async () => {
    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "SUBMITTED" });

    expect(res.status).toBe(200);
    expect(state.insertCallCount).toBe(1);
    expect(state.insertedHistoryValues!.note).toBeNull();
  });

  // -------------------------------------------------------------------------
  // No insert on error paths
  // -------------------------------------------------------------------------

  it("returns 400 and does not insert a history row when REJECTED has no reason", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 5,
      role: "PRESIDENT",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "SUBMITTED", ownerId: 1 }),
      ownerName: "Test User",
    };

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "REJECTED" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 403 and does not insert a history row when the transition is not allowed", async () => {
    // EMPLOYEE non-owner cannot approve
    state.requestingUser = { ...state.requestingUser, id: 99, role: "EMPLOYEE" };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "SUBMITTED", ownerId: 1 }),
      ownerName: "Test User",
    };

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "APPROVED" });

    expect(res.status).toBe(403);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 403 when an EMPLOYEE (trip owner) attempts to clear an approved trip", async () => {
    // Trip owner has EMPLOYEE role — isFinance check must block CLEARED regardless of ownership
    state.requestingUser = { ...state.requestingUser, id: 1, role: "EMPLOYEE" };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(403);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 403 when a PRESIDENT attempts to clear an approved trip", async () => {
    // PRESIDENT can approve but is not FINANCE/ADMIN/SUPER_ADMIN — must be blocked from CLEARED
    state.requestingUser = { ...state.requestingUser, id: 5, role: "PRESIDENT", fullName: "President User" };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(403);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 404 and does not insert a history row when the trip is not found", async () => {
    state.tripWithOwner = null;

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "SUBMITTED" });

    expect(res.status).toBe(404);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 and does not insert when the status value is invalid", async () => {
    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "LIMBO" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Tests: POST /api/trips/:tripId/status — notification payloads
// ---------------------------------------------------------------------------

describe("POST /api/trips/:tripId/status — notification payloads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectCallCount = 0;
    state.updateCallCount = 0;
    state.insertCallCount = 0;
    state.tripSpentLak = 0;
    state.reserveCategories = [];
    state.insertedHistoryValues = null;
    state.insertedNotificationValues = null;
    state.secondSelectResult = [];
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: null,
    };
  });

  // -------------------------------------------------------------------------
  // SUBMITTED → approver notified
  // -------------------------------------------------------------------------

  it("sends a TRIP_SUBMITTED notification to the approver when the trip is submitted", async () => {
    state.tripWithOwner = {
      trip: makeTripRow({ status: "ACTIVE", ownerId: 1 }),
      ownerName: "Test User",
    };
    // approverId 10 is different from the acting user (id 1)
    state.updatedTripRow = makeTripRow({ status: "SUBMITTED", approverId: 10 });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "SUBMITTED" });

    expect(res.status).toBe(200);
    expect(state.insertedNotificationValues).toMatchObject({
      userId: 10,
      tripId: 42,
      type: "TRIP_SUBMITTED",
      title: "ການເດີນທາງຖືກສົ່ງສໍາລັບການອະນຸມັດ",
      message: 'Test User ໄດ້ສົ່ງ "Test Trip" ສໍາລັບການອະນຸມັດ',
    });
  });

  it("sends no notification when SUBMITTED and approverId is null", async () => {
    state.tripWithOwner = {
      trip: makeTripRow({ status: "ACTIVE", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "SUBMITTED", approverId: null });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "SUBMITTED" });

    expect(res.status).toBe(200);
    expect(state.insertedNotificationValues).toBeNull();
  });

  it("sends no notification when SUBMITTED and approverId equals the acting user", async () => {
    // user.id = 1, approverId = 1 → no notification (self-approval guard)
    state.tripWithOwner = {
      trip: makeTripRow({ status: "ACTIVE", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "SUBMITTED", approverId: 1 });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "SUBMITTED" });

    expect(res.status).toBe(200);
    expect(state.insertedNotificationValues).toBeNull();
  });

  // -------------------------------------------------------------------------
  // APPROVED → owner notified
  // -------------------------------------------------------------------------

  it("sends a TRIP_APPROVED notification to the owner when a PRESIDENT approves", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 5,
      role: "PRESIDENT",
      fullName: "President User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "SUBMITTED", ownerId: 1 }),
      ownerName: "Test User",
    };
    // ownerId 1 is different from the acting user (id 5)
    state.updatedTripRow = makeTripRow({ status: "APPROVED", ownerId: 1 });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "APPROVED" });

    expect(res.status).toBe(200);
    expect(state.insertedNotificationValues).toMatchObject({
      userId: 1,
      tripId: 42,
      type: "TRIP_APPROVED",
      title: "ການເດີນທາງໄດ້ຮັບການອະນຸມັດ",
      message: '"Test Trip" ໄດ້ຮັບການອະນຸມັດໂດຍ President User',
    });
  });

  it("sends no notification when the acting user is also the trip owner (APPROVED)", async () => {
    // ownerId === user.id → no notification
    state.requestingUser = {
      ...state.requestingUser,
      id: 1,
      role: "PRESIDENT",
      fullName: "President User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "SUBMITTED", ownerId: 1 }),
      ownerName: "President User",
    };
    state.updatedTripRow = makeTripRow({ status: "APPROVED", ownerId: 1 });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "APPROVED" });

    expect(res.status).toBe(200);
    expect(state.insertedNotificationValues).toBeNull();
  });

  // -------------------------------------------------------------------------
  // REJECTED → owner notified with reason in message
  // -------------------------------------------------------------------------

  it("sends a TRIP_REJECTED notification to the owner with the reason in the message", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 5,
      role: "PRESIDENT",
      fullName: "President User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "SUBMITTED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({
      status: "REJECTED",
      ownerId: 1,
      rejectionNote: "Budget exceeded",
    });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "REJECTED", reason: "Budget exceeded" });

    expect(res.status).toBe(200);
    expect(state.insertedNotificationValues).toMatchObject({
      userId: 1,
      tripId: 42,
      type: "TRIP_REJECTED",
      title: "ການເດີນທາງຖືກປະຕິເສດ",
      message: '"Test Trip" ຖືກປະຕິເສດໂດຍ President User: Budget exceeded',
    });
  });

  // -------------------------------------------------------------------------
  // CLEARED → owner notified
  // -------------------------------------------------------------------------

  it("sends a TRIP_CLEARED notification to the owner when a FINANCE user clears the trip", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      id: 7,
      role: "FINANCE",
      fullName: "Finance User",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Test User",
    };
    // ownerId 1 is different from the acting user (id 7)
    state.updatedTripRow = makeTripRow({ status: "CLEARED", ownerId: 1 });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
    expect(state.insertedNotificationValues).toMatchObject({
      userId: 1,
      tripId: 42,
      type: "TRIP_CLEARED",
      title: "ການເດີນທາງໄດ້ຮັບການຈ່າຍເງິນ",
      message: '"Test Trip" ໄດ້ຮັບການຈ່າຍເງິນໂດຍ Finance User',
    });
  });

  it("sends no notification when the acting user is also the trip owner (CLEARED)", async () => {
    // ownerId === user.id → no notification
    state.requestingUser = {
      ...state.requestingUser,
      id: 1,
      role: "FINANCE",
      fullName: "Finance Owner",
    };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 1 }),
      ownerName: "Finance Owner",
    };
    state.updatedTripRow = makeTripRow({ status: "CLEARED", ownerId: 1 });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
    expect(state.insertedNotificationValues).toBeNull();
  });

  // -------------------------------------------------------------------------
  // RESUBMITTED (REJECTED → ACTIVE) → approver notified
  // -------------------------------------------------------------------------

  it("sends a TRIP_RESUBMITTED notification to the approver when the owner resubmits after rejection", async () => {
    // Owner (id 1) resubmits their REJECTED trip
    state.tripWithOwner = {
      trip: makeTripRow({ status: "REJECTED", ownerId: 1 }),
      ownerName: "Test User",
    };
    // approverId 10 is different from the acting user (id 1)
    state.updatedTripRow = makeTripRow({ status: "ACTIVE", approverId: 10 });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "ACTIVE" });

    expect(res.status).toBe(200);
    expect(state.insertedNotificationValues).toMatchObject({
      userId: 10,
      tripId: 42,
      type: "TRIP_RESUBMITTED",
      title: "ການເດີນທາງຖືກສົ່ງຄືນ",
      message: 'Test User ໄດ້ສົ່ງ "Test Trip" ຄືນຫຼັງຈາກການແກ້ໄຂ',
    });
  });

  it("sends no notification when RESUBMITTED and approverId equals the acting user", async () => {
    // user.id = 1, approverId = 1 → no notification (self-approval guard)
    state.tripWithOwner = {
      trip: makeTripRow({ status: "REJECTED", ownerId: 1 }),
      ownerName: "Test User",
    };
    state.updatedTripRow = makeTripRow({ status: "ACTIVE", approverId: 1 });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "ACTIVE" });

    expect(res.status).toBe(200);
    expect(state.insertedNotificationValues).toBeNull();
  });
});
