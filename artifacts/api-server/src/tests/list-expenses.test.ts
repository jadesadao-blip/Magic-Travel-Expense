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

import type { DbMockModule } from "./helpers/dbMock";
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

// drizzle-orm mock — turn asc()/desc()/eq() into inspectable descriptors so
// the @workspace/db mock can honour the handler's actual ORDER BY contract.
// asc(col)/desc(col) capture the *column identity* and direction the handler
// requests; the orderBy() mock below sorts using those descriptors. This means
// a change to the handler's orderBy clause (different column, or desc instead
// of asc) is reflected in the mocked result order — and therefore caught by an
// ordering assertion that seeds rows unsorted.
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: (..._args: unknown[]) => ({ __op: "eq" }),
    asc: (col: unknown) => ({ __order: "asc" as const, col }),
    desc: (col: unknown) => ({ __order: "desc" as const, col }),
  };
});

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
    if (state.tripRow && state.tripRow.ownerId === userId) return "OWNER";
    return null;
  },
  canEditExpenses: (role: string | null) => role === "OWNER" || role === "COLLABORATOR",
  canSubmitTrip: () => false,
  canDeleteTrip: () => false,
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

            // Left-join path: from().leftJoin()...leftJoin().where().orderBy()
            // Route chains TWO leftJoins (categories + recorderTable alias).
            leftJoin: function (_table: unknown, _on: unknown) {
              function makeWhereChain() {
                return {
                  where: function () {
                    return {
                      // Honour the handler's ORDER BY: the descriptors produced
                      // by the mocked asc()/desc() carry the requested column and
                      // direction, so we sort state.expenseRows exactly as the DB
                      // would. Rows can therefore be seeded unsorted and the
                      // response order reflects the handler's real orderBy clause.
                      orderBy: function (
                        ...orders: Array<{ __order: "asc" | "desc"; col: unknown }>
                      ) {
                        const sorted = [...state.expenseRows].sort((a, b) => {
                          for (const o of orders) {
                            const key = o.col as string;
                            const dir = o.__order === "desc" ? -1 : 1;
                            const av = a.expense[key] as string | number;
                            const bv = b.expense[key] as string | number;
                            if (av < bv) return -1 * dir;
                            if (av > bv) return 1 * dir;
                          }
                          return 0;
                        });
                        return Promise.resolve(sorted);
                      },
                    };
                  },
                };
              }
              return {
                // second leftJoin (recorderTable alias)
                leftJoin: function (_t2: unknown, _on2: unknown) {
                  return makeWhereChain();
                },
                ...makeWhereChain(),
              };
            },
          };
        },
      };
    },
  },

  tripsTable: {},
  // Column markers: the values are the property names the orderBy mock reads off
  // each expense row, so asc(dailyExpensesTable.expenseDate) sorts by the row's
  // expenseDate, asc(dailyExpensesTable.id) sorts by its id, etc.
  budgetCategoriesTable: { id: "id", categoryName: "categoryName" },
  activitiesTable: {},
  dailyExpensesTable: {
    id: "id",
    tripId: "tripId",
    categoryId: "categoryId",
    expenseDate: "expenseDate",
  },
  attachmentsTable: {},
  usersTable: {},
  tripCollaboratorsTable: { role: "role", tripId: "tripId", userId: "userId" },
  tripTemplatesTable: {},
  tripStatusHistoryTable: {},
  tripSettlementsTable: {},
  advanceCashRecordsTable: {},
  perDiemRecordsTable: {},
  exchangeLogsTable: {},
  exchangeRateCacheTable: {},
  employeeLevelsTable: {},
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
  // Ordering — expenseDate ASC, then id ASC (the handler ORDER BY contract)
  // -------------------------------------------------------------------------
  //
  // The handler orders results via
  //   .orderBy(asc(dailyExpensesTable.expenseDate), asc(dailyExpensesTable.id))
  // The drizzle mock interprets those asc()/desc() descriptors and sorts
  // accordingly (see the @workspace/db mock above), so rows are seeded
  // deliberately OUT OF ORDER. If the ORDER BY clause regresses — a different
  // column, a flipped direction, a dropped tiebreak, or removal entirely — the
  // mocked result order changes and these assertions fail.

  it("returns expenses in expenseDate ASC, id ASC order with matching day numbers", async () => {
    // Intentionally scrambled: dates out of order AND, within the shared
    // 2025-06-02 date, the higher id (21) seeded before the lower id (20) to
    // exercise the secondary id ASC tiebreak.
    state.expenseRows = [
      { expense: makeExpenseRow({ id: 30, expenseDate: "2025-06-05" }), categoryName: null },
      { expense: makeExpenseRow({ id: 21, expenseDate: "2025-06-02" }), categoryName: null },
      { expense: makeExpenseRow({ id: 10, expenseDate: "2025-06-01" }), categoryName: null },
      { expense: makeExpenseRow({ id: 20, expenseDate: "2025-06-02" }), categoryName: null },
    ];

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(4);

    // Response array arrives sorted by expenseDate ASC, then id ASC.
    expect(res.body.map((e: { id: number }) => e.id)).toEqual([10, 20, 21, 30]);
    expect(res.body.map((e: { expenseDate: string }) => e.expenseDate.slice(0, 10))).toEqual([
      "2025-06-01",
      "2025-06-02",
      "2025-06-02",
      "2025-06-05",
    ]);

    // Day numbers are computed from the trip startDate (2025-06-01) and must
    // line up with the sorted dates: day 1, day 2, day 2, day 5 — non-decreasing
    // across the sorted result.
    expect(res.body.map((e: { dayNumber: number }) => e.dayNumber)).toEqual([1, 2, 2, 5]);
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
    state.requestingUser = { id: 99, role: "PRESIDENT" };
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
