/**
 * Integration tests for the orphaned-upload cleanup endpoint.
 *
 * Covers:
 *   POST /api/storage/uploads/purge-orphans
 *
 * What is verified:
 *  - Returns 403 for a non-privileged role (EMPLOYEE) — storage is never touched
 *  - A privileged role (MANAGER / FINANCE) may trigger the pass
 *  - Only objects OLDER than the TTL are considered (recent uploads are spared)
 *  - Objects still referenced by attachmentsTable.fileUrl are NEVER deleted
 *  - Truly-orphaned aged objects are deleted
 *  - The TTL is configurable via ORPHANED_UPLOAD_TTL_HOURS (with a 24h default)
 *  - A delete failure for one object doesn't abort the whole pass
 *
 * All cloud storage and database I/O is stubbed — no real GCS or Postgres
 * calls are made.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — must be created BEFORE any vi.mock() factory runs
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: { id: 1, role: "PRESIDENT" as string },

  // Objects returned by listUploadObjects()
  uploadObjects: [] as Array<{ objectPath: string; createdAt: Date }>,

  // fileUrls that attachmentsTable currently references (the "linked" set)
  linkedFileUrls: [] as Array<string>,

  // Captures the inArray candidate paths the route queried with
  queriedPaths: null as null | Array<string>,

  // Paths the route asked to delete, in order
  deletedPaths: [] as Array<string>,

  // Paths whose deletion should throw (to exercise the resilient loop)
  deleteFailsFor: new Set<string>(),

  listUploadObjects: vi.fn(),
  deleteObjectEntity: vi.fn(),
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
}));

// The purge route runs a single attachments query:
//   db.select({ fileUrl }).from(attachmentsTable).where(inArray(fileUrl, paths))
// We capture the candidate paths the route passed and return the subset that is
// "linked".
vi.mock("drizzle-orm", () => ({
  eq: () => ({}),
  // users.ts builds a synthetic-user filter with not(or(ilike(...))) at module
  // load; the route under test never exercises it, so a no-op keeps app import
  // from throwing when this suite mounts the router.
  not: () => ({}),
  or: () => ({}),
  ilike: () => ({}),
  sql: () => ({}),
  inArray: (_col: unknown, values: Array<string>) => {
    state.queriedPaths = values;
    return {};
  },
}));

vi.mock("@workspace/db", () => ({
  db: {
    select: function () {
      return {
        from: function () {
          return {
            where: function () {
              const paths = state.queriedPaths ?? [];
              const rows = state.linkedFileUrls
                .filter((url) => paths.includes(url))
                .map((fileUrl) => ({ fileUrl }));
              return Promise.resolve(rows);
            },
          };
        },
      };
    },
  },
  attachmentsTable: { fileUrl: "file_url" },
  dailyExpensesTable: {},
  tripsTable: {},
  usersTable: {},
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  budgetCategoriesTable: { __name: "budgetCategoriesTable" },
  activitiesTable: {},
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
  aiJobsTable: { __name: "aiJobsTable" },
  companySettingsTable: { __name: "companySettingsTable" },
  externalExchangesTable: {},
} satisfies DbMockModule));

vi.mock("../lib/objectStorage", () => ({
  ObjectStorageService: class {
    listUploadObjects(...args: unknown[]) {
      return state.listUploadObjects(...args);
    }
    deleteObjectEntity(...args: unknown[]) {
      return state.deleteObjectEntity(...args);
    }
  },
  ObjectNotFoundError: class ObjectNotFoundError extends Error {
    constructor() {
      super("Object not found");
      this.name = "ObjectNotFoundError";
      Object.setPrototypeOf(this, ObjectNotFoundError.prototype);
    }
  },
  parseUploadOwnerId: (path: string): number | null => {
    const match = path.match(/^\/objects\/uploads\/(\d+)\//);
    if (!match) return null;
    const id = Number(match[1]);
    return Number.isInteger(id) ? id : null;
  },
}));

// ---------------------------------------------------------------------------
// Import the Express app AFTER all mocks are in place
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

const ROUTE = "/api/storage/uploads/purge-orphans";

function hoursAgo(h: number): Date {
  return new Date(Date.now() - h * 60 * 60 * 1000);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("POST /api/storage/uploads/purge-orphans", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.ORPHANED_UPLOAD_TTL_HOURS;

    state.requestingUser = { id: 1, role: "PRESIDENT" };
    state.uploadObjects = [];
    state.linkedFileUrls = [];
    state.queriedPaths = null;
    state.deletedPaths = [];
    state.deleteFailsFor = new Set();

    state.listUploadObjects.mockImplementation(() =>
      Promise.resolve(state.uploadObjects),
    );
    state.deleteObjectEntity.mockImplementation((path: string) => {
      if (state.deleteFailsFor.has(path)) {
        return Promise.reject(new Error("boom"));
      }
      state.deletedPaths.push(path);
      return Promise.resolve();
    });
  });

  afterEach(() => {
    delete process.env.ORPHANED_UPLOAD_TTL_HOURS;
  });

  it("returns 403 for a non-privileged EMPLOYEE and never touches storage", async () => {
    state.requestingUser = { id: 1, role: "EMPLOYEE" };

    const res = await request(app).post(ROUTE);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.listUploadObjects).not.toHaveBeenCalled();
    expect(state.deleteObjectEntity).not.toHaveBeenCalled();
  });

  it("deletes aged, unlinked objects but spares recent and linked ones", async () => {
    state.uploadObjects = [
      // Aged + orphaned → should be deleted
      { objectPath: "/objects/uploads/1/old-orphan", createdAt: hoursAgo(48) },
      // Aged but linked to an expense → must be preserved
      { objectPath: "/objects/uploads/1/old-linked", createdAt: hoursAgo(48) },
      // Recent (under TTL) → left untouched regardless of link status
      { objectPath: "/objects/uploads/2/fresh", createdAt: hoursAgo(1) },
    ];
    state.linkedFileUrls = ["/objects/uploads/1/old-linked"];

    const res = await request(app).post(ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      scanned: 3,
      aged: 2,
      purged: 1,
      ttlHours: 24,
    });

    // Only the aged candidates are cross-checked against the DB.
    expect(state.queriedPaths).toEqual([
      "/objects/uploads/1/old-orphan",
      "/objects/uploads/1/old-linked",
    ]);

    // Exactly one delete, for the orphan only.
    expect(state.deletedPaths).toEqual(["/objects/uploads/1/old-orphan"]);
  });

  it("short-circuits the DB query when nothing is old enough", async () => {
    state.uploadObjects = [
      { objectPath: "/objects/uploads/1/fresh-a", createdAt: hoursAgo(2) },
      { objectPath: "/objects/uploads/1/fresh-b", createdAt: hoursAgo(0.5) },
    ];

    const res = await request(app).post(ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ scanned: 2, aged: 0, purged: 0, ttlHours: 24 });
    expect(state.queriedPaths).toBeNull();
    expect(state.deleteObjectEntity).not.toHaveBeenCalled();
  });

  it("honors a custom ORPHANED_UPLOAD_TTL_HOURS value", async () => {
    process.env.ORPHANED_UPLOAD_TTL_HOURS = "2";
    state.uploadObjects = [
      // 3h old > 2h TTL → orphaned and aged → deleted
      { objectPath: "/objects/uploads/1/three-h", createdAt: hoursAgo(3) },
      // 1h old < 2h TTL → spared
      { objectPath: "/objects/uploads/1/one-h", createdAt: hoursAgo(1) },
    ];

    const res = await request(app).post(ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ scanned: 2, aged: 1, purged: 1, ttlHours: 2 });
    expect(state.deletedPaths).toEqual(["/objects/uploads/1/three-h"]);
  });

  it("falls back to the 24h default for an invalid TTL value", async () => {
    process.env.ORPHANED_UPLOAD_TTL_HOURS = "not-a-number";
    state.uploadObjects = [
      { objectPath: "/objects/uploads/1/old", createdAt: hoursAgo(48) },
    ];

    const res = await request(app).post(ROUTE);

    expect(res.status).toBe(200);
    expect(res.body.ttlHours).toBe(24);
    expect(res.body.purged).toBe(1);
  });

  it("keeps purging the rest when one object fails to delete", async () => {
    state.uploadObjects = [
      { objectPath: "/objects/uploads/1/bad", createdAt: hoursAgo(48) },
      { objectPath: "/objects/uploads/1/good", createdAt: hoursAgo(48) },
    ];
    state.deleteFailsFor = new Set(["/objects/uploads/1/bad"]);

    const res = await request(app).post(ROUTE);

    expect(res.status).toBe(200);
    // Two attempted, one succeeded.
    expect(state.deleteObjectEntity).toHaveBeenCalledTimes(2);
    expect(res.body).toEqual({ scanned: 2, aged: 2, purged: 1, ttlHours: 24 });
    expect(state.deletedPaths).toEqual(["/objects/uploads/1/good"]);
  });

  it("returns 500 when listing storage fails", async () => {
    state.listUploadObjects.mockRejectedValueOnce(new Error("gcs down"));

    const res = await request(app).post(ROUTE);

    expect(res.status).toBe(500);
    expect(res.body.error).toBe("Failed to purge orphaned uploads");
  });
});
