/**
 * Integration tests for the list-trips endpoint.
 *
 * Covers GET /api/trips (parseListTripsQuery + the full route handler)
 *
 * What is verified:
 *  - EMPLOYEE is scoped to own trips; MANAGER/ADMIN/PRESIDENT see all
 *  - ?status=SUBMITTED,APPROVED applies an inArray filter
 *  - ?status=BOGUS returns 400
 *  - ?q=Bangkok adds an ilike OR across tripName/destination
 *  - ?from / ?to add gte / lte conditions on startDate
 *  - ?sortBy=trip_name&sortOrder=asc changes the ORDER BY expression
 *  - Pagination: page, limit, total, totalPages, hasNext, hasPrev are correct
 *  - The response data array reflects the rows returned by the DB mock
 *
 * All DB and helper-module interactions are stubbed — no real Postgres calls
 * are made. The drizzle-orm operators are replaced with plain-object descriptors
 * so that WHERE-condition trees can be inspected in assertions.
 *
 * DB call sequence for GET /api/trips:
 *   select #1  → trips query: from().innerJoin().where().orderBy().limit().offset()
 *   select #2  → count query: from().innerJoin().where()  → [{ total }]
 *   (both run inside Promise.all, so selectCallCount is incremented in order)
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
    clerkUserId: "user_1",
    fullName: "Alice",
    email: null as string | null,
  },

  // Rows returned from the trips list query (select #1)
  tripRows: [] as Array<{ trip: Record<string, unknown>; ownerName: string }>,

  // Value returned from the count query (select #2)
  countTotal: 0,

  // Condition tree passed to .where() — set by every where() call (both
  // the trips query and the count query receive the same whereClause, so
  // overwriting is fine).
  capturedCondition: null as unknown,

  // ORDER BY descriptor passed to .orderBy() — only the trips query calls it
  capturedOrderExpr: null as unknown,

  // LIMIT / OFFSET captured from the trips query
  capturedLimit: null as number | null,
  capturedOffset: null as number | null,

  // Incremented on every db.select() call to distinguish trips (#1) from
  // count (#2). Both calls are made inside Promise.all so they are
  // synchronously registered before any promise resolves.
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

vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: () => ({ userId: "user_1" }),
  clerkClient: {},
}));

vi.mock("../lib/auth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.appUser = { ...state.requestingUser };
    next();
  },
  // Matches the real implementation in lib/auth.ts
  canSeeAllTrips: (user: any) =>
    user.role === "PRESIDENT" ||
    user.role === "FINANCE" ||
    user.role === "ADMIN" ||
    user.role === "SUPER_ADMIN",
  isSuperAdmin: (user: any) => user.role === "SUPER_ADMIN",
}));

// Replace drizzle-orm operators with plain-object descriptors so we can
// walk the captured WHERE tree in assertions.
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: (col: unknown, val: unknown) => ({ __op: "eq", col, val }),
    and: (...args: unknown[]) => ({ __op: "and", args }),
    or: (...args: unknown[]) => ({ __op: "or", args }),
    inArray: (col: unknown, arr: unknown) => ({ __op: "inArray", col, arr }),
    ilike: (col: unknown, pattern: unknown) => ({ __op: "ilike", col, pattern }),
    gte: (col: unknown, val: unknown) => ({ __op: "gte", col, val }),
    lte: (col: unknown, val: unknown) => ({ __op: "lte", col, val }),
    isNull: (col: unknown) => ({ __op: "isNull", col }),
    isNotNull: (col: unknown) => ({ __op: "isNotNull", col }),
    asc: (col: unknown) => ({ __order: "asc" as const, col }),
    desc: (col: unknown) => ({ __order: "desc" as const, col }),
    count: () => ({ __fn: "count" }),
    sql: actual.sql,
  };
});

// Drizzle DB mock.
//
// select #1 (selectCallCount === 1): trips list query
//   path: from → innerJoin → where → orderBy → limit → offset → rows
//
// select #2 (selectCallCount === 2): count query
//   path: from → innerJoin → where → [{ total }]
vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      state.selectCallCount++;
      const callNum = state.selectCallCount;

      function makeWhereResult(cond: unknown) {
        state.capturedCondition = cond;
        if (callNum === 1) {
          // Trips list query — exposes orderBy → limit → offset chain
          return {
            orderBy: function (order: unknown) {
              state.capturedOrderExpr = order;
              return {
                limit: function (l: number) {
                  state.capturedLimit = l;
                  return {
                    offset: function (o: number) {
                      state.capturedOffset = o;
                      return Promise.resolve(state.tripRows);
                    },
                  };
                },
              };
            },
          };
        }
        // Count query — returns total immediately
        return Promise.resolve([{ total: state.countTotal }]);
      }

      return {
        from: function (_table: unknown) {
          return {
            innerJoin: function (_t: unknown, _on: unknown) {
              return {
                leftJoin: function (_t2: unknown, _on2: unknown) {
                  return {
                    where: function (cond: unknown) {
                      return makeWhereResult(cond);
                    },
                  };
                },
                where: function (cond: unknown) {
                  return makeWhereResult(cond);
                },
              };
            },
          };
        },
      };
    },
  },

  // Column-name markers used by the route; values must match the property names
  // that the WHERE/ORDER descriptor objects carry so tree-search helpers work.
  tripsTable: {
    id: "id",
    ownerId: "ownerId",
    tripName: "tripName",
    destination: "destination",
    status: "status",
    startDate: "startDate",
    endDate: "endDate",
    createdAt: "createdAt",
    deletedAt: "deletedAt",
  },
  usersTable: {
    fullName: "fullName",
    id: "id",
    department: "department",
  },
  budgetCategoriesTable: {},
  activitiesTable: {},
  dailyExpensesTable: {},
  exchangeLogsTable: {},
  tripStatusHistoryTable: {},
  tripTemplatesTable: {},
  tripSettlementsTable: {},
  advanceCashRecordsTable: {},
  perDiemRecordsTable: {},
  tripCollaboratorsTable: { role: "role", tripId: "tripId", userId: "userId" },
  attachmentsTable: { __name: "attachmentsTable" },
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
  exportLogsTable: { __name: "exportLogsTable" },
  notificationsTable: { __name: "notificationsTable" },
  aiJobsTable: { __name: "aiJobsTable" },
  companySettingsTable: { __name: "companySettingsTable" },
  externalExchangesTable: {},
} satisfies DbMockModule));

vi.mock("../lib/tripData", () => ({
  budgetByTrips: async (ids: number[]) => {
    const m = new Map<number, number>();
    for (const id of ids) m.set(id, 0);
    return m;
  },
  spentByTrips: async (ids: number[]) => {
    const m = new Map<number, number>();
    for (const id of ids) m.set(id, 0);
    return m;
  },
  topCategoryByTrips: async (ids: number[]) => {
    const m = new Map<number, null>();
    for (const id of ids) m.set(id, null);
    return m;
  },
  hasOverBudgetByTrips: async (ids: number[]) => {
    const m = new Map<number, boolean>();
    for (const id of ids) m.set(id, false);
    return m;
  },
  noBillCountByTrips: async (ids: number[]) => {
    const m = new Map<number, number>();
    for (const id of ids) m.set(id, 0);
    return m;
  },
  serializeTrip: (
    trip: any,
    ownerName: string,
    totalBudget: number,
    totalSpent: number,
  ) => ({
    id: trip.id,
    tripName: trip.tripName,
    destination: trip.destination ?? null,
    startDate: trip.startDate,
    endDate: trip.endDate,
    baseCurrency: trip.baseCurrency,
    status: trip.status,
    ownerId: trip.ownerId,
    ownerName,
    totalBudget,
    totalSpent,
    exchangeRates: trip.exchangeRates ?? [],
    createdAt: trip.createdAt,
    planEdited: trip.planEdited ?? false,
    noBillCount: 0,
  }),
  lakRate: vi.fn(),
  serializeCategory: vi.fn(),
  serializeExpense: vi.fn(),
  attachmentsByExpenses: async () => new Map(),
}));

vi.mock("../lib/notifications", () => ({
  createNotification: vi.fn(),
}));

vi.mock("@workspace/budget", () => ({
  computeBudgetSummary: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Import the Express app AFTER all mocks are in place
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeTripRow(overrides: Record<string, unknown> = {}) {
  return {
    trip: {
      id: 1,
      ownerId: 1,
      tripName: "Bangkok Conference",
      destination: "Bangkok",
      startDate: "2025-09-01",
      endDate: "2025-09-05",
      baseCurrency: "LAK",
      status: "DRAFT",
      exchangeRates: [],
      createdAt: "2025-08-01T00:00:00Z",
      deletedAt: null,
      planEdited: false,
      ...overrides,
    },
    ownerName: "Alice",
  };
}

// Walk the condition descriptor tree to find a node matching the predicate.
function hasCondition(cond: any, test: (c: any) => boolean): boolean {
  if (!cond) return false;
  if (test(cond)) return true;
  if (cond.args && Array.isArray(cond.args)) {
    return cond.args.some((a: any) => hasCondition(a, test));
  }
  return false;
}

const LIST_ROUTE = "/api/trips";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("GET /api/trips", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectCallCount = 0;
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "user_1",
      fullName: "Alice",
      email: null,
    };
    state.tripRows = [];
    state.countTotal = 0;
    state.capturedCondition = null;
    state.capturedOrderExpr = null;
    state.capturedLimit = null;
    state.capturedOffset = null;
  });

  // -------------------------------------------------------------------------
  // Happy path — basic response shape
  // -------------------------------------------------------------------------

  it("returns 200 with data and pagination when there are no trips", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data).toHaveLength(0);
    expect(res.body.pagination).toBeDefined();
  });

  it("returns each trip with the expected fields", async () => {
    state.tripRows = [makeTripRow()];
    state.countTotal = 1;

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    const trip = res.body.data[0];
    expect(trip).toHaveProperty("id", 1);
    expect(trip).toHaveProperty("tripName", "Bangkok Conference");
    expect(trip).toHaveProperty("destination", "Bangkok");
    expect(trip).toHaveProperty("status", "DRAFT");
    expect(trip).toHaveProperty("ownerId", 1);
    expect(trip).toHaveProperty("ownerName", "Alice");
    expect(trip).toHaveProperty("totalBudget");
    expect(trip).toHaveProperty("totalSpent");
    expect(trip).toHaveProperty("topCategory");
    expect(trip).toHaveProperty("hasOverBudget");
  });

  // -------------------------------------------------------------------------
  // Role-based scoping
  // -------------------------------------------------------------------------

  it("adds an isNotNull(role) condition for an EMPLOYEE user (collaborator-scoped visibility)", async () => {
    state.requestingUser = { ...state.requestingUser, id: 5, role: "EMPLOYEE" };
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(LIST_ROUTE);

    // EMPLOYEE users are scoped via the collaborator LEFT JOIN: WHERE role IS NOT NULL
    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "isNotNull",
      ),
    ).toBe(true);
  });

  it("does NOT add an ownerId condition for a MANAGER user", async () => {
    state.requestingUser = { ...state.requestingUser, id: 10, role: "MANAGER" };
    state.tripRows = [makeTripRow({ ownerId: 99 })];
    state.countTotal = 1;

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    // No eq(ownerId, 10) restriction — managers see all trips
    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "eq" && c.col === "ownerId" && c.val === 10,
      ),
    ).toBe(false);
  });

  it("does NOT add an ownerId condition for an ADMIN user", async () => {
    state.requestingUser = { ...state.requestingUser, id: 3, role: "ADMIN" };
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(LIST_ROUTE);

    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "eq" && c.col === "ownerId" && c.val === 3,
      ),
    ).toBe(false);
  });

  it("does NOT add an ownerId condition for a PRESIDENT user", async () => {
    state.requestingUser = { ...state.requestingUser, id: 2, role: "PRESIDENT" };
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(LIST_ROUTE);

    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "eq" && c.col === "ownerId" && c.val === 2,
      ),
    ).toBe(false);
  });

  it("does NOT add an ownerId condition for a FINANCE user", async () => {
    state.requestingUser = { ...state.requestingUser, id: 7, role: "FINANCE" };
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(LIST_ROUTE);

    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "eq" && c.col === "ownerId" && c.val === 7,
      ),
    ).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Status filter
  // -------------------------------------------------------------------------

  it("applies inArray status condition when ?status=SUBMITTED,APPROVED", async () => {
    state.tripRows = [makeTripRow({ status: "SUBMITTED" })];
    state.countTotal = 1;

    const res = await request(app).get(`${LIST_ROUTE}?status=SUBMITTED,APPROVED`);

    expect(res.status).toBe(200);
    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "inArray" &&
        c.col === "status" &&
        Array.isArray(c.arr) &&
        c.arr.includes("SUBMITTED") &&
        c.arr.includes("APPROVED"),
      ),
    ).toBe(true);
  });

  it("applies inArray status condition for a single status value", async () => {
    state.tripRows = [makeTripRow({ status: "DRAFT" })];
    state.countTotal = 1;

    const res = await request(app).get(`${LIST_ROUTE}?status=DRAFT`);

    expect(res.status).toBe(200);
    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "inArray" && c.col === "status" && Array.isArray(c.arr) && c.arr.includes("DRAFT"),
      ),
    ).toBe(true);
  });

  it("returns 400 for an invalid status value", async () => {
    const res = await request(app).get(`${LIST_ROUTE}?status=BOGUS`);

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty("error");
    // No DB calls should have been made
    expect(state.selectCallCount).toBe(0);
  });

  it("returns 400 when at least one status value in a list is invalid", async () => {
    const res = await request(app).get(`${LIST_ROUTE}?status=SUBMITTED,INVALID`);

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty("error");
    expect(state.selectCallCount).toBe(0);
  });

  it("does not add a status condition when no status param is provided", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(LIST_ROUTE);

    expect(
      hasCondition(state.capturedCondition, (c) => c.__op === "inArray" && c.col === "status"),
    ).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Search (q) filter
  // -------------------------------------------------------------------------

  it("adds an OR ilike condition on tripName and destination when ?q= is provided", async () => {
    state.tripRows = [makeTripRow()];
    state.countTotal = 1;

    const res = await request(app).get(`${LIST_ROUTE}?q=Bangkok`);

    expect(res.status).toBe(200);
    // The OR node wraps two ilike descriptors
    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "or" &&
        Array.isArray(c.args) &&
        c.args.some(
          (a: any) => a.__op === "ilike" && a.col === "tripName" && a.pattern === "%Bangkok%",
        ) &&
        c.args.some(
          (a: any) => a.__op === "ilike" && a.col === "destination" && a.pattern === "%Bangkok%",
        ),
      ),
    ).toBe(true);
  });

  it("search is case-insensitive (ilike used, not like)", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(`${LIST_ROUTE}?q=vientiane`);

    expect(
      hasCondition(state.capturedCondition, (c) => c.__op === "ilike"),
    ).toBe(true);
  });

  it("does not add a search condition when ?q is absent", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(LIST_ROUTE);

    expect(
      hasCondition(state.capturedCondition, (c) => c.__op === "ilike"),
    ).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Destination filter (composes with search via AND)
  // -------------------------------------------------------------------------

  it("adds an exact eq(destination) condition when ?destination= is provided", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(`${LIST_ROUTE}?destination=${encodeURIComponent("ໄທ (Thailand)")}`);

    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "eq" && c.col === "destination" && c.val === "ໄທ (Thailand)",
      ),
    ).toBe(true);
  });

  it("does not add a destination condition when ?destination is absent", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(LIST_ROUTE);

    expect(
      hasCondition(state.capturedCondition, (c) => c.__op === "eq" && c.col === "destination"),
    ).toBe(false);
  });

  it("composes ?q (ilike) AND ?destination (eq) so both conditions are present together", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(
      `${LIST_ROUTE}?q=Combo&destination=${encodeURIComponent("ໄທ (Thailand)")}`,
    );

    // The free-text search remains an OR-ilike across columns…
    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "or" &&
        Array.isArray(c.args) &&
        c.args.some((a: any) => a.__op === "ilike" && a.col === "tripName" && a.pattern === "%Combo%"),
      ),
    ).toBe(true);
    // …and the destination filter is an independent exact-match condition.
    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "eq" && c.col === "destination" && c.val === "ໄທ (Thailand)",
      ),
    ).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Date range filter
  // -------------------------------------------------------------------------

  it("adds gte(startDate) condition when ?from= is provided", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(`${LIST_ROUTE}?from=2025-06-01`);

    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "gte" && c.col === "startDate" && c.val === "2025-06-01",
      ),
    ).toBe(true);
  });

  it("adds lte(startDate) condition when ?to= is provided", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(`${LIST_ROUTE}?to=2025-12-31`);

    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "lte" && c.col === "startDate" && c.val === "2025-12-31",
      ),
    ).toBe(true);
  });

  it("adds both gte and lte when both ?from and ?to are provided", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(`${LIST_ROUTE}?from=2025-01-01&to=2025-12-31`);

    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "gte" && c.col === "startDate",
      ),
    ).toBe(true);
    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "lte" && c.col === "startDate",
      ),
    ).toBe(true);
  });

  it("does not add date conditions when from/to are absent", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(LIST_ROUTE);

    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "gte" || c.__op === "lte",
      ),
    ).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Sorting
  // -------------------------------------------------------------------------

  it("defaults to desc sort on createdAt when no sort params provided", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(LIST_ROUTE);

    // The captured order expression is from desc(tripsTable.createdAt)
    // The drizzle mock returns { __order: "desc", col: "createdAt" }
    expect(state.capturedOrderExpr).toMatchObject({ __order: "desc", col: "createdAt" });
  });

  it("uses asc sort on trip_name when ?sortBy=trip_name&sortOrder=asc", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(`${LIST_ROUTE}?sortBy=trip_name&sortOrder=asc`);

    expect(state.capturedOrderExpr).toMatchObject({ __order: "asc", col: "tripName" });
  });

  it("uses desc sort on start_date when ?sortBy=start_date&sortOrder=desc", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(`${LIST_ROUTE}?sortBy=start_date&sortOrder=desc`);

    expect(state.capturedOrderExpr).toMatchObject({ __order: "desc", col: "startDate" });
  });

  it("uses asc sort on end_date when ?sortBy=end_date&sortOrder=asc", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(`${LIST_ROUTE}?sortBy=end_date&sortOrder=asc`);

    expect(state.capturedOrderExpr).toMatchObject({ __order: "asc", col: "endDate" });
  });

  it("falls back to desc created_at when an unrecognised sortBy value is supplied", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(`${LIST_ROUTE}?sortBy=INVALID_FIELD`);

    expect(state.capturedOrderExpr).toMatchObject({ __order: "desc", col: "createdAt" });
  });

  it("defaults to desc order when sortOrder is not 'asc'", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(`${LIST_ROUTE}?sortBy=trip_name&sortOrder=weird`);

    expect(state.capturedOrderExpr).toMatchObject({ __order: "desc", col: "tripName" });
  });

  // -------------------------------------------------------------------------
  // Pagination
  // -------------------------------------------------------------------------

  it("returns correct pagination fields for a single page of results", async () => {
    state.tripRows = [makeTripRow()];
    state.countTotal = 1;

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    const p = res.body.pagination;
    expect(p.page).toBe(1);
    expect(p.limit).toBe(20);
    expect(p.total).toBe(1);
    expect(p.totalPages).toBe(1);
    expect(p.hasNext).toBe(false);
    expect(p.hasPrev).toBe(false);
  });

  it("hasNext is true when there are more pages", async () => {
    state.tripRows = Array.from({ length: 5 }, (_, i) =>
      makeTripRow({ id: i + 1, tripName: `Trip ${i + 1}` }),
    );
    state.countTotal = 25;

    const res = await request(app).get(`${LIST_ROUTE}?page=1&limit=5`);

    expect(res.status).toBe(200);
    const p = res.body.pagination;
    expect(p.page).toBe(1);
    expect(p.limit).toBe(5);
    expect(p.total).toBe(25);
    expect(p.totalPages).toBe(5);
    expect(p.hasNext).toBe(true);
    expect(p.hasPrev).toBe(false);
  });

  it("hasPrev is true and hasNext is false on the last page", async () => {
    state.tripRows = Array.from({ length: 5 }, (_, i) =>
      makeTripRow({ id: i + 21, tripName: `Trip ${i + 21}` }),
    );
    state.countTotal = 25;

    const res = await request(app).get(`${LIST_ROUTE}?page=5&limit=5`);

    expect(res.status).toBe(200);
    const p = res.body.pagination;
    expect(p.page).toBe(5);
    expect(p.hasNext).toBe(false);
    expect(p.hasPrev).toBe(true);
  });

  it("both hasNext and hasPrev are true on a middle page", async () => {
    state.tripRows = Array.from({ length: 5 }, (_, i) =>
      makeTripRow({ id: i + 6, tripName: `Trip ${i + 6}` }),
    );
    state.countTotal = 25;

    const res = await request(app).get(`${LIST_ROUTE}?page=2&limit=5`);

    expect(res.status).toBe(200);
    const p = res.body.pagination;
    expect(p.page).toBe(2);
    expect(p.hasNext).toBe(true);
    expect(p.hasPrev).toBe(true);
  });

  it("passes the correct limit and offset to the DB query", async () => {
    state.tripRows = [];
    state.countTotal = 30;

    await request(app).get(`${LIST_ROUTE}?page=3&limit=7`);

    expect(state.capturedLimit).toBe(7);
    expect(state.capturedOffset).toBe(14); // (3 - 1) * 7
  });

  it("clamps limit to 100 when a value above 100 is requested", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(`${LIST_ROUTE}?limit=500`);

    expect(state.capturedLimit).toBe(100);
  });

  it("clamps limit to 1 when a negative limit is requested", async () => {
    // parseInt("0") || 20 = 20 (0 is falsy, hits the || 20 fallback)
    // parseInt("-5") = -5 (truthy) → Math.max(1, -5) = 1
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(`${LIST_ROUTE}?limit=-5`);

    expect(state.capturedLimit).toBe(1);
  });

  it("uses page 1 when an invalid page value is provided", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(`${LIST_ROUTE}?page=abc`);

    expect(state.capturedOffset).toBe(0); // (1 - 1) * 20
  });

  it("totalPages is at least 1 even when total is 0", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body.pagination.totalPages).toBe(1);
  });

  // -------------------------------------------------------------------------
  // Response data integrity
  // -------------------------------------------------------------------------

  it("returns multiple trips when the DB returns multiple rows", async () => {
    state.tripRows = [
      makeTripRow({ id: 1, tripName: "Trip A" }),
      makeTripRow({ id: 2, tripName: "Trip B" }),
      makeTripRow({ id: 3, tripName: "Trip C" }),
    ];
    state.countTotal = 3;

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(3);
    expect(res.body.data.map((t: any) => t.id)).toEqual([1, 2, 3]);
  });

  it("includes a filters object in the response that echoes active filters", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    const res = await request(app).get(`${LIST_ROUTE}?status=DRAFT&q=Bangkok`);

    expect(res.status).toBe(200);
    expect(res.body.filters).toBeDefined();
    expect(res.body.filters.status).toContain("DRAFT");
    expect(res.body.filters.q).toBe("Bangkok");
  });

  it("does not include status in the filters object when no status param given", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    const res = await request(app).get(LIST_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body.filters).not.toHaveProperty("status");
  });

  // -------------------------------------------------------------------------
  // Always includes isNull(deletedAt) guard
  // -------------------------------------------------------------------------

  it("always includes an isNull(deletedAt) condition to exclude soft-deleted trips", async () => {
    state.tripRows = [];
    state.countTotal = 0;

    await request(app).get(LIST_ROUTE);

    expect(
      hasCondition(state.capturedCondition, (c) =>
        c.__op === "isNull" && c.col === "deletedAt",
      ),
    ).toBe(true);
  });
});
