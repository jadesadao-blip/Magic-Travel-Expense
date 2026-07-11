/**
 * Integration tests for the AI parse-plan and job-polling endpoints, plus
 * scan-receipt metadata validation (file-size and content-type checks).
 *
 * Strategy: all external dependencies (Clerk auth, pino-http, Gemini AI,
 * object storage, PostgreSQL) are replaced with lightweight stubs so the
 * suite runs fully offline.
 *
 * What is covered:
 *
 *  POST /api/ai/parse-plan
 *   - Returns 202 with jobId when the object belongs to the caller (no tripId)
 *   - Returns 202 with jobId when the object belongs to the caller (with tripId)
 *   - Returns 400 when the body is missing required fields
 *   - Returns 403 when objectPath belongs to a different user
 *   - Returns 404 when tripId is provided but the trip does not exist
 *   - Returns 403 when tripId is provided but the trip belongs to another user
 *
 *  GET /api/ai/jobs/:jobId
 *   - Returns 200 with job shape for the job owner
 *   - Returns 404 for a missing job
 *   - Returns 403 when the job belongs to another user
 *   - Returns 400 for a non-numeric jobId
 *
 *  POST /api/ai/scan-receipt (metadata validation only — other cases are in
 *   scan-receipt.test.ts)
 *   - Returns 400 when the file size exceeds 10MB
 *   - Returns 400 when the content-type is not allowed
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: { id: 1, role: "EMPLOYEE" as string },

  // Controls which endpoint flow the DB mock is routing for
  mode: "parse-plan-no-trip" as
    | "parse-plan-no-trip"
    | "parse-plan-with-trip"
    | "get-job",

  // Trip row returned by SELECT during parse-plan ownership check
  // (null → trip not found)
  tripRow: null as null | { id: number; ownerId: number },

  // Job row returned by INSERT … RETURNING
  insertedJob: null as null | {
    id: number;
    type: string;
    tripId: number | null;
    requestedBy: number;
    status: string;
    inputUrl: string | null;
    result: string | null;
    errorMsg: string | null;
    startedAt: Date | null;
    completedAt: Date | null;
    createdAt: Date;
  },

  // Job row returned by SELECT during GET /ai/jobs/:jobId
  selectedJob: null as null | {
    id: number;
    type: string;
    tripId: number | null;
    requestedBy: number;
    status: string;
    inputUrl: string | null;
    result: string | null;
    errorMsg: string | null;
    startedAt: Date | null;
    completedAt: Date | null;
    createdAt: Date;
  },

  // Object storage metadata returned for scan-receipt validation
  objectMetadata: { contentType: "image/jpeg", size: 1024 } as unknown as {
    contentType: string;
    size: number;
  },

  selectCallCount: 0,
  insertCallCount: 0,
  updateCallCount: 0,
}));

// ---------------------------------------------------------------------------
// Module mocks (hoisted above all imports by Vitest)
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

// AI functions — hoisted so the factory can close over them
const { mockParsePlan, mockScanReceipt } = vi.hoisted(() => ({
  mockParsePlan: vi.fn(),
  mockScanReceipt: vi.fn(),
}));

vi.mock("../lib/ai", () => ({
  parsePlan: mockParsePlan,
  scanReceipt: mockScanReceipt,
}));

// Object storage — the service is instantiated at module level in routes/ai.ts,
// so the mock must be in place before `app` is imported.
// ObjectStorageService must use `function` (not an arrow) so it can be `new`-ed.
vi.mock("../lib/objectStorage", () => ({
  ObjectStorageService: function (this: any) {
    this.getObjectEntityFile = async (_path: string) => ({
      getMetadata: async () => [state.objectMetadata],
    });
  },
  // Replicate the real parseUploadOwnerId logic so ACL tests behave correctly
  parseUploadOwnerId: (path: string): number | null => {
    const match = /^\/objects\/uploads\/(\d+)\//.exec(path);
    if (!match) return null;
    const id = Number(match[1]);
    return Number.isInteger(id) ? id : null;
  },
}));

// ---------------------------------------------------------------------------
// @workspace/db mock
//
// Call sequences per endpoint:
//
//   POST /ai/parse-plan (no tripId)
//     insert #1  → aiJobsTable … RETURNING (job record)
//     [background] update #1 → PROCESSING, update #2 → COMPLETED
//
//   POST /ai/parse-plan (with tripId)
//     select #1  → tripsTable (ownership check)
//     insert #1  → aiJobsTable … RETURNING
//     [background] update #1 → PROCESSING, update #2 → COMPLETED
//
//   GET /ai/jobs/:jobId
//     select #1  → aiJobsTable (job lookup)
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            where: function () {
              state.selectCallCount++;

              if (state.mode === "parse-plan-with-trip" && state.selectCallCount === 1) {
                // Ownership check against tripsTable
                return Promise.resolve(state.tripRow ? [state.tripRow] : []);
              }

              if (state.mode === "get-job" && state.selectCallCount === 1) {
                // Job lookup for GET /ai/jobs/:jobId
                return Promise.resolve(
                  state.selectedJob ? [state.selectedJob] : [],
                );
              }

              // Background: exchange rates select after COMPLETED (parse-plan-with-trip)
              return Promise.resolve([]);
            },
          };
        },
      };
    },

    insert: function (_table: unknown) {
      return {
        values: function (_vals: unknown) {
          return {
            returning: function () {
              state.insertCallCount++;
              return Promise.resolve(
                state.insertedJob ? [state.insertedJob] : [],
              );
            },
          };
        },
      };
    },

    update: function (_table: unknown) {
      return {
        set: function (_vals: unknown) {
          return {
            where: function () {
              state.updateCallCount++;
              return Promise.resolve([]);
            },
          };
        },
      };
    },
  },

  aiJobsTable: {},
  tripsTable: {},
  budgetCategoriesTable: {},
  activitiesTable: {},
  usersTable: { __name: "usersTable" },
  dailyExpensesTable: { __name: "dailyExpensesTable" },
  attachmentsTable: { __name: "attachmentsTable" },
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashRecordsTable: { __name: "advanceCashRecordsTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  perDiemRecordsTable: { __name: "perDiemRecordsTable" },
  tripStatusHistoryTable: { __name: "tripStatusHistoryTable" },
  tripSettlementsTable: { __name: "tripSettlementsTable" },
  tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
  tripTemplatesTable: { __name: "tripTemplatesTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeLogsTable: { __name: "exchangeLogsTable" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
  exportLogsTable: { __name: "exportLogsTable" },
  notificationsTable: { __name: "notificationsTable" },
  companySettingsTable: { __name: "companySettingsTable" },
  externalExchangesTable: {},
} satisfies DbMockModule));

// ---------------------------------------------------------------------------
// Import the Express app AFTER all mocks are registered
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeJobRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    type: "parse-plan",
    tripId: null,
    requestedBy: 1,
    status: "PENDING",
    inputUrl: "/objects/uploads/1/budget-plan.xlsx",
    result: null,
    errorMsg: null,
    startedAt: null,
    completedAt: null,
    createdAt: new Date("2025-06-01T00:00:00Z"),
    ...overrides,
  };
}

function makeTripRow(ownerId = 1) {
  return { id: 10, ownerId };
}

const OWNER_OBJECT_PATH = "/objects/uploads/1/budget-plan.xlsx";
const OTHER_USER_OBJECT_PATH = "/objects/uploads/2/budget-plan.xlsx";
const VALID_BODY = { objectPath: OWNER_OBJECT_PATH, fileType: "xlsx" };

// ---------------------------------------------------------------------------
// POST /api/ai/parse-plan
// ---------------------------------------------------------------------------

describe("POST /api/ai/parse-plan", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.mode = "parse-plan-no-trip";
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripRow = null;
    state.insertedJob = makeJobRow();
    state.selectedJob = null;
    state.objectMetadata = { contentType: "image/jpeg", size: 1024 };
    state.selectCallCount = 0;
    state.insertCallCount = 0;
    state.updateCallCount = 0;

    // Default: parsePlan resolves with empty categories so background succeeds
    mockParsePlan.mockResolvedValue({
      suggestedName: "Test Plan",
      baseCurrency: "LAK",
      categories: [],
    });
  });

  // -------------------------------------------------------------------------
  // Happy path — no tripId
  // -------------------------------------------------------------------------

  it("returns 202 with jobId when the object belongs to the caller (no tripId)", async () => {
    const res = await request(app)
      .post("/api/ai/parse-plan")
      .send(VALID_BODY);

    expect(res.status).toBe(202);
    expect(res.body.jobId).toBe(42);
    expect(res.body.status).toBe("PENDING");
    expect(state.insertCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // Happy path — with tripId
  // -------------------------------------------------------------------------

  it("returns 202 with jobId when caller owns the trip (with tripId)", async () => {
    state.mode = "parse-plan-with-trip";
    state.tripRow = makeTripRow(1); // owned by user 1

    const res = await request(app)
      .post("/api/ai/parse-plan")
      .send({ ...VALID_BODY, tripId: 10 });

    expect(res.status).toBe(202);
    expect(res.body.jobId).toBe(42);
    expect(res.body.status).toBe("PENDING");
    expect(state.insertCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when objectPath is missing from the body", async () => {
    const res = await request(app)
      .post("/api/ai/parse-plan")
      .send({ fileType: "xlsx" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when fileType is missing from the body", async () => {
    const res = await request(app)
      .post("/api/ai/parse-plan")
      .send({ objectPath: OWNER_OBJECT_PATH });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when the body is empty", async () => {
    const res = await request(app)
      .post("/api/ai/parse-plan")
      .send({});

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Object-path access control
  // -------------------------------------------------------------------------

  it("returns 403 when objectPath belongs to a different user", async () => {
    const res = await request(app)
      .post("/api/ai/parse-plan")
      .send({ objectPath: OTHER_USER_OBJECT_PATH, fileType: "xlsx" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 403 when objectPath is not an owner-scoped upload path", async () => {
    const res = await request(app)
      .post("/api/ai/parse-plan")
      .send({ objectPath: "/objects/shared/some-file.xlsx", fileType: "xlsx" });

    expect(res.status).toBe(403);
    expect(state.insertCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Trip ownership checks
  // -------------------------------------------------------------------------

  it("returns 404 when tripId is provided but the trip does not exist", async () => {
    state.mode = "parse-plan-with-trip";
    state.tripRow = null; // trip not found

    const res = await request(app)
      .post("/api/ai/parse-plan")
      .send({ ...VALID_BODY, tripId: 99 });

    expect(res.status).toBe(404);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 403 when tripId is provided but the trip belongs to another user", async () => {
    state.mode = "parse-plan-with-trip";
    state.tripRow = makeTripRow(2); // owned by user 2, not the requester (user 1)

    const res = await request(app)
      .post("/api/ai/parse-plan")
      .send({ ...VALID_BODY, tripId: 10 });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.insertCallCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// GET /api/ai/jobs/:jobId
// ---------------------------------------------------------------------------

describe("GET /api/ai/jobs/:jobId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.mode = "get-job";
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripRow = null;
    state.insertedJob = null;
    state.selectedJob = makeJobRow();
    state.objectMetadata = { contentType: "image/jpeg", size: 1024 };
    state.selectCallCount = 0;
    state.insertCallCount = 0;
    state.updateCallCount = 0;
  });

  // -------------------------------------------------------------------------
  // Happy path
  // -------------------------------------------------------------------------

  it("returns 200 with the job shape for the job owner", async () => {
    state.selectedJob = makeJobRow({
      status: "COMPLETED",
      result: JSON.stringify({ suggestedName: "Trip Plan", categories: [] }),
      completedAt: new Date("2025-06-01T00:05:00Z"),
    });

    const res = await request(app).get("/api/ai/jobs/42");

    expect(res.status).toBe(200);
    expect(res.body.jobId).toBe(42);
    expect(res.body.type).toBe("parse-plan");
    expect(res.body.status).toBe("COMPLETED");
    expect(res.body.result).toMatchObject({ suggestedName: "Trip Plan" });
    expect(res.body.errorMsg).toBeNull();
  });

  it("returns 200 with null result while the job is still PENDING", async () => {
    const res = await request(app).get("/api/ai/jobs/42");

    expect(res.status).toBe(200);
    expect(res.body.jobId).toBe(42);
    expect(res.body.status).toBe("PENDING");
    expect(res.body.result).toBeNull();
  });

  it("returns 200 with errorMsg when the job has FAILED", async () => {
    state.selectedJob = makeJobRow({
      status: "FAILED",
      errorMsg: "Gemini unavailable",
      completedAt: new Date("2025-06-01T00:01:00Z"),
    });

    const res = await request(app).get("/api/ai/jobs/42");

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("FAILED");
    expect(res.body.errorMsg).toBe("Gemini unavailable");
    expect(res.body.result).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Not found
  // -------------------------------------------------------------------------

  it("returns 404 when the job does not exist", async () => {
    state.selectedJob = null;

    const res = await request(app).get("/api/ai/jobs/999");

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Job not found");
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 403 when the job belongs to another user", async () => {
    state.selectedJob = makeJobRow({ requestedBy: 2 }); // owned by user 2
    // requester is user 1 (state.requestingUser.id = 1)

    const res = await request(app).get("/api/ai/jobs/42");

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 for a non-numeric jobId", async () => {
    const res = await request(app).get("/api/ai/jobs/not-a-number");

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Invalid jobId");
    expect(state.selectCallCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// POST /api/ai/scan-receipt — metadata validation
// (Basic auth/body tests live in scan-receipt.test.ts; these tests exercise
// the validateUploadMetadata path which requires a mocked ObjectStorageService)
// ---------------------------------------------------------------------------

describe("POST /api/ai/scan-receipt — metadata validation", () => {
  const SCAN_PATH = "/objects/uploads/1/receipt-img.jpg";

  beforeEach(() => {
    vi.clearAllMocks();
    state.mode = "parse-plan-no-trip";
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.objectMetadata = { contentType: "image/jpeg", size: 1024 };
    state.selectCallCount = 0;
    state.insertCallCount = 0;
    state.updateCallCount = 0;

    mockScanReceipt.mockResolvedValue({
      amount: 100,
      date: "2025-06-01",
      currency: "LAK",
      merchant: "Test Store",
    });
  });

  it("returns 400 when the file size exceeds the 10MB limit", async () => {
    const oversizeBytes = 10 * 1024 * 1024 + 1; // 10 MB + 1 byte
    state.objectMetadata = { contentType: "image/jpeg", size: oversizeBytes };

    const res = await request(app)
      .post("/api/ai/scan-receipt")
      .send({ objectPath: SCAN_PATH });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/10MB/i);
    expect(mockScanReceipt).not.toHaveBeenCalled();
  });

  it("returns 400 when the content-type is not allowed", async () => {
    state.objectMetadata = {
      contentType: "application/zip",
      size: 512,
    };

    const res = await request(app)
      .post("/api/ai/scan-receipt")
      .send({ objectPath: SCAN_PATH });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/unsupported file type/i);
    expect(mockScanReceipt).not.toHaveBeenCalled();
  });

  it("proceeds normally when content-type and size are within limits", async () => {
    state.objectMetadata = { contentType: "image/png", size: 512 * 1024 };

    const res = await request(app)
      .post("/api/ai/scan-receipt")
      .send({ objectPath: SCAN_PATH });

    expect(res.status).toBe(200);
    expect(mockScanReceipt).toHaveBeenCalledOnce();
  });
});
