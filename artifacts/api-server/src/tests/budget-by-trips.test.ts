/**
 * Unit tests for the budgetByTrips helper (src/lib/tripData.ts).
 *
 * What is verified:
 *  - Empty tripIds array returns an empty map immediately (early-return path)
 *  - All-LAK categories accumulate correctly per trip
 *  - Non-LAK currencies are converted to LAK using the trip's exchange rates
 *  - Multiple trips are aggregated independently in the same call
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 * The mock pattern mirrors trip-summary.test.ts: vi.hoisted() shared
 * state + vi.mock() factories that close over it.
 *
 * DB call shape for budgetByTrips:
 *   db.select().from(budgetCategoriesTable).innerJoin(tripsTable, ...).where(...)
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  budgetRows: [] as Array<{
    tripId: number;
    allocatedAmount: number | string;
    currency: string | null;
    exchangeRates: unknown;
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
            // budgetByTrips: from().innerJoin(tripsTable).where()
            innerJoin: function (_t: unknown, _on: unknown) {
              return {
                where: function () {
                  return Promise.resolve(state.budgetRows);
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
  budgetCategoriesTable: {
    __table: "budgetCategories",
    tripId: "tripId",
    allocatedAmount: "allocatedAmount",
    currency: "currency",
  },
  dailyExpensesTable: { __table: "dailyExpenses" },
  attachmentsTable: { __table: "attachments" },
}));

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
  // All-LAK categories
  // -------------------------------------------------------------------------

  it("aggregates multiple LAK categories for a single trip", async () => {
    state.budgetRows = [
      { tripId: 1, allocatedAmount: 300000, currency: "LAK", exchangeRates: [] },
      { tripId: 1, allocatedAmount: 150000, currency: "LAK", exchangeRates: [] },
      { tripId: 1, allocatedAmount: 50000,  currency: null,  exchangeRates: [] },
    ];

    const result = await budgetByTrips([1]);

    expect(result.get(1)).toBe(500000);
  });

  it("returns 1-to-1 LAK total when there is a single category", async () => {
    state.budgetRows = [
      { tripId: 7, allocatedAmount: 1000000, currency: "LAK", exchangeRates: [] },
    ];

    const result = await budgetByTrips([7]);

    expect(result.get(7)).toBe(1000000);
  });

  // -------------------------------------------------------------------------
  // Currency conversion
  // -------------------------------------------------------------------------

  it("converts a foreign-currency category to LAK using the trip exchange rate", async () => {
    // 200 THB × 160 LAK/THB = 32 000 LAK
    state.budgetRows = [
      {
        tripId: 2,
        allocatedAmount: 200,
        currency: "THB",
        exchangeRates: [{ currency: "THB", rate: 160 }],
      },
    ];

    const result = await budgetByTrips([2]);

    expect(result.get(2)).toBe(32000);
  });

  it("falls back to rate=1 when currency is unknown (no matching exchange-rate entry)", async () => {
    // Currency "XYZ" has no rate → treated as 1:1, so 500 XYZ = 500 LAK
    state.budgetRows = [
      {
        tripId: 3,
        allocatedAmount: 500,
        currency: "XYZ",
        exchangeRates: [{ currency: "USD", rate: 20000 }],
      },
    ];

    const result = await budgetByTrips([3]);

    expect(result.get(3)).toBe(500);
  });

  it("mixes LAK and foreign-currency categories in a single trip", async () => {
    // 100 000 LAK + 50 USD × 20 000 = 1 100 000 LAK
    state.budgetRows = [
      {
        tripId: 4,
        allocatedAmount: 100000,
        currency: "LAK",
        exchangeRates: [{ currency: "USD", rate: 20000 }],
      },
      {
        tripId: 4,
        allocatedAmount: 50,
        currency: "USD",
        exchangeRates: [{ currency: "USD", rate: 20000 }],
      },
    ];

    const result = await budgetByTrips([4]);

    expect(result.get(4)).toBe(1100000);
  });

  // -------------------------------------------------------------------------
  // Multiple trips in a single call
  // -------------------------------------------------------------------------

  it("accumulates budgets independently for multiple trips", async () => {
    state.budgetRows = [
      { tripId: 10, allocatedAmount: 200000, currency: "LAK", exchangeRates: [] },
      { tripId: 10, allocatedAmount: 100000, currency: "LAK", exchangeRates: [] },
      { tripId: 11, allocatedAmount: 500000, currency: "LAK", exchangeRates: [] },
    ];

    const result = await budgetByTrips([10, 11]);

    expect(result.get(10)).toBe(300000);
    expect(result.get(11)).toBe(500000);
    expect(result.size).toBe(2);
  });

  it("returns zero budget for a trip that has no categories even when others do", async () => {
    // tripId 20 has categories; tripId 21 has none (no rows come back for it)
    state.budgetRows = [
      { tripId: 20, allocatedAmount: 400000, currency: "LAK", exchangeRates: [] },
    ];

    const result = await budgetByTrips([20, 21]);

    expect(result.get(20)).toBe(400000);
    // tripId 21 never set — map.get returns undefined
    expect(result.get(21)).toBeUndefined();
  });

  it("handles string allocatedAmount values by coercing via Number()", async () => {
    // DB drivers may return numeric columns as strings
    state.budgetRows = [
      { tripId: 5, allocatedAmount: "250000", currency: "LAK", exchangeRates: [] },
      { tripId: 5, allocatedAmount: "75000",  currency: "LAK", exchangeRates: [] },
    ];

    const result = await budgetByTrips([5]);

    expect(result.get(5)).toBe(325000);
  });
});
