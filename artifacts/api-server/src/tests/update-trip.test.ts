/**
 * Integration tests for the trip update endpoint.
 *
 * Covers PATCH /api/trips/:tripId
 *
 * What is verified:
 *  - A valid body updates trip fields and returns 200 with the correct shape
 *  - A non-owner employee receives 403 and nothing is updated
 *  - An unknown trip receives 404
 *  - An invalid tripId param receives 400
 *  - Invalid exchange rates receive 400
 *
 * All DB and helper-module interactions are stubbed — no real Postgres calls
 * are made. tripData helpers (spentByCategories, spentByTrips, serializeTrip,
 * serializeCategory) are mocked at the module level.
 *
 * DB call sequence for PATCH /api/trips/:tripId:
 *   select #1  → loadTripWithOwner (tripsTable innerJoin usersTable)
 *   update #1  → tripsTable UPDATE … RETURNING
 *   select #2  → budgetCategoriesTable SELECT (categories for the trip)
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

  // Returned from loadTripWithOwner (null → 404)
  tripWithOwner: null as null | {
    trip: Record<string, unknown>;
    ownerName: string;
  },

  // Returned from the tripsTable UPDATE … RETURNING
  updatedTripRow: null as null | Record<string, unknown>,

  // Returned from the categories SELECT
  categoryRows: [] as Record<string, unknown>[],

  // Spy captures
  updatedTripValues: null as unknown,

  // Call counters reset in beforeEach
  selectCallCount: 0,
  updateCallCount: 0,

  // Pre-populated queue for tx.execute() calls (advisory lock).
  // Each shift() provides the result for the next execute call.
  // Empty queue → default: [{ acquired: true }] (lock always succeeds).
  executeQueue: [] as Record<string, unknown>[][],

  // Artificial delay (ms) before resolving tx.execute — used for the
  // concurrent-request test so that a second request arrives while the
  // first still holds the advisory lock.
  executeDelay: 0,

  // Count of tx.execute (advisory-lock) calls; reset in beforeEach.
  executeCallCount: 0,

  // Deterministic gate the FIRST tx.execute call awaits before resolving.
  // Lets a test hold req1's advisory lock open until a second request has been
  // dispatched and rejected, without relying on wall-clock timing.
  executeGate: null as Promise<void> | null,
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
  isSuperAdmin: (user: any) => user.role === "SUPER_ADMIN",
  canManageAllTrips: (user: any) =>
    user.role === "ADMIN" || user.role === "SUPER_ADMIN",
}));

// Mock tripData helpers so we don't need to simulate their internal DB calls.
// spentByCategories and spentByTrips are called after the update.
vi.mock("../lib/tripData", () => ({
  buildParticipantUserIdResolver: () => () => null,
  budgetByTrips: async (tripIds: number[]) => {
    const map = new Map<number, number>();
    for (const id of tripIds) map.set(id, 0);
    return map;
  },
  spentByTrips: async (tripIds: number[]) => {
    const map = new Map<number, number>();
    for (const id of tripIds) map.set(id, 0);
    return map;
  },
  spentByCategories: async () => new Map<number, number>(),
  serializeTrip: (trip: any, ownerName: string, totalBudget: number, totalSpent: number) => ({
    id: trip.id,
    tripName: trip.tripName,
    destination: trip.destination,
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
  }),
  serializeCategory: (cat: any, spent: number) => ({
    id: cat.id,
    tripId: cat.tripId,
    categoryName: cat.categoryName,
    subItem: cat.subItem ?? null,
    currency: cat.currency ?? "LAK",
    allocatedAmount: cat.allocatedAmount,
    allocatedAmountLak: cat.allocatedAmount,
    spentAmount: spent,
    remaining: cat.allocatedAmount - spent,
  }),
  serializeExpense: vi.fn(),
  attachmentsByExpenses: async () => new Map(),
}));

// Drizzle mock:
//   loadTripWithOwner → .from().innerJoin().where()  (always returns tripWithOwner)
//   tripsTable UPDATE → .update().set().where().returning()
//   categories SELECT → .from().where().orderBy()    (always returns categoryRows)
vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            // loadTripWithOwner path: always return tripWithOwner (no counter
            // needed — only loadTripWithOwner uses innerJoin in this handler).
            innerJoin: function (_other: unknown, _on: unknown) {
              return {
                where: function () {
                  state.selectCallCount++;
                  return Promise.resolve(
                    state.tripWithOwner ? [state.tripWithOwner] : [],
                  );
                },
              };
            },
            // categories SELECT path
            where: function () {
              state.selectCallCount++;
              return {
                orderBy: function () {
                  return Promise.resolve(state.categoryRows);
                },
              };
            },
          };
        },
      };
    },

    update: function (_table: unknown) {
      return {
        set: function (values: unknown) {
          state.updatedTripValues = values;
          return {
            where: function () {
              return {
                returning: function () {
                  state.updateCallCount++;
                  return Promise.resolve(
                    state.updatedTripRow ? [state.updatedTripRow] : [],
                  );
                },
              };
            },
          };
        },
      };
    },

    // db.transaction — runs the callback with a tx object that delegates back
    // to the same mock methods so existing counters (updateCallCount, etc.)
    // continue to work.
    transaction: async function (callback: (tx: unknown) => Promise<unknown>) {
      const self = this as any;
      const tx = {
        // tx.execute: used for pg_try_advisory_xact_lock inside the transaction.
        // Returns { rows: [...] } to match the QueryResult shape.
        // Honours executeDelay so a second request can arrive while the first
        // is still awaiting the advisory-lock result.
        execute: function (_query: unknown) {
          state.executeCallCount++;
          const isFirst = state.executeCallCount === 1;
          const next = state.executeQueue.shift();
          const rows = next ?? [{ acquired: true }];
          if (isFirst && state.executeGate) {
            return state.executeGate.then(() => ({ rows }));
          }
          if (state.executeDelay > 0) {
            return new Promise<{ rows: typeof rows }>((resolve) =>
              setTimeout(() => resolve({ rows }), state.executeDelay),
            );
          }
          return Promise.resolve({ rows });
        },
        update: function (t: unknown) {
          return self.update(t);
        },
        select: function (f?: unknown) {
          return self.select(f);
        },
        delete: function (_t: unknown) {
          return { where: () => Promise.resolve() };
        },
        insert: function (_t: unknown) {
          return { values: () => Promise.resolve() };
        },
      };
      return callback(tx);
    },
  },

  tripsTable: {},
  budgetCategoriesTable: {},
  activitiesTable: {},
  dailyExpensesTable: {},
  attachmentsTable: {},
  usersTable: {},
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
    tripName: "Original Trip",
    destination: "Vientiane",
    startDate: "2025-07-01",
    endDate: "2025-07-07",
    baseCurrency: "LAK",
    status: "DRAFT",
    exchangeRates: [],
    createdAt: "2025-06-01T00:00:00Z",
    ...overrides,
  };
}

const PATCH_ROUTE = "/api/trips/10";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("PATCH /api/trips/:tripId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectCallCount = 0;
    state.updateCallCount = 0;
    state.executeQueue = [];
    state.executeDelay = 0;
    state.executeCallCount = 0;
    state.executeGate = null;
    state.tripWithOwner = { trip: makeTripRow(), ownerName: "Test User" };
    state.updatedTripRow = makeTripRow({ tripName: "Updated Trip" });
    state.categoryRows = [];
    state.updatedTripValues = null;
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: null,
    };
  });

  // -------------------------------------------------------------------------
  // Happy path
  // -------------------------------------------------------------------------

  it("returns 200 with the updated trip when the body is valid", async () => {
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ tripName: "Updated Trip" });

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(10);
    expect(res.body.tripName).toBe("Updated Trip");
    expect(res.body.ownerId).toBe(1);
  });

  it("returns the correct response shape including categories", async () => {
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ tripName: "Updated Trip" });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("id");
    expect(res.body).toHaveProperty("tripName");
    expect(res.body).toHaveProperty("categories");
    expect(Array.isArray(res.body.categories)).toBe(true);
  });

  it("calls the DB update exactly once", async () => {
    await request(app)
      .patch(PATCH_ROUTE)
      .send({ destination: "Bangkok" });

    expect(state.updateCallCount).toBe(1);
  });

  it("includes budget categories in the response when the trip has them", async () => {
    state.categoryRows = [
      { id: 1, tripId: 10, categoryName: "Accommodation", allocatedAmount: 2000000 },
      { id: 2, tripId: 10, categoryName: "Meals", allocatedAmount: 1000000 },
    ];
    state.updatedTripRow = makeTripRow();

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ status: "ACTIVE" });

    expect(res.status).toBe(200);
    expect(res.body.categories).toHaveLength(2);
    expect(res.body.categories[0].categoryName).toBe("Accommodation");
    expect(res.body.categories[1].categoryName).toBe("Meals");
  });

  // -------------------------------------------------------------------------
  // Exchange rate validation
  // -------------------------------------------------------------------------

  it("returns 400 when an exchange rate has a zero rate", async () => {
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ exchangeRates: [{ currency: "THB", rate: 0 }] });

    expect(res.status).toBe(400);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 400 when an exchange rate has a negative rate", async () => {
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ exchangeRates: [{ currency: "USD", rate: -5 }] });

    expect(res.status).toBe(400);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 400 when an exchange rate is missing a currency", async () => {
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ exchangeRates: [{ currency: "", rate: 160 }] });

    expect(res.status).toBe(400);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 200 when valid exchange rates are provided", async () => {
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ exchangeRates: [{ currency: "THB", rate: 160 }] });

    expect(res.status).toBe(200);
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 403 when the requesting user does not own the trip", async () => {
    state.requestingUser = { ...state.requestingUser, id: 2 };
    // trip.ownerId = 1, requester id = 2 → not allowed

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ tripName: "Hijacked" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 403 even for a MANAGER role user who doesn't own the trip", async () => {
    // PATCH /trips/:tripId checks ownerId only — managers cannot edit others' trips
    state.requestingUser = { ...state.requestingUser, id: 99, role: "PRESIDENT" };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ tripName: "Manager takeover" });

    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 200 when an ADMIN who doesn't own the trip edits the plan", async () => {
    state.requestingUser = { ...state.requestingUser, id: 2, role: "ADMIN" };
    // trip.ownerId = 1, status DRAFT → ownership bypassed via canManageAllTrips

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ tripName: "Updated Trip" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  it("returns 403 when an ADMIN edits the plan of a LOCKED trip", async () => {
    state.requestingUser = { ...state.requestingUser, id: 2, role: "ADMIN" };
    state.tripWithOwner = { trip: makeTripRow({ status: "SUBMITTED" }), ownerName: "Test User" };
    // ADMIN bypasses ownership but still respects the lock

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ tripName: "Locked edit" });

    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 200 when a SUPER_ADMIN edits the plan of a LOCKED trip (lock bypass)", async () => {
    state.requestingUser = { ...state.requestingUser, id: 2, role: "SUPER_ADMIN" };
    state.tripWithOwner = { trip: makeTripRow({ status: "SUBMITTED" }), ownerName: "Test User" };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ tripName: "Super edit" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // Not found
  // -------------------------------------------------------------------------

  it("returns 404 when the trip does not exist", async () => {
    state.tripWithOwner = null;

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ tripName: "Ghost" });

    expect(res.status).toBe(404);
    expect(state.updateCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when tripId is not a number", async () => {
    const res = await request(app)
      .patch("/api/trips/not-a-number")
      .send({ tripName: "Bad param" });

    expect(res.status).toBe(400);
    expect(state.selectCallCount).toBe(0);
    expect(state.updateCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Concurrent-request guard
  // -------------------------------------------------------------------------

  it("returns 409 for the second of two simultaneous PATCH requests on the same trip", async () => {
    // Deterministic race: gate req1's pg_try_advisory_xact_lock resolution so it
    // holds the lock open until we have dispatched and resolved req2. This
    // removes any reliance on wall-clock timing, which is what made this test
    // flaky under parallel load.
    //
    // executeQueue order (consumed by tx.execute in arrival order):
    //   [0] req1 → pg_try_advisory_xact_lock  → acquired: true  (gated)
    //   [1] req2 → pg_try_advisory_xact_lock  → acquired: false → 409
    state.executeQueue = [
      [{ acquired: true }],
      [{ acquired: false }],
    ];

    let releaseLock!: () => void;
    state.executeGate = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });

    // Fire req1 but don't await it yet.
    const req1Promise = request(app)
      .patch(PATCH_ROUTE)
      .send({ tripName: "Concurrent A" })
      .then((r) => r);

    // Wait until req1 has reached the (gated) advisory-lock acquire and thus
    // consumed the first queue entry — at that point it definitively holds the
    // lock.
    await vi.waitFor(() => expect(state.executeCallCount).toBe(1));

    // req1 still holds the lock, so the second request must be rejected.
    const res2 = await request(app)
      .patch(PATCH_ROUTE)
      .send({ tripName: "Concurrent B" });

    // Let req1 finish.
    releaseLock();
    const res1 = await req1Promise;

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const conflictRes = res1.status === 409 ? res1 : res2;
    expect(conflictRes.body.error).toMatch(/concurrent/i);
  });
});
