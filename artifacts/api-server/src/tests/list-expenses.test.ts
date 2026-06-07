/**
 * Integration tests for the list expenses endpoint.
 *
 * Covers the GET /api/trips/:tripId/expenses handler:
 *
 * What is verified:
 *  - Returns 200 with an array of expenses in the correct shape
 *  - Each expense in the list includes an attachments array
 *  - A non-owner EMPLOYEE receives 403
 *  - MANAGER and FINANCE roles can access a trip they do not own
 *  - An unknown tripId returns 404
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 * The mock pattern mirrors update-expense.test.ts: vi.hoisted() shared
 * state + vi.mock() factories that close over it.
 *
 * DB call sequence for GET /api/trips/:tripId/expenses:
 *   select #1  → loadTrip  (tripsTable, from().where())
 *   leftJoin   → expenses  (dailyExpensesTable ⋈ budgetCategoriesTable,
 *                           from().leftJoin().where().orderBy())
 *   select #2  → attachmentsByExpenses (attachmentsTable, from().where())
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: { id: 1, role: "EMPLOYEE" as string },

  // What loadTrip returns (null → 404)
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

  // Rows returned from the expenses + category left-join query
  expenseRows: [] as Array<{
    expense: Record<string, unknown>;
    categoryName: string | null;
  }>,

  // Rows returned from attachmentsByExpenses (select #2)
  attachmentRows: [] as Record<string, unknown>[],

  // Call counter for the simple where()-terminated selects
  simpleSelectCallCount: 0,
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
    user.role === "MANAGER" || user.role === "FINANCE",
}));

// Drizzle mock — handles the call sequence for GET /api/trips/:tripId/expenses:
//
//   select #1  → loadTrip uses from().where()
//   leftJoin   → expenses query uses from().leftJoin().where().orderBy()
//   select #2  → attachmentsByExpenses uses from().where()
//
// Simple selects (where()-terminated) increment simpleSelectCallCount so we
// can distinguish loadTrip (#1) from attachmentsByExpenses (#2).
// The left-join path is a separate branch that never touches the counter.
vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            // Simple select path: from().where() — used by loadTrip and
            // attachmentsByExpenses
            where: function () {
              state.simpleSelectCallCount++;
              if (state.simpleSelectCallCount === 1) {
                // loadTrip
                return Promise.resolve(
                  state.tripRow ? [state.tripRow] : [],
                );
              }
              // attachmentsByExpenses (any subsequent simple select)
              return Promise.resolve(state.attachmentRows);
            },

            // Left-join path: from().leftJoin().where().orderBy()
            // Used by the expenses query (dailyExpensesTable ⋈ budgetCategoriesTable)
            leftJoin: function (_table: unknown, _on: unknown) {
              return {
                where: function () {
                  return {
                    orderBy: function () {
                      return Promise.resolve(state.expenseRows);
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  },

  tripsTable: {},
  budgetCategoriesTable: {},
  dailyExpensesTable: {},
  attachmentsTable: {},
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

const LIST_ROUTE = "/api/trips/10/expenses";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("GET /api/trips/:tripId/expenses", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.simpleSelectCallCount = 0;
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripRow = makeTripRow(1);
    state.expenseRows = [];
    state.attachmentRows = [];
  });

  // -------------------------------------------------------------------------
  // Happy path — correct shape
  // -------------------------------------------------------------------------

  it("returns 200 with an array of expenses in the correct shape", async () => {
    state.expenseRows = [
      { expense: makeExpenseRow(), categoryName: null },
    ];

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(1);

    const expense = res.body[0];
    expect(expense).toHaveProperty("id", 42);
    expect(expense).toHaveProperty("tripId", 10);
    // expenseDate passes through zod.coerce.date() → serialised as full ISO string
    expect(expense.expenseDate).toMatch(/^2025-06-03/);
    expect(expense).toHaveProperty("description", "Team lunch");
    expect(expense).toHaveProperty("amountPaid", 250);
    expect(expense).toHaveProperty("currency", "THB");
    expect(expense).toHaveProperty("amountLak", 40000);
    expect(expense).toHaveProperty("isNoBill", false);
    expect(expense).toHaveProperty("dayNumber");
    expect(typeof expense.dayNumber).toBe("number");
  });

  it("returns an empty array when the trip has no expenses", async () => {
    state.expenseRows = [];

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("returns multiple expenses when the trip has several", async () => {
    state.expenseRows = [
      { expense: makeExpenseRow({ id: 1, expenseDate: "2025-06-01" }), categoryName: null },
      { expense: makeExpenseRow({ id: 2, expenseDate: "2025-06-02" }), categoryName: null },
      { expense: makeExpenseRow({ id: 3, expenseDate: "2025-06-03" }), categoryName: null },
    ];

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(3);
  });

  // -------------------------------------------------------------------------
  // Attachments
  // -------------------------------------------------------------------------

  it("includes an attachments array on each expense", async () => {
    state.expenseRows = [
      { expense: makeExpenseRow({ id: 42 }), categoryName: null },
    ];
    state.attachmentRows = [
      { id: 7, expenseId: 42, fileType: "image/jpeg", fileUrl: "/objects/uploads/1/receipt.jpg" },
    ];

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body[0].attachments)).toBe(true);
    expect(res.body[0].attachments).toHaveLength(1);
    expect(res.body[0].attachments[0]).toMatchObject({
      id: 7,
      expenseId: 42,
      fileType: "image/jpeg",
      fileUrl: "/objects/uploads/1/receipt.jpg",
    });
  });

  it("includes an empty attachments array when an expense has no attachments", async () => {
    state.expenseRows = [
      { expense: makeExpenseRow({ id: 42 }), categoryName: null },
    ];
    state.attachmentRows = [];

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body[0].attachments).toEqual([]);
  });

  // -------------------------------------------------------------------------
  // Category edge cases (LEFT JOIN to budgetCategoriesTable)
  // -------------------------------------------------------------------------

  it("surfaces categoryName as null when the expense's category was deleted (categoryId set, join misses)", async () => {
    // categoryId points at a category that no longer exists, so the LEFT JOIN
    // yields categoryName: null even though categoryId is non-null.
    state.expenseRows = [
      { expense: makeExpenseRow({ id: 42, categoryId: 7 }), categoryName: null },
    ];

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toHaveProperty("categoryId", 7);
    expect(res.body[0]).toHaveProperty("categoryName", null);
  });

  it("surfaces both categoryId and a valid categoryName when the category exists", async () => {
    state.expenseRows = [
      {
        expense: makeExpenseRow({ id: 42, categoryId: 7 }),
        categoryName: "Meals",
      },
    ];

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toHaveProperty("categoryId", 7);
    expect(res.body[0]).toHaveProperty("categoryName", "Meals");
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 403 when a non-owner EMPLOYEE requests the list", async () => {
    state.requestingUser = { id: 99, role: "EMPLOYEE" };
    // trip.ownerId = 1, requester id = 99 → not the owner, not MANAGER/FINANCE

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty("error");
  });

  it("allows a MANAGER who does not own the trip to see the list", async () => {
    state.requestingUser = { id: 99, role: "MANAGER" };
    state.expenseRows = [
      { expense: makeExpenseRow(), categoryName: null },
    ];

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it("allows a FINANCE user who does not own the trip to see the list", async () => {
    state.requestingUser = { id: 99, role: "FINANCE" };
    state.expenseRows = [
      { expense: makeExpenseRow(), categoryName: null },
    ];

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Not found
  // -------------------------------------------------------------------------

  it("returns 404 when the trip does not exist", async () => {
    state.tripRow = null;

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty("error");
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when tripId is not a number", async () => {
    const res = await request(app).get("/api/trips/not-a-number/expenses");

    expect(res.status).toBe(400);
  });
});
