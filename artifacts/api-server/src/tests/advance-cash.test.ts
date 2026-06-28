/**
 * Integration tests for the advance cash disbursement endpoints.
 *
 * Covers:
 *   GET    /api/trips/:tripId/advance-cash
 *   POST   /api/trips/:tripId/advance-cash
 *   DELETE /api/trips/:tripId/advance-cash/:advanceId
 *
 * What is verified:
 *  - GET returns the records array and totalAdvanceLak
 *  - POST creates a record, auto-computes amountLak, and updates trips.advance_amount
 *  - DELETE removes the record and recalculates trips.advance_amount
 *  - 403 for non-FINANCE/ADMIN roles on POST and DELETE
 *  - 400 when the trip is not ACTIVE or APPROVED on POST (DRAFT, SUBMITTED, CLOSED, SETTLED all rejected)
 *  - 404 for an unknown trip or an unknown advance record
 *
 * DB call sequences (all stubbed — no real Postgres calls):
 *
 *   GET  select #1 → trip lookup
 *        leftJoin  → advance records joined with users
 *
 *   POST select #1 → trip lookup
 *        insert #1 → advanceCashRecordsTable INSERT … RETURNING
 *        select #2 → SUM(amountLak) for recalcAdvanceAmount
 *        update #1 → tripsTable SET advanceAmount
 *        select #3 → givenBy user fullName lookup
 *
 *   DELETE select #1 → trip lookup
 *          delete #1 → advanceCashRecordsTable DELETE … RETURNING
 *          select #2 → SUM(amountLak) for recalcAdvanceAmount
 *          update #1 → tripsTable SET advanceAmount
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
    role: "FINANCE" as string,
    clerkUserId: "test_clerk_user",
    fullName: "Finance User",
    email: null as string | null,
  },

  // What the trip SELECT returns (null → 404)
  tripRow: null as null | {
    id: number;
    ownerId: number;
    status: string;
    advanceAmount: number;
  },

  // What the advance cash records leftJoin SELECT returns (GET)
  recordRows: [] as Array<{
    record: {
      id: number;
      tripId: number;
      amount: number;
      currency: string;
      exchangeRate: number;
      amountLak: number;
      givenById: number | null;
      givenAt: string;
      note: string | null;
      createdAt: string;
    };
    givenByName: string | null;
  }>,

  // What the INSERT … RETURNING returns (POST)
  createdRecord: null as null | {
    id: number;
    tripId: number;
    amount: number;
    currency: string;
    exchangeRate: number;
    amountLak: number;
    givenById: number | null;
    givenAt: string;
    note: string | null;
    createdAt: string;
  },

  // What the SUM select returns for recalcAdvanceAmount
  sumTotal: 0 as number,

  // What the givenBy user SELECT returns (POST)
  givenByName: null as string | null,

  // What the DELETE … RETURNING returns (null → 404)
  deletedId: null as number | null,

  // When true, the SECOND call to db.insert(advanceCashRecordsTable).values()
  // throws a PostgreSQL-style 23505 unique_violation error, simulating two
  // concurrent POST requests racing on the DB.
  secondInsertThrows23505: false,

  // When true, the SECOND call to db.delete().where().returning() returns [],
  // simulating the record already being gone when the second concurrent DELETE
  // request reaches the DB.
  secondDeleteReturnsEmpty: false,

  // When true, the .where() select mock cycles through slots using modulo-3
  // (trip / SUM / givenBy) so that a second concurrent request's trip lookup
  // still receives the tripRow even after Req1 has already consumed calls 1-3.
  concurrentTripLookupMode: false,

  // When true, the .where() select mock cycles through slots using modulo-2
  // (trip / SUM) for concurrent DELETE requests which only have 2 selects per
  // request (no givenBy lookup).
  concurrentDeleteMode: false,

  // Call counters reset in beforeEach
  selectCallCount: 0,
  insertCallCount: 0,
  updateCallCount: 0,
  deleteCallCount: 0,

  // Captured values for assertions
  insertedValues: null as unknown,
  updatedValues: null as unknown,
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

vi.mock("../lib/tripData", () => ({
  budgetByTrips: async () => new Map(),
  spentByTrips: async () => new Map(),
  spentByCategories: async () => new Map(),
  serializeTrip: vi.fn(),
  serializeCategory: vi.fn(),
  serializeExpense: vi.fn(),
  attachmentsByExpenses: async () => new Map(),
}));

// DB mock — handles the call sequences described in the file header.
//
// select():
//   call #1 → trip lookup (.from().where())
//   call #2 → SUM query (.from().where())  [POST/DELETE recalc]
//   call #3 → givenBy user lookup (.from().where())  [POST only]
//   leftJoin path → advance records with user name  [GET only]
//
// insert(): advanceCashRecordsTable INSERT … RETURNING
// update(): tripsTable SET advanceAmount (recalcAdvanceAmount)
// delete(): advanceCashRecordsTable DELETE … RETURNING

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            // Direct .where() path — used by trip lookup, SUM query, and givenBy lookup
            where: function (_cond?: unknown) {
              state.selectCallCount++;
              const n = state.selectCallCount;

              // In concurrent mode, map call n to a slot so that a second
              // concurrent request's trip lookup still receives the tripRow.
              // DELETE requests have 2 selects per request (trip + SUM), so
              // use modulo-2; POST requests have 3 (trip + SUM + givenBy),
              // so use modulo-3.
              const slot = state.concurrentDeleteMode
                ? ((n - 1) % 2) + 1
                : state.concurrentTripLookupMode
                  ? ((n - 1) % 3) + 1
                  : n;

              if (slot === 1) {
                // Trip lookup
                return Promise.resolve(
                  state.tripRow ? [state.tripRow] : [],
                );
              }
              if (slot === 2) {
                // SUM(amountLak) for recalcAdvanceAmount
                return Promise.resolve([{ total: state.sumTotal }]);
              }
              if (slot === 3) {
                // givenBy user fullName (POST only)
                return Promise.resolve(
                  state.givenByName
                    ? [{ fullName: state.givenByName }]
                    : [],
                );
              }
              return Promise.resolve([]);
            },

            // leftJoin path — used by GET advance records query
            leftJoin: function (_table: unknown, _on: unknown) {
              return {
                where: function (_cond?: unknown) {
                  return {
                    orderBy: function (_col?: unknown) {
                      return Promise.resolve(state.recordRows);
                    },
                  };
                },
              };
            },
          };
        },
      };
    },

    insert: function (_table: unknown) {
      return {
        values: function (values: unknown) {
          state.insertCallCount++;
          state.insertedValues = values;
          if (state.secondInsertThrows23505 && state.insertCallCount >= 2) {
            const err = new Error("duplicate key value violates unique constraint");
            (err as any).code = "23505";
            return { returning: () => Promise.reject(err) };
          }
          return {
            returning: function () {
              return Promise.resolve(
                state.createdRecord ? [state.createdRecord] : [],
              );
            },
          };
        },
      };
    },

    update: function (_table: unknown) {
      return {
        set: function (values: unknown) {
          state.updatedValues = values;
          return {
            where: function (_cond?: unknown) {
              state.updateCallCount++;
              return Promise.resolve();
            },
          };
        },
      };
    },

    delete: function (_table: unknown) {
      return {
        where: function (_cond?: unknown) {
          state.deleteCallCount++;
          const n = state.deleteCallCount;
          return {
            returning: function (_fields?: unknown) {
              if (state.secondDeleteReturnsEmpty && n >= 2) {
                return Promise.resolve([]);
              }
              return Promise.resolve(
                state.deletedId !== null ? [{ id: state.deletedId }] : [],
              );
            },
          };
        },
      };
    },
  },

  tripsTable: {},
  advanceCashRecordsTable: {},
  usersTable: {},
  budgetCategoriesTable: {},
  activitiesTable: {},
  dailyExpensesTable: {},
  attachmentsTable: {},
  tripSettlementsTable: {},
  perDiemRecordsTable: {},
  exchangeLogsTable: {},
  tripStatusHistoryTable: {},
  tripTemplatesTable: {},
  exchangeRateCacheTable: {},
  employeeLevelsTable: {},
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exportLogsTable: { __name: "exportLogsTable" },
  notificationsTable: { __name: "notificationsTable" },
  aiJobsTable: { __name: "aiJobsTable" },
  companySettingsTable: { __name: "companySettingsTable" },
} satisfies DbMockModule));

// ---------------------------------------------------------------------------
// Import the Express app AFTER all mocks are in place
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeTripRow(
  overrides: Partial<{
    id: number;
    ownerId: number;
    status: string;
    advanceAmount: number;
  }> = {},
) {
  return {
    id: 10,
    ownerId: 1,
    status: "ACTIVE",
    advanceAmount: 0,
    ...overrides,
  };
}

function makeRecordRow(overrides: Partial<{
  id: number;
  tripId: number;
  amount: number;
  currency: string;
  exchangeRate: number;
  amountLak: number;
  givenById: number | null;
  givenByName: string | null;
  givenAt: string;
  note: string | null;
  createdAt: string;
}> = {}) {
  return {
    record: {
      id: 1,
      tripId: 10,
      amount: 1000,
      currency: "THB",
      exchangeRate: 160,
      amountLak: 160000,
      givenById: 1,
      givenAt: "2025-09-01T08:00:00.000Z",
      note: null,
      createdAt: "2025-09-01T08:00:00.000Z",
      ...overrides,
    },
    givenByName: overrides.givenByName ?? "Finance User",
  };
}

function makeCreatedRecord(overrides: Partial<{
  id: number;
  tripId: number;
  amount: number;
  currency: string;
  exchangeRate: number;
  amountLak: number;
  givenById: number | null;
  givenAt: string;
  note: string | null;
  createdAt: string;
}> = {}) {
  return {
    id: 99,
    tripId: 10,
    amount: 500,
    currency: "USD",
    exchangeRate: 21000,
    amountLak: 10500000,
    givenById: 1,
    givenAt: "2025-09-02T09:00:00.000Z",
    note: null,
    createdAt: "2025-09-02T09:00:00.000Z",
    ...overrides,
  };
}

function resetState() {
  vi.clearAllMocks();
  state.selectCallCount = 0;
  state.insertCallCount = 0;
  state.updateCallCount = 0;
  state.deleteCallCount = 0;
  state.insertedValues = null;
  state.updatedValues = null;
  state.tripRow = null;
  state.recordRows = [];
  state.createdRecord = null;
  state.sumTotal = 0;
  state.givenByName = null;
  state.deletedId = null;
  state.secondInsertThrows23505 = false;
  state.secondDeleteReturnsEmpty = false;
  state.concurrentTripLookupMode = false;
  state.concurrentDeleteMode = false;
  state.requestingUser = {
    id: 1,
    role: "FINANCE",
    clerkUserId: "test_clerk_user",
    fullName: "Finance User",
    email: null,
  };
}

// ---------------------------------------------------------------------------
// GET /api/trips/:tripId/advance-cash
// ---------------------------------------------------------------------------

describe("GET /api/trips/:tripId/advance-cash", () => {
  beforeEach(() => {
    resetState();
    state.tripRow = makeTripRow();
  });

  it("returns 200 with an empty records array when no records exist", async () => {
    const res = await request(app).get("/api/trips/10/advance-cash");

    expect(res.status).toBe(200);
    expect(res.body.records).toEqual([]);
    expect(res.body.totalAdvanceLak).toBe(0);
  });

  it("returns records and the correct totalAdvanceLak", async () => {
    state.recordRows = [
      makeRecordRow({ id: 1, amountLak: 160000 }),
      makeRecordRow({ id: 2, amountLak: 50000 }),
    ];

    const res = await request(app).get("/api/trips/10/advance-cash");

    expect(res.status).toBe(200);
    expect(res.body.records).toHaveLength(2);
    expect(res.body.totalAdvanceLak).toBe(210000);
  });

  it("serializes the record shape correctly", async () => {
    const row = makeRecordRow({
      id: 5,
      tripId: 10,
      amount: 1000,
      currency: "THB",
      exchangeRate: 160,
      amountLak: 160000,
      givenById: 1,
      givenByName: "Finance User",
      note: "test note",
    });
    state.recordRows = [row];

    const res = await request(app).get("/api/trips/10/advance-cash");

    expect(res.status).toBe(200);
    const record = res.body.records[0];
    expect(record.id).toBe(5);
    expect(record.tripId).toBe(10);
    expect(record.amount).toBe(1000);
    expect(record.currency).toBe("THB");
    expect(record.exchangeRate).toBe(160);
    expect(record.amountLak).toBe(160000);
    expect(record.givenById).toBe(1);
    expect(record.givenByName).toBe("Finance User");
    expect(record.note).toBe("test note");
  });

  it("returns 404 when the trip does not exist", async () => {
    state.tripRow = null;

    const res = await request(app).get("/api/trips/10/advance-cash");

    expect(res.status).toBe(404);
  });

  it("returns 403 when the requesting user cannot view the trip", async () => {
    state.tripRow = makeTripRow({ ownerId: 99 });
    state.requestingUser = { ...state.requestingUser, id: 2, role: "EMPLOYEE" };

    const res = await request(app).get("/api/trips/10/advance-cash");

    expect(res.status).toBe(403);
  });

  it("returns 200 for the trip owner even as EMPLOYEE", async () => {
    state.tripRow = makeTripRow({ ownerId: 1 });
    state.requestingUser = { ...state.requestingUser, id: 1, role: "EMPLOYEE" };

    const res = await request(app).get("/api/trips/10/advance-cash");

    expect(res.status).toBe(200);
  });

  it("returns 200 for a MANAGER regardless of ownership", async () => {
    state.tripRow = makeTripRow({ ownerId: 99 });
    state.requestingUser = { ...state.requestingUser, id: 2, role: "MANAGER" };

    const res = await request(app).get("/api/trips/10/advance-cash");

    expect(res.status).toBe(200);
  });

  it("returns 200 for a PRESIDENT who is not the trip owner", async () => {
    state.tripRow = makeTripRow({ ownerId: 99 });
    state.requestingUser = { ...state.requestingUser, id: 2, role: "PRESIDENT" };

    const res = await request(app).get("/api/trips/10/advance-cash");

    expect(res.status).toBe(200);
  });

  it("returns 200 for a FINANCE user who is not the trip owner", async () => {
    state.tripRow = makeTripRow({ ownerId: 99 });
    state.requestingUser = { ...state.requestingUser, id: 2, role: "FINANCE" };

    const res = await request(app).get("/api/trips/10/advance-cash");

    expect(res.status).toBe(200);
  });

  it("returns 400 when tripId is not a number", async () => {
    const res = await request(app).get("/api/trips/not-a-number/advance-cash");

    expect(res.status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// GET /api/trips/:tripId/advance-cash — access control
// ---------------------------------------------------------------------------

describe("GET /api/trips/:tripId/advance-cash — access control", () => {
  beforeEach(() => {
    resetState();
  });

  it("returns 200 for the trip owner even when role is EMPLOYEE", async () => {
    state.tripRow = makeTripRow({ ownerId: 1 });
    state.requestingUser = { ...state.requestingUser, id: 1, role: "EMPLOYEE" };

    const res = await request(app).get("/api/trips/10/advance-cash");

    expect(res.status).toBe(200);
  });

  it("returns 403 for a non-owner EMPLOYEE", async () => {
    state.tripRow = makeTripRow({ ownerId: 99 });
    state.requestingUser = { ...state.requestingUser, id: 2, role: "EMPLOYEE" };

    const res = await request(app).get("/api/trips/10/advance-cash");

    expect(res.status).toBe(403);
  });

  it("returns 200 for a non-owner MANAGER", async () => {
    state.tripRow = makeTripRow({ ownerId: 99 });
    state.requestingUser = { ...state.requestingUser, id: 2, role: "MANAGER" };

    const res = await request(app).get("/api/trips/10/advance-cash");

    expect(res.status).toBe(200);
  });

  it("returns 200 for a non-owner FINANCE user", async () => {
    state.tripRow = makeTripRow({ ownerId: 99 });
    state.requestingUser = { ...state.requestingUser, id: 2, role: "FINANCE" };

    const res = await request(app).get("/api/trips/10/advance-cash");

    expect(res.status).toBe(200);
  });

  it("returns 200 for a non-owner PRESIDENT", async () => {
    state.tripRow = makeTripRow({ ownerId: 99 });
    state.requestingUser = { ...state.requestingUser, id: 2, role: "PRESIDENT" };

    const res = await request(app).get("/api/trips/10/advance-cash");

    expect(res.status).toBe(200);
  });

  it("returns 200 for a non-owner ADMIN", async () => {
    state.tripRow = makeTripRow({ ownerId: 99 });
    state.requestingUser = { ...state.requestingUser, id: 2, role: "ADMIN" };

    const res = await request(app).get("/api/trips/10/advance-cash");

    expect(res.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// POST /api/trips/:tripId/advance-cash
// ---------------------------------------------------------------------------

describe("POST /api/trips/:tripId/advance-cash", () => {
  const VALID_BODY = {
    amount: 500,
    currency: "USD",
    exchangeRate: 21000,
  };

  beforeEach(() => {
    resetState();
    state.tripRow = makeTripRow({ status: "ACTIVE" });
    state.createdRecord = makeCreatedRecord();
    state.sumTotal = 10500000;
    state.givenByName = "Finance User";
  });

  // -------------------------------------------------------------------------
  // Happy path
  // -------------------------------------------------------------------------

  it("returns 201 with the created record when the body is valid", async () => {
    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(res.body.id).toBe(99);
    expect(res.body.tripId).toBe(10);
    expect(res.body.amount).toBe(500);
    expect(res.body.currency).toBe("USD");
  });

  it("auto-computes amountLak as amount × exchangeRate", async () => {
    await request(app)
      .post("/api/trips/10/advance-cash")
      .send({ amount: 500, currency: "USD", exchangeRate: 21000 });

    expect(state.insertedValues).toMatchObject({
      amount: 500,
      exchangeRate: 21000,
      amountLak: 500 * 21000,
    });
  });

  it("defaults amountLak to amount when no exchangeRate is provided", async () => {
    state.createdRecord = makeCreatedRecord({ amountLak: 500 });

    await request(app)
      .post("/api/trips/10/advance-cash")
      .send({ amount: 500, currency: "LAK" });

    expect(state.insertedValues).toMatchObject({
      amount: 500,
      exchangeRate: 1,
      amountLak: 500,
    });
  });

  it("calls recalcAdvanceAmount (UPDATE trips) after insert", async () => {
    await request(app)
      .post("/api/trips/10/advance-cash")
      .send(VALID_BODY);

    expect(state.updateCallCount).toBe(1);
    expect(state.updatedValues).toMatchObject({ advanceAmount: state.sumTotal });
  });

  it("uppercases and trims the currency before inserting", async () => {
    await request(app)
      .post("/api/trips/10/advance-cash")
      .send({ amount: 100, currency: "  usd  ", exchangeRate: 21000 });

    expect(state.insertedValues).toMatchObject({ currency: "USD" });
  });

  it("uses requesting user id as givenById when not provided", async () => {
    await request(app)
      .post("/api/trips/10/advance-cash")
      .send(VALID_BODY);

    expect(state.insertedValues).toMatchObject({ givenById: 1 });
  });

  it("returns the givenByName resolved from the users table", async () => {
    state.givenByName = "Finance User";

    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(res.body.givenByName).toBe("Finance User");
  });

  it("accepts an APPROVED trip", async () => {
    state.tripRow = makeTripRow({ status: "APPROVED" });

    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send(VALID_BODY);

    expect(res.status).toBe(201);
  });

  // -------------------------------------------------------------------------
  // Role-based access control
  // -------------------------------------------------------------------------

  it("returns 403 when the role is EMPLOYEE", async () => {
    state.requestingUser = { ...state.requestingUser, role: "EMPLOYEE" };

    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send(VALID_BODY);

    expect(res.status).toBe(403);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 403 when the role is MANAGER", async () => {
    state.requestingUser = { ...state.requestingUser, role: "MANAGER" };

    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send(VALID_BODY);

    expect(res.status).toBe(403);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 403 when the role is PRESIDENT", async () => {
    state.requestingUser = { ...state.requestingUser, role: "PRESIDENT" };

    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send(VALID_BODY);

    expect(res.status).toBe(403);
    expect(state.insertCallCount).toBe(0);
  });


  // -------------------------------------------------------------------------
  // Trip status guard
  // -------------------------------------------------------------------------

  it("returns 400 when the trip status is DRAFT", async () => {
    state.tripRow = makeTripRow({ status: "DRAFT" });

    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send(VALID_BODY);

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when the trip status is SUBMITTED", async () => {
    state.tripRow = makeTripRow({ status: "SUBMITTED" });

    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send(VALID_BODY);

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when the trip status is CLOSED", async () => {
    state.tripRow = makeTripRow({ status: "CLOSED" });

    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send(VALID_BODY);

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when the trip status is SETTLED", async () => {
    state.tripRow = makeTripRow({ status: "SETTLED" });

    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send(VALID_BODY);

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // 404 — unknown trip
  // -------------------------------------------------------------------------

  it("returns 404 when the trip does not exist", async () => {
    state.tripRow = null;

    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send(VALID_BODY);

    expect(res.status).toBe(404);
    expect(state.insertCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when amount is missing", async () => {
    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send({ currency: "USD" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when amount is zero", async () => {
    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send({ amount: 0, currency: "USD" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when amount is negative", async () => {
    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send({ amount: -100, currency: "USD" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when currency is missing", async () => {
    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send({ amount: 100 });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when currency is an empty string", async () => {
    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send({ amount: 100, currency: "   " });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when givenById is not a positive integer", async () => {
    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send({ amount: 100, currency: "USD", givenById: -5 });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when givenAt is not a valid date string", async () => {
    const res = await request(app)
      .post("/api/trips/10/advance-cash")
      .send({ amount: 100, currency: "USD", givenAt: "not-a-date" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when tripId is not a number", async () => {
    const res = await request(app)
      .post("/api/trips/not-a-number/advance-cash")
      .send(VALID_BODY);

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// DELETE /api/trips/:tripId/advance-cash/:advanceId
// ---------------------------------------------------------------------------

describe("DELETE /api/trips/:tripId/advance-cash/:advanceId", () => {
  const DELETE_ROUTE = "/api/trips/10/advance-cash/1";

  beforeEach(() => {
    resetState();
    state.tripRow = makeTripRow({ status: "ACTIVE" });
    state.deletedId = 1;
    state.sumTotal = 0;
  });

  // -------------------------------------------------------------------------
  // Happy path
  // -------------------------------------------------------------------------

  it("returns 204 when the record is successfully deleted", async () => {
    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(204);
  });

  it("calls recalcAdvanceAmount (UPDATE trips) after deletion", async () => {
    await request(app).delete(DELETE_ROUTE);

    expect(state.updateCallCount).toBe(1);
    expect(state.updatedValues).toMatchObject({ advanceAmount: 0 });
  });

  it("reflects the recalculated sum in the trips UPDATE", async () => {
    state.sumTotal = 320000;

    await request(app).delete(DELETE_ROUTE);

    expect(state.updatedValues).toMatchObject({ advanceAmount: 320000 });
  });

  // -------------------------------------------------------------------------
  // Role-based access control
  // -------------------------------------------------------------------------

  it("returns 403 when the role is EMPLOYEE", async () => {
    state.requestingUser = { ...state.requestingUser, role: "EMPLOYEE" };

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(403);
    expect(state.deleteCallCount).toBe(0);
  });

  it("returns 403 when the role is MANAGER", async () => {
    state.requestingUser = { ...state.requestingUser, role: "MANAGER" };

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(403);
    expect(state.deleteCallCount).toBe(0);
  });

  it("returns 403 when the role is PRESIDENT", async () => {
    state.requestingUser = { ...state.requestingUser, role: "PRESIDENT" };

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(403);
    expect(state.deleteCallCount).toBe(0);
  });


  // -------------------------------------------------------------------------
  // 404 — unknown trip or record
  // -------------------------------------------------------------------------

  it("returns 404 when the trip does not exist", async () => {
    state.tripRow = null;

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(404);
    expect(state.deleteCallCount).toBe(0);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 404 when the advance record does not exist", async () => {
    state.deletedId = null;

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(404);
    expect(state.updateCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when tripId is not a number", async () => {
    const res = await request(app).delete(
      "/api/trips/not-a-number/advance-cash/1",
    );

    expect(res.status).toBe(400);
    expect(state.deleteCallCount).toBe(0);
  });

  it("returns 400 when advanceId is not a number", async () => {
    const res = await request(app).delete(
      "/api/trips/10/advance-cash/not-a-number",
    );

    expect(res.status).toBe(400);
    expect(state.deleteCallCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// POST /api/trips/:tripId/advance-cash — concurrent-request race-condition guard
// ---------------------------------------------------------------------------
//
// The route catches PostgreSQL error code 23505 (unique_violation) from the
// insert and returns 409, preventing a double-submission from persisting a
// duplicate record.  These tests simulate two concurrent POST requests and
// verify that exactly one succeeds (201) while the racing duplicate is
// rejected (409).

describe("POST /api/trips/:tripId/advance-cash — concurrent-request race-condition guard", () => {
  const ROUTE = "/api/trips/10/advance-cash";
  const BODY = { amount: 500, currency: "USD", exchangeRate: 21000 };

  beforeEach(() => {
    resetState();
    state.tripRow = makeTripRow({ status: "ACTIVE" });
    state.createdRecord = makeCreatedRecord();
    state.sumTotal = 10500000;
    state.givenByName = "Finance User";
    // Enable modulo-3 slot routing so that a second concurrent request's trip
    // lookup (call #4) still returns the tripRow rather than falling through.
    state.concurrentTripLookupMode = true;
  });

  it("returns 201 for the first request and 409 for the concurrent duplicate that hits a 23505 error", async () => {
    state.secondInsertThrows23505 = true;

    const [res1, res2] = await Promise.all([
      request(app).post(ROUTE).send(BODY),
      request(app).post(ROUTE).send(BODY),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 409]);
  });

  it("the 409 response body contains an error field", async () => {
    state.secondInsertThrows23505 = true;

    const [res1, res2] = await Promise.all([
      request(app).post(ROUTE).send(BODY),
      request(app).post(ROUTE).send(BODY),
    ]);

    const conflict = res1.status === 409 ? res1 : res2;
    expect(conflict.status).toBe(409);
    expect(conflict.body).toHaveProperty("error");
  });

  it("the advance-cash insert is attempted exactly twice — first succeeds, second throws 23505", async () => {
    state.secondInsertThrows23505 = true;

    await Promise.all([
      request(app).post(ROUTE).send(BODY),
      request(app).post(ROUTE).send(BODY),
    ]);

    expect(state.insertCallCount).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// DELETE /api/trips/:tripId/advance-cash/:advanceId — concurrent-request race-condition guard
// ---------------------------------------------------------------------------
//
// When two DELETE requests for the same record arrive simultaneously, exactly
// one should succeed (204) and the other should get 404 (record already gone).
// The DELETE handler already handles this naturally: db.delete().returning()
// returns [] when the row no longer exists, which the handler maps to 404.
// These tests document and verify that behaviour.

describe("DELETE /api/trips/:tripId/advance-cash/:advanceId — concurrent-request race-condition guard", () => {
  const ROUTE = "/api/trips/10/advance-cash/1";

  beforeEach(() => {
    resetState();
    state.tripRow = makeTripRow({ status: "ACTIVE" });
    state.deletedId = 1;
    state.sumTotal = 0;
    // Enable modulo-2 slot routing so the second request's trip lookup (call
    // #3) still receives tripRow after Req1 has consumed calls 1-2.
    state.concurrentDeleteMode = true;
    // The second DELETE call to the DB returns [] (record already gone).
    state.secondDeleteReturnsEmpty = true;
  });

  it("returns one 204 and one 404 when two requests delete the same record concurrently", async () => {
    const [res1, res2] = await Promise.all([
      request(app).delete(ROUTE),
      request(app).delete(ROUTE),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([204, 404]);
  });

  it("the 404 response body contains an error field", async () => {
    const [res1, res2] = await Promise.all([
      request(app).delete(ROUTE),
      request(app).delete(ROUTE),
    ]);

    const notFound = res1.status === 404 ? res1 : res2;
    expect(notFound.status).toBe(404);
    expect(notFound.body).toHaveProperty("error");
  });

  it("recalcAdvanceAmount is called exactly once — only for the request that deleted the record", async () => {
    await Promise.all([
      request(app).delete(ROUTE),
      request(app).delete(ROUTE),
    ]);

    expect(state.updateCallCount).toBe(1);
  });

  it("the delete is attempted exactly twice — once per concurrent request", async () => {
    await Promise.all([
      request(app).delete(ROUTE),
      request(app).delete(ROUTE),
    ]);

    expect(state.deleteCallCount).toBe(2);
  });
});
