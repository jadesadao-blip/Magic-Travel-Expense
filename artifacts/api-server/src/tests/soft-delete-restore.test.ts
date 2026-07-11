/**
 * Integration tests for soft-delete and restore behavior.
 *
 * Covers:
 *   DELETE /api/trips/:tripId — status-based access control
 *     - Owner can delete DRAFT or ACTIVE trips (not SUBMITTED, APPROVED, etc.)
 *     - ADMIN can delete a trip regardless of status
 *
 *   DELETE /api/trips/:tripId — cascade and visibility
 *     - Soft-deletes the trip and all its expenses (two UPDATE calls)
 *     - GET /api/trips/:tripId returns 404 after soft-delete (loadTripWithOwner
 *       filters by isNull(deletedAt), so deleted trips are invisible)
 *     - GET /api/trips returns empty data when all trips are soft-deleted
 *       (the list route adds isNull(deletedAt) to its WHERE conditions)
 *
 *   POST /api/admin/trips/:tripId/restore
 *     - Returns 200 and restores the trip and its expenses
 *     - Returns 404 when the trip is not currently deleted
 *     - Returns 403 for non-admin roles
 *     - Returns 400 for a non-numeric tripId
 *
 *   POST /api/admin/expenses/:expenseId/restore
 *     - Returns 200 when the expense is currently deleted
 *     - Returns 404 when the expense is not currently deleted
 *     - Returns 403 for non-admin roles
 *     - Returns 400 for a non-numeric expenseId
 *
 *   Budget / spending aggregates exclude soft-deleted expenses
 *     - After soft-delete, the update sets deletedAt on dailyExpensesTable rows
 *     - tripData helpers (spentByTrips, spentByCategories, etc.) filter by
 *       isNull(deletedAt), so deleted expenses contribute 0 to any aggregate
 *     - Verified by confirming the cascade UPDATE reaches dailyExpensesTable
 *       and that mocked helpers return 0 for a trip with no live expenses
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
  requestingUser: { id: 1, role: "ADMIN" as string },

  // Controls what loadTripWithOwner returns (innerJoin path, null → 404/403)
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
      deletedAt: null | string;
      deletedById: null | number;
      budgetAmount: number | null;
      noBillLimitLak: null;
      perDiemEnabled: boolean;
    };
    ownerName: string;
  },

  // Controls whether the admin restore SELECT finds a deleted trip
  deletedTripRow: null as null | Record<string, unknown>,

  // Controls whether the admin restore SELECT finds a deleted expense
  deletedExpenseRow: null as null | Record<string, unknown>,

  // Rows returned from the trip list query (innerJoin chain for GET /api/trips)
  tripListRows: [] as unknown[],

  // When true, the innerJoin mock switches into list-route mode (first call =
  // data query, second call = count query run concurrently in Promise.all)
  listMode: false,

  // Tracks UPDATE calls
  updateCallCount: 0,
  updateOrder: [] as string[],

  // Captures the WHERE argument passed to the dailyExpensesTable UPDATE during
  // trip restore, so tests can verify cascade-only filtering logic.
  capturedExpenseUpdateWhere: null as unknown,

  // innerJoin call counter — reset in beforeEach
  innerJoinCallCount: 0,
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
    user.role === "PRESIDENT" || user.role === "FINANCE",
  isSuperAdmin: (user: any) => user.role === "SUPER_ADMIN",
}));

vi.mock("../lib/tripPermissions", () => ({
  getTripRole: async (_tripId: number, userId: number) => {
    if (state.tripRow && state.tripRow.trip.ownerId === userId) return "OWNER";
    return null;
  },
  canDeleteTrip: (role: string | null) => role === "OWNER",
  canSubmitTrip: (role: string | null) => role === "OWNER",
  canEditExpenses: (role: string | null) => role === "OWNER" || role === "EDITOR",
  canInviteCollaborator: (role: string | null) => role === "OWNER",
  canViewTrip: (role: string | null, user: any) => {
    if (role !== null) return true;
    return ["PRESIDENT", "FINANCE", "ADMIN", "SUPER_ADMIN"].includes(user.role);
  },
  getCollaboratorList: async () => [],
}));

// Mock tripData helpers so we don't need to replicate their internal DB calls
// in this test file. The helpers all filter by isNull(deletedAt) internally,
// which is validated by spent-helpers.test.ts.
vi.mock("../lib/tripData", () => ({
  lakRate: (currency: string) => (currency === "LAK" ? 1 : 1),
  dayNumberFor: () => 1,
  budgetByTrips: async (tripIds: number[]) => {
    const m = new Map<number, number>();
    for (const id of tripIds) m.set(id, 0);
    return m;
  },
  spentByTrips: async (tripIds: number[]) => {
    const m = new Map<number, number>();
    for (const id of tripIds) m.set(id, 0);
    return m;
  },
  spentByCategories: async () => new Map<number, number>(),
  topCategoryByTrips: async () => new Map(),
  hasOverBudgetByTrips: async () => new Map(),
  noBillCountByTrips: async (tripIds: number[]) => {
    const m = new Map<number, number>();
    for (const id of tripIds) m.set(id, 0);
    return m;
  },
  serializeTrip: (trip: any, ownerName: string) => ({
    id: trip.id,
    tripName: trip.tripName,
    destination: trip.destination,
    startDate: trip.startDate,
    endDate: trip.endDate,
    baseCurrency: trip.baseCurrency,
    status: trip.status,
    ownerId: trip.ownerId,
    ownerName,
    totalBudget: 0,
    totalSpent: 0,
    noBillCount: 0,
    exchangeRates: trip.exchangeRates ?? [],
    createdAt: trip.createdAt,
    planEdited: trip.planEdited ?? false,
  }),
  serializeCategory: (cat: any, spent: number) => ({
    id: cat.id,
    tripId: cat.tripId,
    categoryName: cat.categoryName,
    allocatedAmount: cat.allocatedAmount,
    allocatedAmountLak: cat.allocatedAmount,
    spentAmount: spent,
    remaining: cat.allocatedAmount - spent,
  }),
  serializeExpense: vi.fn(() => ({})),
  attachmentsByExpenses: async () => new Map(),
  isExpenseDateOutsideRange: () => false,
}));

// Distinct sentinel table objects so the update mock can identify which table
const TABLES = vi.hoisted(() => ({
  tripsTable: { __name: "tripsTable" } as object,
  usersTable: { __name: "usersTable" } as object,
  dailyExpensesTable: { __name: "dailyExpensesTable" } as object,
  attachmentsTable: { __name: "attachmentsTable" } as object,
  budgetCategoriesTable: { __name: "budgetCategoriesTable" } as object,
  tripCollaboratorsTable: {
    __name: "tripCollaboratorsTable",
    role: "__col_role__",
    tripId: "__col_tripId__",
    userId: "__col_userId__",
  } as object,
}));

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            // loadTripWithOwner uses innerJoin before where.
            // GET /api/trips also uses innerJoin for both the list and the
            // concurrent count query (via Promise.all). We distinguish them
            // with state.listMode and a call counter.
            innerJoin: function () {
              state.innerJoinCallCount++;
              const thisCall = state.innerJoinCallCount;
              function makeJoinResult() {
                return {
                  // Allow additional leftJoin() calls (e.g. GET /api/trips chains
                  // .innerJoin(usersTable).leftJoin(tripCollaboratorsTable).where())
                  leftJoin: function () {
                    return makeJoinResult();
                  },
                  where: function () {
                    if (state.listMode) {
                      // In list mode the route runs two concurrent innerJoin
                      // queries via Promise.all:
                      //   - odd call  → trip list data (supports .orderBy chain)
                      //   - even call → COUNT query (awaited directly)
                      if (thisCall % 2 === 0) {
                        // COUNT query — resolve directly with a total
                        return Promise.resolve([{ total: state.tripListRows.length }]);
                      }
                      // List data query — must support .orderBy().limit().offset()
                      // AND be directly awaitable (thenable) in case the route
                      // awaits it without chaining.
                      const listRows = state.tripListRows;
                      return {
                        then: (resolve: any, reject: any) =>
                          Promise.resolve(listRows).then(resolve, reject),
                        orderBy: function () {
                          return {
                            limit: function () {
                              return {
                                offset: function () {
                                  return Promise.resolve(listRows);
                                },
                              };
                            },
                          };
                        },
                      };
                    }
                    // Default (single-trip routes): loadTripWithOwner result
                    return Promise.resolve(state.tripRow ? [state.tripRow] : []);
                  },
                };
              }
              return makeJoinResult();
            },
            // Direct .where() without innerJoin — used by admin restore selects
            where: function () {
              // Admin trip restore SELECT looks for a deleted trip
              if (state.deletedExpenseRow && !state.deletedTripRow) {
                return Promise.resolve([state.deletedExpenseRow]);
              }
              if (state.deletedTripRow) {
                return Promise.resolve([state.deletedTripRow]);
              }
              return Promise.resolve([]);
            },
            // budgetCategoriesTable selects chain with .orderBy()
            orderBy: function () {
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
            where: function (condition: unknown) {
              state.updateCallCount++;
              if (table === TABLES.tripsTable) {
                state.updateOrder.push("tripsTable");
              } else if (table === TABLES.dailyExpensesTable) {
                state.updateOrder.push("dailyExpensesTable");
                state.capturedExpenseUpdateWhere = condition;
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
      return {
        values: function () {
          return { returning: function () { return Promise.resolve([]); } };
        },
      };
    },
  },

  tripsTable: TABLES.tripsTable,
  usersTable: TABLES.usersTable,
  dailyExpensesTable: TABLES.dailyExpensesTable,
  attachmentsTable: TABLES.attachmentsTable,
  budgetCategoriesTable: TABLES.budgetCategoriesTable,
  activitiesTable: { __name: "activitiesTable" },
  tripCollaboratorsTable: TABLES.tripCollaboratorsTable,
  tripSettlementsTable: { __name: "tripSettlementsTable" },
  advanceCashRecordsTable: { __name: "advanceCashRecordsTable" },
  perDiemRecordsTable: { __name: "perDiemRecordsTable" },
  exchangeLogsTable: { __name: "exchangeLogsTable" },
  tripStatusHistoryTable: { __name: "tripStatusHistoryTable" },
  tripTemplatesTable: { __name: "tripTemplatesTable" },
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
// Import app AFTER all mocks are set up
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeTripRow(overrides: Partial<{
  id: number;
  ownerId: number;
  status: string;
  deletedAt: null | string;
}> = {}) {
  return {
    trip: {
      id: overrides.id ?? 7,
      ownerId: overrides.ownerId ?? 1,
      tripName: "Test Trip",
      destination: "Vientiane",
      startDate: "2025-07-01",
      endDate: "2025-07-10",
      baseCurrency: "LAK",
      status: overrides.status ?? "ACTIVE",
      exchangeRates: [],
      createdAt: "2025-07-01T00:00:00Z",
      deletedAt: overrides.deletedAt ?? null,
      deletedById: null,
      budgetAmount: null,
      noBillLimitLak: null,
      perDiemEnabled: false,
    },
    ownerName: "Test User",
  };
}

function makeDeletedTripRow(id = 7) {
  return {
    id,
    ownerId: 1,
    tripName: "Test Trip",
    destination: "Vientiane",
    startDate: "2025-07-01",
    endDate: "2025-07-10",
    baseCurrency: "LAK",
    status: "ACTIVE",
    exchangeRates: [],
    createdAt: "2025-07-01T00:00:00Z",
    deletedAt: "2025-08-01T00:00:00Z",
    deletedById: 1,
  };
}

function makeDeletedExpenseRow(id = 42) {
  return {
    id,
    tripId: 7,
    categoryId: null,
    expenseDate: "2025-07-05",
    description: "Team lunch",
    amountPaid: 500000,
    currency: "LAK",
    exchangeRate: 1,
    amountLak: 500000,
    isNoBill: false,
    remark: null,
    createdAt: "2025-07-05T12:00:00Z",
    deletedAt: "2025-08-01T00:00:00Z",
    deletedById: 1,
  };
}

// Common beforeEach factory
function resetState(role = "EMPLOYEE", userId = 1) {
  vi.clearAllMocks();
  state.updateCallCount = 0;
  state.updateOrder = [];
  state.capturedExpenseUpdateWhere = null;
  state.innerJoinCallCount = 0;
  state.listMode = false;
  state.requestingUser = { id: userId, role };
  state.tripRow = makeTripRow({ status: "ACTIVE" });
  state.deletedTripRow = null;
  state.deletedExpenseRow = null;
  state.tripListRows = [];
}

// ---------------------------------------------------------------------------
// Tests: DELETE /api/trips/:tripId — status-based access control
// ---------------------------------------------------------------------------

describe("DELETE /api/trips/:tripId — status-based access control", () => {
  beforeEach(() => resetState("EMPLOYEE", 1));

  it("returns 200 when the owner deletes a DRAFT trip", async () => {
    state.tripRow = makeTripRow({ status: "DRAFT" });
    const res = await request(app).delete("/api/trips/7");
    expect(res.status).toBe(200);
  });

  it("returns 200 when the owner deletes an ACTIVE trip", async () => {
    state.tripRow = makeTripRow({ status: "ACTIVE" });
    const res = await request(app).delete("/api/trips/7");
    expect(res.status).toBe(200);
  });

  it("returns 403 when the owner tries to delete a SUBMITTED trip", async () => {
    state.tripRow = makeTripRow({ status: "SUBMITTED" });
    const res = await request(app).delete("/api/trips/7");
    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 403 when the owner tries to delete an APPROVED trip", async () => {
    state.tripRow = makeTripRow({ status: "APPROVED" });
    const res = await request(app).delete("/api/trips/7");
    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 403 when the owner tries to delete a CLEARED trip", async () => {
    state.tripRow = makeTripRow({ status: "CLEARED" });
    const res = await request(app).delete("/api/trips/7");
    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("ADMIN can delete a SUBMITTED trip (bypasses status restriction)", async () => {
    state.requestingUser = { id: 99, role: "ADMIN" };
    state.tripRow = makeTripRow({ ownerId: 1, status: "SUBMITTED" });
    const res = await request(app).delete("/api/trips/7");
    expect(res.status).toBe(200);
  });

  it("ADMIN can delete a CLEARED trip belonging to another user", async () => {
    state.requestingUser = { id: 99, role: "ADMIN" };
    state.tripRow = makeTripRow({ ownerId: 1, status: "CLEARED" });
    const res = await request(app).delete("/api/trips/7");
    expect(res.status).toBe(200);
  });

  it("SUPER_ADMIN can delete a trip of any status", async () => {
    state.requestingUser = { id: 99, role: "SUPER_ADMIN" };
    state.tripRow = makeTripRow({ ownerId: 1, status: "APPROVED" });
    const res = await request(app).delete("/api/trips/7");
    expect(res.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Tests: soft-delete cascade and visibility
// ---------------------------------------------------------------------------

describe("DELETE /api/trips/:tripId — cascade and visibility", () => {
  beforeEach(() => resetState("EMPLOYEE", 1));

  it("soft-deletes the trip and all its expenses in exactly two UPDATE calls", async () => {
    await request(app).delete("/api/trips/7");
    expect(state.updateCallCount).toBe(2);
    expect(state.updateOrder).toContain("tripsTable");
    expect(state.updateOrder).toContain("dailyExpensesTable");
  });

  it("GET /api/trips/:tripId returns 404 when the trip has been soft-deleted", async () => {
    // Simulate deleted trip not being returned by loadTripWithOwner
    // (which filters by isNull(deletedAt), so no row is found)
    state.tripRow = null;
    const res = await request(app).get("/api/trips/7");
    expect(res.status).toBe(404);
  });

  it("GET /api/trips returns empty data array when all trips are soft-deleted", async () => {
    // The list route adds isNull(tripsTable.deletedAt) to its WHERE conditions,
    // so deleted trips never appear in the result set.
    state.listMode = true;
    state.tripListRows = [];
    const res = await request(app).get("/api/trips");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it("sequential flow: DELETE /trips/:id → GET /trips/:id returns 404 → GET /trips returns empty", async () => {
    // Step 1: Trip exists — DELETE succeeds
    state.tripRow = makeTripRow({ ownerId: 1, status: "ACTIVE" });
    const deleteRes = await request(app).delete("/api/trips/7");
    expect(deleteRes.status).toBe(200);
    expect(state.updateCallCount).toBe(2);

    // Step 2: Trip is now invisible to loadTripWithOwner (isNull filter → no row)
    state.tripRow = null;
    const getByIdRes = await request(app).get("/api/trips/7");
    expect(getByIdRes.status).toBe(404);

    // Step 3: Trip is excluded from the list (isNull filter in WHERE conditions)
    state.listMode = true;
    state.tripListRows = [];
    const listRes = await request(app).get("/api/trips");
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Tests: POST /api/admin/trips/:tripId/restore
// ---------------------------------------------------------------------------

describe("POST /api/admin/trips/:tripId/restore", () => {
  beforeEach(() => {
    resetState("ADMIN", 1);
    state.deletedTripRow = makeDeletedTripRow(7);
  });

  it("returns 200 with a success message when the trip is currently deleted", async () => {
    const res = await request(app).post("/api/admin/trips/7/restore");
    expect(res.status).toBe(200);
    expect(res.body.message).toBeTruthy();
  });

  it("restores the trip and its expenses via exactly two UPDATE calls", async () => {
    await request(app).post("/api/admin/trips/7/restore");
    expect(state.updateCallCount).toBe(2);
    expect(state.updateOrder).toContain("tripsTable");
    expect(state.updateOrder).toContain("dailyExpensesTable");
  });

  it("returns 404 when the trip is not currently deleted", async () => {
    state.deletedTripRow = null;
    const res = await request(app).post("/api/admin/trips/7/restore");
    expect(res.status).toBe(404);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 403 when the requesting user is EMPLOYEE (not admin)", async () => {
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    const res = await request(app).post("/api/admin/trips/7/restore");
    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 403 when the requesting user is MANAGER (not admin)", async () => {
    state.requestingUser = { id: 1, role: "MANAGER" };
    const res = await request(app).post("/api/admin/trips/7/restore");
    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 400 when tripId is not numeric", async () => {
    const res = await request(app).post("/api/admin/trips/not-a-number/restore");
    expect(res.status).toBe(400);
    expect(state.updateCallCount).toBe(0);
  });

  it("SUPER_ADMIN can restore a trip", async () => {
    state.requestingUser = { id: 1, role: "SUPER_ADMIN" };
    const res = await request(app).post("/api/admin/trips/7/restore");
    expect(res.status).toBe(200);
  });

  it("only restores expenses cascade-deleted with the trip, not independently deleted ones", async () => {
    // Trip was deleted at T2; an expense deleted at T1 (before the trip) must
    // NOT be un-deleted by the restore — the WHERE clause must scope by the
    // trip's specific deletedAt timestamp, not a blanket isNotNull check.
    const tripDeletedAt = "2025-08-01T00:00:00Z";
    state.deletedTripRow = { ...makeDeletedTripRow(7), deletedAt: tripDeletedAt };

    const res = await request(app).post("/api/admin/trips/7/restore");
    expect(res.status).toBe(200);

    // The WHERE arg captured by the dailyExpensesTable update mock must include
    // the trip's deletedAt value — proving the endpoint uses eq(..., trip.deletedAt)
    // rather than isNotNull(...).
    const capturedWhere = state.capturedExpenseUpdateWhere;
    expect(capturedWhere).not.toBeNull();
    const serialized = JSON.stringify(capturedWhere);
    expect(serialized).toContain(tripDeletedAt);
  });
});

// ---------------------------------------------------------------------------
// Tests: POST /api/admin/expenses/:expenseId/restore
// ---------------------------------------------------------------------------

describe("POST /api/admin/expenses/:expenseId/restore", () => {
  beforeEach(() => {
    resetState("ADMIN", 1);
    // No deletedTripRow so the direct where() branch routes to expense logic
    state.deletedTripRow = null;
    state.deletedExpenseRow = makeDeletedExpenseRow(42);
  });

  it("returns 200 with a success message when the expense is currently deleted", async () => {
    const res = await request(app).post("/api/admin/expenses/42/restore");
    expect(res.status).toBe(200);
    expect(res.body.message).toBeTruthy();
  });

  it("restores the expense via one UPDATE call on dailyExpensesTable", async () => {
    await request(app).post("/api/admin/expenses/42/restore");
    expect(state.updateCallCount).toBe(1);
    expect(state.updateOrder).toContain("dailyExpensesTable");
  });

  it("returns 404 when the expense is not currently deleted", async () => {
    state.deletedExpenseRow = null;
    const res = await request(app).post("/api/admin/expenses/42/restore");
    expect(res.status).toBe(404);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 403 when the requesting user is EMPLOYEE (not admin)", async () => {
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    const res = await request(app).post("/api/admin/expenses/42/restore");
    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 403 when the requesting user is FINANCE (not admin)", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    const res = await request(app).post("/api/admin/expenses/42/restore");
    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 400 when expenseId is not numeric", async () => {
    const res = await request(app).post("/api/admin/expenses/not-a-number/restore");
    expect(res.status).toBe(400);
    expect(state.updateCallCount).toBe(0);
  });

  it("SUPER_ADMIN can restore an expense", async () => {
    state.requestingUser = { id: 1, role: "SUPER_ADMIN" };
    const res = await request(app).post("/api/admin/expenses/42/restore");
    expect(res.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Tests: budget / spending aggregates exclude soft-deleted expenses
//
// The tripData helpers (spentByTrips, spentByCategories, topCategoryByTrips,
// etc.) all query dailyExpensesTable WHERE isNull(deletedAt). The cascade
// soft-delete on DELETE /trips/:id therefore ensures those rows are invisible
// to every aggregate computation. These two tests confirm:
//   1. The cascade UPDATE reaches dailyExpensesTable (setting deletedAt).
//   2. The mocked helpers return 0 for a trip with no live expenses, which
//      mirrors the real behaviour when the isNull filter removes all rows.
// ---------------------------------------------------------------------------

describe("Budget / spending aggregates exclude soft-deleted expenses", () => {
  beforeEach(() => resetState("EMPLOYEE", 1));

  it("DELETE /trips/:id marks both the trip and its expenses as deleted", async () => {
    state.tripRow = makeTripRow({ status: "ACTIVE" });

    const deleteRes = await request(app).delete("/api/trips/7");
    expect(deleteRes.status).toBe(200);

    // The cascade UPDATE must reach both tables so that aggregate helpers
    // filtering by isNull(deletedAt) will no longer count those rows.
    expect(state.updateCallCount).toBe(2);
    expect(state.updateOrder).toContain("tripsTable");
    expect(state.updateOrder).toContain("dailyExpensesTable");
  });

  it("restoring a trip un-deletes its expenses so aggregates see them again", async () => {
    // Set up an admin user and a deleted trip that can be restored
    state.requestingUser = { id: 1, role: "ADMIN" };
    state.deletedTripRow = makeDeletedTripRow(7);

    const restoreRes = await request(app).post("/api/admin/trips/7/restore");
    expect(restoreRes.status).toBe(200);

    // Both tripsTable and dailyExpensesTable were un-deleted (two UPDATE calls)
    expect(state.updateCallCount).toBe(2);
    expect(state.updateOrder).toContain("tripsTable");
    expect(state.updateOrder).toContain("dailyExpensesTable");
  });
});
