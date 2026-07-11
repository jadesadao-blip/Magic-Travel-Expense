/**
 * Integration tests for the expense soft-deletion endpoint.
 *
 * Covers DELETE /api/expenses/:expenseId
 *
 * Current behaviour: the route soft-deletes by setting deletedAt on
 * dailyExpensesTable via UPDATE, then returns 204.
 *
 * What is verified:
 *  - A valid request returns 204
 *  - A non-owner receives 403
 *  - A missing trip returns 403
 *  - An unknown expense returns 404
 *  - A non-numeric expenseId returns 400
 *  - A non-owner EMPLOYEE (trip EDITOR) who did NOT record the expense receives 403
 *  - A trip MANAGER (trip OWNER role, non-expense-recorder) can delete any expense
 *  - The expense recorder (owner) can delete their own expense regardless of trip role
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
  requestingUser: { id: 1, role: "EMPLOYEE" as string },

  // Controls what the expense SELECT returns (null → 404)
  expenseRow: null as null | {
    id: number;
    tripId: number;
    categoryId: number | null;
    expenseDate: string;
    description: string;
    amountPaid: number;
    currency: string;
    exchangeRate: number;
    amountLak: number;
    isNoBill: boolean;
    remark: string | null;
    createdAt: string;
    deletedAt: null;
    recordedByUserId: number | null;
  },

  // Controls what loadTrip returns (null → 403)
  tripRow: null as null | {
    id: number;
    ownerId: number;
    startDate: string;
    endDate: string;
    tripName: string;
    destination: string;
    baseCurrency: string;
    status: string;
    exchangeRates: unknown[];
    createdAt: string;
  },

  // When set, getTripRole returns this role instead of deriving from ownerId.
  // Use this to simulate EDITOR / VIEWER / null collaborator roles.
  overrideRole: null as string | null,

  // Call counters reset in beforeEach
  selectCallCount: 0,
  updateCallCount: 0,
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
    user.role === "PRESIDENT" || user.role === "FINANCE",
  isSuperAdmin: (user: any) => user.role === "SUPER_ADMIN",
  canManageAllTrips: (user: any) =>
    user.role === "ADMIN" || user.role === "SUPER_ADMIN",
}));

vi.mock("../lib/tripPermissions", () => ({
  getTripRole: async (_tripId: number, userId: number) => {
    // Allow tests to pin a specific role via overrideRole.
    if (state.overrideRole !== null) return state.overrideRole;
    if (state.tripRow && state.tripRow.ownerId === userId) return "OWNER";
    return null;
  },
  // Match the real implementation: OWNER and EDITOR may edit/delete expenses.
  canEditExpenses: (role: string | null) =>
    role === "OWNER" || role === "EDITOR",
  canSubmitTrip: () => false,
}));

const TABLES = vi.hoisted(() => ({
  tripsTable: { __name: "tripsTable" } as object,
  dailyExpensesTable: { __name: "dailyExpensesTable" } as object,
  attachmentsTable: { __name: "attachmentsTable" } as object,
}));

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            where: function () {
              state.selectCallCount++;
              if (state.selectCallCount === 1) {
                // expense lookup (with isNull guard)
                return Promise.resolve(
                  state.expenseRow ? [state.expenseRow] : [],
                );
              }
              if (state.selectCallCount === 2) {
                // loadTrip
                return Promise.resolve(
                  state.tripRow ? [state.tripRow] : [],
                );
              }
              return Promise.resolve([]);
            },
          };
        },
      };
    },

    update: function (_table: object) {
      return {
        set: function () {
          return {
            where: function () {
              state.updateCallCount++;
              return Promise.resolve();
            },
          };
        },
      };
    },

    delete: function (_table: object) {
      return { where: function () { return Promise.resolve(); } };
    },

    insert: function (_table: object) {
      return { values: function () { return Promise.resolve(); } };
    },
  },

  tripsTable: TABLES.tripsTable,
  dailyExpensesTable: TABLES.dailyExpensesTable,
  attachmentsTable: TABLES.attachmentsTable,
  usersTable: { __name: "usersTable" },
  budgetCategoriesTable: { __name: "budgetCategoriesTable" },
  activitiesTable: {},
  tripSettlementsTable: { __name: "tripSettlementsTable" },
  advanceCashRecordsTable: { __name: "advanceCashRecordsTable" },
  perDiemRecordsTable: { __name: "perDiemRecordsTable" },
  exchangeLogsTable: { __name: "exchangeLogsTable" },
  tripStatusHistoryTable: { __name: "tripStatusHistoryTable" },
  tripTemplatesTable: { __name: "tripTemplatesTable" },
  tripCollaboratorsTable: { __name: "tripCollaboratorsTable", role: "role", tripId: "tripId", userId: "userId" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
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

function makeTripRow(ownerId = 1) {
  return {
    id: 10,
    ownerId,
    startDate: "2025-06-01",
    endDate: "2025-06-10",
    tripName: "Test Trip",
    destination: "Bangkok",
    baseCurrency: "LAK",
    status: "ACTIVE",
    exchangeRates: [],
    createdAt: "2025-06-01T00:00:00Z",
  };
}

function makeExpenseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    tripId: 10,
    categoryId: null,
    expenseDate: "2025-06-03",
    description: "Team lunch",
    amountPaid: 250,
    currency: "THB",
    exchangeRate: 160,
    amountLak: 40000,
    isNoBill: false,
    remark: null,
    createdAt: "2025-06-03T12:00:00Z",
    deletedAt: null,
    recordedByUserId: 1,
    ...overrides,
  };
}

const DELETE_ROUTE = "/api/expenses/42";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("DELETE /api/expenses/:expenseId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectCallCount = 0;
    state.updateCallCount = 0;
    state.overrideRole = null;
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.expenseRow = makeExpenseRow();
    state.tripRow = makeTripRow(1);
  });

  // -------------------------------------------------------------------------
  // Happy path
  // -------------------------------------------------------------------------

  it("returns 204 when the owner soft-deletes an expense", async () => {
    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(204);
  });

  it("soft-deletes the expense via UPDATE (sets deletedAt)", async () => {
    await request(app).delete(DELETE_ROUTE);

    expect(state.updateCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // Access control — owner/recorder scenarios
  // -------------------------------------------------------------------------

  it("returns 204 when the expense recorder (non-trip-owner EDITOR) deletes their own expense", async () => {
    // User 2 is an EDITOR on the trip but NOT the trip owner.
    // They recorded the expense — isRecorder is true — so they may delete it.
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    state.expenseRow = makeExpenseRow({ recordedByUserId: 2 });
    state.overrideRole = "EDITOR";

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(204);
    expect(state.updateCallCount).toBe(1);
  });

  it("returns 403 when a non-owner EMPLOYEE (EDITOR) tries to delete someone else's expense", async () => {
    // User 2 has EDITOR access to the trip but did NOT record expense 42
    // (which was recorded by user 1). Deleting another member's record is forbidden.
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    state.expenseRow = makeExpenseRow({ recordedByUserId: 1 });
    state.overrideRole = "EDITOR";

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 204 when the trip MANAGER (OWNER role, non-recorder) deletes any expense", async () => {
    // User 2 is the trip OWNER (manager) but did NOT record the expense.
    // Trip owners can delete any expense in their trip regardless of recorder.
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    state.expenseRow = makeExpenseRow({ recordedByUserId: 1 });
    state.tripRow = makeTripRow(2); // user 2 owns the trip
    state.overrideRole = "OWNER";

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(204);
    expect(state.updateCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // Access control — admin bypass scenarios
  // -------------------------------------------------------------------------

  it("returns 204 when an ADMIN who does not own the trip deletes an expense", async () => {
    state.requestingUser = { id: 2, role: "ADMIN" };
    // trip.ownerId = 1, status ACTIVE → ownership bypassed via canManageAllTrips

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(204);
    expect(state.updateCallCount).toBe(1);
  });

  it("returns 403 when an ADMIN tries to delete an expense on a LOCKED trip", async () => {
    state.requestingUser = { id: 2, role: "ADMIN" };
    state.tripRow = { ...makeTripRow(1), status: "SUBMITTED" };
    // ADMIN bypasses ownership but still respects the lock

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 204 when a SUPER_ADMIN deletes an expense on a LOCKED trip (lock bypass)", async () => {
    state.requestingUser = { id: 2, role: "SUPER_ADMIN" };
    state.tripRow = { ...makeTripRow(1), status: "SUBMITTED" };

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(204);
    expect(state.updateCallCount).toBe(1);
  });

  it("returns 403 when the requesting user does not own the trip", async () => {
    state.requestingUser = { id: 2, role: "EMPLOYEE" };

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 403 when a PRESIDENT who is not the trip owner attempts deletion", async () => {
    state.requestingUser = { id: 99, role: "PRESIDENT" };

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 403 when the trip record is missing after the expense is found", async () => {
    state.tripRow = null;

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.updateCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Not found
  // -------------------------------------------------------------------------

  it("returns 404 when the expense does not exist", async () => {
    state.expenseRow = null;

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(404);
    expect(state.updateCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when expenseId is not a number", async () => {
    const res = await request(app).delete("/api/expenses/not-a-number");

    expect(res.status).toBe(400);
    expect(state.updateCallCount).toBe(0);
  });
});
