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
              // budgetCategoriesTable SELECT
              return {
                orderBy: function () {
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

    insert: function (_table: unknown) {
      return {
        values: function (_vals: unknown) {
          state.insertCallCount++;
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
