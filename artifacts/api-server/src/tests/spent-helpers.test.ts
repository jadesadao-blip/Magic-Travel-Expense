/**
 * Unit tests for the spentByTrips and spentByCategories helpers
 * (src/lib/tripData.ts).
 *
 * What is verified:
 *
 * spentByTrips
 *  - Empty tripIds array returns an empty map immediately (early-return path)
 *  - Single trip with one row accumulates correctly
 *  - Multiple trips are accumulated independently in the same call
 *
 * spentByCategories
 *  - No matching rows returns an empty map
 *  - Single category row is stored correctly
 *  - Multiple categories are stored independently
 *  - Rows with null categoryId are skipped
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 * The mock pattern mirrors budget-by-trips.test.ts: vi.hoisted() shared
 * state + vi.mock() factories that close over it.
 *
 * DB call shape for both helpers:
 *   db.select({...})
 *     .from(dailyExpensesTable)
 *     .where(...)
 *     .groupBy(...)
 *   → resolves to state.expenseRows
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  expenseRows: [] as Array<{
    tripId?: number;
    categoryId?: number | null;
    total: number | string;
  }>,
}));

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: (..._args: unknown[]) => ({ __op: "eq" }),
    inArray: (..._args: unknown[]) => ({ __op: "inArray" }),
    sql: actual.sql,
  };
});

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            where: function (_cond: unknown) {
              return {
                groupBy: function (..._cols: unknown[]) {
                  return Promise.resolve(state.expenseRows);
                },
              };
            },
          };
        },
      };
    },
  },
  tripsTable: { __table: "trips" },
  usersTable: { __table: "users" },
  budgetCategoriesTable: { __table: "budgetCategories" },
  dailyExpensesTable: {
    __table: "dailyExpenses",
    tripId: "tripId",
    categoryId: "categoryId",
    amountLak: "amountLak",
  },
  attachmentsTable: { __table: "attachments" },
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
} satisfies DbMockModule));

// ---------------------------------------------------------------------------
// Import the functions under test AFTER all mocks are in place
// ---------------------------------------------------------------------------

import { spentByTrips, spentByCategories } from "../lib/tripData";

// ---------------------------------------------------------------------------
// spentByTrips
// ---------------------------------------------------------------------------

describe("spentByTrips", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.expenseRows = [];
  });

  it("returns an empty map immediately when tripIds is empty", async () => {
    const result = await spentByTrips([]);

    expect(result).toBeInstanceOf(Map);
    expect(result.size).toBe(0);
  });

  it("stores the total for a single trip", async () => {
    state.expenseRows = [{ tripId: 1, total: 500000 }];

    const result = await spentByTrips([1]);

    expect(result.get(1)).toBe(500000);
    expect(result.size).toBe(1);
  });

  it("accumulates totals independently for multiple trips", async () => {
    state.expenseRows = [
      { tripId: 10, total: 300000 },
      { tripId: 11, total: 750000 },
    ];

    const result = await spentByTrips([10, 11]);

    expect(result.get(10)).toBe(300000);
    expect(result.get(11)).toBe(750000);
    expect(result.size).toBe(2);
  });

  it("returns undefined for a trip that has no expense rows", async () => {
    state.expenseRows = [{ tripId: 5, total: 100000 }];

    const result = await spentByTrips([5, 6]);

    expect(result.get(5)).toBe(100000);
    expect(result.get(6)).toBeUndefined();
  });

  it("coerces string total values via Number()", async () => {
    state.expenseRows = [{ tripId: 3, total: "200000" }];

    const result = await spentByTrips([3]);

    expect(result.get(3)).toBe(200000);
  });
});

// ---------------------------------------------------------------------------
// spentByCategories
// ---------------------------------------------------------------------------

describe("spentByCategories", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.expenseRows = [];
  });

  it("returns an empty map when there are no expense rows", async () => {
    const result = await spentByCategories(1);

    expect(result).toBeInstanceOf(Map);
    expect(result.size).toBe(0);
  });

  it("stores the total for a single category", async () => {
    state.expenseRows = [{ categoryId: 42, total: 180000 }];

    const result = await spentByCategories(1);

    expect(result.get(42)).toBe(180000);
    expect(result.size).toBe(1);
  });

  it("stores totals independently for multiple categories", async () => {
    state.expenseRows = [
      { categoryId: 10, total: 400000 },
      { categoryId: 20, total: 150000 },
      { categoryId: 30, total: 250000 },
    ];

    const result = await spentByCategories(7);

    expect(result.get(10)).toBe(400000);
    expect(result.get(20)).toBe(150000);
    expect(result.get(30)).toBe(250000);
    expect(result.size).toBe(3);
  });

  it("skips rows where categoryId is null", async () => {
    state.expenseRows = [
      { categoryId: 5, total: 100000 },
      { categoryId: null, total: 999999 },
    ];

    const result = await spentByCategories(2);

    expect(result.get(5)).toBe(100000);
    expect(result.size).toBe(1);
  });

  it("skips all rows when every categoryId is null", async () => {
    state.expenseRows = [
      { categoryId: null, total: 50000 },
      { categoryId: null, total: 75000 },
    ];

    const result = await spentByCategories(3);

    expect(result.size).toBe(0);
  });

  it("coerces string total values via Number()", async () => {
    state.expenseRows = [{ categoryId: 8, total: "320000" }];

    const result = await spentByCategories(4);

    expect(result.get(8)).toBe(320000);
  });
});
