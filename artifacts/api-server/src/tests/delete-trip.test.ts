/**
 * Integration tests for the trip soft-deletion endpoint.
 *
 * Covers DELETE /api/trips/:tripId
 *
 * Current behaviour: the route soft-deletes by setting deletedAt on
 * tripsTable and dailyExpensesTable via UPDATE, then returns 200 + message.
 *
 * What is verified:
 *  - A valid request returns 200 with a success message
 *  - The owner can delete an ACTIVE trip
 *  - A non-owner receives 403
 *  - A non-existent trip returns 404
 *  - A non-numeric tripId returns 400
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

  // Controls what loadTripWithOwner returns (null → 404)
  tripRow: null as null | {
    trip: {
      id: number;
      ownerId: number;
      tripName: string;
      destination: string;
      startDate: string;
      endDate: string;
      baseCurrency: string;
      status: string;
      exchangeRates: unknown[];
      createdAt: string;
    };
    ownerName: string;
  },

  // Tracks update calls (table name → call count)
  updateOrder: [] as string[],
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
}));

vi.mock("../lib/tripPermissions", () => ({
  getTripRole: async (_tripId: number, userId: number) => {
    if (state.tripRow && state.tripRow.trip.ownerId === userId) return "OWNER";
    return null;
  },
  canEditExpenses: () => true,
  canSubmitTrip: () => false,
  canDeleteTrip: (role: string | null) => role === "OWNER",
}));

// Distinct sentinel objects so the update mock can identify which table is
// being updated from the actual argument.
const TABLES = vi.hoisted(() => ({
  tripsTable: { __name: "tripsTable" } as object,
  usersTable: { __name: "usersTable" } as object,
  dailyExpensesTable: { __name: "dailyExpensesTable" } as object,
  attachmentsTable: { __name: "attachmentsTable" } as object,
  budgetCategoriesTable: { __name: "budgetCategoriesTable" } as object,
}));

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            // loadTripWithOwner uses innerJoin before where
            innerJoin: function () {
              return {
                where: function () {
                  return Promise.resolve(
                    state.tripRow ? [state.tripRow] : [],
                  );
                },
              };
            },
            where: function () {
              return Promise.resolve([]);
            },
          };
        },
      };
    },

    update: function (table: object) {
      return {
        set: function () {
          return {
            where: function () {
              state.updateCallCount++;
              if (table === TABLES.tripsTable) {
                state.updateOrder.push("tripsTable");
              } else if (table === TABLES.dailyExpensesTable) {
                state.updateOrder.push("dailyExpensesTable");
              } else {
                state.updateOrder.push("unknownTable");
              }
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
  usersTable: TABLES.usersTable,
  dailyExpensesTable: TABLES.dailyExpensesTable,
  attachmentsTable: TABLES.attachmentsTable,
  budgetCategoriesTable: TABLES.budgetCategoriesTable,
  activitiesTable: { __name: "activitiesTable" },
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
    trip: {
      id: 7,
      ownerId,
      tripName: "Test Trip",
      destination: "Vientiane",
      startDate: "2025-07-01",
      endDate: "2025-07-10",
      baseCurrency: "LAK",
      status: "ACTIVE",
      exchangeRates: [],
      createdAt: "2025-07-01T00:00:00Z",
    },
    ownerName: "Test User",
  };
}

const DELETE_ROUTE = "/api/trips/7";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("DELETE /api/trips/:tripId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.updateCallCount = 0;
    state.updateOrder = [];
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripRow = makeTripRow(1);
  });

  // -------------------------------------------------------------------------
  // Happy path
  // -------------------------------------------------------------------------

  it("returns 200 with message when the owner soft-deletes a trip", async () => {
    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body.message).toBeTruthy();
  });

  it("soft-deletes the trip and its expenses via UPDATE", async () => {
    await request(app).delete(DELETE_ROUTE);

    expect(state.updateCallCount).toBe(2);
    expect(state.updateOrder).toContain("tripsTable");
    expect(state.updateOrder).toContain("dailyExpensesTable");
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 403 when the requesting user does not own the trip", async () => {
    state.requestingUser = { id: 2, role: "EMPLOYEE" };

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.updateCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Not found
  // -------------------------------------------------------------------------

  it("returns 404 when the trip does not exist", async () => {
    state.tripRow = null;

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(404);
    expect(state.updateCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when tripId is not a number", async () => {
    const res = await request(app).delete("/api/trips/not-a-number");

    expect(res.status).toBe(400);
    expect(state.updateCallCount).toBe(0);
  });
});
