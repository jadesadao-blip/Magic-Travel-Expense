/**
 * Integration tests for the budget-category endpoints.
 *
 * Covers:
 *   POST   /api/trips/:tripId/categories
 *   PATCH  /api/categories/:categoryId
 *   DELETE /api/categories/:categoryId
 *
 * What is verified:
 *  - POST: owner creates a category and gets 201 back
 *  - POST: non-owner (or missing trip) receives 404
 *  - POST: invalid params / body receives 400
 *  - PATCH: owner updates a category and gets 200 back with updated shape
 *  - PATCH: non-owner receives 403
 *  - PATCH: missing category receives 404
 *  - PATCH: invalid categoryId receives 400
 *  - DELETE: owner deletes a category and gets 204 back
 *  - DELETE: non-owner receives 403
 *  - DELETE: missing category receives 404
 *  - DELETE: invalid categoryId receives 400
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 * The mock pattern mirrors delete-expense.test.ts: vi.hoisted() shared state +
 * vi.mock() factories that close over it.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: { id: 1, role: "EMPLOYEE" as string },

  // "post"  → select #1 is the trip lookup (canMutateTrip)
  // "patch" → select #1 is the category lookup, select #2 is the trip lookup,
  //           update #1 returns updatedCategory, select #3 is the spent query
  // "delete"→ select #1 is the category lookup, select #2 is the trip lookup
  mode: "post" as "post" | "patch" | "delete",

  // Controls what the trip SELECT returns (null → trip not found)
  tripRow: null as null | {
    id: number;
    ownerId: number;
    startDate: string;
    endDate: string;
    tripName: string;
    destination: string;
    baseCurrency: string;
    status: string;
    exchangeRates: unknown[];
    createdAt: string;
  },

  // Controls what the category SELECT returns (null → category not found)
  categoryRow: null as null | {
    id: number;
    tripId: number;
    categoryName: string;
    allocatedAmount: number;
    createdAt: string;
  },

  // Controls what db.insert().values().returning() yields
  insertedCategory: null as null | {
    id: number;
    tripId: number;
    categoryName: string;
    allocatedAmount: number;
    createdAt: string;
  },

  // Controls what db.update().set().where().returning() yields (PATCH flow)
  updatedCategory: null as null | {
    id: number;
    tripId: number;
    categoryName: string;
    allocatedAmount: number;
    createdAt: string;
  },

  // Tracks side-effect operations
  updateCallCount: 0,
  deleteCallCount: 0,

  // Select call index (reset per test)
  selectCallCount: 0,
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
  canManageAllTrips: (user: any) =>
    user.role === "ADMIN" || user.role === "SUPER_ADMIN",
  isSuperAdmin: (user: any) => user.role === "SUPER_ADMIN",
}));

// ---------------------------------------------------------------------------
// @workspace/db mock
//
// Call sequences per endpoint:
//
//   POST /trips/:tripId/categories
//     select #1  → tripsTable (canMutateTrip)
//     insert #1  → budgetCategoriesTable … RETURNING
//
//   PATCH /categories/:categoryId
//     select #1  → budgetCategoriesTable (category lookup)
//     select #2  → tripsTable (canMutateTrip)
//     update #1  → budgetCategoriesTable .set().where().returning()
//     select #3  → dailyExpensesTable (categorySpent)
//
//   DELETE /categories/:categoryId
//     select #1  → budgetCategoriesTable (category lookup)
//     select #2  → tripsTable (canMutateTrip)
//     update #1  → dailyExpensesTable (null out categoryId)
//     delete #1  → budgetCategoriesTable
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            where: function () {
              state.selectCallCount++;

              if (state.mode === "post") {
                // POST flow: select #1 → trip lookup (canMutateTrip)
                return Promise.resolve(
                  state.tripRow ? [state.tripRow] : [],
                );
              }

              // PATCH / DELETE flows:
              //   select #1 → category lookup
              //   select #2 → trip lookup (canMutateTrip)
              //   select #3 → dailyExpensesTable (PATCH only, categorySpent → [])
              if (state.selectCallCount === 1) {
                return Promise.resolve(
                  state.categoryRow ? [state.categoryRow] : [],
                );
              }

              if (state.selectCallCount === 2) {
                return Promise.resolve(
                  state.tripRow ? [state.tripRow] : [],
                );
              }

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
              return Promise.resolve(
                state.insertedCategory ? [state.insertedCategory] : [],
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
              // Return a thenable that also exposes .returning() so both the
              // DELETE flow (await …where()) and the PATCH flow
              // (await …where().returning()) work with the same mock.
              const base = Promise.resolve(undefined);
              return Object.assign(base, {
                returning: function () {
                  return Promise.resolve(
                    state.updatedCategory ? [state.updatedCategory] : [],
                  );
                },
              });
            },
          };
        },
      };
    },

    delete: function (_table: unknown) {
      return {
        where: function () {
          state.deleteCallCount++;
          return Promise.resolve();
        },
      };
    },
  },

  tripsTable: {},
  budgetCategoriesTable: {},
  activitiesTable: {},
  dailyExpensesTable: {},
  usersTable: { __name: "usersTable" },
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

function makeTripRow(ownerId = 1) {
  return {
    id: 10,
    ownerId,
    startDate: "2025-06-01",
    endDate: "2025-06-10",
    tripName: "Test Trip",
    destination: "Bangkok",
    baseCurrency: "LAK",
    status: "ACTIVE",
    exchangeRates: [],
    createdAt: "2025-06-01T00:00:00Z",
  };
}

function makeCategoryRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 99,
    tripId: 10,
    categoryName: "Accommodation",
    allocatedAmount: 500000,
    createdAt: "2025-06-01T00:00:00Z",
    ...overrides,
  };
}

const POST_ROUTE = "/api/trips/10/categories";
const PATCH_ROUTE = "/api/categories/99";
const DELETE_ROUTE = "/api/categories/99";

const VALID_BODY = { categoryName: "Accommodation", allocatedAmount: 500000 };
const PATCH_BODY = { categoryName: "Food & Drink", allocatedAmount: 300000 };

// ---------------------------------------------------------------------------
// Tests — POST /api/trips/:tripId/categories
// ---------------------------------------------------------------------------

describe("POST /api/trips/:tripId/categories", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.mode = "post";
    state.selectCallCount = 0;
    state.updateCallCount = 0;
    state.deleteCallCount = 0;
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.categoryRow = null;
    state.tripRow = makeTripRow(1); // owned by user 1
    state.insertedCategory = makeCategoryRow();
  });

  // -------------------------------------------------------------------------
  // Happy path
  // -------------------------------------------------------------------------

  it("returns 201 and the new category when the owner creates one", async () => {
    const res = await request(app).post(POST_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      id: 99,
      tripId: 10,
      categoryName: "Accommodation",
      allocatedAmount: 500000,
      spentAmount: 0,
      remaining: 500000,
    });
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 403 when the requesting user does not own the trip", async () => {
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    // trip.ownerId = 1, requester id = 2 → checkTripMutation returns "forbidden"

    const res = await request(app).post(POST_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.deleteCallCount).toBe(0);
  });

  it("returns 201 when an ADMIN who does not own the trip creates a category", async () => {
    state.requestingUser = { id: 2, role: "ADMIN" };
    // trip.ownerId = 1 → ownership bypassed via canManageAllTrips

    const res = await request(app).post(POST_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(res.body.id).toBe(99);
  });

  it("returns 403 when an ADMIN creates a category on a LOCKED trip", async () => {
    state.requestingUser = { id: 2, role: "ADMIN" };
    state.tripRow = { ...makeTripRow(1), status: "SUBMITTED" };
    // ADMIN bypasses ownership but still respects the lock

    const res = await request(app).post(POST_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(403);
  });

  // -------------------------------------------------------------------------
  // Not found
  // -------------------------------------------------------------------------

  it("returns 404 when the trip does not exist", async () => {
    state.tripRow = null;

    const res = await request(app).post(POST_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(404);
    expect(state.deleteCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when tripId is not a number", async () => {
    const res = await request(app)
      .post("/api/trips/not-a-number/categories")
      .send(VALID_BODY);

    expect(res.status).toBe(400);
  });

  it("returns 400 when the body is missing required fields", async () => {
    const res = await request(app).post(POST_ROUTE).send({});

    expect(res.status).toBe(400);
    expect(state.deleteCallCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Tests — PATCH /api/categories/:categoryId
// ---------------------------------------------------------------------------

describe("PATCH /api/categories/:categoryId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.mode = "patch";
    state.selectCallCount = 0;
    state.updateCallCount = 0;
    state.deleteCallCount = 0;
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.categoryRow = makeCategoryRow();  // tripId: 10
    state.tripRow = makeTripRow(1);         // ownerId: 1
    state.insertedCategory = null;
    state.updatedCategory = makeCategoryRow({
      categoryName: "Food & Drink",
      allocatedAmount: 300000,
    });
  });

  // -------------------------------------------------------------------------
  // Happy path
  // -------------------------------------------------------------------------

  it("returns 200 and the updated category shape when the owner patches", async () => {
    const res = await request(app).patch(PATCH_ROUTE).send(PATCH_BODY);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: 99,
      tripId: 10,
      categoryName: "Food & Drink",
      allocatedAmount: 300000,
      spentAmount: 0,
      remaining: 300000,
    });
    expect(state.updateCallCount).toBe(1);
    expect(state.deleteCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 403 when the requesting user does not own the trip", async () => {
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    // category.tripId = 10, trip.ownerId = 1, requester id = 2 → 403

    const res = await request(app).patch(PATCH_ROUTE).send(PATCH_BODY);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.updateCallCount).toBe(0);
    expect(state.deleteCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Not found
  // -------------------------------------------------------------------------

  it("returns 404 when the category does not exist", async () => {
    state.categoryRow = null;

    const res = await request(app).patch(PATCH_ROUTE).send(PATCH_BODY);

    expect(res.status).toBe(404);
    expect(state.updateCallCount).toBe(0);
    expect(state.deleteCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when categoryId is not a number", async () => {
    const res = await request(app)
      .patch("/api/categories/not-a-number")
      .send(PATCH_BODY);

    expect(res.status).toBe(400);
    expect(state.updateCallCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Tests — DELETE /api/categories/:categoryId
// ---------------------------------------------------------------------------

describe("DELETE /api/categories/:categoryId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.mode = "delete";
    state.selectCallCount = 0;
    state.updateCallCount = 0;
    state.deleteCallCount = 0;
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.categoryRow = makeCategoryRow(); // tripId: 10
    state.tripRow = makeTripRow(1);        // ownerId: 1
    state.insertedCategory = null;
  });

  // -------------------------------------------------------------------------
  // Happy path
  // -------------------------------------------------------------------------

  it("returns 204 when the owner deletes a category", async () => {
    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(204);
  });

  it("nulls out expense categoryIds before deleting the category", async () => {
    await request(app).delete(DELETE_ROUTE);

    expect(state.updateCallCount).toBe(1);
    expect(state.deleteCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 403 when the requesting user does not own the trip", async () => {
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    // category.tripId = 10, trip.ownerId = 1, requester id = 2 → 403

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.deleteCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Not found
  // -------------------------------------------------------------------------

  it("returns 404 when the category does not exist", async () => {
    state.categoryRow = null;

    const res = await request(app).delete(DELETE_ROUTE);

    expect(res.status).toBe(404);
    expect(state.deleteCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when categoryId is not a number", async () => {
    const res = await request(app).delete("/api/categories/not-a-number");

    expect(res.status).toBe(400);
    expect(state.deleteCallCount).toBe(0);
  });
});
