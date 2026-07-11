/**
 * Unit tests for the budgetByTrips helper (src/lib/tripData.ts).
 *
 * What is verified:
 *  - Empty tripIds array returns an empty map immediately (early-return path)
 *  - All-LAK categories accumulate correctly per trip
 *  - Non-LAK currencies convert to LAK using the frozen rateSnapshot stored on
 *    the budget_categories row (not the live trip exchange rates)
 *  - Multiple trips are aggregated independently in the same call
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 * The mock pattern mirrors trip-summary.test.ts: vi.hoisted() shared
 * state + vi.mock() factories that close over it.
 *
 * DB call shape for budgetByTrips (post-Fix-1):
 *   db.select({tripId,allocatedAmount,rateSnapshot})
 *     .from(budgetCategoriesTable)
 *     .where(inArray(...))
 *   — no innerJoin needed; exchange rate is frozen on the row.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  budgetRows: [] as Array<{
    tripId: number;
    allocatedAmount: number | string;
    rateSnapshot: number | null | undefined;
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
  };
});

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            // budgetByTrips: from().where() — returns rows directly (no innerJoin)
            where: function () {
              return Promise.resolve(state.budgetRows);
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
    tripId: "tripId",
    allocatedAmount: "allocatedAmount",
    rateSnapshot: "rateSnapshot",
  },
  dailyExpensesTable: { __table: "dailyExpenses" },
  activitiesTable: {},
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
  externalExchangesTable: {},
} satisfies DbMockModule));

// ---------------------------------------------------------------------------
// Import the function under test AFTER all mocks are in place
// ---------------------------------------------------------------------------

import { budgetByTrips } from "../lib/tripData";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("budgetByTrips", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.budgetRows = [];
  });

  // -------------------------------------------------------------------------
  // Early-return path
  // -------------------------------------------------------------------------

  it("returns an empty map immediately when tripIds is empty", async () => {
    const result = await budgetByTrips([]);

    expect(result).toBeInstanceOf(Map);
    expect(result.size).toBe(0);
  });

  // -------------------------------------------------------------------------
  // All-LAK categories (rateSnapshot = 1)
  // -------------------------------------------------------------------------

  it("aggregates multiple LAK categories for a single trip", async () => {
    state.budgetRows = [
      { tripId: 1, allocatedAmount: 300000, rateSnapshot: 1 },
      { tripId: 1, allocatedAmount: 150000, rateSnapshot: 1 },
      { tripId: 1, allocatedAmount: 50000,  rateSnapshot: 1 },
    ];

    const result = await budgetByTrips([1]);

    expect(result.get(1)).toBe(500000);
  });

  it("returns 1-to-1 LAK total when there is a single category", async () => {
    state.budgetRows = [
      { tripId: 7, allocatedAmount: 1000000, rateSnapshot: 1 },
    ];

    const result = await budgetByTrips([7]);

    expect(result.get(7)).toBe(1000000);
  });

  // -------------------------------------------------------------------------
  // Currency conversion via frozen rateSnapshot
  // -------------------------------------------------------------------------

  it("converts a foreign-currency category to LAK using the frozen rateSnapshot", async () => {
    // 200 THB × rateSnapshot 160 LAK/THB = 32 000 LAK
    state.budgetRows = [
      { tripId: 2, allocatedAmount: 200, rateSnapshot: 160 },
    ];

    const result = await budgetByTrips([2]);

    expect(result.get(2)).toBe(32000);
  });

  it("falls back to rate=1 when rateSnapshot is null or undefined", async () => {
    // rateSnapshot missing → treated as 1:1, so 500 = 500 LAK
    state.budgetRows = [
      { tripId: 3, allocatedAmount: 500, rateSnapshot: null },
    ];

    const result = await budgetByTrips([3]);

    expect(result.get(3)).toBe(500);
  });

  it("mixes LAK and foreign-currency categories in a single trip", async () => {
    // 100 000 LAK (rate 1) + 50 USD (rate 20 000) = 1 100 000 LAK
    state.budgetRows = [
      { tripId: 4, allocatedAmount: 100000, rateSnapshot: 1 },
      { tripId: 4, allocatedAmount: 50,     rateSnapshot: 20000 },
    ];

    const result = await budgetByTrips([4]);

    expect(result.get(4)).toBe(1100000);
  });

  // -------------------------------------------------------------------------
  // Multiple trips in a single call
  // -------------------------------------------------------------------------

  it("accumulates budgets independently for multiple trips", async () => {
    state.budgetRows = [
      { tripId: 10, allocatedAmount: 200000, rateSnapshot: 1 },
      { tripId: 10, allocatedAmount: 100000, rateSnapshot: 1 },
      { tripId: 11, allocatedAmount: 500000, rateSnapshot: 1 },
    ];

    const result = await budgetByTrips([10, 11]);

    expect(result.get(10)).toBe(300000);
    expect(result.get(11)).toBe(500000);
    expect(result.size).toBe(2);
  });

  it("returns zero budget for a trip that has no categories even when others do", async () => {
    // tripId 20 has categories; tripId 21 has none (no rows come back for it)
    state.budgetRows = [
      { tripId: 20, allocatedAmount: 400000, rateSnapshot: 1 },
    ];

    const result = await budgetByTrips([20, 21]);

    expect(result.get(20)).toBe(400000);
    // tripId 21 never set — map.get returns undefined
    expect(result.get(21)).toBeUndefined();
  });

  it("handles string allocatedAmount values by coercing via Number()", async () => {
    // DB drivers may return numeric columns as strings
    state.budgetRows = [
      { tripId: 5, allocatedAmount: "250000", rateSnapshot: 1 },
      { tripId: 5, allocatedAmount: "75000",  rateSnapshot: 1 },
    ];

    const result = await budgetByTrips([5]);

    expect(result.get(5)).toBe(325000);
  });

  // -------------------------------------------------------------------------
  // Malformed float8 values — NaN / Infinity must not poison the total
  // -------------------------------------------------------------------------

  it("treats a NaN allocatedAmount as 0 so the trip total stays finite", async () => {
    state.budgetRows = [
      { tripId: 30, allocatedAmount: Number.NaN, rateSnapshot: 1 },
      { tripId: 30, allocatedAmount: 200000,     rateSnapshot: 1 },
    ];

    const result = await budgetByTrips([30]);

    expect(result.get(30)).toBe(200000);
    expect(Number.isFinite(result.get(30)!)).toBe(true);
  });

  it("treats an Infinity allocatedAmount as 0 so the trip total stays finite", async () => {
    state.budgetRows = [
      { tripId: 31, allocatedAmount: Number.POSITIVE_INFINITY, rateSnapshot: 1 },
      { tripId: 31, allocatedAmount: 100000,                   rateSnapshot: 1 },
    ];

    const result = await budgetByTrips([31]);

    expect(result.get(31)).toBe(100000);
    expect(Number.isFinite(result.get(31)!)).toBe(true);
  });

  it("treats a NaN rateSnapshot as 0 contribution so the trip total stays finite", async () => {
    state.budgetRows = [
      { tripId: 32, allocatedAmount: 50000, rateSnapshot: Number.NaN },
      { tripId: 32, allocatedAmount: 80000, rateSnapshot: 1 },
    ];

    const result = await budgetByTrips([32]);

    // NaN rate row contributes 0; valid row contributes 80 000
    expect(result.get(32)).toBe(80000);
    expect(Number.isFinite(result.get(32)!)).toBe(true);
  });

  it("treats an Infinity rateSnapshot as 0 contribution so the trip total stays finite", async () => {
    state.budgetRows = [
      { tripId: 33, allocatedAmount: 50, rateSnapshot: Number.POSITIVE_INFINITY },
      { tripId: 33, allocatedAmount: 150000, rateSnapshot: 1 },
    ];

    const result = await budgetByTrips([33]);

    expect(result.get(33)).toBe(150000);
    expect(Number.isFinite(result.get(33)!)).toBe(true);
  });
});
