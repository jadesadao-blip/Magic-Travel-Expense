/**
 * Unit tests for the per-diem generate endpoint status guard.
 *
 * Covers POST /api/trips/:tripId/per-diem/generate
 *
 * What is verified:
 *  - Returns 409 when the trip status is CLEARED
 *  - Returns 409 when the trip status is APPROVED
 *  - Proceeds to generation (201) when the trip is ACTIVE and perDiemEnabled
 *  - Returns 400 when perDiemEnabled is false (existing guard, not regressed)
 *  - Returns 404 for an unknown trip
 *
 * All DB and helper-module interactions are stubbed — no real Postgres calls
 * are made. generatePerDiemRecords is mocked so generation calls are counted.
 *
 * DB call sequence for POST /api/trips/:tripId/per-diem/generate:
 *   select #1  → loadTrip (tripsTable SELECT WHERE id AND deletedAt IS NULL)
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: {
    id: 1,
    role: "EMPLOYEE" as string,
    clerkUserId: "test_clerk_user",
    fullName: "Test User",
    email: null as string | null,
  },

  // Returned from the loadTrip select (null → 404)
  tripRow: null as null | Record<string, unknown>,

  // Spy captures
  generateCallCount: 0,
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
    req.appUser = { ...state.requestingUser };
    next();
  },
  canSeeAllTrips: (user: any) =>
    user.role === "PRESIDENT" || user.role === "FINANCE",
}));

vi.mock("../lib/perDiemGenerator", () => ({
  generatePerDiemRecords: async (_tripId: number) => {
    state.generateCallCount++;
    return 3;
  },
}));

// ---------------------------------------------------------------------------
// drizzle-orm mock — stub operator/ordering functions
// (perDiem.ts imports eq, and, isNull, asc from "drizzle-orm", not @workspace/db)
// ---------------------------------------------------------------------------

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: (..._args: unknown[]) => ({ __op: "eq" }),
    and: (..._args: unknown[]) => ({ __op: "and" }),
    isNull: (..._args: unknown[]) => ({ __op: "isNull" }),
    asc: (col: unknown) => ({ __order: "asc" as const, col }),
  };
});

// Drizzle mock — handles the single select for loadTrip
vi.mock("@workspace/db", () => ({
  db: {
    select: function () {
      return {
        from: function (_table: unknown) {
          return {
            where: function (_cond: unknown) {
              return {
                limit: function (_n: number) {
                  return Promise.resolve(
                    state.tripRow ? [state.tripRow] : []
                  );
                },
              };
            },
          };
        },
      };
    },
  },

  tripsTable: {},
  perDiemRecordsTable: {},
  usersTable: { __name: "usersTable" },
  dailyExpensesTable: { __name: "dailyExpensesTable" },
  attachmentsTable: { __name: "attachmentsTable" },
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  budgetCategoriesTable: { __name: "budgetCategoriesTable" },
  activitiesTable: {},
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashRecordsTable: { __name: "advanceCashRecordsTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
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

// ---------------------------------------------------------------------------
// Import the Express app AFTER all mocks are in place
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeTripRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    ownerId: 1,
    tripName: "Vientiane Summit",
    destination: "Vientiane",
    startDate: "2025-10-01",
    endDate: "2025-10-05",
    baseCurrency: "LAK",
    status: "ACTIVE",
    perDiemEnabled: true,
    deletedAt: null,
    ...overrides,
  };
}

const GENERATE_ROUTE = "/api/trips/42/per-diem/generate";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("POST /api/trips/:tripId/per-diem/generate — status guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.generateCallCount = 0;
    state.tripRow = makeTripRow();
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: null,
    };
  });

  it("returns 409 and does not call generatePerDiemRecords when trip status is CLEARED", async () => {
    state.tripRow = makeTripRow({ status: "CLEARED" });

    const res = await request(app).post(GENERATE_ROUTE).send();

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty("error");
    expect(state.generateCallCount).toBe(0);
  });

  it("returns 409 and does not call generatePerDiemRecords when trip status is APPROVED", async () => {
    state.tripRow = makeTripRow({ status: "APPROVED" });

    const res = await request(app).post(GENERATE_ROUTE).send();

    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty("error");
    expect(state.generateCallCount).toBe(0);
  });

  it("returns 201 and calls generatePerDiemRecords when trip is ACTIVE and perDiemEnabled", async () => {
    state.tripRow = makeTripRow({ status: "ACTIVE", perDiemEnabled: true });

    const res = await request(app).post(GENERATE_ROUTE).send();

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ generated: 3 });
    expect(state.generateCallCount).toBe(1);
  });

  it("returns 400 when perDiemEnabled is false (existing guard not regressed)", async () => {
    state.tripRow = makeTripRow({ status: "ACTIVE", perDiemEnabled: false });

    const res = await request(app).post(GENERATE_ROUTE).send();

    expect(res.status).toBe(400);
    expect(state.generateCallCount).toBe(0);
  });

  it("returns 404 when the trip does not exist", async () => {
    state.tripRow = null;

    const res = await request(app).post(GENERATE_ROUTE).send();

    expect(res.status).toBe(404);
    expect(state.generateCallCount).toBe(0);
  });

  it("returns 403 and does not generate when user is not the trip owner and lacks canSeeAllTrips role", async () => {
    state.tripRow = makeTripRow({ ownerId: 1, status: "ACTIVE", perDiemEnabled: true });
    state.requestingUser = {
      id: 99,
      role: "EMPLOYEE",
      clerkUserId: "other_clerk_user",
      fullName: "Other User",
      email: null,
    };

    const res = await request(app).post(GENERATE_ROUTE).send();

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty("error");
    expect(state.generateCallCount).toBe(0);
  });

  it("returns 201 when a PRESIDENT user (canSeeAllTrips) generates for a trip they do not own", async () => {
    state.tripRow = makeTripRow({ ownerId: 1, status: "ACTIVE", perDiemEnabled: true });
    state.requestingUser = {
      id: 99,
      role: "PRESIDENT",
      clerkUserId: "president_clerk_user",
      fullName: "President User",
      email: null,
    };

    const res = await request(app).post(GENERATE_ROUTE).send();

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ generated: 3 });
    expect(state.generateCallCount).toBe(1);
  });
});
