/**
 * Integration tests for the private object storage ACL.
 *
 * Verifies that:
 *  - A user who owns the trip linked to a receipt can fetch it (200)
 *  - A collaborator on the trip (e.g. an external user shared into the plan via
 *    trip_collaborators, who never "owns" the trip) can fetch it (200)
 *  - A different employee who is neither owner nor collaborator is rejected (403)
 *  - A MANAGER / FINANCE role user can bypass the owner check (200)
 *
 * All cloud storage and database I/O is stubbed — no real GCS or Postgres
 * calls are made.
 *
 * The fixture objectPath used in the tests is:
 *   /objects/uploads/1/some-receipt-uuid
 * which maps to the GET route: GET /api/storage/objects/uploads/1/some-receipt-uuid
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — must be created BEFORE any vi.mock() factory runs
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: { id: 1, role: "EMPLOYEE" as string },
  tripOwnerId: 1 as number | null,
  // Role the requesting user holds on the owning trip via trip_collaborators,
  // or null if they are not a collaborator. Consulted only for non-owners.
  collaboratorRole: null as string | null,
  dbCallCount: 0,
  noAttachment: false,
  getObjectEntityFile: vi.fn(),
  downloadObject: vi.fn(),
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
    user.role === "PRESIDENT" ||
    user.role === "FINANCE" ||
    user.role === "ADMIN" ||
    user.role === "SUPER_ADMIN",
}));

// Mock Drizzle DB — the storage route calls db.select().from().where() three
// times in sequence to walk attachment → expense → trip and find the owner.
// state.noAttachment = true makes the first query return [] (no linked expense).
vi.mock("@workspace/db", () => ({
  db: {
    select: function () {
      return {
        from: function () {
          return {
            where: function () {
              state.dbCallCount++;
              if (state.noAttachment && state.dbCallCount === 1) {
                return Promise.resolve([]);
              }
              if (state.dbCallCount === 1) {
                return Promise.resolve([{ expenseId: 1 }]);
              }
              if (state.dbCallCount === 2) {
                return Promise.resolve([{ tripId: 1 }]);
              }
              if (state.dbCallCount === 3) {
                if (state.tripOwnerId !== null) {
                  return Promise.resolve([
                    { id: 1, ownerId: state.tripOwnerId },
                  ]);
                }
                return Promise.resolve([]);
              }
              // Call 4 = getTripRole() collaborator lookup, only reached for a
              // non-owner. Returns the requester's trip_collaborators role row,
              // or [] when they are not a collaborator.
              if (state.dbCallCount === 4) {
                if (state.collaboratorRole !== null) {
                  return Promise.resolve([{ role: state.collaboratorRole }]);
                }
                return Promise.resolve([]);
              }
              return Promise.resolve([]);
            },
          };
        },
      };
    },
  },
  attachmentsTable: {},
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

// Mock the object storage service to avoid real GCS calls.
// Uses a class so `new ObjectStorageService()` works at module load time.
vi.mock("../lib/objectStorage", () => ({
  ObjectStorageService: class {
    getObjectEntityFile(...args: unknown[]) {
      return state.getObjectEntityFile(...args);
    }
    downloadObject(...args: unknown[]) {
      return state.downloadObject(...args);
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
// Tests
// ---------------------------------------------------------------------------

const OBJECT_ROUTE = "/api/storage/objects/uploads/1/some-receipt-uuid";

describe("GET /api/storage/objects/* — receipt image ACL", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.dbCallCount = 0;
    state.noAttachment = false;
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripOwnerId = 1;
    state.collaboratorRole = null;

    // Default storage stubs for the 200 (owner) path
    state.getObjectEntityFile.mockResolvedValue({ name: "mock-file" });
    state.downloadObject.mockResolvedValue(
      new Response(null, {
        status: 200,
        headers: { "Content-Type": "image/jpeg" },
      }),
    );
  });

  it("returns 200 when the requesting user owns the trip the receipt belongs to", async () => {
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripOwnerId = 1;

    const res = await request(app).get(OBJECT_ROUTE);

    expect(res.status).toBe(200);
    expect(state.getObjectEntityFile).toHaveBeenCalledOnce();
    expect(state.downloadObject).toHaveBeenCalledOnce();
  });

  it("returns 200 when a non-owner collaborator (shared plan) requests the receipt", async () => {
    // External-style user who was shared into the trip via trip_collaborators.
    // They do NOT own the trip (owner is id 1) and hold only a VIEWER role.
    state.requestingUser = { id: 2, role: "EXTERNAL_DEPT" };
    state.tripOwnerId = 1;
    state.collaboratorRole = "VIEWER";

    const res = await request(app).get(OBJECT_ROUTE);

    expect(res.status).toBe(200);
    expect(state.getObjectEntityFile).toHaveBeenCalledOnce();
    expect(state.downloadObject).toHaveBeenCalledOnce();
  });

  it("returns 403 when a different user is neither owner nor collaborator", async () => {
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    state.tripOwnerId = 1;
    state.collaboratorRole = null; // not a collaborator on the trip

    const res = await request(app).get(OBJECT_ROUTE);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    // Storage is never touched — the ACL check short-circuits first
    expect(state.getObjectEntityFile).not.toHaveBeenCalled();
    expect(state.downloadObject).not.toHaveBeenCalled();
  });

  it("returns 403 when no expense is linked to the object (unattached upload)", async () => {
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    // noAttachment = true makes the DB mock return [] on the first call, so
    // getObjectTrip returns null and the route responds with 403
    state.noAttachment = true;

    const res = await request(app).get(OBJECT_ROUTE);

    expect(res.status).toBe(403);
    expect(state.getObjectEntityFile).not.toHaveBeenCalled();
  });

  it("returns 200 for a MANAGER regardless of trip ownership", async () => {
    state.requestingUser = { id: 99, role: "PRESIDENT" };
    state.tripOwnerId = 1;

    const res = await request(app).get(OBJECT_ROUTE);

    expect(res.status).toBe(200);
    // MANAGER bypasses DB owner lookup entirely
    expect(state.dbCallCount).toBe(0);
  });

  it("returns 200 for a FINANCE role user regardless of trip ownership", async () => {
    state.requestingUser = { id: 77, role: "FINANCE" };
    state.tripOwnerId = 1;

    const res = await request(app).get(OBJECT_ROUTE);

    expect(res.status).toBe(200);
    expect(state.dbCallCount).toBe(0);
  });

  it("returns 200 for an ADMIN role user regardless of trip ownership", async () => {
    state.requestingUser = { id: 55, role: "ADMIN" };
    state.tripOwnerId = 1;

    const res = await request(app).get(OBJECT_ROUTE);

    expect(res.status).toBe(200);
    // ADMIN is an all-trips role, so it bypasses the DB owner/collaborator lookup
    expect(state.dbCallCount).toBe(0);
  });
});
