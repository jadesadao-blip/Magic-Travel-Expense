/**
 * Integration tests for GET /api/export/excel/preview
 *
 * Covers:
 *   - Role-based access: FINANCE and ADMIN pass; EMPLOYEE and MANAGER are rejected
 *   - SUPER_ADMIN also passes (canBatchExport covers it)
 *   - Date filter validation (malformed from/to → 400)
 *   - JSON response shape: tripCount, expenseCount, dateRange, statuses
 *   - Empty result when no trips match (tripCount: 0)
 *   - Filter combinations: status, from, to affect which DB conditions are built
 *   - 500 when the DB throws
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
  requestingUser: { id: 1, role: "EMPLOYEE" as string },

  // Control what the first aggregation query returns
  // (tripCount / minStart / maxEnd)
  tripAggRow: { tripCount: 0, minStart: null as string | null, maxEnd: null as string | null },

  // Control what the second query (trip rows for ids/statuses) returns
  tripRows: [] as { id: number; status: string }[],

  // Control what the expense aggregation returns
  expAggRow: { expenseCount: 0 },

  // Make the DB throw on the first query
  dbThrows: false,

  // Track which DB select call we are on
  selectCallCount: 0,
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

// ---------------------------------------------------------------------------
// DB mock — three logical queries in sequence:
//   select #1  → tripAgg  (.from(tripsTable).where())
//   select #2  → tripRows (.from(tripsTable).where())
//   select #3  → expAgg   (.from(dailyExpensesTable).where())
// ---------------------------------------------------------------------------

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: (..._args: unknown[]) => ({ __op: "eq" }),
    and: (..._args: unknown[]) => ({ __op: "and" }),
    gte: (..._args: unknown[]) => ({ __op: "gte" }),
    lte: (..._args: unknown[]) => ({ __op: "lte" }),
    inArray: (..._args: unknown[]) => ({ __op: "inArray" }),
    isNull: (..._args: unknown[]) => ({ __op: "isNull" }),
    count: (_col: unknown) => ({ __fn: "count" }),
    min: (_col: unknown) => ({ __fn: "min" }),
    max: (_col: unknown) => ({ __fn: "max" }),
    asc: (col: unknown) => ({ __order: "asc" as const, col }),
    desc: (col: unknown) => ({ __order: "desc" as const, col }),
  };
});

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            where: function (_cond?: unknown) {
              state.selectCallCount++;
              const n = state.selectCallCount;

              if (n === 1) {
                // Trip aggregation
                if (state.dbThrows) return Promise.reject(new Error("DB error"));
                return Promise.resolve([state.tripAggRow]);
              }

              if (n === 2) {
                // Trip rows for ids + statuses
                return Promise.resolve(state.tripRows);
              }

              // n === 3 — expense aggregation
              return Promise.resolve([state.expAggRow]);
            },
            innerJoin: function () {
              return { where: () => Promise.resolve([]) };
            },
            leftJoin: function () {
              return {
                where: () => ({
                  orderBy: () => Promise.resolve([]),
                  limit: () => Promise.resolve([]),
                }),
              };
            },
            orderBy: () => Promise.resolve([]),
            limit: () => Promise.resolve([]),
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
    insert: function () {
      return { values: () => ({ returning: () => Promise.resolve([]) }) };
    },
    delete: function () {
      return { where: () => Promise.resolve([]) };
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
  dailyExpensesTable: { __table: "dailyExpenses", id: "id", tripId: "tripId", deletedAt: "deletedAt" },
  exchangeLogsTable: { __table: "exchangeLogs" },
  tripStatusHistoryTable: { __table: "tripStatusHistory" },
  tripSettlementsTable: { __table: "tripSettlements" },
  advanceCashRecordsTable: { __table: "advanceCashRecords" },
  attachmentsTable: { __table: "attachments" },
  tripTemplatesTable: { __table: "tripTemplates" },
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  perDiemRecordsTable: { __name: "perDiemRecordsTable" },
  tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
  exportLogsTable: { __name: "exportLogsTable" },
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

const PREVIEW_URL = "/api/export/excel/preview";

function setTripsPresent(
  trips: { id: number; status: string }[],
  minStart = "2025-01-01",
  maxEnd = "2025-12-31",
  expenseCount = 5,
) {
  state.tripAggRow = { tripCount: trips.length, minStart, maxEnd };
  state.tripRows = trips;
  state.expAggRow = { expenseCount };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("GET /api/export/excel/preview", () => {
  beforeEach(() => {
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripAggRow = { tripCount: 0, minStart: null, maxEnd: null };
    state.tripRows = [];
    state.expAggRow = { expenseCount: 0 };
    state.dbThrows = false;
    state.selectCallCount = 0;
  });

  // -------------------------------------------------------------------------
  // Role-based access control
  // -------------------------------------------------------------------------

  it("returns 403 for EMPLOYEE role", async () => {
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    const res = await request(app).get(PREVIEW_URL);
    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty("error");
  });

  it("returns 403 for MANAGER role", async () => {
    state.requestingUser = { id: 1, role: "MANAGER" };
    const res = await request(app).get(PREVIEW_URL);
    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty("error");
  });

  it("returns 200 for FINANCE role", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    const res = await request(app).get(PREVIEW_URL);
    expect(res.status).toBe(200);
  });

  it("returns 200 for ADMIN role", async () => {
    state.requestingUser = { id: 1, role: "ADMIN" };
    const res = await request(app).get(PREVIEW_URL);
    expect(res.status).toBe(200);
  });

  it("returns 200 for SUPER_ADMIN role", async () => {
    state.requestingUser = { id: 1, role: "SUPER_ADMIN" };
    const res = await request(app).get(PREVIEW_URL);
    expect(res.status).toBe(200);
  });

  // -------------------------------------------------------------------------
  // Date filter validation
  // -------------------------------------------------------------------------

  it("returns 400 for a malformed from date", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    const res = await request(app).get(`${PREVIEW_URL}?from=not-a-date`);
    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty("error");
  });

  it("returns 400 for a malformed to date", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    const res = await request(app).get(`${PREVIEW_URL}?to=01-01-2025`);
    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty("error");
  });

  it("accepts a valid YYYY-MM-DD from date without error", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    const res = await request(app).get(`${PREVIEW_URL}?from=2025-01-01`);
    expect(res.status).toBe(200);
  });

  it("accepts a valid YYYY-MM-DD to date without error", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    const res = await request(app).get(`${PREVIEW_URL}?to=2025-12-31`);
    expect(res.status).toBe(200);
  });

  // -------------------------------------------------------------------------
  // Empty result when no trips match
  // -------------------------------------------------------------------------

  it("returns tripCount: 0 with empty statuses when no trips match", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    // tripAggRow defaults to tripCount: 0

    const res = await request(app).get(PREVIEW_URL);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      tripCount: 0,
      expenseCount: 0,
      dateRange: { from: null, to: null },
      statuses: [],
    });
  });

  it("returns empty result with a status filter that matches nothing", async () => {
    state.requestingUser = { id: 1, role: "ADMIN" };
    // DB still returns tripCount: 0

    const res = await request(app).get(`${PREVIEW_URL}?status=CLEARED`);

    expect(res.status).toBe(200);
    expect(res.body.tripCount).toBe(0);
    expect(res.body.expenseCount).toBe(0);
    expect(res.body.statuses).toEqual([]);
  });

  // -------------------------------------------------------------------------
  // JSON response shape
  // -------------------------------------------------------------------------

  it("returns correct shape when trips exist", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    setTripsPresent(
      [
        { id: 1, status: "CLEARED" },
        { id: 2, status: "ACTIVE" },
      ],
      "2025-02-01",
      "2025-04-30",
      12,
    );

    const res = await request(app).get(PREVIEW_URL);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      tripCount: 2,
      expenseCount: 12,
      dateRange: { from: "2025-02-01", to: "2025-04-30" },
    });
    expect(Array.isArray(res.body.statuses)).toBe(true);
    expect(res.body.statuses).toContain("ACTIVE");
    expect(res.body.statuses).toContain("CLEARED");
  });

  it("returns statuses sorted alphabetically", async () => {
    state.requestingUser = { id: 1, role: "ADMIN" };
    setTripsPresent([
      { id: 1, status: "SUBMITTED" },
      { id: 2, status: "ACTIVE" },
      { id: 3, status: "CLEARED" },
    ]);

    const res = await request(app).get(PREVIEW_URL);

    expect(res.status).toBe(200);
    expect(res.body.statuses).toEqual(["ACTIVE", "CLEARED", "SUBMITTED"]);
  });

  it("deduplicates statuses when multiple trips share the same status", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    setTripsPresent([
      { id: 1, status: "CLEARED" },
      { id: 2, status: "CLEARED" },
      { id: 3, status: "CLEARED" },
    ]);

    const res = await request(app).get(PREVIEW_URL);

    expect(res.status).toBe(200);
    expect(res.body.statuses).toEqual(["CLEARED"]);
  });

  it("returns the correct tripCount from the aggregation", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    setTripsPresent(
      [{ id: 10, status: "ACTIVE" }, { id: 11, status: "ACTIVE" }, { id: 12, status: "ACTIVE" }],
      "2025-03-01",
      "2025-03-31",
      8,
    );

    const res = await request(app).get(PREVIEW_URL);

    expect(res.status).toBe(200);
    expect(res.body.tripCount).toBe(3);
    expect(res.body.expenseCount).toBe(8);
  });

  // -------------------------------------------------------------------------
  // Filter combinations
  // -------------------------------------------------------------------------

  it("accepts a valid status + date range filter and returns 200", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    setTripsPresent([{ id: 5, status: "CLEARED" }], "2025-06-01", "2025-06-30", 3);

    const res = await request(app).get(
      `${PREVIEW_URL}?status=CLEARED&from=2025-06-01&to=2025-06-30`,
    );

    expect(res.status).toBe(200);
    expect(res.body.tripCount).toBe(1);
    expect(res.body.expenseCount).toBe(3);
    expect(res.body.statuses).toEqual(["CLEARED"]);
    expect(res.body.dateRange).toEqual({ from: "2025-06-01", to: "2025-06-30" });
  });

  it("accepts multiple status values (array) and returns 200", async () => {
    state.requestingUser = { id: 1, role: "ADMIN" };
    setTripsPresent(
      [{ id: 1, status: "ACTIVE" }, { id: 2, status: "SUBMITTED" }],
      "2025-01-01",
      "2025-06-30",
      10,
    );

    const res = await request(app).get(
      `${PREVIEW_URL}?status[]=ACTIVE&status[]=SUBMITTED`,
    );

    expect(res.status).toBe(200);
    expect(res.body.tripCount).toBe(2);
  });

  it("returns date range from minStart/maxEnd in the aggregation", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    setTripsPresent(
      [{ id: 1, status: "ACTIVE" }],
      "2024-11-15",
      "2025-08-20",
      0,
    );

    const res = await request(app).get(PREVIEW_URL);

    expect(res.status).toBe(200);
    expect(res.body.dateRange).toEqual({ from: "2024-11-15", to: "2025-08-20" });
  });

  // -------------------------------------------------------------------------
  // Error handling
  // -------------------------------------------------------------------------

  it("returns 500 when the database throws", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    state.dbThrows = true;

    const res = await request(app).get(PREVIEW_URL);

    expect(res.status).toBe(500);
    expect(res.body).toHaveProperty("error");
  });
});
