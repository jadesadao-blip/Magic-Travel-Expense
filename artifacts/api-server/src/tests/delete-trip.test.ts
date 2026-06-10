/**
 * Integration tests for the trip deletion endpoint.
 *
 * Covers DELETE /api/trips/:tripId
 *
 * What is verified:
 *  - A valid request returns 204 and deletes all related data in the correct
 *    order: attachments → expenses → budget categories → trip
 *  - When the trip has no expenses, the attachments delete is skipped
 *  - A non-owner receives 403 and nothing is deleted
 *  - A non-existent trip returns 404 and nothing is deleted
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 * The mock pattern mirrors delete-expense.test.ts: vi.hoisted() shared state
 * + vi.mock() factories that close over it.
 */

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

  // Controls the expense IDs returned for the trip (empty → skip attachment delete)
  expenseIds: [] as { id: number }[],

  // Tracks which tables were deleted, in order
  deleteOrder: [] as string[],

  // Call counters reset in beforeEach
  selectCallCount: 0,
  deleteCallCount: 0,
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

// Distinct sentinel objects so the delete mock can identify which table is
// being deleted from the actual argument — not from call order.
const TABLES = vi.hoisted(() => ({
  tripsTable: { __name: "tripsTable" } as object,
  usersTable: { __name: "usersTable" } as object,
  dailyExpensesTable: { __name: "dailyExpensesTable" } as object,
  attachmentsTable: { __name: "attachmentsTable" } as object,
  budgetCategoriesTable: { __name: "budgetCategoriesTable" } as object,
}));

// Drizzle mock — handles the call sequence for DELETE /trips/:tripId:
//
//   select #1  → loadTripWithOwner (tripsTable + innerJoin usersTable)
//   select #2  → expense IDs lookup (dailyExpensesTable)
//   delete #1  → attachmentsTable (only when expenseIds is non-empty)
//   delete #2  → dailyExpensesTable
//   delete #3  → budgetCategoriesTable
//   delete #4  → tripsTable
//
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
                  state.selectCallCount++;
                  // select #1: loadTripWithOwner
                  return Promise.resolve(
                    state.tripRow ? [state.tripRow] : [],
                  );
                },
              };
            },
            // expense IDs lookup uses where directly (no join)
            where: function () {
              state.selectCallCount++;
              // select #2: expense IDs for the trip
              return Promise.resolve(state.expenseIds);
            },
          };
        },
      };
    },

    delete: function (table: object) {
      return {
        where: function () {
          state.deleteCallCount++;
          if (table === TABLES.attachmentsTable) {
            state.deleteOrder.push("attachmentsTable");
          } else if (table === TABLES.dailyExpensesTable) {
            state.deleteOrder.push("dailyExpensesTable");
          } else if (table === TABLES.budgetCategoriesTable) {
            state.deleteOrder.push("budgetCategoriesTable");
          } else if (table === TABLES.tripsTable) {
            state.deleteOrder.push("tripsTable");
          } else {
            state.deleteOrder.push("unknownTable");
          }
          return Promise.resolve();
        },
      };
    },
  },

  tripsTable: TABLES.tripsTable,
  usersTable: TABLES.usersTable,
  dailyExpensesTable: TABLES.dailyExpensesTable,
  attachmentsTable: TABLES.attachmentsTable,
  budgetCategoriesTable: TABLES.budgetCategoriesTable,
}));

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
    state.selectCallCount = 0;
    state.deleteCallCount = 0;
    state.deleteOrder = [];
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripRow = makeTripRow(1);
    state.expenseIds = [{ id: 101 }, { id: 102 }];
  });

  // -------------------------------------------------------------------------
  // Happy path — trip with expenses
  // -------------------------------------------------------------------------

  it("returns 204 when the owner deletes a trip", async () => {
    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(204);
  });

  it("deletes attachments, expenses, categories, and trip in order", async () => {
    await request(app).delete(DELETE_ROUTE);

    expect(state.deleteCallCount).toBe(4);
    expect(state.deleteOrder).toEqual([
      "attachmentsTable",
      "dailyExpensesTable",
      "budgetCategoriesTable",
      "tripsTable",
    ]);
  });

  // -------------------------------------------------------------------------
  // Happy path — trip with no expenses
  // -------------------------------------------------------------------------

  it("skips the attachment delete when the trip has no expenses", async () => {
    state.expenseIds = [];

    await request(app).delete(DELETE_ROUTE);

    expect(state.deleteOrder).toEqual([
      "dailyExpensesTable",
      "budgetCategoriesTable",
      "tripsTable",
    ]);
    expect(state.deleteCallCount).toBe(3);
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 403 when the requesting user does not own the trip", async () => {
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    // trip.ownerId = 1, requester id = 2 → not allowed

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.deleteCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Not found
  // -------------------------------------------------------------------------

  it("returns 404 when the trip does not exist", async () => {
    state.tripRow = null;

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(404);
    expect(state.deleteCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when tripId is not a number", async () => {
    const res = await request(app).delete("/api/trips/not-a-number");

    expect(res.status).toBe(400);
    expect(state.deleteCallCount).toBe(0);
  });
});
