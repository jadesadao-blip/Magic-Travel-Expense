/**
 * Integration tests for the trip summary endpoint.
 *
 * Covers the GET /api/trips/:tripId/summary handler:
 *
 * What is verified:
 *  - Each category's spentAmount equals the sum of its expenses
 *  - Each category's remaining = allocatedAmount − spentAmount
 *  - totalBudget = sum of all category allocations
 *  - totalSpent = sum of all expense amountLak values
 *  - balanceType is "REFUND" when under budget, "REIMBURSE" when over, "BALANCED" when equal
 *  - A category with no expenses shows spentAmount=0, remaining=allocatedAmount
 *  - Expenses with a deleted category (categoryId set, no matching row in
 *    budgetCategoriesTable) still count toward totalSpent but not any category's spent
 *  - A non-owner EMPLOYEE receives 403; MANAGER and FINANCE may access
 *  - An unknown tripId returns 404; a non-numeric tripId returns 400
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 * The mock pattern mirrors trip-timeline.test.ts: vi.hoisted() shared
 * state + vi.mock() factories that close over it.
 *
 * DB call sequence for GET /api/trips/:tripId/summary:
 *   innerJoin  → loadTripWithOwner      (tripsTable ⋈ usersTable)
 *   select #1  → categories             (budgetCategoriesTable, .where().orderBy())
 *   select #2  → spentByCategories      (dailyExpensesTable, .where().groupBy())
 *   select #3  → spentByTrips           (dailyExpensesTable, .where().groupBy())
 *   leftJoin   → buildTimeline expenses (dailyExpensesTable ⋈ budgetCategoriesTable,
 *                                        .where().orderBy())
 *   select #4  → attachmentsByExpenses  (attachmentsTable, .where())
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: { id: 1, role: "EMPLOYEE" as string },

  // What loadTripWithOwner returns (null → 404). Shape: { trip, ownerName }.
  tripRow: null as null | {
    trip: {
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
      noBillLimitLak?: number | null;
      perDiemEnabled?: boolean;
    };
    ownerName: string;
  },

  // Rows returned from the budgetCategoriesTable select
  categoryRows: [] as Array<{
    id: number;
    tripId: number;
    categoryName: string;
    allocatedAmount: number;
    createdAt: string;
  }>,

  // Rows returned from spentByCategories (dailyExpenses .where().groupBy() call 1)
  spentByCategoryRows: [] as Array<{ categoryId: number | null; total: number }>,

  // Rows returned from spentByTrips (dailyExpenses .where().groupBy() call 2)
  spentByTripRows: [] as Array<{ tripId: number; total: number }>,

  // Rows returned from buildTimeline expenses (dailyExpenses .leftJoin().where().orderBy())
  expenseRows: [] as Array<{
    expense: Record<string, unknown>;
    categoryName: string | null;
  }>,

  // Rows returned from attachmentsByExpenses
  attachmentRows: [] as Record<string, unknown>[],

  // Rows returned from noBillExpenses query (dailyExpenses .where().orderBy())
  noBillExpenseRows: [] as Record<string, unknown>[],

  // Rows returned from advanceCashRecords query (advanceCashRecordsTable .leftJoin().where().orderBy())
  advanceCashRecordRows: [] as Array<{ record: Record<string, unknown>; givenByName: string | null }>,

  // Row returned from the tripSettlements lookup (from().where().limit(1)).
  // null → no settlement record (non-cleared trips). Numeric breakdown columns
  // come back from Postgres as strings, mirrored here to exercise coercion.
  settlementRow: null as null | Record<string, unknown>,

  // Counter for dailyExpenses from().where().groupBy() calls — used to route
  // between spentByCategories (#1) and spentByTrips (#2).
  groupByCallCount: 0,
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

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: (..._args: unknown[]) => ({ __op: "eq" }),
    and: (..._args: unknown[]) => ({ __op: "and" }),
    ne: (..._args: unknown[]) => ({ __op: "ne" }),
    asc: (col: unknown) => ({ __order: "asc" as const, col }),
    desc: (col: unknown) => ({ __order: "desc" as const, col }),
    inArray: (..._args: unknown[]) => ({ __op: "inArray" }),
  };
});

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

// Drizzle mock — handles the full call sequence for GET /api/trips/:tripId/summary:
//
//   tripsTable:            from().innerJoin().where() → loadTripWithOwner
//   budgetCategories:
//     from().where().orderBy()                        → categories query
//     from().innerJoin().where()                      → budgetByTrips (inside buildTimeline)
//   dailyExpenses:
//     from().where().groupBy() call 1                 → spentByCategories
//     from().where().groupBy() call 2                 → spentByTrips
//     from().leftJoin().where().orderBy()             → buildTimeline expenses
//   attachmentsTable:      from().where()             → attachmentsByExpenses
//   tripSettlementsTable:  from().where().limit(1)    → settlement record lookup
//
// Table identity is conveyed via __table markers on the stub objects below.
vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (table: any) {
          // ------------------------------------------------------------------
          // tripsTable — loadTripWithOwner
          // ------------------------------------------------------------------
          if (table.__table === "trips") {
            return {
              innerJoin: function (_t: unknown, _on: unknown) {
                return {
                  where: function () {
                    return Promise.resolve(
                      state.tripRow ? [state.tripRow] : [],
                    );
                  },
                };
              },
              // spentByCategories participant lookup: from().where().limit(1)
              // → [{ participants }] used to resolve auto per-diem to its row.
              where: function () {
                return {
                  limit: function () {
                    const participants =
                      (state.tripRow?.trip as { participants?: unknown })
                        ?.participants ?? [];
                    return Promise.resolve([{ participants }]);
                  },
                };
              },
            };
          }

          // ------------------------------------------------------------------
          // budgetCategoriesTable — two distinct call shapes:
          //   categories query:  from().where().orderBy()
          //   budgetByTrips:     from().innerJoin().where()  (inside buildTimeline)
          // ------------------------------------------------------------------
          if (table.__table === "budgetCategories") {
            return {
              // Three callers hit this path:
              //   spentByCategories → from().where()          (direct await → budget rows {id, categoryName, subItem})
              //   budgetByTrips     → from().where()          (direct await; reads tripId/allocatedAmount, not asserted)
              //   categories query  → from().where().orderBy() (→ state.categoryRows)
              //
              // We return a Promise (awaitable → budget rows for spentByCategories)
              // that ALSO exposes .orderBy() for the categories query chain.
              where: function () {
                const budgetRows = state.categoryRows.map((c) => ({
                  id: c.id,
                  tripId: c.tripId,
                  categoryName: c.categoryName,
                  allocatedAmount: c.allocatedAmount,
                  subItem: (c as { subItem?: string | null }).subItem ?? null,
                }));
                const p = Promise.resolve(budgetRows) as Promise<unknown> & {
                  orderBy?: (...c: unknown[]) => Promise<unknown>;
                };
                p.orderBy = () => Promise.resolve(state.categoryRows);
                return p;
              },
            };
          }

          // ------------------------------------------------------------------
          // dailyExpensesTable — four distinct call shapes
          // ------------------------------------------------------------------
          if (table.__table === "dailyExpenses") {
            return {
              // buildTimeline path: from().leftJoin().where().orderBy()
              leftJoin: function (_t: unknown, _on: unknown) {
                return {
                  where: function () {
                    return {
                      orderBy: function () {
                        return Promise.resolve([...state.expenseRows]);
                      },
                    };
                  },
                };
              },

              // spentByCategories path: from().where()           (direct await → individual expense rows)
              // spentByTrips path:      from().where().groupBy()  (→ state.spentByTripRows)
              // noBillExpenses path:    from().where().orderBy()  (→ state.noBillExpenseRows)
              where: function () {
                // spentByCategories now reads individual expense rows and
                // redistributes per-person/room. Derive those rows from the
                // per-category totals the tests already set: each {categoryId,
                // total} becomes one whole-amount expense row, so single-row
                // categories attribute exactly as before.
                const indivRows = state.spentByCategoryRows.map((r) => ({
                  categoryId: r.categoryId,
                  amountLak: r.total,
                  roomOccupants: null,
                  splitDetails: null,
                }));
                const p = Promise.resolve(indivRows) as Promise<unknown> & {
                  groupBy?: (...c: unknown[]) => Promise<unknown>;
                  orderBy?: (...c: unknown[]) => Promise<unknown>;
                };
                p.groupBy = () => {
                  state.groupByCallCount++;
                  return Promise.resolve(state.spentByTripRows);
                };
                p.orderBy = () => Promise.resolve([...state.noBillExpenseRows]);
                return p;
              },
            };
          }

          // ------------------------------------------------------------------
          // advanceCashRecordsTable — from().leftJoin().where().orderBy()
          // ------------------------------------------------------------------
          if (table.__table === "advanceCashRecords") {
            return {
              leftJoin: function (_t: unknown, _on: unknown) {
                return {
                  where: function () {
                    return {
                      orderBy: function () {
                        return Promise.resolve([...state.advanceCashRecordRows]);
                      },
                    };
                  },
                };
              },
            };
          }

          // tripSettlementsTable — settlement record lookup: from().where().limit(1)
          // ------------------------------------------------------------------
          if (table.__table === "tripSettlements") {
            return {
              where: function () {
                return {
                  limit: function () {
                    return Promise.resolve(
                      state.settlementRow ? [state.settlementRow] : [],
                    );
                  },
                };
              },
            };
          }

          // ------------------------------------------------------------------
          // perDiemRecordsTable — from().where().orderBy()
          // ------------------------------------------------------------------
          if (table.__table === "perDiemRecords") {
            return {
              where: function () {
                return {
                  orderBy: function () {
                    return Promise.resolve([]);
                  },
                };
              },
            };
          }

          // ------------------------------------------------------------------
          // attachmentsTable — attachmentsByExpenses: from().where()
          // ------------------------------------------------------------------
          return {
            where: function () {
              return Promise.resolve(state.attachmentRows);
            },
          };
        },
      };
    },
  },

  tripsTable: { __table: "trips" },
  usersTable: { __table: "users" },
  budgetCategoriesTable: {
    __table: "budgetCategories",
    id: "id",
    tripId: "tripId",
    categoryName: "categoryName",
    allocatedAmount: "allocatedAmount",
  },
  dailyExpensesTable: {
    __table: "dailyExpenses",
    id: "id",
    tripId: "tripId",
    categoryId: "categoryId",
    expenseDate: "expenseDate",
    amountLak: "amountLak",
    isNoBill: "isNoBill",
    remark: "remark",
  },
  attachmentsTable: { __table: "attachments" },
  activitiesTable: {},
  tripSettlementsTable: { __table: "tripSettlements" },
  advanceCashRecordsTable: { __table: "advanceCashRecords", amountLak: "amountLak", tripId: "tripId", givenById: "givenById", givenAt: "givenAt" },
  perDiemRecordsTable: { __table: "perDiemRecords", tripId: "tripId", userId: "userId", expenseDate: "expenseDate", amountLak: "amountLak", userName: "userName" },
  exchangeLogsTable: { __table: "exchangeLogs" },
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  tripStatusHistoryTable: { __name: "tripStatusHistoryTable" },
  tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
  tripTemplatesTable: { __name: "tripTemplatesTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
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

function makeTripRow(ownerId = 1) {
  return {
    trip: {
      id: 10,
      ownerId,
      startDate: "2025-06-01",
      endDate: "2025-06-10",
      tripName: "Thailand Trip",
      destination: "Bangkok",
      baseCurrency: "LAK",
      status: "ACTIVE",
      exchangeRates: [],
      createdAt: "2025-06-01T00:00:00Z",
      perDiemEnabled: false,
    },
    ownerName: "Test User",
  };
}

function makeCategoryRow(
  id: number,
  name: string,
  allocatedAmount: number,
): {
  id: number;
  tripId: number;
  categoryName: string;
  allocatedAmount: number;
  createdAt: string;
} {
  return {
    id,
    tripId: 10,
    categoryName: name,
    allocatedAmount,
    createdAt: "2025-06-01T00:00:00Z",
  };
}

function makeExpenseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 99,
    tripId: 10,
    categoryId: null,
    expenseDate: "2025-06-03",
    description: "Dinner",
    amountPaid: 200,
    currency: "THB",
    exchangeRate: 160,
    amountLak: 32000,
    isNoBill: false,
    remark: null,
    createdAt: "2025-06-03T12:00:00Z",
    ...overrides,
  };
}

const SUMMARY_ROUTE = "/api/trips/10/summary";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("GET /api/trips/:tripId/summary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.groupByCallCount = 0;
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripRow = makeTripRow(1);
    state.categoryRows = [];
    state.spentByCategoryRows = [];
    state.spentByTripRows = [];
    state.expenseRows = [];
    state.attachmentRows = [];
    state.noBillExpenseRows = [];
    state.advanceCashRecordRows = [];
    state.settlementRow = null;
  });

  // -------------------------------------------------------------------------
  // Category-level totals — the core of this task
  // -------------------------------------------------------------------------

  it("returns correct spentAmount and remaining per category when expenses exist", async () => {
    state.categoryRows = [
      makeCategoryRow(1, "Meals", 500000),
      makeCategoryRow(2, "Transport", 200000),
    ];
    // Meals: 3 expenses totalling 180000; Transport: 1 expense of 50000
    state.spentByCategoryRows = [
      { categoryId: 1, total: 180000 },
      { categoryId: 2, total: 50000 },
    ];
    state.spentByTripRows = [{ tripId: 10, total: 230000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("tripId", 10);
    expect(res.body).toHaveProperty("tripName", "Thailand Trip");

    const cats = res.body.categories;
    expect(cats).toHaveLength(2);

    const meals = cats.find((c: { categoryName: string }) => c.categoryName === "Meals");
    expect(meals).toMatchObject({
      id: 1,
      allocatedAmount: 500000,
      spentAmount: 180000,
      remaining: 320000,
    });

    const transport = cats.find((c: { categoryName: string }) => c.categoryName === "Transport");
    expect(transport).toMatchObject({
      id: 2,
      allocatedAmount: 200000,
      spentAmount: 50000,
      remaining: 150000,
    });
  });

  it("shows spentAmount=0 and remaining=allocatedAmount for a category with no expenses", async () => {
    state.categoryRows = [
      makeCategoryRow(1, "Meals", 500000),
      makeCategoryRow(2, "Entertainment", 100000),
    ];
    // Only Meals has any expenses; Entertainment has none
    state.spentByCategoryRows = [
      { categoryId: 1, total: 50000 },
    ];
    state.spentByTripRows = [{ tripId: 10, total: 50000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);

    const ent = res.body.categories.find(
      (c: { categoryName: string }) => c.categoryName === "Entertainment",
    );
    expect(ent).toMatchObject({
      allocatedAmount: 100000,
      spentAmount: 0,
      remaining: 100000,
    });
  });

  // -------------------------------------------------------------------------
  // Trip-level totals and balanceType
  // -------------------------------------------------------------------------

  it("computes totalBudget as the sum of all category allocations", async () => {
    state.categoryRows = [
      makeCategoryRow(1, "Meals", 300000),
      makeCategoryRow(2, "Transport", 150000),
      makeCategoryRow(3, "Accommodation", 400000),
    ];
    state.spentByCategoryRows = [];
    state.spentByTripRows = [{ tripId: 10, total: 0 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("totalBudget", 850000);
  });

  it("returns balanceType REFUND and correct balance when totalSpent < totalBudget", async () => {
    state.categoryRows = [makeCategoryRow(1, "Meals", 500000)];
    state.spentByCategoryRows = [{ categoryId: 1, total: 300000 }];
    state.spentByTripRows = [{ tripId: 10, total: 300000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("totalBudget", 500000);
    expect(res.body).toHaveProperty("totalSpent", 300000);
    expect(res.body).toHaveProperty("balance", 200000);
    expect(res.body).toHaveProperty("balanceType", "REFUND");
  });

  it("returns balanceType REIMBURSE and correct balance when totalSpent > totalBudget", async () => {
    state.categoryRows = [makeCategoryRow(1, "Meals", 100000)];
    state.spentByCategoryRows = [{ categoryId: 1, total: 350000 }];
    state.spentByTripRows = [{ tripId: 10, total: 350000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("totalBudget", 100000);
    expect(res.body).toHaveProperty("totalSpent", 350000);
    expect(res.body).toHaveProperty("balance", 250000);
    expect(res.body).toHaveProperty("balanceType", "REIMBURSE");
  });

  // -------------------------------------------------------------------------
  // Malformed expense data resilience (task #1521): a doublePrecision amount
  // column can hold 'NaN'/'Infinity' in Postgres, so a SUM over a bad row comes
  // back non-finite. The summary must still return finite, non-NaN totals.
  // -------------------------------------------------------------------------

  it("returns finite totals when a category's summed spend is NaN", async () => {
    state.categoryRows = [
      makeCategoryRow(1, "Meals", 500000),
      makeCategoryRow(2, "Transport", 200000),
    ];
    // Transport's stored amountLak is malformed → its per-category attribution
    // and the trip-level SUM both come back NaN.
    state.spentByCategoryRows = [
      { categoryId: 1, total: 180000 },
      { categoryId: 2, total: Number.NaN },
    ];
    state.spentByTripRows = [{ tripId: 10, total: Number.NaN }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(Number.isFinite(res.body.totalSpent)).toBe(true);
    expect(res.body.totalSpent).toBe(0);
    expect(Number.isFinite(res.body.balance)).toBe(true);

    const cats = res.body.categories;
    for (const c of cats) {
      expect(Number.isFinite(c.spentAmount)).toBe(true);
      expect(Number.isFinite(c.remaining)).toBe(true);
    }
    const meals = cats.find((c: { categoryName: string }) => c.categoryName === "Meals");
    expect(meals.spentAmount).toBe(180000);
    const transport = cats.find((c: { categoryName: string }) => c.categoryName === "Transport");
    expect(transport.spentAmount).toBe(0);
  });

  it("returns finite totals when a category's summed spend is Infinity", async () => {
    state.categoryRows = [makeCategoryRow(1, "Meals", 500000)];
    state.spentByCategoryRows = [{ categoryId: 1, total: Number.POSITIVE_INFINITY }];
    state.spentByTripRows = [{ tripId: 10, total: Number.POSITIVE_INFINITY }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(Number.isFinite(res.body.totalSpent)).toBe(true);
    expect(res.body.totalSpent).toBe(0);
    expect(Number.isFinite(res.body.balance)).toBe(true);
    const meals = res.body.categories[0];
    expect(meals.spentAmount).toBe(0);
    expect(Number.isFinite(meals.remaining)).toBe(true);
  });

  it("keeps no-bill and timeline totals finite when expense rows are malformed", async () => {
    state.categoryRows = [makeCategoryRow(1, "Accommodation", 500000)];
    state.spentByCategoryRows = [{ categoryId: 1, total: 100000 }];
    state.spentByTripRows = [{ tripId: 10, total: 100000 }];

    // Timeline path (buildTimeline): a malformed amountLak (NaN) and a malformed
    // split share (Infinity) must not poison the per-day totals or the
    // serialized per-expense amounts.
    state.expenseRows = [
      {
        expense: makeExpenseRow({
          id: 501,
          categoryId: 1,
          expenseDate: "2025-06-03",
          amountLak: Number.NaN,
          amountPaid: Number.POSITIVE_INFINITY,
          splitDetails: [
            { userId: 7, userName: "Alice", allocatedRate: 1, allocatedAmountLak: Number.POSITIVE_INFINITY },
            { userId: 8, userName: "Bob", allocatedRate: 1, allocatedAmountLak: 50000 },
          ],
        }),
        categoryName: "Accommodation",
      },
    ];

    // No-bill path: a malformed no-bill expense amount must not poison the
    // no-bill summary total.
    state.noBillExpenseRows = [
      makeExpenseRow({ id: 601, isNoBill: true, amountLak: Number.NaN, amountPaid: Number.NaN }),
      makeExpenseRow({ id: 602, isNoBill: true, amountLak: 40000, amountPaid: 40000 }),
    ];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);

    // No-bill summary total stays finite (bad row → 0, good row preserved).
    expect(Number.isFinite(res.body.noBillSummary.totalAmountLak)).toBe(true);
    expect(res.body.noBillSummary.totalAmountLak).toBe(40000);
    for (const e of res.body.noBillSummary.expenses) {
      expect(Number.isFinite(e.amountLak)).toBe(true);
      expect(Number.isFinite(e.amountPaid)).toBe(true);
    }

    // Timeline day totals and serialized per-expense amounts stay finite
    // (NaN/Infinity → 0).
    for (const day of res.body.days) {
      expect(Number.isFinite(day.totalLak)).toBe(true);
      for (const exp of day.expenses) {
        expect(Number.isFinite(exp.amountLak)).toBe(true);
        expect(Number.isFinite(exp.amountPaid)).toBe(true);
      }
    }
  });

  it("returns balanceType BALANCED and balance=0 when totalSpent equals totalBudget", async () => {
    state.categoryRows = [makeCategoryRow(1, "Meals", 200000)];
    state.spentByCategoryRows = [{ categoryId: 1, total: 200000 }];
    state.spentByTripRows = [{ tripId: 10, total: 200000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("totalBudget", 200000);
    expect(res.body).toHaveProperty("totalSpent", 200000);
    expect(res.body).toHaveProperty("balance", 0);
    expect(res.body).toHaveProperty("balanceType", "BALANCED");
  });

  // -------------------------------------------------------------------------
  // Expenses with deleted categories (orphan expenses)
  // -------------------------------------------------------------------------
  //
  // spentByCategories groups by categoryId in the DB — if the category row
  // no longer exists the expense still appears in the spent aggregation.
  // The summary handler maps only the surviving category rows, so orphan
  // spending does NOT appear in any category's spentAmount but IS included
  // in totalSpent (computed via spentByTrips separately).

  it("counts orphan expenses (deleted category) in totalSpent but not in any category spentAmount", async () => {
    // One surviving category; the orphan expense belongs to category 99
    // which has been deleted and no longer exists in categoryRows.
    state.categoryRows = [makeCategoryRow(1, "Meals", 300000)];
    state.spentByCategoryRows = [
      { categoryId: 1, total: 80000 },
      { categoryId: 99, total: 40000 }, // orphan — category 99 is gone
    ];
    state.spentByTripRows = [{ tripId: 10, total: 120000 }]; // 80000 + 40000

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);

    // totalSpent includes the orphan expense
    expect(res.body).toHaveProperty("totalSpent", 120000);

    // The surviving category only reflects its own spending
    const meals = res.body.categories.find(
      (c: { categoryName: string }) => c.categoryName === "Meals",
    );
    expect(meals).toMatchObject({ spentAmount: 80000, remaining: 220000 });

    // No phantom category row for the deleted one
    expect(res.body.categories).toHaveLength(1);
  });

  // -------------------------------------------------------------------------
  // Zero-expense trip
  // -------------------------------------------------------------------------

  it("returns totalSpent=0 and balanceType REFUND when the trip has categories but no expenses yet", async () => {
    state.categoryRows = [
      makeCategoryRow(1, "Meals", 200000),
      makeCategoryRow(2, "Transport", 100000),
    ];
    state.spentByCategoryRows = [];
    state.spentByTripRows = [];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("totalBudget", 300000);
    expect(res.body).toHaveProperty("totalSpent", 0);
    // balance = |totalBudget − totalSpent| = 300000; under-budget → REFUND
    expect(res.body).toHaveProperty("balance", 300000);
    expect(res.body).toHaveProperty("balanceType", "REFUND");
    for (const c of res.body.categories) {
      expect(c.spentAmount).toBe(0);
      expect(c.remaining).toBe(c.allocatedAmount);
    }
  });

  it("returns balance=0 and balanceType BALANCED when both totalBudget and totalSpent are zero", async () => {
    state.categoryRows = [];
    state.spentByCategoryRows = [];
    state.spentByTripRows = [];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("totalBudget", 0);
    expect(res.body).toHaveProperty("totalSpent", 0);
    expect(res.body).toHaveProperty("balance", 0);
    expect(res.body).toHaveProperty("balanceType", "BALANCED");
  });

  // -------------------------------------------------------------------------
  // Timeline days are included in the response
  // -------------------------------------------------------------------------

  it("includes days array in the summary response", async () => {
    state.categoryRows = [makeCategoryRow(1, "Meals", 200000)];
    state.spentByCategoryRows = [{ categoryId: 1, total: 50000 }];
    state.spentByTripRows = [{ tripId: 10, total: 50000 }];
    state.expenseRows = [
      {
        expense: makeExpenseRow({ id: 1, expenseDate: "2025-06-01", amountLak: 50000, categoryId: 1 }),
        categoryName: "Meals",
      },
    ];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.days)).toBe(true);
    expect(res.body.days).toHaveLength(1);
    expect(res.body.days[0]).toHaveProperty("dayNumber", 1);
    expect(res.body.days[0].expenses).toHaveLength(1);
    expect(res.body.days[0].expenses[0]).toHaveProperty("categoryName", "Meals");
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 403 when a non-owner EMPLOYEE requests the summary", async () => {
    state.requestingUser = { id: 99, role: "EMPLOYEE" };

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty("error");
  });

  it("allows a MANAGER who does not own the trip to see the summary", async () => {
    state.requestingUser = { id: 99, role: "PRESIDENT" };
    state.categoryRows = [];
    state.spentByTripRows = [];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("tripId", 10);
  });

  it("allows a FINANCE user who does not own the trip to see the summary", async () => {
    state.requestingUser = { id: 99, role: "FINANCE" };
    state.categoryRows = [];
    state.spentByTripRows = [];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("tripId", 10);
  });

  // -------------------------------------------------------------------------
  // Not found / validation
  // -------------------------------------------------------------------------

  it("returns 404 when the trip does not exist", async () => {
    state.tripRow = null;

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty("error");
  });

  it("returns 400 when tripId is not a number", async () => {
    const res = await request(app).get("/api/trips/not-a-number/summary");

    expect(res.status).toBe(400);
  });

  // -------------------------------------------------------------------------
  // budgetSummary in GET /api/trips/:tripId/summary
  // -------------------------------------------------------------------------

  it("includes a budgetSummary with all-zero counts when no categories are defined", async () => {
    state.categoryRows = [];
    state.spentByCategoryRows = [];
    state.spentByTripRows = [];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("budgetSummary");
    expect(res.body.budgetSummary).toMatchObject({
      totalAllocatedLak: 0,
      totalActualLak: 0,
      overBudgetCount: 0,
      overBudgetCategories: [],
    });
  });

  it("budgetSummary has overBudgetCount=0 when all categories are under budget", async () => {
    state.categoryRows = [
      makeCategoryRow(1, "Meals", 500000),
      makeCategoryRow(2, "Transport", 200000),
    ];
    state.spentByCategoryRows = [
      { categoryId: 1, total: 300000 },
      { categoryId: 2, total: 100000 },
    ];
    state.spentByTripRows = [{ tripId: 10, total: 400000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body.budgetSummary).toMatchObject({
      totalAllocatedLak: 700000,
      totalActualLak: 400000,
      overBudgetCount: 0,
      overBudgetCategories: [],
    });
  });

  it("budgetSummary reflects an at-budget category as not over budget", async () => {
    state.categoryRows = [makeCategoryRow(1, "Accommodation", 400000)];
    state.spentByCategoryRows = [{ categoryId: 1, total: 400000 }];
    state.spentByTripRows = [{ tripId: 10, total: 400000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body.budgetSummary.overBudgetCount).toBe(0);
    expect(res.body.budgetSummary.overBudgetCategories).toHaveLength(0);
  });

  it("budgetSummary identifies a single over-budget category with correct fields", async () => {
    state.categoryRows = [makeCategoryRow(1, "Meals", 500000)];
    // Meals spent 600 000 LAK — 100 000 (20 %) over the 500 000 allocation
    state.spentByCategoryRows = [{ categoryId: 1, total: 600000 }];
    state.spentByTripRows = [{ tripId: 10, total: 600000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    const bs = res.body.budgetSummary;
    expect(bs.overBudgetCount).toBe(1);
    expect(bs.overBudgetCategories).toHaveLength(1);
    expect(bs.overBudgetCategories[0]).toMatchObject({
      categoryName: "Meals",
      allocatedLak: 500000,
      actualLak: 600000,
      overageAmountLak: 100000,
      overagePercent: 20,
    });
  });

  it("budgetSummary includes correct totalAllocatedLak and totalActualLak across multiple categories", async () => {
    state.categoryRows = [
      makeCategoryRow(1, "Meals", 500000),
      makeCategoryRow(2, "Transport", 200000),
      makeCategoryRow(3, "Accommodation", 800000),
    ];
    state.spentByCategoryRows = [
      { categoryId: 1, total: 550000 }, // over
      { categoryId: 2, total: 150000 }, // under
      { categoryId: 3, total: 800000 }, // at-budget
    ];
    state.spentByTripRows = [{ tripId: 10, total: 1500000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    const bs = res.body.budgetSummary;
    expect(bs.totalAllocatedLak).toBe(1500000);
    expect(bs.totalActualLak).toBe(1500000);
    expect(bs.overBudgetCount).toBe(1);
    expect(bs.overBudgetCategories[0].categoryName).toBe("Meals");
  });

  it("budgetSummary sorts overBudgetCategories by overagePercent DESC", async () => {
    // Transport: 50 000 over 200 000 = 25 %
    // Meals:     80 000 over 100 000 = 80 %
    state.categoryRows = [
      makeCategoryRow(1, "Meals", 100000),
      makeCategoryRow(2, "Transport", 200000),
    ];
    state.spentByCategoryRows = [
      { categoryId: 1, total: 180000 }, // 80 % over
      { categoryId: 2, total: 250000 }, // 25 % over
    ];
    state.spentByTripRows = [{ tripId: 10, total: 430000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    const cats = res.body.budgetSummary.overBudgetCategories;
    expect(cats).toHaveLength(2);
    expect(cats[0].categoryName).toBe("Meals");
    expect(cats[0].overagePercent).toBe(80);
    expect(cats[1].categoryName).toBe("Transport");
    expect(cats[1].overagePercent).toBe(25);
  });

  // -------------------------------------------------------------------------
  // budgetSummary same-name grouping — prevents double-counting
  // -------------------------------------------------------------------------

  it("budgetSummary merges same-name category rows so individually-over rows that balance out are not flagged", async () => {
    // Two "Accommodation" rows (one per participant): one under, one over.
    // Individually: row 2 is over budget. Merged: 400 000 vs 400 000 → balanced.
    state.categoryRows = [
      makeCategoryRow(1, "Accommodation", 200000),
      makeCategoryRow(2, "Accommodation", 200000),
    ];
    state.spentByCategoryRows = [
      { categoryId: 1, total: 150000 }, // under
      { categoryId: 2, total: 250000 }, // over individually, but balanced when merged
    ];
    state.spentByTripRows = [{ tripId: 10, total: 400000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    const bs = res.body.budgetSummary;
    expect(bs.totalAllocatedLak).toBe(400000);
    expect(bs.totalActualLak).toBe(400000);
    // Merged group is exactly at budget — must NOT appear in overBudgetCategories
    expect(bs.overBudgetCount).toBe(0);
    expect(bs.overBudgetCategories).toHaveLength(0);
  });

  it("budgetSummary flags same-name rows as over budget when merged totals exceed allocation", async () => {
    // Two "Accommodation" rows: combined 450 000 spent vs 400 000 allocated → 12.5 % over
    state.categoryRows = [
      makeCategoryRow(1, "Accommodation", 200000),
      makeCategoryRow(2, "Accommodation", 200000),
    ];
    state.spentByCategoryRows = [
      { categoryId: 1, total: 150000 },
      { categoryId: 2, total: 300000 },
    ];
    state.spentByTripRows = [{ tripId: 10, total: 450000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    const bs = res.body.budgetSummary;
    expect(bs.overBudgetCount).toBe(1);
    expect(bs.overBudgetCategories).toHaveLength(1);
    expect(bs.overBudgetCategories[0]).toMatchObject({
      categoryName: "Accommodation",
      allocatedLak: 400000,
      actualLak: 450000,
      overageAmountLak: 50000,
      overagePercent: 12.5,
    });
  });

  // -------------------------------------------------------------------------
  // noBillSummary in GET /api/trips/:tripId/summary
  // -------------------------------------------------------------------------

  it("returns noBillSummary with count=0 and totalAmountLak=0 when no no-bill expenses exist", async () => {
    state.noBillExpenseRows = [];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("noBillSummary");
    expect(res.body.noBillSummary).toMatchObject({
      count: 0,
      totalAmountLak: 0,
      isOverLimit: false,
      expenses: [],
    });
  });

  it("populates noBillSummary correctly when no-bill expenses exist", async () => {
    state.noBillExpenseRows = [
      makeExpenseRow({ id: 10, isNoBill: true, remark: "Street vendor", amountLak: 15000, expenseDate: "2025-06-02" }),
      makeExpenseRow({ id: 11, isNoBill: true, remark: "Tuk-tuk ride", amountLak: 8000, expenseDate: "2025-06-03" }),
    ];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    const nb = res.body.noBillSummary;
    expect(nb.count).toBe(2);
    expect(nb.totalAmountLak).toBe(23000);
    expect(nb.expenses).toHaveLength(2);
    expect(nb.expenses[0]).toMatchObject({ id: 10, remark: "Street vendor", amountLak: 15000 });
    expect(nb.expenses[1]).toMatchObject({ id: 11, remark: "Tuk-tuk ride", amountLak: 8000 });
  });

  it("sets isOverLimit=false when total no-bill spend does not exceed noBillLimitLak", async () => {
    state.tripRow = {
      ...makeTripRow(1),
      trip: { ...makeTripRow(1).trip, noBillLimitLak: 50000 },
    };
    state.noBillExpenseRows = [
      makeExpenseRow({ id: 20, isNoBill: true, remark: "Local food", amountLak: 30000 }),
    ];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    const nb = res.body.noBillSummary;
    expect(nb.totalAmountLak).toBe(30000);
    expect(nb.limitLak).toBe(50000);
    expect(nb.isOverLimit).toBe(false);
  });

  it("sets isOverLimit=true when total no-bill spend exceeds noBillLimitLak", async () => {
    state.tripRow = {
      ...makeTripRow(1),
      trip: { ...makeTripRow(1).trip, noBillLimitLak: 20000 },
    };
    state.noBillExpenseRows = [
      makeExpenseRow({ id: 30, isNoBill: true, remark: "Expensive ride", amountLak: 25000 }),
    ];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    const nb = res.body.noBillSummary;
    expect(nb.totalAmountLak).toBe(25000);
    expect(nb.limitLak).toBe(20000);
    expect(nb.isOverLimit).toBe(true);
  });

  it("sets isOverLimit=false when noBillLimitLak is null regardless of spend", async () => {
    state.tripRow = {
      ...makeTripRow(1),
      trip: { ...makeTripRow(1).trip, noBillLimitLak: null },
    };
    state.noBillExpenseRows = [
      makeExpenseRow({ id: 40, isNoBill: true, remark: "Big spend", amountLak: 999999 }),
    ];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    const nb = res.body.noBillSummary;
    expect(nb.limitLak).toBeNull();
    expect(nb.isOverLimit).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Advance cash totals — totalAdvanceLak / remainingAdvanceLak
  // -------------------------------------------------------------------------

  it("returns totalAdvanceLak=0 and remainingAdvanceLak=0 when no advance cash records exist and no expenses have been recorded", async () => {
    state.advanceCashRecordRows = [];
    state.categoryRows = [makeCategoryRow(1, "Meals", 300000)];
    state.spentByCategoryRows = [];
    state.spentByTripRows = [];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("totalAdvanceLak", 0);
    expect(res.body).toHaveProperty("remainingAdvanceLak", 0);
  });

  it("computes totalAdvanceLak as the sum of all advance cash record amountLak values", async () => {
    state.advanceCashRecordRows = [
      {
        record: {
          id: 1, tripId: 10, amount: 500, currency: "USD", exchangeRate: 20000,
          amountLak: 10000000, givenById: 2, givenAt: "2025-06-01T08:00:00Z",
          note: null, createdAt: "2025-06-01T08:00:00Z",
        },
        givenByName: "Finance Manager",
      },
      {
        record: {
          id: 2, tripId: 10, amount: 200, currency: "USD", exchangeRate: 20000,
          amountLak: 4000000, givenById: 2, givenAt: "2025-06-02T08:00:00Z",
          note: "Top-up", createdAt: "2025-06-02T08:00:00Z",
        },
        givenByName: "Finance Manager",
      },
    ];
    state.categoryRows = [makeCategoryRow(1, "Meals", 20000000)];
    state.spentByCategoryRows = [{ categoryId: 1, total: 8000000 }];
    state.spentByTripRows = [{ tripId: 10, total: 8000000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    // totalAdvanceLak = 10 000 000 + 4 000 000
    expect(res.body).toHaveProperty("totalAdvanceLak", 14000000);
    // remainingAdvanceLak = totalAdvanceLak − totalSpent = 14 000 000 − 8 000 000
    expect(res.body).toHaveProperty("remainingAdvanceLak", 6000000);
  });

  it("returns a negative remainingAdvanceLak when totalSpent exceeds totalAdvanceLak", async () => {
    state.advanceCashRecordRows = [
      {
        record: {
          id: 3, tripId: 10, amount: 100, currency: "USD", exchangeRate: 20000,
          amountLak: 2000000, givenById: 2, givenAt: "2025-06-01T08:00:00Z",
          note: null, createdAt: "2025-06-01T08:00:00Z",
        },
        givenByName: "Finance Manager",
      },
    ];
    state.categoryRows = [makeCategoryRow(1, "Accommodation", 5000000)];
    state.spentByCategoryRows = [{ categoryId: 1, total: 3500000 }];
    state.spentByTripRows = [{ tripId: 10, total: 3500000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("totalAdvanceLak", 2000000);
    // 2 000 000 − 3 500 000 = −1 500 000
    expect(res.body).toHaveProperty("remainingAdvanceLak", -1500000);
  });

  it("returns advanceAmountLak equal to the total of all advance cash record amountLak values", async () => {
    // Two records: 10 000 000 + 4 000 000 = 14 000 000
    state.advanceCashRecordRows = [
      {
        record: {
          id: 1, tripId: 10, amount: 500, currency: "USD", exchangeRate: 20000,
          amountLak: 10000000, givenById: 2, givenAt: "2025-06-01T08:00:00Z",
          note: null, createdAt: "2025-06-01T08:00:00Z",
        },
        givenByName: "Finance Manager",
      },
      {
        record: {
          id: 2, tripId: 10, amount: 200, currency: "USD", exchangeRate: 20000,
          amountLak: 4000000, givenById: 2, givenAt: "2025-06-02T08:00:00Z",
          note: "Top-up", createdAt: "2025-06-02T08:00:00Z",
        },
        givenByName: "Finance Manager",
      },
    ];
    state.categoryRows = [makeCategoryRow(1, "Meals", 20000000)];
    state.spentByCategoryRows = [{ categoryId: 1, total: 8000000 }];
    state.spentByTripRows = [{ tripId: 10, total: 8000000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    // advanceAmountLak mirrors totalAdvanceLak — it is the authoritative advance figure
    expect(res.body).toHaveProperty("advanceAmountLak", 14000000);
  });

  it("computes settlementAmount as totalSpent minus advanceAmountLak", async () => {
    // advance = 14 000 000, spent = 8 000 000  →  settlementAmount = 8 000 000 - 14 000 000 = -6 000 000
    state.advanceCashRecordRows = [
      {
        record: {
          id: 1, tripId: 10, amount: 500, currency: "USD", exchangeRate: 20000,
          amountLak: 10000000, givenById: 2, givenAt: "2025-06-01T08:00:00Z",
          note: null, createdAt: "2025-06-01T08:00:00Z",
        },
        givenByName: "Finance Manager",
      },
      {
        record: {
          id: 2, tripId: 10, amount: 200, currency: "USD", exchangeRate: 20000,
          amountLak: 4000000, givenById: 2, givenAt: "2025-06-02T08:00:00Z",
          note: "Top-up", createdAt: "2025-06-02T08:00:00Z",
        },
        givenByName: "Finance Manager",
      },
    ];
    state.categoryRows = [makeCategoryRow(1, "Meals", 20000000)];
    state.spentByCategoryRows = [{ categoryId: 1, total: 8000000 }];
    state.spentByTripRows = [{ tripId: 10, total: 8000000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    // settlementAmount = totalSpent(8 000 000) - advanceAmountLak(14 000 000) = -6 000 000
    // Negative means the employee should RETURN funds
    expect(res.body).toHaveProperty("settlementAmount", -6000000);
    expect(res.body).toHaveProperty("settlementDirection", "RETURN");
  });

  it("shows a positive settlementAmount when totalSpent exceeds the advance total", async () => {
    // advance = 2 000 000, spent = 3 500 000  →  settlementAmount = 1 500 000 (REIMBURSE)
    state.advanceCashRecordRows = [
      {
        record: {
          id: 3, tripId: 10, amount: 100, currency: "USD", exchangeRate: 20000,
          amountLak: 2000000, givenById: 2, givenAt: "2025-06-01T08:00:00Z",
          note: null, createdAt: "2025-06-01T08:00:00Z",
        },
        givenByName: "Finance Manager",
      },
    ];
    state.categoryRows = [makeCategoryRow(1, "Accommodation", 5000000)];
    state.spentByCategoryRows = [{ categoryId: 1, total: 3500000 }];
    state.spentByTripRows = [{ tripId: 10, total: 3500000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("advanceAmountLak", 2000000);
    // settlementAmount = 3 500 000 - 2 000 000 = 1 500 000
    expect(res.body).toHaveProperty("settlementAmount", 1500000);
    expect(res.body).toHaveProperty("settlementDirection", "REIMBURSE");
  });

  it("shows settlementDirection as SETTLED and settlementAmount as 0 when totalSpent equals the advance total", async () => {
    // advance = 5 000 000, spent = 5 000 000  →  settlementAmount = 0 (SETTLED)
    state.advanceCashRecordRows = [
      {
        record: {
          id: 5, tripId: 10, amount: 250, currency: "USD", exchangeRate: 20000,
          amountLak: 5000000, givenById: 2, givenAt: "2025-06-01T08:00:00Z",
          note: null, createdAt: "2025-06-01T08:00:00Z",
        },
        givenByName: "Finance Manager",
      },
    ];
    state.categoryRows = [makeCategoryRow(1, "Meals", 10000000)];
    state.spentByCategoryRows = [{ categoryId: 1, total: 5000000 }];
    state.spentByTripRows = [{ tripId: 10, total: 5000000 }];

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    // settlementAmount = totalSpent(5 000 000) - advanceAmountLak(5 000 000) = 0
    expect(res.body).toHaveProperty("settlementAmount", 0);
    expect(res.body).toHaveProperty("settlementDirection", "SETTLED");
  });

  // -------------------------------------------------------------------------
  // Stored settlement record (CLEARED trips) — nested `settlement` object
  // -------------------------------------------------------------------------
  //
  // For a CLEARED trip the summary route returns the persisted settlement
  // record, run through TripSettlementRecord.parse. The multi-currency
  // breakdown columns are Postgres numeric and serialize as STRINGS; the Zod
  // schema coerces them back to numbers. closingRate is likewise coerced and
  // fcyCode stays a string. These tests assert both the coercion and the
  // null case for a non-cleared trip.

  it("returns a populated settlement breakdown with coerced numeric fields for a CLEARED trip", async () => {
    state.tripRow = {
      ...makeTripRow(1),
      trip: { ...makeTripRow(1).trip, status: "CLEARED" },
    };
    // doublePrecision columns (actualTotalLak/advanceAmountLak/settlementAmount)
    // come back as numbers; the numeric(precision,scale) breakdown columns
    // come back as STRINGS, exercising the schema's coercion.
    state.settlementRow = {
      id: 7,
      tripId: 10,
      actualTotalLak: 12000000,
      advanceAmountLak: 14000000,
      settlementAmount: -2000000,
      settlementFormula: "actualTotalLak(12000000) - advanceAmountLak(14000000)",
      paymentMethod: "BANK_TRANSFER",
      bankReference: "TXN-001",
      paymentNote: null,
      settledById: 2,
      settledAt: "2025-06-11T10:00:00Z",
      createdAt: "2025-06-11T10:00:00Z",
      advanceUsd: "700.00",
      exchangedUsd: "650.50",
      remainingUsd: "49.50",
      advanceFcy: "23000.00",
      spentFcy: "21000.00",
      remainingFcy: "2000.00",
      returnedFcyAsUsd: "60.00",
      returnedUsd: "49.50",
      returnedFcy: "2000.00",
      fcyCode: "THB",
      closingRate: "21500.00",
      netExpenseUsd: "600.50",
    };

    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body.settlement).not.toBeNull();

    const s = res.body.settlement;
    // Numeric columns coerced from strings to numbers
    expect(s.advanceUsd).toBe(700);
    expect(s.exchangedUsd).toBe(650.5);
    expect(s.remainingUsd).toBe(49.5);
    expect(s.advanceFcy).toBe(23000);
    expect(s.spentFcy).toBe(21000);
    expect(s.remainingFcy).toBe(2000);
    expect(s.returnedUsd).toBe(49.5);
    expect(s.netExpenseUsd).toBe(600.5);
    expect(s.closingRate).toBe(21500);

    // Each coerced field is a number, not the original string
    for (const key of [
      "advanceUsd",
      "exchangedUsd",
      "remainingUsd",
      "advanceFcy",
      "spentFcy",
      "remainingFcy",
      "returnedUsd",
      "netExpenseUsd",
      "closingRate",
    ]) {
      expect(typeof s[key]).toBe("number");
    }

    // fcyCode stays a string
    expect(s.fcyCode).toBe("THB");
    expect(typeof s.fcyCode).toBe("string");

    // Core identifiers carried through
    expect(s.id).toBe(7);
    expect(s.tripId).toBe(10);
    expect(s.paymentMethod).toBe("BANK_TRANSFER");
  });

  it("returns settlement=null for a non-cleared trip with no settlement record", async () => {
    // Default beforeEach state: ACTIVE trip, settlementRow = null
    const res = await request(app).get(SUMMARY_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("settlement", null);
  });
});
