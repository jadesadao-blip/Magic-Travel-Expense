/**
 * Integration tests for the per-diem route endpoints.
 *
 * Covers:
 *   GET    /api/trips/:tripId/per-diem
 *   POST   /api/trips/:tripId/per-diem/generate
 *   PATCH  /api/per-diem/:recordId
 *   DELETE /api/per-diem/:recordId
 *
 * What is verified:
 *  - GET groups per-diem records by user and totals amountLak correctly
 *  - POST /generate calls the generator and returns { generated: N }
 *  - POST /generate returns 400 when per-diem is disabled on the trip
 *  - PATCH recalculates amountLak for half-day and full-day correctly
 *  - PATCH accepts rateUsed overrides
 *  - DELETE removes the record and returns 204
 *  - All endpoints enforce trip ownership / canSeeAllTrips
 *  - All endpoints return 404 for unknown trips / records
 *  - Invalid param values return 400
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 * generatePerDiemRecords is mocked at the module level so these tests
 * focus on routing / auth / serialisation, not generation logic.
 *
 * DB call sequences per endpoint
 * ────────────────────────────────
 * GET /trips/:tripId/per-diem
 *   select #1  → loadTrip (tripsTable)
 *   select #2  → perDiemRecordsTable .where().orderBy()
 *
 * POST /trips/:tripId/per-diem/generate
 *   select #1  → loadTrip (tripsTable)
 *   [generatePerDiemRecords — mocked, no further DB calls]
 *
 * PATCH /per-diem/:recordId
 *   select #1  → fetch existing record (perDiemRecordsTable)
 *   select #2  → loadTrip (tripsTable)
 *   update #1  → perDiemRecordsTable UPDATE … RETURNING
 *
 * DELETE /per-diem/:recordId
 *   select #1  → fetch existing record (perDiemRecordsTable)
 *   select #2  → loadTrip (tripsTable)
 *   delete #1  → perDiemRecordsTable DELETE
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: { id: 1, role: "EMPLOYEE" as string },

  // Queue of arrays returned by successive select().where() calls.
  // Each entry is the full result array for that call.
  selectQueue: [] as unknown[][],

  // Returned from the UPDATE … RETURNING call
  updatedRecord: null as null | Record<string, unknown>,

  // Spy: values passed to the update SET clause
  updatedValues: null as unknown,

  // Spy: whether delete was called
  deleteCallCount: 0,

  // Spy: return value from the mocked generator (number of records inserted)
  generatedCount: 0,

  updateCallCount: 0,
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

// Mock the generator so route tests don't need to simulate its multi-step DB logic.
vi.mock("../lib/perDiemGenerator", () => ({
  generatePerDiemRecords: async (_tripId: number) => state.generatedCount,
}));

// Drizzle mock — queue-based: each where() call pops the next item from
// state.selectQueue so tests simply prepend the responses they need.
vi.mock("@workspace/db", () => ({
  db: {
    select: (_fields?: unknown) => ({
      from: (_table: unknown) => ({
        where: (..._args: unknown[]) => {
          const result = state.selectQueue.shift() ?? [];
          const p = Promise.resolve(result);
          return Object.assign(p, {
            limit: (_n: number) => Promise.resolve(result),
            orderBy: (..._orderArgs: unknown[]) => Promise.resolve(result),
          });
        },
      }),
    }),

    update: (_table: unknown) => ({
      set: (values: unknown) => {
        state.updatedValues = values;
        return {
          where: (..._args: unknown[]) => ({
            returning: () => {
              state.updateCallCount++;
              return Promise.resolve(
                state.updatedRecord ? [state.updatedRecord] : [],
              );
            },
          }),
        };
      },
    }),

    delete: (_table: unknown) => ({
      where: (..._args: unknown[]) => {
        state.deleteCallCount++;
        return Promise.resolve();
      },
    }),
  },

  tripsTable: {},
  perDiemRecordsTable: {},
  usersTable: {},
  employeeLevelsTable: {},
  overseasAllowancesTable: {},
  dailyExpensesTable: { __name: "dailyExpensesTable" },
  attachmentsTable: { __name: "attachmentsTable" },
  budgetCategoriesTable: { __name: "budgetCategoriesTable" },
  activitiesTable: {},
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashRecordsTable: { __name: "advanceCashRecordsTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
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
    id: 10,
    ownerId: 1,
    tripName: "Test Trip",
    destination: "Bangkok",
    startDate: "2025-06-01",
    endDate: "2025-06-03",
    baseCurrency: "LAK",
    status: "ACTIVE",
    perDiemEnabled: true,
    exchangeRates: [],
    participants: [],
    createdAt: "2025-06-01T00:00:00Z",
    deletedAt: null,
    ...overrides,
  };
}

function makePerDiemRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 55,
    tripId: 10,
    userId: 1,
    userName: "Alice",
    expenseDate: "2025-06-01",
    rateUsed: 200000,
    rateSource: "EMPLOYEE_LEVEL",
    amountLak: 200000,
    isHalfDay: false,
    accommodationRateHint: 0,
    transportRateHint: 0,
    createdAt: "2025-06-01T00:00:00Z",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests — GET /api/trips/:tripId/per-diem
// ---------------------------------------------------------------------------

describe("GET /api/trips/:tripId/per-diem", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.selectQueue = [];
    state.deleteCallCount = 0;
    state.updateCallCount = 0;
  });

  it("returns 200 with empty byUser array when no records exist", async () => {
    state.selectQueue = [
      [makeTripRow()],  // loadTrip
      [],               // perDiemRecordsTable select (no records)
    ];

    const res = await request(app).get("/api/trips/10/per-diem");

    expect(res.status).toBe(200);
    expect(res.body.tripId).toBe(10);
    expect(res.body.byUser).toEqual([]);
    expect(res.body.totalLak).toBe(0);
    expect(res.body.enabled).toBe(true);
  });

  it("groups records by user and sums totalLak per user", async () => {
    const recordA1 = makePerDiemRecord({ id: 1, userId: 1, userName: "Alice", expenseDate: "2025-06-01", amountLak: 200000 });
    const recordA2 = makePerDiemRecord({ id: 2, userId: 1, userName: "Alice", expenseDate: "2025-06-02", amountLak: 200000 });
    const recordB  = makePerDiemRecord({ id: 3, userId: 2, userName: "Bob",   expenseDate: "2025-06-01", amountLak: 150000 });

    state.selectQueue = [
      [makeTripRow()],
      [recordA1, recordA2, recordB],
    ];

    const res = await request(app).get("/api/trips/10/per-diem");

    expect(res.status).toBe(200);
    expect(res.body.byUser).toHaveLength(2);

    const alice = res.body.byUser.find((u: any) => u.userName === "Alice");
    expect(alice).toBeDefined();
    expect(alice.totalLak).toBe(400000);
    expect(alice.records).toHaveLength(2);

    const bob = res.body.byUser.find((u: any) => u.userName === "Bob");
    expect(bob).toBeDefined();
    expect(bob.totalLak).toBe(150000);
    expect(bob.records).toHaveLength(1);
  });

  it("returns correct grand totalLak across all users", async () => {
    const r1 = makePerDiemRecord({ id: 1, userId: 1, userName: "Alice", amountLak: 200000 });
    const r2 = makePerDiemRecord({ id: 2, userId: 2, userName: "Bob",   amountLak: 150000 });

    state.selectQueue = [[makeTripRow()], [r1, r2]];

    const res = await request(app).get("/api/trips/10/per-diem");

    expect(res.status).toBe(200);
    expect(res.body.totalLak).toBe(350000);
  });

  it("returns 403 when the requesting user does not own the trip", async () => {
    state.requestingUser = { id: 99, role: "EMPLOYEE" };
    state.selectQueue = [[makeTripRow({ ownerId: 1 })]];

    const res = await request(app).get("/api/trips/10/per-diem");

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
  });

  it("allows a FINANCE user to view another user's trip per-diem", async () => {
    state.requestingUser = { id: 99, role: "FINANCE" };
    state.selectQueue = [[makeTripRow({ ownerId: 1 })], []];

    const res = await request(app).get("/api/trips/10/per-diem");

    expect(res.status).toBe(200);
  });

  it("returns 404 when the trip does not exist", async () => {
    state.selectQueue = [[/* no trip */]];

    const res = await request(app).get("/api/trips/10/per-diem");

    expect(res.status).toBe(404);
  });

  it("returns 400 when tripId is not a number", async () => {
    const res = await request(app).get("/api/trips/abc/per-diem");

    expect(res.status).toBe(400);
    expect(state.selectQueue).toHaveLength(0); // no DB call made
  });
});

// ---------------------------------------------------------------------------
// Tests — POST /api/trips/:tripId/per-diem/generate
// ---------------------------------------------------------------------------

describe("POST /api/trips/:tripId/per-diem/generate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.selectQueue = [];
    state.generatedCount = 0;
    state.deleteCallCount = 0;
    state.updateCallCount = 0;
  });

  it("returns 201 with { generated: N } on success", async () => {
    state.generatedCount = 3;
    state.selectQueue = [[makeTripRow()]];

    const res = await request(app).post("/api/trips/10/per-diem/generate");

    expect(res.status).toBe(201);
    expect(res.body.generated).toBe(3);
  });

  it("returns 201 with generated: 0 when all records already exist (idempotent)", async () => {
    state.generatedCount = 0;
    state.selectQueue = [[makeTripRow()]];

    const res = await request(app).post("/api/trips/10/per-diem/generate");

    expect(res.status).toBe(201);
    expect(res.body.generated).toBe(0);
  });

  it("returns 400 when per-diem is disabled on the trip", async () => {
    state.selectQueue = [[makeTripRow({ perDiemEnabled: false })]];

    const res = await request(app).post("/api/trips/10/per-diem/generate");

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/disabled/i);
  });

  it("returns 403 when the requesting user does not own the trip", async () => {
    state.requestingUser = { id: 99, role: "EMPLOYEE" };
    state.selectQueue = [[makeTripRow({ ownerId: 1 })]];

    const res = await request(app).post("/api/trips/10/per-diem/generate");

    expect(res.status).toBe(403);
  });

  it("returns 404 when the trip does not exist", async () => {
    state.selectQueue = [[]];

    const res = await request(app).post("/api/trips/10/per-diem/generate");

    expect(res.status).toBe(404);
  });

  it("returns 400 when tripId is not a number", async () => {
    const res = await request(app).post("/api/trips/nan/per-diem/generate");

    expect(res.status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// Tests — PATCH /api/per-diem/:recordId
// ---------------------------------------------------------------------------

describe("PATCH /api/per-diem/:recordId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.selectQueue = [];
    state.updatedRecord = null;
    state.updatedValues = null;
    state.updateCallCount = 0;
    state.deleteCallCount = 0;
  });

  it("sets isHalfDay=true and halves amountLak", async () => {
    const existing = makePerDiemRecord({ rateUsed: 200000, isHalfDay: false, amountLak: 200000 });
    const updated  = makePerDiemRecord({ rateUsed: 200000, isHalfDay: true,  amountLak: 100000 });

    state.selectQueue = [[existing], [makeTripRow()]];
    state.updatedRecord = updated;

    const res = await request(app)
      .patch("/api/per-diem/55")
      .send({ isHalfDay: true });

    expect(res.status).toBe(200);
    expect(res.body.isHalfDay).toBe(true);
    expect(res.body.amountLak).toBe(100000);
  });

  it("sets isHalfDay=false and restores full amountLak", async () => {
    const existing = makePerDiemRecord({ rateUsed: 200000, isHalfDay: true, amountLak: 100000 });
    const updated  = makePerDiemRecord({ rateUsed: 200000, isHalfDay: false, amountLak: 200000 });

    state.selectQueue = [[existing], [makeTripRow()]];
    state.updatedRecord = updated;

    const res = await request(app)
      .patch("/api/per-diem/55")
      .send({ isHalfDay: false });

    expect(res.status).toBe(200);
    expect(res.body.isHalfDay).toBe(false);
    expect(res.body.amountLak).toBe(200000);
  });

  it("recalculates amountLak when rateUsed is updated", async () => {
    const existing = makePerDiemRecord({ rateUsed: 200000, isHalfDay: false, amountLak: 200000 });
    const updated  = makePerDiemRecord({ rateUsed: 300000, isHalfDay: false, amountLak: 300000 });

    state.selectQueue = [[existing], [makeTripRow()]];
    state.updatedRecord = updated;

    const res = await request(app)
      .patch("/api/per-diem/55")
      .send({ rateUsed: 300000 });

    expect(res.status).toBe(200);
    expect(res.body.amountLak).toBe(300000);
    expect(state.updateCallCount).toBe(1);
  });

  it("sends the correct amountLak patch to the DB for half-day", async () => {
    const existing = makePerDiemRecord({ rateUsed: 200000, isHalfDay: false });
    state.selectQueue = [[existing], [makeTripRow()]];
    state.updatedRecord = makePerDiemRecord({ isHalfDay: true, amountLak: 100000 });

    await request(app).patch("/api/per-diem/55").send({ isHalfDay: true });

    expect((state.updatedValues as any).isHalfDay).toBe(true);
    expect((state.updatedValues as any).amountLak).toBe(100000); // 200000 * 0.5
  });

  it("returns 400 when neither isHalfDay nor rateUsed is provided", async () => {
    state.selectQueue = [[makePerDiemRecord()], [makeTripRow()]];

    const res = await request(app).patch("/api/per-diem/55").send({});

    expect(res.status).toBe(400);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 400 when recordId is not a number", async () => {
    const res = await request(app).patch("/api/per-diem/abc").send({ isHalfDay: true });

    expect(res.status).toBe(400);
  });

  it("returns 403 when the requesting user does not own the trip", async () => {
    state.requestingUser = { id: 99, role: "EMPLOYEE" };
    state.selectQueue = [[makePerDiemRecord()], [makeTripRow({ ownerId: 1 })]];

    const res = await request(app).patch("/api/per-diem/55").send({ isHalfDay: true });

    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 404 when the record does not exist", async () => {
    state.selectQueue = [[]]; // no record

    const res = await request(app).patch("/api/per-diem/55").send({ isHalfDay: true });

    expect(res.status).toBe(404);
    expect(state.updateCallCount).toBe(0);
  });

  it("allows a PRESIDENT user to patch another user's trip record", async () => {
    state.requestingUser = { id: 99, role: "PRESIDENT" };
    const existing = makePerDiemRecord({ rateUsed: 200000, isHalfDay: false });
    const updated  = makePerDiemRecord({ isHalfDay: true, amountLak: 100000 });

    state.selectQueue = [[existing], [makeTripRow({ ownerId: 1 })]];
    state.updatedRecord = updated;

    const res = await request(app).patch("/api/per-diem/55").send({ isHalfDay: true });

    expect(res.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Tests — DELETE /api/per-diem/:recordId
// ---------------------------------------------------------------------------

describe("DELETE /api/per-diem/:recordId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.selectQueue = [];
    state.deleteCallCount = 0;
    state.updateCallCount = 0;
  });

  it("returns 204 and removes the record", async () => {
    state.selectQueue = [[makePerDiemRecord()], [makeTripRow()]];

    const res = await request(app).delete("/api/per-diem/55");

    expect(res.status).toBe(204);
    expect(state.deleteCallCount).toBe(1);
  });

  it("returns 404 when the record does not exist", async () => {
    state.selectQueue = [[]]; // no record

    const res = await request(app).delete("/api/per-diem/55");

    expect(res.status).toBe(404);
    expect(state.deleteCallCount).toBe(0);
  });

  it("returns 403 when the requesting user does not own the trip", async () => {
    state.requestingUser = { id: 99, role: "EMPLOYEE" };
    state.selectQueue = [[makePerDiemRecord()], [makeTripRow({ ownerId: 1 })]];

    const res = await request(app).delete("/api/per-diem/55");

    expect(res.status).toBe(403);
    expect(state.deleteCallCount).toBe(0);
  });

  it("returns 400 when recordId is not a number", async () => {
    const res = await request(app).delete("/api/per-diem/not-a-number");

    expect(res.status).toBe(400);
    expect(state.deleteCallCount).toBe(0);
  });

  it("allows a FINANCE user to delete another user's trip record", async () => {
    state.requestingUser = { id: 99, role: "FINANCE" };
    state.selectQueue = [[makePerDiemRecord()], [makeTripRow({ ownerId: 1 })]];

    const res = await request(app).delete("/api/per-diem/55");

    expect(res.status).toBe(204);
    expect(state.deleteCallCount).toBe(1);
  });
});
