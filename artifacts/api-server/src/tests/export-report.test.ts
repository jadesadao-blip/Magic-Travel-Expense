/**
 * Integration tests for the trip export endpoints.
 *
 * Covers:
 *   GET /api/trips/:tripId/export/pdf
 *   GET /api/trips/:tripId/export/excel
 *
 * What is verified:
 *  - A non-existent trip returns 404
 *  - A non-numeric tripId returns 400
 *  - A non-owner EMPLOYEE receives 403
 *  - Owner, MANAGER, FINANCE, ADMIN may access both endpoints
 *  - PDF response has Content-Type: application/pdf and Content-Disposition attachment
 *  - Excel response has correct Content-Type and Content-Disposition attachment
 *  - A builder error returns 500
 *
 * All DB interactions and the PDF/Excel builder modules are stubbed.
 * Mirrors the mock pattern used in delete-trip.test.ts.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: { id: 1, role: "EMPLOYEE" as string },

  tripRow: null as null | {
    trip: {
      id: number;
      ownerId: number;
      tripName: string;
      destination: string | null;
      startDate: string;
      endDate: string;
      baseCurrency: string;
      status: string;
      exchangeRates: unknown[];
      createdAt: string;
    };
    ownerName: string;
  },

  pdfThrows: false,
  excelThrows: false,
  batchPdfThrows: false,
  batchPdfEmpty: false,
  collabRole: null as null | "OWNER" | "EDITOR" | "VIEWER",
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

// Collaborator role lookup — lets tests grant VIEWER/EDITOR access without
// wiring the trip_collaborators query into the db mock.
vi.mock("../lib/tripPermissions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/tripPermissions")>();
  return {
    ...actual,
    getTripRole: async () => state.collabRole,
  };
});

// Stub the PDF builder (dynamic import in route handler)
vi.mock("../lib/reportPdf.js", () => ({
  buildTripPdf: async () => {
    if (state.pdfThrows) throw new Error("PDF build failed");
    return new Uint8Array([0x25, 0x50, 0x44, 0x46]); // %PDF magic
  },
  buildBatchPdf: async () => {
    if (state.batchPdfThrows) throw new Error("Batch PDF build failed");
    if (state.batchPdfEmpty) return { bytes: new Uint8Array(), tripCount: 0, tripIds: [] };
    return {
      bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]), // %PDF magic
      tripCount: 2,
      tripIds: [7, 8],
    };
  },
}));

// Stub the Excel builder (dynamic import in route handler)
vi.mock("../lib/reportExcel.js", () => ({
  buildTripExcel: async () => {
    if (state.excelThrows) throw new Error("Excel build failed");
    return Buffer.from("PK\x03\x04"); // ZIP/XLSX magic
  },
  buildBatchExcel: async () => {
    if (state.excelThrows) throw new Error("Batch Excel build failed");
    return Buffer.from("PK\x03\x04"); // ZIP/XLSX magic
  },
}));

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: (..._args: unknown[]) => ({ __op: "eq" }),
    and: (..._args: unknown[]) => ({ __op: "and" }),
    asc: (col: unknown) => ({ __order: "asc" as const, col }),
    desc: (col: unknown) => ({ __order: "desc" as const, col }),
    isNull: (..._args: unknown[]) => ({ __op: "isNull" }),
    inArray: (..._args: unknown[]) => ({ __op: "inArray" }),
  };
});

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: any) {
          return {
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
              const thenable = {
                then(onFulfilled: (v: any[]) => unknown, onRejected?: (e: unknown) => unknown) {
                  return Promise.resolve([]).then(onFulfilled, onRejected);
                },
                catch(onRejected: (e: unknown) => unknown) {
                  return Promise.resolve([]).catch(onRejected);
                },
                finally(onFinally: () => void) {
                  return Promise.resolve([]).finally(onFinally);
                },
                orderBy: () => Promise.resolve([]),
                limit: () => Promise.resolve([]),
                groupBy: () => Promise.resolve([]),
                where: () => Promise.resolve([]),
              };
              return thenable;
            },
            leftJoin: function () {
              return {
                where: function () {
                  return {
                    orderBy: () => Promise.resolve([]),
                    limit: () => Promise.resolve([]),
                  };
                },
              };
            },
          };
        },
      };
    },
    update: function () {
      return { set: () => ({ where: () => ({ returning: () => Promise.resolve([]) }) }) };
    },
    insert: function () {
      return { values: () => ({ returning: () => Promise.resolve([]), onConflictDoNothing: () => Promise.resolve() }) };
    },
    delete: function () {
      return { where: () => Promise.resolve([]) };
    },
  },
  tripsTable: { __table: "trips" },
  usersTable: { __table: "users", id: "id", fullName: "fullName", employeeCode: "employeeCode" },
  budgetCategoriesTable: { __table: "budgetCategories" },
  activitiesTable: {},
  dailyExpensesTable: { __table: "dailyExpenses" },
  exchangeLogsTable: { __table: "exchangeLogs" },
  tripStatusHistoryTable: { __table: "tripStatusHistory" },
  tripSettlementsTable: { __table: "tripSettlements" },
  advanceCashRecordsTable: { __table: "advanceCashRecords" },
  attachmentsTable: { __table: "attachments" },
  tripTemplatesTable: { __table: "tripTemplates" },
  exportLogsTable: {
    __table: "exportLogs",
    id: "id",
    userId: "userId",
    exportedAt: "exportedAt",
    filters: "filters",
    tripCount: "tripCount",
    expenseCount: "expenseCount",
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

vi.mock("../lib/tripData", () => ({
  budgetByTrips: async () => new Map(),
  spentByTrips: async () => new Map(),
  spentByCategories: async () => new Map(),
  topCategoryByTrips: async () => new Map(),
  hasOverBudgetByTrips: async () => new Map(),
  noBillCountByTrips: async () => new Map(),
  serializeTrip: () => ({}),
  serializeCategory: (_c: any, spent: number) => ({ allocatedAmountLak: 0, spentAmount: spent }),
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
  vitestWatcher: { init: vi.fn(), getStatus: vi.fn(() => null), results: null },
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

// ---------------------------------------------------------------------------
// App import (after all mocks)
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixture helper
// ---------------------------------------------------------------------------

function setTrip(ownerId = 1) {
  state.tripRow = {
    trip: {
      id: 7,
      ownerId,
      tripName: "Bangkok Conf 2025",
      destination: "Bangkok",
      startDate: "2025-03-01",
      endDate: "2025-03-05",
      baseCurrency: "LAK",
      status: "ACTIVE",
      exchangeRates: [],
      createdAt: "2025-01-01T00:00:00Z",
    },
    ownerName: "Test User",
  };
}

// ---------------------------------------------------------------------------
// Tests — PDF export
// ---------------------------------------------------------------------------

describe("GET /api/trips/:tripId/export/pdf", () => {
  beforeEach(() => {
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripRow = null;
    state.pdfThrows = false;
    state.excelThrows = false;
    state.collabRole = null;
  });

  it("returns 400 for a non-numeric tripId", async () => {
    const res = await request(app).get("/api/trips/abc/export/pdf");
    expect(res.status).toBe(400);
  });

  it("returns 404 when trip does not exist", async () => {
    const res = await request(app).get("/api/trips/99/export/pdf");
    expect(res.status).toBe(404);
  });

  it("returns 403 for a non-owner EMPLOYEE", async () => {
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    setTrip(1);
    const res = await request(app).get("/api/trips/7/export/pdf");
    expect(res.status).toBe(403);
  });

  it("returns 200 with PDF content-type for the trip owner", async () => {
    setTrip(1);
    const res = await request(app).get("/api/trips/7/export/pdf");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/application\/pdf/);
    expect(res.headers["content-disposition"]).toMatch(/attachment/);
    expect(res.headers["content-disposition"]).toMatch(/\.pdf/);
  });

  it("returns 200 for MANAGER role (non-owner)", async () => {
    state.requestingUser = { id: 99, role: "MANAGER" };
    setTrip(1);
    const res = await request(app).get("/api/trips/7/export/pdf");
    expect(res.status).toBe(200);
  });

  it("returns 200 for FINANCE role (non-owner)", async () => {
    state.requestingUser = { id: 99, role: "FINANCE" };
    setTrip(1);
    const res = await request(app).get("/api/trips/7/export/pdf");
    expect(res.status).toBe(200);
  });

  it("returns 200 for ADMIN role (non-owner)", async () => {
    state.requestingUser = { id: 99, role: "ADMIN" };
    setTrip(1);
    const res = await request(app).get("/api/trips/7/export/pdf");
    expect(res.status).toBe(200);
  });

  it("returns 200 for a VIEWER collaborator (non-owner EMPLOYEE)", async () => {
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    state.collabRole = "VIEWER";
    setTrip(1);
    const res = await request(app).get("/api/trips/7/export/pdf");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/application\/pdf/);
  });

  it("returns 500 when the PDF builder throws", async () => {
    setTrip(1);
    state.pdfThrows = true;
    const res = await request(app).get("/api/trips/7/export/pdf");
    expect(res.status).toBe(500);
    expect(res.body).toHaveProperty("error");
  });
});

// ---------------------------------------------------------------------------
// Tests — Excel export
// ---------------------------------------------------------------------------

describe("GET /api/trips/:tripId/export/excel", () => {
  beforeEach(() => {
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripRow = null;
    state.pdfThrows = false;
    state.excelThrows = false;
    state.collabRole = null;
  });

  it("returns 400 for a non-numeric tripId", async () => {
    const res = await request(app).get("/api/trips/abc/export/excel");
    expect(res.status).toBe(400);
  });

  it("returns 404 when trip does not exist", async () => {
    const res = await request(app).get("/api/trips/99/export/excel");
    expect(res.status).toBe(404);
  });

  it("returns 403 for a non-owner EMPLOYEE", async () => {
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    setTrip(1);
    const res = await request(app).get("/api/trips/7/export/excel");
    expect(res.status).toBe(403);
  });

  it("returns 200 with Excel content-type for the trip owner", async () => {
    setTrip(1);
    const res = await request(app).get("/api/trips/7/export/excel");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/spreadsheetml/);
    expect(res.headers["content-disposition"]).toMatch(/attachment/);
    expect(res.headers["content-disposition"]).toMatch(/\.xlsx/);
  });

  it("returns 200 for MANAGER role (non-owner)", async () => {
    state.requestingUser = { id: 99, role: "MANAGER" };
    setTrip(1);
    const res = await request(app).get("/api/trips/7/export/excel");
    expect(res.status).toBe(200);
  });

  it("returns 200 for FINANCE role (non-owner)", async () => {
    state.requestingUser = { id: 99, role: "FINANCE" };
    setTrip(1);
    const res = await request(app).get("/api/trips/7/export/excel");
    expect(res.status).toBe(200);
  });

  it("returns 200 for ADMIN role (non-owner)", async () => {
    state.requestingUser = { id: 99, role: "ADMIN" };
    setTrip(1);
    const res = await request(app).get("/api/trips/7/export/excel");
    expect(res.status).toBe(200);
  });

  it("returns 200 for a VIEWER collaborator (non-owner EMPLOYEE)", async () => {
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    state.collabRole = "VIEWER";
    setTrip(1);
    const res = await request(app).get("/api/trips/7/export/excel");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/spreadsheetml/);
  });

  it("returns 500 when the Excel builder throws", async () => {
    setTrip(1);
    state.excelThrows = true;
    const res = await request(app).get("/api/trips/7/export/excel");
    expect(res.status).toBe(500);
    expect(res.body).toHaveProperty("error");
  });
});

// ---------------------------------------------------------------------------
// Tests — Batch Excel export
// ---------------------------------------------------------------------------

describe("GET /api/export/excel", () => {
  beforeEach(() => {
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripRow = null;
    state.pdfThrows = false;
    state.excelThrows = false;
    state.collabRole = null;
  });

  it("returns 403 for EMPLOYEE role", async () => {
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    const res = await request(app).get("/api/export/excel");
    expect(res.status).toBe(403);
  });

  it("returns 403 for MANAGER role", async () => {
    state.requestingUser = { id: 1, role: "MANAGER" };
    const res = await request(app).get("/api/export/excel");
    expect(res.status).toBe(403);
  });

  it("returns 200 with Excel content-type for FINANCE role", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    const res = await request(app).get("/api/export/excel");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/spreadsheetml/);
    expect(res.headers["content-disposition"]).toMatch(/attachment/);
    expect(res.headers["content-disposition"]).toMatch(/\.xlsx/);
  });

  it("returns 200 for ADMIN role", async () => {
    state.requestingUser = { id: 1, role: "ADMIN" };
    const res = await request(app).get("/api/export/excel");
    expect(res.status).toBe(200);
  });

  it("returns 200 for SUPER_ADMIN role", async () => {
    state.requestingUser = { id: 1, role: "SUPER_ADMIN" };
    const res = await request(app).get("/api/export/excel");
    expect(res.status).toBe(200);
  });

  it("returns 400 for malformed from date", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    const res = await request(app).get("/api/export/excel?from=not-a-date");
    expect(res.status).toBe(400);
  });

  it("returns 400 for malformed to date", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    const res = await request(app).get("/api/export/excel?to=01-01-2025");
    expect(res.status).toBe(400);
  });

  it("accepts valid date range and status filter", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    const res = await request(app).get(
      "/api/export/excel?status=CLEARED&from=2025-01-01&to=2025-03-31",
    );
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/trips_batch_/);
  });

  it("returns 500 when the batch builder throws", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    state.excelThrows = true;
    const res = await request(app).get("/api/export/excel");
    expect(res.status).toBe(500);
    expect(res.body).toHaveProperty("error");
  });
});

// ---------------------------------------------------------------------------
// Tests — Batch PDF export
// ---------------------------------------------------------------------------

describe("GET /api/export/pdf", () => {
  beforeEach(() => {
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripRow = null;
    state.pdfThrows = false;
    state.excelThrows = false;
    state.batchPdfThrows = false;
    state.batchPdfEmpty = false;
  });

  it("returns 403 for EMPLOYEE role", async () => {
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    const res = await request(app).get("/api/export/pdf");
    expect(res.status).toBe(403);
  });

  it("returns 403 for MANAGER role", async () => {
    state.requestingUser = { id: 1, role: "MANAGER" };
    const res = await request(app).get("/api/export/pdf");
    expect(res.status).toBe(403);
  });

  it("returns 200 with PDF content-type for FINANCE role", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    const res = await request(app).get("/api/export/pdf");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/application\/pdf/);
    expect(res.headers["content-disposition"]).toMatch(/attachment/);
    expect(res.headers["content-disposition"]).toMatch(/\.pdf/);
  });

  it("returns 200 for ADMIN role", async () => {
    state.requestingUser = { id: 1, role: "ADMIN" };
    const res = await request(app).get("/api/export/pdf");
    expect(res.status).toBe(200);
  });

  it("returns 200 for SUPER_ADMIN role", async () => {
    state.requestingUser = { id: 1, role: "SUPER_ADMIN" };
    const res = await request(app).get("/api/export/pdf");
    expect(res.status).toBe(200);
  });

  it("returns 400 for malformed from date", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    const res = await request(app).get("/api/export/pdf?from=not-a-date");
    expect(res.status).toBe(400);
  });

  it("returns 400 for malformed to date", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    const res = await request(app).get("/api/export/pdf?to=01-01-2025");
    expect(res.status).toBe(400);
  });

  it("accepts valid date range and status filter", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    const res = await request(app).get(
      "/api/export/pdf?status=CLEARED&from=2025-01-01&to=2025-03-31",
    );
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/trips_batch_/);
  });

  it("returns JSON (not a PDF) when no trips match the filters", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    state.batchPdfEmpty = true;
    const res = await request(app).get("/api/export/pdf");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.body).toHaveProperty("tripCount", 0);
    expect(res.body).toHaveProperty("error");
  });

  it("returns 500 when the batch PDF builder throws", async () => {
    state.requestingUser = { id: 1, role: "FINANCE" };
    state.batchPdfThrows = true;
    const res = await request(app).get("/api/export/pdf");
    expect(res.status).toBe(500);
    expect(res.body).toHaveProperty("error");
  });
});
