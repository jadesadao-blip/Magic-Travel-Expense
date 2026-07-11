/**
 * Integration tests for the export log endpoints.
 *
 * Covers:
 *   GET /api/export/excel   — verifies that a successful batch export inserts
 *                             a row into export_logs with the correct userId,
 *                             filters, tripCount, and expenseCount values.
 *   GET /api/export/history — verifies role-based access, descending order,
 *                             50-row limit enforcement, and error handling.
 *
 * All DB interactions are stubbed — no real Postgres calls.
 * Follows the hoisted-state + vi.mock pattern used throughout this test suite.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: { id: 42, role: "EMPLOYEE" as string },

  // Trip rows returned by the select(..).from(tripsTable).where(..) query
  tripRows: [] as { id: number }[],

  // Expense count returned by the select(..).from(dailyExpensesTable).where(..) query
  expAggRow: { expenseCount: 0 },

  // History rows returned by .from(exportLogsTable).orderBy(..).limit(..)
  historyRows: [] as Record<string, unknown>[],

  // Captures the argument passed to .orderBy() in the history query
  capturedOrderByArg: null as unknown,

  // Captures the argument passed to .limit() in the history query
  capturedLimitArg: null as unknown,

  // Captures the argument passed to .where() in the history (leftJoin) query
  // undefined means no where clause (ADMIN sees all), a value means scoped (FINANCE)
  capturedHistoryWhereArg: "NOT_SET" as unknown,

  // Make the DB select query throw on the first call
  dbSelectThrows: false,

  // Make the DB insert throw (non-fatal per spec)
  dbInsertThrows: false,

  // Tracks the values passed to db.insert(exportLogsTable).values(...)
  insertCalls: [] as Record<string, unknown>[],

  // Track how many select().from().where() calls have been made (per request)
  selectCallCount: 0,

  // Rows returned by the dedup check (select #3 during excel export)
  dedupRows: [] as Record<string, unknown>[],

  // Tracks db.delete().where() calls (used by the on-read trim)
  deleteCalls: [] as unknown[],

  // When true, db.delete().where() rejects (to test non-fatal trim failure)
  dbDeleteThrows: false,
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

vi.mock("../lib/rateLimiters", () => {
  const passThrough = (_req: any, _res: any, next: any) => next();
  return {
    authUserLimiter: passThrough,
    ipLimiter: passThrough,
    aiGlobalLimiter: passThrough,
    aiScanLimiter: passThrough,
    aiParseLimiter: passThrough,
  };
});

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
    ["PRESIDENT", "FINANCE", "ADMIN", "SUPER_ADMIN"].includes(user.role),
  isSuperAdmin: (user: any) => user.role === "SUPER_ADMIN",
}));

vi.mock("../lib/tripData", () => ({
  budgetByTrips: async () => new Map(),
  spentByTrips: async () => new Map(),
  spentByCategories: async () => new Map(),
  topCategoryByTrips: async () => new Map(),
  hasOverBudgetByTrips: async () => new Map(),
  noBillCountByTrips: async () => new Map(),
  serializeTrip: () => ({}),
  serializeCategory: (_c: any, spent: number) => ({
    allocatedAmountLak: 0,
    spentAmount: spent,
  }),
  serializeExpense: () => ({}),
  attachmentsByExpenses: async () => new Map(),
  lakRate: () => 1,
}));

vi.mock("@workspace/budget", () => ({
  computeBudgetSummary: () => ({ categories: [] }),
}));

vi.mock("../lib/notifications", () => ({
  createNotification: vi.fn(),
}));

vi.mock("../lib/dates", () => ({
  toDateOnly: (d: any) => String(d),
}));

vi.mock("../lib/vitest-watcher", () => ({
  vitestWatcher: {
    init: vi.fn(),
    getStatus: vi.fn(() => null),
    results: null,
  },
}));

vi.mock("../lib/orphanPurgeScheduler", () => ({
  startOrphanPurgeScheduler: vi.fn(),
  startCleanupOrphanedFilesScheduler: vi.fn(),
}));

vi.mock("../lib/startupSeed", () => ({
  runStartupSeed: vi.fn(),
}));

vi.mock("../lib/ai", () => ({ generateReceiptData: vi.fn() }));
vi.mock("../lib/storage", () => ({
  generateSignedUploadUrl: vi.fn(),
  deleteObject: vi.fn(),
}));

vi.mock("../lib/reportExcel.js", () => ({
  buildTripExcel: async () => Buffer.from("PK\x03\x04"),
  buildBatchExcel: async () => Buffer.from("PK\x03\x04"),
}));

vi.mock("../lib/reportPdf.js", () => ({
  buildBatchPdf: async () => ({
    bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
    tripCount: 2,
    tripIds: [10, 11],
  }),
}));

// ---------------------------------------------------------------------------
// drizzle-orm mock — stub the operator/aggregation functions
// ---------------------------------------------------------------------------

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: (..._args: unknown[]) => ({ __op: "eq" }),
    and: (..._args: unknown[]) => ({ __op: "and" }),
    gte: (..._args: unknown[]) => ({ __op: "gte" }),
    lte: (..._args: unknown[]) => ({ __op: "lte" }),
    lt: (..._args: unknown[]) => ({ __op: "lt" }),
    inArray: (..._args: unknown[]) => ({ __op: "inArray" }),
    isNull: (..._args: unknown[]) => ({ __op: "isNull" }),
    count: (_col: unknown) => ({ __fn: "count" }),
    min: (_col: unknown) => ({ __fn: "min" }),
    max: (_col: unknown) => ({ __fn: "max" }),
    asc: (col: unknown) => ({ __order: "asc" as const, col }),
    desc: (col: unknown) => ({ __order: "desc" as const, col }),
  };
});

// ---------------------------------------------------------------------------
// DB mock
//
// GET /export/excel uses:
//   select(#1) .from(tripsTable).where(...)          → trip rows array
//   select(#2) .from(dailyExpensesTable).where(...)  → [{ expenseCount }]
//   insert(exportLogsTable).values({...})            → (captured in state.insertCalls)
//
// GET /export/history uses:
//   select().from(exportLogsTable).orderBy(...).limit(50) → history rows
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          const tableName = (_table as any)?.__table as string | undefined;
          return {
            // Used by GET /export/excel (trips + expense count queries)
            where: function (_cond?: unknown) {
              state.selectCallCount++;
              if (state.dbSelectThrows) {
                return Promise.reject(new Error("DB select error"));
              }
              // Dedup check — identified by the exportLogs table
              if (tableName === "exportLogs") {
                return Promise.resolve(state.dedupRows);
              }
              // Trip rows query
              if (tableName === "trips") {
                return Promise.resolve(state.tripRows);
              }
              // Expense aggregation (dailyExpenses)
              return Promise.resolve([state.expAggRow]);
            },
            // Used by GET /export/history: .from().orderBy().limit()
            orderBy: function (_order?: unknown) {
              return {
                limit: function (_n?: unknown) {
                  if (state.dbSelectThrows) {
                    return Promise.reject(new Error("DB select error"));
                  }
                  return Promise.resolve(state.historyRows);
                },
              };
            },
            innerJoin: function () {
              return { where: () => Promise.resolve([]) };
            },
            // Used by GET /export/history: .from().leftJoin().where().orderBy().limit()
            leftJoin: function () {
              return {
                where: function (cond?: unknown) {
                  state.capturedHistoryWhereArg = cond;
                  return {
                    orderBy: function (order?: unknown) {
                      state.capturedOrderByArg = order;
                      return {
                        limit: function (n?: unknown) {
                          state.capturedLimitArg = n;
                          if (state.dbSelectThrows) {
                            return Promise.reject(new Error("DB select error"));
                          }
                          // Honour the limit to prove the route enforces it
                          const rows =
                            typeof n === "number"
                              ? state.historyRows.slice(0, n)
                              : state.historyRows;
                          return Promise.resolve(rows);
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
    update: function () {
      return {
        set: () => ({
          where: () => ({ returning: () => Promise.resolve([]) }),
        }),
      };
    },
    insert: function (_table: unknown) {
      return {
        values: function (vals: unknown) {
          state.insertCalls.push(vals as Record<string, unknown>);
          if (state.dbInsertThrows) {
            return Promise.reject(new Error("DB insert error"));
          }
          return Promise.resolve([]);
        },
      };
    },
    delete: function () {
      return {
        where: function (cond?: unknown) {
          state.deleteCalls.push(cond);
          if (state.dbDeleteThrows) {
            return Promise.reject(new Error("DB delete error"));
          }
          return Promise.resolve([]);
        },
      };
    },
  },
  tripsTable: {
    __table: "trips",
    id: "id",
    status: "status",
    startDate: "startDate",
    endDate: "endDate",
  },
  usersTable: { __table: "users" },
  budgetCategoriesTable: { __table: "budgetCategories" },
  activitiesTable: {},
  dailyExpensesTable: {
    __table: "dailyExpenses",
    id: "id",
    tripId: "tripId",
    deletedAt: "deletedAt",
  },
  exchangeLogsTable: { __table: "exchangeLogs" },
  tripStatusHistoryTable: { __table: "tripStatusHistory" },
  tripSettlementsTable: { __table: "tripSettlements" },
  advanceCashRecordsTable: { __table: "advanceCashRecords" },
  attachmentsTable: { __table: "attachments" },
  tripTemplatesTable: { __table: "tripTemplates" },
  exportLogsTable: {
    __table: "exportLogs",
    exportedAt: "exportedAt",
    userId: "userId",
  },
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  perDiemRecordsTable: { __name: "perDiemRecordsTable" },
  tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
  notificationsTable: { __name: "notificationsTable" },
  aiJobsTable: { __name: "aiJobsTable" },
  companySettingsTable: { __name: "companySettingsTable" },
  externalExchangesTable: {},
} satisfies DbMockModule));

// ---------------------------------------------------------------------------
// App import (after all mocks)
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const EXCEL_URL = "/api/export/excel";
const PDF_URL = "/api/export/pdf";
const HISTORY_URL = "/api/export/history";

function resetState() {
  state.requestingUser = { id: 42, role: "EMPLOYEE" };
  state.tripRows = [];
  state.expAggRow = { expenseCount: 0 };
  state.historyRows = [];
  state.capturedOrderByArg = null;
  state.capturedLimitArg = null;
  state.capturedHistoryWhereArg = "NOT_SET";
  state.dbSelectThrows = false;
  state.dbInsertThrows = false;
  state.insertCalls = [];
  state.selectCallCount = 0;
  state.dedupRows = [];
  state.deleteCalls = [];
  state.dbDeleteThrows = false;
}

function makeHistoryRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    userId: 42,
    exportedAt: "2025-06-10T12:00:00.000Z",
    filters: { from: "2025-01-01", to: "2025-06-30", statuses: ["CLEARED"] },
    format: "EXCEL",
    tripCount: 3,
    expenseCount: 12,
    fullName: "Alice Smith",
    employeeCode: "EMP001",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests — GET /api/export/excel (log insertion)
// ---------------------------------------------------------------------------

describe("GET /api/export/excel — export log insertion", () => {
  beforeEach(resetState);

  it("inserts an export log with the requesting user's id", async () => {
    state.requestingUser = { id: 42, role: "FINANCE" };

    const res = await request(app).get(EXCEL_URL);

    expect(res.status).toBe(200);
    expect(state.insertCalls).toHaveLength(1);
    expect(state.insertCalls[0]).toMatchObject({ userId: 42, format: "EXCEL" });
  });

  it("records the export format as EXCEL", async () => {
    state.requestingUser = { id: 42, role: "FINANCE" };

    const res = await request(app).get(EXCEL_URL);

    expect(res.status).toBe(200);
    expect(state.insertCalls).toHaveLength(1);
    expect(state.insertCalls[0].format).toBe("EXCEL");
  });

  it("inserts tripCount=0 and expenseCount=0 when no trips match", async () => {
    state.requestingUser = { id: 5, role: "FINANCE" };
    // tripRows defaults to []

    const res = await request(app).get(EXCEL_URL);

    expect(res.status).toBe(200);
    expect(state.insertCalls).toHaveLength(1);
    expect(state.insertCalls[0]).toMatchObject({ tripCount: 0, expenseCount: 0 });
  });

  it("inserts the correct tripCount and expenseCount when trips exist", async () => {
    state.requestingUser = { id: 7, role: "ADMIN" };
    state.tripRows = [{ id: 10 }, { id: 11 }, { id: 12 }];
    state.expAggRow = { expenseCount: 9 };

    const res = await request(app).get(EXCEL_URL);

    expect(res.status).toBe(200);
    expect(state.insertCalls).toHaveLength(1);
    expect(state.insertCalls[0]).toMatchObject({ tripCount: 3, expenseCount: 9 });
  });

  it("inserts the from and to filter values when supplied", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };

    const res = await request(app).get(
      `${EXCEL_URL}?from=2025-01-01&to=2025-06-30`,
    );

    expect(res.status).toBe(200);
    expect(state.insertCalls).toHaveLength(1);
    const filters = state.insertCalls[0].filters as {
      from: string | null;
      to: string | null;
      statuses: string[];
    };
    expect(filters.from).toBe("2025-01-01");
    expect(filters.to).toBe("2025-06-30");
  });

  it("inserts the statuses filter when supplied", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };

    const res = await request(app).get(
      `${EXCEL_URL}?status=CLEARED&status=APPROVED`,
    );

    expect(res.status).toBe(200);
    expect(state.insertCalls).toHaveLength(1);
    const filters = state.insertCalls[0].filters as {
      from: string | null;
      to: string | null;
      statuses: string[];
    };
    expect(filters.statuses).toContain("CLEARED");
    expect(filters.statuses).toContain("APPROVED");
  });

  it("stores null for from and to when no date filters are supplied", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };

    const res = await request(app).get(EXCEL_URL);

    expect(res.status).toBe(200);
    const filters = state.insertCalls[0].filters as {
      from: string | null;
      to: string | null;
      statuses: string[];
    };
    expect(filters.from).toBeNull();
    expect(filters.to).toBeNull();
    expect(filters.statuses).toEqual([]);
  });

  it("stores an empty statuses array when no status filter is supplied", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };

    await request(app).get(EXCEL_URL);

    const filters = state.insertCalls[0].filters as { statuses: string[] };
    expect(filters.statuses).toEqual([]);
  });

  it("still returns 200 with the xlsx file even when the insert throws", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    state.dbInsertThrows = true;

    const res = await request(app).get(EXCEL_URL);

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/spreadsheetml/);
  });

  it("does not insert a log for EMPLOYEE role (request is rejected at 403)", async () => {
    state.requestingUser = { id: 1, role: "EMPLOYEE" };

    const res = await request(app).get(EXCEL_URL);

    expect(res.status).toBe(403);
    expect(state.insertCalls).toHaveLength(0);
  });

  it("does not insert a log for MANAGER role (request is rejected at 403)", async () => {
    state.requestingUser = { id: 1, role: "MANAGER" };

    const res = await request(app).get(EXCEL_URL);

    expect(res.status).toBe(403);
    expect(state.insertCalls).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // Deduplication — 60-second window
  // -------------------------------------------------------------------------

  it("skips insert when a recent log with identical filters already exists", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    // Simulate the dedup check returning a row with the same filters
    state.dedupRows = [
      {
        id: 99,
        userId: 1,
        exportedAt: new Date().toISOString(),
        filters: { from: null, to: null, statuses: [] },
        format: "EXCEL",
        tripCount: 0,
        expenseCount: 0,
      },
    ];

    const res = await request(app).get(EXCEL_URL);

    expect(res.status).toBe(200);
    expect(state.insertCalls).toHaveLength(0);
  });

  it("still inserts when a recent log has identical filters but a different format (PDF)", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    // A PDF export with the same filters must not suppress an Excel export.
    state.dedupRows = [
      {
        id: 77,
        userId: 1,
        exportedAt: new Date().toISOString(),
        filters: { from: null, to: null, statuses: [] },
        format: "PDF",
        tripCount: 0,
        expenseCount: 0,
      },
    ];

    const res = await request(app).get(EXCEL_URL);

    expect(res.status).toBe(200);
    expect(state.insertCalls).toHaveLength(1);
    expect(state.insertCalls[0].format).toBe("EXCEL");
  });

  it("still inserts when a recent log exists but has different filters", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    // The recent log has different date filters
    state.dedupRows = [
      {
        id: 88,
        userId: 1,
        exportedAt: new Date().toISOString(),
        filters: { from: "2024-01-01", to: "2024-12-31", statuses: [] },
        tripCount: 0,
        expenseCount: 0,
      },
    ];

    const res = await request(app).get(EXCEL_URL);

    expect(res.status).toBe(200);
    expect(state.insertCalls).toHaveLength(1);
  });

  it("inserts when no recent logs exist for the user (dedup check returns empty)", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    // dedupRows defaults to [] — no recent logs

    const res = await request(app).get(EXCEL_URL);

    expect(res.status).toBe(200);
    expect(state.insertCalls).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Tests — GET /api/export/pdf (export log insertion)
// ---------------------------------------------------------------------------

describe("GET /api/export/pdf — export log insertion", () => {
  beforeEach(resetState);

  it("records the export format as PDF", async () => {
    state.requestingUser = { id: 42, role: "FINANCE" };

    const res = await request(app).get(PDF_URL);

    expect(res.status).toBe(200);
    expect(state.insertCalls).toHaveLength(1);
    expect(state.insertCalls[0]).toMatchObject({ userId: 42, format: "PDF" });
  });

  it("skips insert when a recent PDF log with identical filters already exists", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    state.dedupRows = [
      {
        id: 99,
        userId: 1,
        exportedAt: new Date().toISOString(),
        filters: { from: null, to: null, statuses: [] },
        format: "PDF",
        tripCount: 0,
        expenseCount: 0,
      },
    ];

    const res = await request(app).get(PDF_URL);

    expect(res.status).toBe(200);
    expect(state.insertCalls).toHaveLength(0);
  });

  it("still inserts when a recent EXCEL log has identical filters (PDF not suppressed by Excel)", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    // An Excel export with the same filters must not suppress a PDF export.
    state.dedupRows = [
      {
        id: 55,
        userId: 1,
        exportedAt: new Date().toISOString(),
        filters: { from: null, to: null, statuses: [] },
        format: "EXCEL",
        tripCount: 0,
        expenseCount: 0,
      },
    ];

    const res = await request(app).get(PDF_URL);

    expect(res.status).toBe(200);
    expect(state.insertCalls).toHaveLength(1);
    expect(state.insertCalls[0].format).toBe("PDF");
  });
});

// ---------------------------------------------------------------------------
// Tests — GET /api/export/history
// ---------------------------------------------------------------------------

describe("GET /api/export/history", () => {
  beforeEach(resetState);

  // -------------------------------------------------------------------------
  // Role-based access control
  // -------------------------------------------------------------------------

  it("returns 403 for EMPLOYEE role", async () => {
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    const res = await request(app).get(HISTORY_URL);
    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty("error");
  });

  it("returns 403 for MANAGER role", async () => {
    state.requestingUser = { id: 1, role: "MANAGER" };
    const res = await request(app).get(HISTORY_URL);
    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty("error");
  });

  it("returns 200 for FINANCE role", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    const res = await request(app).get(HISTORY_URL);
    expect(res.status).toBe(200);
  });

  it("returns 200 for ADMIN role", async () => {
    state.requestingUser = { id: 1, role: "ADMIN" };
    const res = await request(app).get(HISTORY_URL);
    expect(res.status).toBe(200);
  });

  it("returns 200 for SUPER_ADMIN role", async () => {
    state.requestingUser = { id: 1, role: "SUPER_ADMIN" };
    const res = await request(app).get(HISTORY_URL);
    expect(res.status).toBe(200);
  });

  // -------------------------------------------------------------------------
  // Response shape and content
  // -------------------------------------------------------------------------

  it("returns an empty array when there are no export logs", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    // historyRows defaults to []

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("returns the history rows from the database", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    state.historyRows = [
      makeHistoryRow({ id: 10, tripCount: 5, expenseCount: 20 }),
      makeHistoryRow({ id: 9, tripCount: 2, expenseCount: 7 }),
    ];

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0]).toMatchObject({ id: 10, tripCount: 5, expenseCount: 20 });
    expect(res.body[1]).toMatchObject({ id: 9, tripCount: 2, expenseCount: 7 });
  });

  it("queries the DB with desc(exportedAt) ordering", async () => {
    state.requestingUser = { id: 1, role: "ADMIN" };
    state.historyRows = [
      makeHistoryRow({ id: 30, exportedAt: "2025-06-10T12:00:00.000Z" }),
      makeHistoryRow({ id: 29, exportedAt: "2025-06-09T08:00:00.000Z" }),
      makeHistoryRow({ id: 28, exportedAt: "2025-05-01T00:00:00.000Z" }),
    ];

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    // The route delegates ordering to the DB; our mock preserves insertion order.
    expect(res.body[0].id).toBe(30);
    expect(res.body[1].id).toBe(29);
    expect(res.body[2].id).toBe(28);
    // Verify the route passed desc(...) to orderBy — the drizzle-orm mock wraps
    // desc(col) as { __order: "desc", col }, so we can inspect the direction.
    const orderArg = state.capturedOrderByArg as { __order: string; col: unknown };
    expect(orderArg).toMatchObject({ __order: "desc" });
  });

  it("enforces a 50-row limit — seeds 55 rows, expects exactly 50 returned", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    // Seed more rows than the limit; the mock slices to the limit value
    state.historyRows = Array.from({ length: 55 }, (_, i) =>
      makeHistoryRow({ id: 55 - i }),
    );

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    // Route must call .limit(50); the mock slices historyRows to that value
    expect(state.capturedLimitArg).toBe(50);
    expect(res.body).toHaveLength(50);
  });

  it("includes the filters object on each row", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    state.historyRows = [
      makeHistoryRow({
        filters: { from: "2025-01-01", to: "2025-03-31", statuses: ["ACTIVE", "SUBMITTED"] },
      }),
    ];

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    expect(res.body[0].filters).toMatchObject({
      from: "2025-01-01",
      to: "2025-03-31",
      statuses: expect.arrayContaining(["ACTIVE", "SUBMITTED"]),
    });
  });

  it("includes the export format on each row", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    state.historyRows = [
      makeHistoryRow({ id: 1, format: "EXCEL" }),
      makeHistoryRow({ id: 2, format: "PDF" }),
    ];

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    expect(res.body[0].format).toBe("EXCEL");
    expect(res.body[1].format).toBe("PDF");
  });

  // -------------------------------------------------------------------------
  // Role-scoping: FINANCE sees only own logs; ADMIN sees all
  // -------------------------------------------------------------------------

  it("FINANCE: applies a userId where condition so only own logs are returned", async () => {
    state.requestingUser = { id: 7, role: "FINANCE" };
    state.historyRows = [makeHistoryRow({ id: 100, userId: 7 })];

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    // The route must pass a where condition (not undefined) when the caller is FINANCE
    expect(state.capturedHistoryWhereArg).toBeDefined();
    expect(state.capturedHistoryWhereArg).not.toBeUndefined();
    // The route wraps conditions in and(), so the mock returns { __op: "and" }
    const cond = state.capturedHistoryWhereArg as { __op: string };
    expect(cond.__op).toBe("and");
  });

  it("FINANCE: only returns rows that belong to the calling user", async () => {
    state.requestingUser = { id: 7, role: "FINANCE" };
    // Seed rows for the calling user only (mock already filters via slice/where stub)
    state.historyRows = [
      makeHistoryRow({ id: 1, userId: 7 }),
      makeHistoryRow({ id: 2, userId: 7 }),
    ];

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    res.body.forEach((row: { userId: number }) => {
      expect(row.userId).toBe(7);
    });
  });

  it("ADMIN: passes undefined (no where filter) so all logs are visible", async () => {
    state.requestingUser = { id: 99, role: "ADMIN" };
    state.historyRows = [
      makeHistoryRow({ id: 10, userId: 7 }),
      makeHistoryRow({ id: 11, userId: 8 }),
      makeHistoryRow({ id: 12, userId: 9 }),
    ];

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    // For ADMIN the route passes undefined to .where(), so every log is returned
    expect(state.capturedHistoryWhereArg).toBeUndefined();
    expect(res.body).toHaveLength(3);
  });

  it("SUPER_ADMIN: also passes undefined so all logs are visible", async () => {
    state.requestingUser = { id: 1, role: "SUPER_ADMIN" };
    state.historyRows = [
      makeHistoryRow({ id: 20, userId: 3 }),
      makeHistoryRow({ id: 21, userId: 5 }),
    ];

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    expect(state.capturedHistoryWhereArg).toBeUndefined();
    expect(res.body).toHaveLength(2);
  });

  // -------------------------------------------------------------------------
  // displayName: fullName + employeeCode formatting
  // -------------------------------------------------------------------------

  it("sets displayName to 'fullName (employeeCode)' when both fields are present", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    state.historyRows = [
      makeHistoryRow({ fullName: "Alice Smith", employeeCode: "EMP001" }),
    ];

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    expect(res.body[0].displayName).toBe("Alice Smith (EMP001)");
  });

  it("sets displayName to just fullName when employeeCode is null", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    state.historyRows = [
      makeHistoryRow({ fullName: "Bob Jones", employeeCode: null }),
    ];

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    expect(res.body[0].displayName).toBe("Bob Jones");
  });

  it("sets displayName to null when both fullName and employeeCode are null", async () => {
    state.requestingUser = { id: 1, role: "ADMIN" };
    state.historyRows = [
      makeHistoryRow({ fullName: null, employeeCode: null }),
    ];

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    expect(res.body[0].displayName).toBeNull();
  });

  it("displayName is present on every row in the response", async () => {
    state.requestingUser = { id: 1, role: "ADMIN" };
    state.historyRows = [
      makeHistoryRow({ id: 1, fullName: "Carol White", employeeCode: "EMP010" }),
      makeHistoryRow({ id: 2, fullName: "Dave Brown", employeeCode: null }),
      makeHistoryRow({ id: 3, fullName: null, employeeCode: null }),
    ];

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(3);
    expect(res.body[0]).toHaveProperty("displayName");
    expect(res.body[1]).toHaveProperty("displayName");
    expect(res.body[2]).toHaveProperty("displayName");
    expect(res.body[0].displayName).toBe("Carol White (EMP010)");
    expect(res.body[1].displayName).toBe("Dave Brown");
    expect(res.body[2].displayName).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Error handling
  // -------------------------------------------------------------------------

  it("returns 500 when the database throws", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    state.dbSelectThrows = true;

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(500);
    expect(res.body).toHaveProperty("error");
  });

  // -------------------------------------------------------------------------
  // On-read retention trim
  // -------------------------------------------------------------------------

  it("calls db.delete on every history request to trim old rows", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    // The trim must have fired exactly once
    expect(state.deleteCalls).toHaveLength(1);
    // The where condition must be a lt() sentinel (our mock returns { __op: "lt" })
    expect(state.deleteCalls[0]).toMatchObject({ __op: "lt" });
  });

  it("still returns 200 when the trim delete throws (non-fatal)", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    state.dbDeleteThrows = true;

    const res = await request(app).get(HISTORY_URL);

    // Trim failure must not surface as a 500
    expect(res.status).toBe(200);
  });

  // -------------------------------------------------------------------------
  // since= query parameter
  // -------------------------------------------------------------------------

  it("returns 400 when since is not a valid YYYY-MM-DD date", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };

    const res = await request(app).get(`${HISTORY_URL}?since=last-week`);

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty("error");
  });

  it("returns 400 when since uses DD-MM-YYYY format", async () => {
    state.requestingUser = { id: 1, role: "ADMIN" };

    const res = await request(app).get(`${HISTORY_URL}?since=31-12-2024`);

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty("error");
  });

  it("returns 200 with a valid since date and does not trim results in-process", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    state.historyRows = [
      makeHistoryRow({ id: 5, exportedAt: "2025-04-01T00:00:00.000Z" }),
      makeHistoryRow({ id: 4, exportedAt: "2025-03-01T00:00:00.000Z" }),
    ];

    const res = await request(app).get(`${HISTORY_URL}?since=2025-03-01`);

    expect(res.status).toBe(200);
    // Both rows are returned — DB-side filtering is handled by the where clause
    expect(res.body).toHaveLength(2);
  });

  it("accepts a valid since date without error for ADMIN role", async () => {
    state.requestingUser = { id: 1, role: "ADMIN" };

    const res = await request(app).get(`${HISTORY_URL}?since=2025-01-01`);

    expect(res.status).toBe(200);
  });

  // -------------------------------------------------------------------------
  // userId= filter param
  // -------------------------------------------------------------------------

  it("ADMIN: ?userId= applies an eq where condition scoped to that user", async () => {
    state.requestingUser = { id: 99, role: "ADMIN" };
    state.historyRows = [makeHistoryRow({ id: 5, userId: 7 })];

    const res = await request(app).get(`${HISTORY_URL}?userId=7`);

    expect(res.status).toBe(200);
    // A filter must have been applied (not undefined)
    expect(state.capturedHistoryWhereArg).toBeDefined();
    const cond = state.capturedHistoryWhereArg as { __op: string };
    // and() wraps single eq() → resolves to { __op: "and" }
    expect(cond.__op).toBe("and");
  });

  it("ADMIN: without ?userId= still passes undefined so all logs are visible", async () => {
    state.requestingUser = { id: 99, role: "ADMIN" };
    state.historyRows = [
      makeHistoryRow({ id: 1, userId: 7 }),
      makeHistoryRow({ id: 2, userId: 8 }),
    ];

    const res = await request(app).get(HISTORY_URL);

    expect(res.status).toBe(200);
    expect(state.capturedHistoryWhereArg).toBeUndefined();
    expect(res.body).toHaveLength(2);
  });

  it("SUPER_ADMIN: ?userId= applies a filter for that user", async () => {
    state.requestingUser = { id: 1, role: "SUPER_ADMIN" };
    state.historyRows = [makeHistoryRow({ id: 10, userId: 3 })];

    const res = await request(app).get(`${HISTORY_URL}?userId=3`);

    expect(res.status).toBe(200);
    expect(state.capturedHistoryWhereArg).toBeDefined();
    const cond = state.capturedHistoryWhereArg as { __op: string };
    expect(cond.__op).toBe("and");
  });

  it("FINANCE: returns 403 when passing a userId belonging to another user", async () => {
    state.requestingUser = { id: 7, role: "FINANCE" };

    const res = await request(app).get(`${HISTORY_URL}?userId=99`);

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty("error");
  });

  it("FINANCE: passing own userId is allowed and returns 200", async () => {
    state.requestingUser = { id: 7, role: "FINANCE" };
    state.historyRows = [makeHistoryRow({ id: 1, userId: 7 })];

    const res = await request(app).get(`${HISTORY_URL}?userId=7`);

    expect(res.status).toBe(200);
  });

  it("returns 400 when userId is not a valid number", async () => {
    state.requestingUser = { id: 1, role: "ADMIN" };

    const res = await request(app).get(`${HISTORY_URL}?userId=abc`);

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty("error");
  });
});
