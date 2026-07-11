/**
 * Access-control tests for the trip status-transition endpoint.
 *
 * Covers POST /api/trips/:tripId/status (SUBMITTED → APPROVED / REJECTED)
 *
 * What is verified:
 *  - EMPLOYEE receives 403 for SUBMITTED→APPROVED (blocked at the role-access
 *    gate before the allowed-transition check)
 *  - EMPLOYEE receives 403 for SUBMITTED→REJECTED (same gate)
 *  - FINANCE receives 403 for SUBMITTED→APPROVED (passes the gate but is not
 *    an assigned approver and is not isManager, so allowed stays false)
 *  - FINANCE receives 403 for SUBMITTED→REJECTED (same logic)
 *  - PRESIDENT receives 200 for SUBMITTED→APPROVED (isManager → isAssignedApprover)
 *  - ADMIN receives 200 for SUBMITTED→APPROVED
 *  - SUPER_ADMIN receives 200 for SUBMITTED→APPROVED (isSuperAdmin bypass)
 *  - SUPER_ADMIN receives 200 for SUBMITTED→REJECTED when a different approverId is assigned
 *  - PRESIDENT receives 200 for SUBMITTED→REJECTED (with a required reason)
 *
 * All DB and helper-module interactions are stubbed — no real Postgres calls
 * are made.
 *
 * DB call sequence for a successful transition (200 path):
 *   select #1  → loadTripWithOwner (tripsTable innerJoin usersTable)
 *   update #1  → tripsTable UPDATE … RETURNING
 *   insert #1  → tripStatusHistoryTable INSERT
 *   select #2  → budgetCategoriesTable SELECT … orderBy()
 *   (notification inserts are handled by the mocked createNotification helper)
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: {
    id: 99,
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

  // Returned from getTripRole (null → not a collaborator)
  collabRole: null as string | null,

  // Returned from the tripsTable UPDATE … RETURNING
  updatedTripRow: null as null | Record<string, unknown>,

  // Call counters reset in beforeEach
  selectCallCount: 0,
  updateCallCount: 0,
  insertCallCount: 0,

  // CLEARED-path support: counts select().from().where() calls (no innerJoin)
  nonJoinSelectCount: 0,
  // advance_cash_records aggregate total (LAK) for CLEARED tests
  advanceTotalLak: 0,
  // When true the first non-join where() resolves to the advance cash aggregate
  clearedMode: false,
  // Captures every payload passed to insert().values() in order
  insertValuesList: [] as unknown[],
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

vi.mock("../lib/tripPermissions", () => ({
  getTripRole: async () => state.collabRole,
  canSubmitTrip: () => false,
  canInviteCollaborator: () => false,
}));

vi.mock("../lib/notifications", () => ({
  createNotification: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../services/settlementCalculator", () => ({
  calculateTripSettlement: async () => ({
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
  }),
}));

vi.mock("../lib/tripData", () => ({
  budgetByTrips: async (tripIds: number[]) => {
    const map = new Map<number, number>();
    for (const id of tripIds) map.set(id, 0);
    return map;
  },
  spentByTrips: async (tripIds: number[]) => {
    const map = new Map<number, number>();
    for (const id of tripIds) map.set(id, 0);
    return map;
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
}));

// Drizzle mock:
//   select #1  → loadTripWithOwner: .from().innerJoin().where()
//   update #1  → tripsTable UPDATE … RETURNING
//   insert #1  → tripStatusHistoryTable INSERT
//   select #2  → budgetCategoriesTable: .from().where().orderBy()
vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            innerJoin: function (_other: unknown, _on: unknown) {
              return {
                where: function () {
                  state.selectCallCount++;
                  if (state.selectCallCount === 1) {
                    // loadTripWithOwner
                    return Promise.resolve(
                      state.tripWithOwner ? [state.tripWithOwner] : [],
                    );
                  }
                  return Promise.resolve([]);
                },
              };
            },
            where: function () {
              state.selectCallCount++;
              state.nonJoinSelectCount++;
              // First non-join where() in CLEARED mode = advance_cash_records aggregate.
              // All other calls = budgetCategoriesTable (or similar) — return [] via orderBy.
              const isAdvanceCash = state.clearedMode && state.nonJoinSelectCount === 1;
              const resolved: unknown[] = isAdvanceCash
                ? [{ total: state.advanceTotalLak }]
                : [];
              // Return an object that is both thenable (direct await) and has orderBy()
              // so both query shapes used by the route are satisfied.
              return {
                then(
                  onFulfilled: (v: unknown[]) => unknown,
                  onRejected?: (e: unknown) => unknown,
                ) {
                  return Promise.resolve(resolved).then(onFulfilled, onRejected);
                },
                catch(onRejected: (e: unknown) => unknown) {
                  return Promise.resolve(resolved).catch(onRejected);
                },
                orderBy: () => Promise.resolve([]),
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

    insert: function (_table: unknown) {
      return {
        values: function (vals: unknown) {
          state.insertCallCount++;
          state.insertValuesList.push(vals);
          return Promise.resolve([]);
        },
      };
    },

    delete: function (_table: unknown) {
      return {
        where: function () {
          return Promise.resolve([]);
        },
      };
    },

    // The status route wraps the trip UPDATE + history INSERT (+ settlement
    // writes for CLEARED) in db.transaction(). Invoke the callback with the
    // same db mock as the transaction handle so the chained update/insert
    // stubs above are reused.
    transaction: async function (cb: (tx: unknown) => unknown) {
      return cb(this);
    },
  },

  tripsTable: {},
  budgetCategoriesTable: {},
  activitiesTable: {},
  dailyExpensesTable: {},
  attachmentsTable: {},
  usersTable: {},
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashRecordsTable: { __name: "advanceCashRecordsTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  perDiemRecordsTable: { __name: "perDiemRecordsTable" },
  tripStatusHistoryTable: { __name: "tripStatusHistoryTable" },
  tripSettlementsTable: { __name: "tripSettlementsTable" },
  tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
  tripTemplatesTable: { __name: "tripTemplatesTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeLogsTable: { __name: "exchangeLogsTable" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
  exportLogsTable: { __name: "exportLogsTable" },
  notificationsTable: { __name: "notificationsTable" },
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

function makeSubmittedTrip(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    ownerId: 1,
    tripName: "Test Trip",
    destination: "Vientiane",
    startDate: "2025-07-01",
    endDate: "2025-07-07",
    baseCurrency: "LAK",
    status: "SUBMITTED",
    approverId: null,
    rejectionNote: null,
    exchangeRates: [],
    createdAt: "2025-06-01T00:00:00Z",
    ...overrides,
  };
}

const STATUS_ROUTE = "/api/trips/10/status";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("POST /api/trips/:tripId/status — approve/reject role guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectCallCount = 0;
    state.updateCallCount = 0;
    state.insertCallCount = 0;
    state.nonJoinSelectCount = 0;
    state.advanceTotalLak = 0;
    state.clearedMode = false;
    state.insertValuesList = [];
    state.collabRole = null;
    state.tripWithOwner = {
      trip: makeSubmittedTrip(),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeSubmittedTrip({ status: "APPROVED" });
    state.requestingUser = {
      id: 99,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: null,
    };
  });

  // -------------------------------------------------------------------------
  // EMPLOYEE — blocked before the transition check (no collab role, no priv role)
  // -------------------------------------------------------------------------

  it("returns 403 when an EMPLOYEE tries to approve a SUBMITTED trip", async () => {
    state.requestingUser = { ...state.requestingUser, role: "EMPLOYEE" };

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "APPROVED" });

    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 403 when an EMPLOYEE tries to reject a SUBMITTED trip", async () => {
    state.requestingUser = { ...state.requestingUser, role: "EMPLOYEE" };

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "REJECTED", reason: "Bad expenses" });

    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // FINANCE — passes the role-access gate but is not an assigned approver
  // -------------------------------------------------------------------------

  it("returns 403 when a FINANCE user tries to approve a SUBMITTED trip", async () => {
    state.requestingUser = { ...state.requestingUser, role: "FINANCE" };

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "APPROVED" });

    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 403 when a FINANCE user tries to reject a SUBMITTED trip", async () => {
    state.requestingUser = { ...state.requestingUser, role: "FINANCE" };

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "REJECTED", reason: "Bad expenses" });

    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // PRESIDENT — isManager → isAssignedApprover when no approverId is set
  // -------------------------------------------------------------------------

  it("returns 200 when a PRESIDENT approves a SUBMITTED trip", async () => {
    state.requestingUser = { ...state.requestingUser, role: "PRESIDENT" };
    state.updatedTripRow = makeSubmittedTrip({ status: "APPROVED" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "APPROVED" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  it("returns 200 when a PRESIDENT rejects a SUBMITTED trip", async () => {
    state.requestingUser = { ...state.requestingUser, role: "PRESIDENT" };
    state.updatedTripRow = makeSubmittedTrip({ status: "REJECTED", rejectionNote: "Needs revision" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "REJECTED", reason: "Needs revision" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // ADMIN — also isManager → isAssignedApprover
  // -------------------------------------------------------------------------

  it("returns 200 when an ADMIN approves a SUBMITTED trip", async () => {
    state.requestingUser = { ...state.requestingUser, role: "ADMIN" };
    state.updatedTripRow = makeSubmittedTrip({ status: "APPROVED" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "APPROVED" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  it("returns 200 when an ADMIN rejects a SUBMITTED trip", async () => {
    state.requestingUser = { ...state.requestingUser, role: "ADMIN" };
    state.updatedTripRow = makeSubmittedTrip({ status: "REJECTED", rejectionNote: "Needs revision" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "REJECTED", reason: "Needs revision" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // ADMIN — undo approval: reject a trip that is already in APPROVED state
  //
  // The route allows currentStatus==="APPROVED" && status==="REJECTED" via
  // line 617 (isAssignedApprover path) and the blanket ADMIN override on
  // line 627.  This test exercises that full APPROVED→REJECTED path.
  // -------------------------------------------------------------------------

  it("returns 200 when an ADMIN rejects an already-APPROVED trip", async () => {
    state.requestingUser = { ...state.requestingUser, role: "ADMIN" };
    // Trip is already APPROVED (not SUBMITTED)
    state.tripWithOwner = {
      trip: makeSubmittedTrip({ status: "APPROVED" }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeSubmittedTrip({ status: "REJECTED", rejectionNote: "Undo approval" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "REJECTED", reason: "Undo approval" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // ADMIN — override when a different specific approverId is assigned
  //
  // When approverId is set to another user, isAssignedApprover becomes false
  // for the ADMIN (their id 99 ≠ approverId 42).  The blanket override on
  // line 627 of trips.ts must still set allowed = true.
  // -------------------------------------------------------------------------

  it("returns 200 when an ADMIN approves a SUBMITTED trip that has a different assigned approver", async () => {
    state.requestingUser = { ...state.requestingUser, role: "ADMIN", id: 99 };
    // approverId 42 is NOT the requesting user (99)
    state.tripWithOwner = {
      trip: makeSubmittedTrip({ approverId: 42 }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeSubmittedTrip({ status: "APPROVED", approverId: 42 });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "APPROVED" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  it("returns 200 when an ADMIN rejects a SUBMITTED trip that has a different assigned approver", async () => {
    state.requestingUser = { ...state.requestingUser, role: "ADMIN", id: 99 };
    // approverId 42 is NOT the requesting user (99)
    state.tripWithOwner = {
      trip: makeSubmittedTrip({ approverId: 42 }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeSubmittedTrip({ status: "REJECTED", approverId: 42, rejectionNote: "Overridden" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "REJECTED", reason: "Overridden" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // SUPER_ADMIN — isSuperAdmin bypass allows any transition
  // -------------------------------------------------------------------------

  it("returns 200 when a SUPER_ADMIN approves a SUBMITTED trip", async () => {
    state.requestingUser = { ...state.requestingUser, role: "SUPER_ADMIN" };
    state.updatedTripRow = makeSubmittedTrip({ status: "APPROVED" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "APPROVED" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  it("returns 200 when a SUPER_ADMIN rejects a SUBMITTED trip", async () => {
    state.requestingUser = { ...state.requestingUser, role: "SUPER_ADMIN" };
    state.updatedTripRow = makeSubmittedTrip({ status: "REJECTED", rejectionNote: "Needs revision" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "REJECTED", reason: "Needs revision" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // SUPER_ADMIN — override when a different specific approverId is assigned
  //
  // Parallel to the ADMIN test above: when approverId is set to another user,
  // isAssignedApprover is false for the SUPER_ADMIN (id 99 ≠ approverId 42).
  // The isSuperAdmin bypass on line 627 of trips.ts must still set allowed = true.
  // -------------------------------------------------------------------------

  it("returns 200 when a SUPER_ADMIN rejects a SUBMITTED trip that has a different assigned approver", async () => {
    state.requestingUser = { ...state.requestingUser, role: "SUPER_ADMIN", id: 99 };
    // approverId 42 is NOT the requesting user (99)
    state.tripWithOwner = {
      trip: makeSubmittedTrip({ approverId: 42 }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeSubmittedTrip({ status: "REJECTED", approverId: 42, rejectionNote: "Overridden" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "REJECTED", reason: "Overridden" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  it("returns 200 when a SUPER_ADMIN approves a SUBMITTED trip that has a different assigned approver", async () => {
    state.requestingUser = { ...state.requestingUser, role: "SUPER_ADMIN", id: 99 };
    // approverId 42 is NOT the requesting user (99)
    state.tripWithOwner = {
      trip: makeSubmittedTrip({ approverId: 42 }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeSubmittedTrip({ status: "APPROVED", approverId: 42 });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "APPROVED" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // SUPER_ADMIN — undo approval: reject a trip that is already in APPROVED state
  //
  // The isSuperAdmin bypass on line 627 of trips.ts applies to any allowed
  // transition, including APPROVED→REJECTED.  This test exercises that path
  // so both the ADMIN and SUPER_ADMIN override branches are covered.
  // -------------------------------------------------------------------------

  it("returns 200 when a SUPER_ADMIN rejects an already-APPROVED trip", async () => {
    state.requestingUser = { ...state.requestingUser, role: "SUPER_ADMIN" };
    // Trip is already APPROVED (not SUBMITTED)
    state.tripWithOwner = {
      trip: makeSubmittedTrip({ status: "APPROVED" }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeSubmittedTrip({ status: "REJECTED", rejectionNote: "Undo approval" });

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "REJECTED", reason: "Undo approval" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // Validation: REJECTED requires a non-empty reason regardless of role
  // -------------------------------------------------------------------------

  it("returns 400 when PRESIDENT tries to reject without a reason", async () => {
    state.requestingUser = { ...state.requestingUser, role: "PRESIDENT" };

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "REJECTED" });

    expect(res.status).toBe(400);
    expect(state.updateCallCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// APPROVED → CLEARED transition
// ---------------------------------------------------------------------------

function makeApprovedTrip(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    ownerId: 1,
    tripName: "Test Trip",
    destination: "Vientiane",
    startDate: "2025-07-01",
    endDate: "2025-07-07",
    baseCurrency: "LAK",
    status: "APPROVED",
    approverId: null,
    rejectionNote: null,
    exchangeRates: [],
    createdAt: "2025-06-01T00:00:00Z",
    ...overrides,
  };
}

describe("POST /api/trips/:tripId/status — APPROVED → CLEARED", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectCallCount = 0;
    state.updateCallCount = 0;
    state.insertCallCount = 0;
    state.nonJoinSelectCount = 0;
    state.advanceTotalLak = 0;
    state.clearedMode = true;
    state.insertValuesList = [];
    state.collabRole = null;
    state.tripWithOwner = {
      trip: makeApprovedTrip(),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeApprovedTrip({ status: "CLEARED" });
    state.requestingUser = {
      id: 7,
      role: "FINANCE",
      clerkUserId: "finance_clerk_user",
      fullName: "Finance User",
      email: null,
    };
  });

  // -------------------------------------------------------------------------
  // Success: FINANCE clears an APPROVED trip
  // -------------------------------------------------------------------------

  it("returns 200 when a FINANCE user clears an APPROVED trip with a paymentMethod", async () => {
    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // Validation: paymentMethod is required
  // -------------------------------------------------------------------------

  it("returns 400 when a FINANCE user tries to clear without a paymentMethod", async () => {
    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED" });

    expect(res.status).toBe(400);
    expect(state.updateCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Validation: BANK_TRANSFER requires a bankReference
  // -------------------------------------------------------------------------

  it("returns 400 when BANK_TRANSFER is submitted without a bankReference", async () => {
    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "BANK_TRANSFER" });

    expect(res.status).toBe(400);
    expect(state.updateCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Validation: SALARY_DEDUCTION requires a paymentNote
  // -------------------------------------------------------------------------

  it("returns 400 when SALARY_DEDUCTION is submitted without a paymentNote", async () => {
    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "SALARY_DEDUCTION" });

    expect(res.status).toBe(400);
    expect(state.updateCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Access control: non-FINANCE EMPLOYEE cannot clear
  // -------------------------------------------------------------------------

  it("returns 403 when a plain EMPLOYEE tries to clear an APPROVED trip", async () => {
    state.requestingUser = { ...state.requestingUser, role: "EMPLOYEE" };

    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Persistence: BANK_TRANSFER bankReference is written to the settlement row
  // -------------------------------------------------------------------------

  it("returns 200 and persists bankReference when BANK_TRANSFER is submitted with a valid bankReference", async () => {
    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({
        status: "CLEARED",
        paymentMethod: "BANK_TRANSFER",
        bankReference: "REF-001",
      });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
    // insertValuesList[0] = tripStatusHistory, insertValuesList[1] = tripSettlements
    const settlementInsert = state.insertValuesList[1] as Record<string, unknown>;
    expect(settlementInsert).toBeDefined();
    expect(settlementInsert.paymentMethod).toBe("BANK_TRANSFER");
    expect(settlementInsert.bankReference).toBe("REF-001");
  });

  // -------------------------------------------------------------------------
  // Persistence: SALARY_DEDUCTION paymentNote is written to the settlement row
  // -------------------------------------------------------------------------

  it("returns 200 and persists paymentNote when SALARY_DEDUCTION is submitted with a valid paymentNote", async () => {
    const res = await request(app)
      .post(STATUS_ROUTE)
      .send({
        status: "CLEARED",
        paymentMethod: "SALARY_DEDUCTION",
        paymentNote: "Deduct from July salary",
      });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
    // insertValuesList[0] = tripStatusHistory, insertValuesList[1] = tripSettlements
    const settlementInsert = state.insertValuesList[1] as Record<string, unknown>;
    expect(settlementInsert).toBeDefined();
    expect(settlementInsert.paymentMethod).toBe("SALARY_DEDUCTION");
    expect(settlementInsert.paymentNote).toBe("Deduct from July salary");
  });
});
