/**
 * Unit tests for the backfill-pretrip-expenses script.
 *
 * Verifies that ACTIVE trips which have pre-trip (flight/accommodation/visa)
 * budget categories with a positive allocation but NO existing pre-trip expense
 * row get their deductions generated; that trips which already carry pre-trip
 * rows are skipped (never churned); and that trips without any pre-trip budget
 * are ignored entirely.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

// Hoisted queues driving the fluent db mock, in await order.
//  - whereResults: each awaited select().from().where() (activeTrips, then cats)
//  - limitResults: each select().from().where().limit(1) (existing pre-trip row)
const { whereResults, limitResults, generateCalls } = vi.hoisted(() => ({
  whereResults: [] as unknown[],
  limitResults: [] as unknown[],
  generateCalls: [] as number[],
}));

vi.mock("@workspace/db", () => {
  const makeWhereResult = () => ({
    then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
      Promise.resolve(whereResults.shift()).then(resolve, reject),
    limit: () => Promise.resolve(limitResults.shift()),
  });
  const selectBuilder: Record<string, unknown> = {};
  selectBuilder["from"] = () => selectBuilder;
  selectBuilder["where"] = () => makeWhereResult();

  return {
    db: { select: () => selectBuilder },
    tripsTable: {},
    budgetCategoriesTable: {},
    dailyExpensesTable: {},
  };
});

vi.mock("drizzle-orm", () => ({
  and: vi.fn().mockReturnValue({}),
  eq: vi.fn().mockReturnValue({}),
  inArray: vi.fn().mockReturnValue({}),
  isNull: vi.fn().mockReturnValue({}),
}));

// Keep isPreTripCategory / PRE_TRIP_REMARK REAL; stub only the generator so the
// test exercises the real targeting logic without touching the DB.
vi.mock("@workspace/api-server/src/lib/preTripExpenseGenerator", async () => {
  const actual = await vi.importActual<
    typeof import("@workspace/api-server/src/lib/preTripExpenseGenerator")
  >("@workspace/api-server/src/lib/preTripExpenseGenerator");
  return {
    ...actual,
    generatePreTripExpenses: vi.fn(async (tripId: number) => {
      generateCalls.push(tripId);
      return 3;
    }),
  };
});

import { backfill } from "../backfill-pretrip-expenses";

const FLIGHT = "ຄ່າປີ້ຍົນໄປ-ກັບ";
const PER_DIEM = "ອັດຕາກິນຂອງພະນັກງານ";

beforeEach(() => {
  whereResults.length = 0;
  limitResults.length = 0;
  generateCalls.length = 0;
  vi.clearAllMocks();
});

describe("backfill()", () => {
  it("generates deductions for a trip missing them, skips one that has them, ignores non-pre-trip trips", async () => {
    // activeTrips
    whereResults.push([{ id: 1 }, { id: 2 }, { id: 3 }]);
    // trip 1 cats — has flight budget, no existing row → backfilled
    whereResults.push([{ categoryName: FLIGHT, allocatedAmount: "100" }]);
    // trip 2 cats — has flight budget, existing row → skipped
    whereResults.push([{ categoryName: FLIGHT, allocatedAmount: "100" }]);
    // trip 3 cats — only per-diem budget → ignored (no existing lookup)
    whereResults.push([{ categoryName: PER_DIEM, allocatedAmount: "100" }]);

    // existing-row lookups: trip 1 none, trip 2 has one
    limitResults.push([]);
    limitResults.push([{ id: 99 }]);

    const result = await backfill();

    expect(generateCalls).toEqual([1]);
    expect(result.tripsScanned).toBe(2);
    expect(result.tripsBackfilled).toBe(1);
    expect(result.rowsInserted).toBe(3);
  });

  it("ignores pre-trip categories whose allocation is zero", async () => {
    whereResults.push([{ id: 5 }]);
    whereResults.push([{ categoryName: FLIGHT, allocatedAmount: "0" }]);

    const result = await backfill();

    expect(generateCalls).toEqual([]);
    expect(result.tripsScanned).toBe(0);
    expect(result.tripsBackfilled).toBe(0);
    expect(result.rowsInserted).toBe(0);
  });
});
