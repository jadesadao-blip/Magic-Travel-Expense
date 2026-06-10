/**
 * Integration tests for the expense deletion endpoint.
 *
 * Covers DELETE /api/expenses/:expenseId
 *
 * What is verified:
 *  - A valid request returns 204 and deletes attachments BEFORE the expense
 *  - A non-owner receives 403 and nothing is deleted
 *  - An unknown expense receives 404 and nothing is deleted
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 * The mock pattern mirrors create-expense.test.ts: vi.hoisted() shared state +
 * vi.mock() factories that close over it.
 */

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
  },

  // Controls what loadTrip returns (null → trip not found → 403)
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
  dailyExpensesTable: { __name: "dailyExpensesTable" } as object,
  attachmentsTable: { __name: "attachmentsTable" } as object,
}));

// Drizzle mock — handles the call sequence for DELETE /expenses/:expenseId:
//
//   select #1  → expense lookup (dailyExpensesTable)
//   select #2  → loadTrip (tripsTable)
//   delete #1  → attachmentsTable DELETE … WHERE expenseId = ?
//   delete #2  → dailyExpensesTable DELETE … WHERE id = ?
//
vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            where: function () {
              state.selectCallCount++;
              if (state.selectCallCount === 1) {
                // expense lookup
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

    delete: function (table: object) {
      return {
        where: function () {
          state.deleteCallCount++;
          // Identify the table by its sentinel identity, not by call order.
          if (table === TABLES.attachmentsTable) {
            state.deleteOrder.push("attachmentsTable");
          } else if (table === TABLES.dailyExpensesTable) {
            state.deleteOrder.push("dailyExpensesTable");
          } else {
            state.deleteOrder.push("unknownTable");
          }
          return Promise.resolve();
        },
      };
    },
  },

  tripsTable: TABLES.tripsTable,
  dailyExpensesTable: TABLES.dailyExpensesTable,
  attachmentsTable: TABLES.attachmentsTable,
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
    state.deleteCallCount = 0;
    state.deleteOrder = [];
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.expenseRow = makeExpenseRow();
    state.tripRow = makeTripRow(1);
  });

  // -------------------------------------------------------------------------
  // Happy path
  // -------------------------------------------------------------------------

  it("returns 204 when the owner deletes an expense", async () => {
    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(204);
  });

  it("deletes attachments before deleting the expense", async () => {
    await request(app).delete(DELETE_ROUTE);

    expect(state.deleteCallCount).toBe(2);
    expect(state.deleteOrder[0]).toBe("attachmentsTable");
    expect(state.deleteOrder[1]).toBe("dailyExpensesTable");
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
    // No deletions should have been executed
    expect(state.deleteCallCount).toBe(0);
  });

  it("returns 403 when a MANAGER who is not the trip owner attempts deletion", async () => {
    // MANAGER role grants canSeeAllTrips but canMutateTrip only checks ownerId
    state.requestingUser = { id: 99, role: "PRESIDENT" };
    // trip.ownerId = 1, requester id = 99 → canMutateTrip returns false

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    // No deletions should have been executed
    expect(state.deleteCallCount).toBe(0);
  });

  it("returns 403 when the trip record is missing after the expense is found", async () => {
    // Expense exists but the trip it references has been deleted or is otherwise absent.
    // The handler's `!trip` branch collapses with the canMutateTrip check → 403.
    state.tripRow = null;

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    // No deletions should have been executed
    expect(state.deleteCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Not found
  // -------------------------------------------------------------------------

  it("returns 404 when the expense does not exist", async () => {
    state.expenseRow = null;

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(404);
    // No deletions should have been executed
    expect(state.deleteCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when expenseId is not a number", async () => {
    const res = await request(app).delete("/api/expenses/not-a-number");

    expect(res.status).toBe(400);
    expect(state.deleteCallCount).toBe(0);
  });
});
