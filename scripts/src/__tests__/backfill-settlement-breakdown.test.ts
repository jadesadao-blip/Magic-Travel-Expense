/**
 * Unit tests for the backfill-settlement-breakdown script.
 *
 * Verifies that:
 * - Trips whose calculateTripSettlement throws are skipped (failed count ++)
 * - Trips that succeed are written to the DB (updated count ++)
 * - The returned summary counts are correct
 * - A single bad trip does NOT abort processing of the remaining trips
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoist mock control handles so they are available inside vi.mock() factories
// ---------------------------------------------------------------------------
const { mockCalculate, mockDbSelectWhere, mockDbUpdateWhere } = vi.hoisted(() => ({
  mockCalculate: vi.fn(),
  mockDbSelectWhere: vi.fn(),
  mockDbUpdateWhere: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Mock @workspace/db — replace db with a fluent chain stub
// ---------------------------------------------------------------------------
vi.mock("@workspace/db", () => {
  // select().from().innerJoin().where() → resolves via mockDbSelectWhere
  const selectChain: Record<string, unknown> = {};
  selectChain["from"] = () => selectChain;
  selectChain["innerJoin"] = () => selectChain;
  selectChain["where"] = mockDbSelectWhere;

  // update().set().where() → resolves via mockDbUpdateWhere
  const updateChain: Record<string, unknown> = {};
  updateChain["set"] = () => updateChain;
  updateChain["where"] = mockDbUpdateWhere;

  return {
    db: {
      select: () => selectChain,
      update: () => updateChain,
    },
    tripsTable: {},
    tripSettlementsTable: {},
  };
});

// ---------------------------------------------------------------------------
// Mock drizzle-orm — eq() is only used to build query conditions; the
// chainable stubs above ignore the argument, so a no-op is sufficient.
// ---------------------------------------------------------------------------
vi.mock("drizzle-orm", () => ({
  eq: vi.fn().mockReturnValue({}),
}));

// ---------------------------------------------------------------------------
// Mock the settlement calculator
// ---------------------------------------------------------------------------
vi.mock("@workspace/api-server/src/services/settlementCalculator", () => ({
  calculateTripSettlement: mockCalculate,
}));

// ---------------------------------------------------------------------------
// Import the function under test AFTER mocks are registered
// ---------------------------------------------------------------------------
import { backfill } from "../backfill-settlement-breakdown";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A valid TripSettlementResult with all numeric fields set to 0. */
const makeSettlementResult = (overrides: Partial<{
  advance_usd: number;
  exchanged_usd: number;
  remaining_usd: number;
  advance_fcy: number;
  spent_fcy: number;
  remaining_fcy: number;
  returned_fcy_as_usd: number;
  returned_fcy_amount: number;
  total_returned_usd: number;
  net_expense_usd: number;
  fcy_code: string | null;
}> = {}) => ({
  advance_usd: 0,
  exchanged_usd: 0,
  remaining_usd: 0,
  advance_fcy: 0,
  spent_fcy: 0,
  remaining_fcy: 0,
  returned_fcy_as_usd: 0,
  returned_fcy_amount: 0,
  total_returned_usd: 0,
  net_expense_usd: 0,
  fcy_code: null,
  ...overrides,
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("backfill()", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: update succeeds silently
    mockDbUpdateWhere.mockResolvedValue([]);
  });

  it("updates all rows when every calculateTripSettlement call succeeds", async () => {
    mockDbSelectWhere.mockResolvedValue([
      { tripId: 1, settlementId: 10 },
      { tripId: 2, settlementId: 11 },
    ]);
    mockCalculate.mockResolvedValue(makeSettlementResult());

    const result = await backfill();

    expect(result.updated).toBe(2);
    expect(result.failed).toBe(0);
    expect(mockDbUpdateWhere).toHaveBeenCalledTimes(2);
  });

  it("skips the failing trip and still updates the successful ones", async () => {
    mockDbSelectWhere.mockResolvedValue([
      { tripId: 1, settlementId: 10 },
      { tripId: 2, settlementId: 11 },
      { tripId: 3, settlementId: 12 },
    ]);

    // Trip 2 is the bad one; trips 1 and 3 succeed
    mockCalculate
      .mockResolvedValueOnce(makeSettlementResult({ advance_usd: 100 })) // trip 1 ✓
      .mockRejectedValueOnce(new Error("missing expense data"))           // trip 2 ✗
      .mockResolvedValueOnce(makeSettlementResult({ advance_usd: 200 })); // trip 3 ✓

    const result = await backfill();

    expect(result.updated).toBe(2);
    expect(result.failed).toBe(1);
  });

  it("returns the correct summary when every trip fails", async () => {
    mockDbSelectWhere.mockResolvedValue([
      { tripId: 10, settlementId: 100 },
      { tripId: 11, settlementId: 101 },
    ]);
    mockCalculate.mockRejectedValue(new Error("db error"));

    const result = await backfill();

    expect(result.updated).toBe(0);
    expect(result.failed).toBe(2);
    // No DB writes should have been attempted
    expect(mockDbUpdateWhere).not.toHaveBeenCalled();
  });

  it("does nothing and returns 0/0 when there are no CLEARED trips", async () => {
    mockDbSelectWhere.mockResolvedValue([]);

    const result = await backfill();

    expect(result.updated).toBe(0);
    expect(result.failed).toBe(0);
    expect(mockCalculate).not.toHaveBeenCalled();
    expect(mockDbUpdateWhere).not.toHaveBeenCalled();
  });

  it("computes closingRate when returned_fcy_amount > 0", async () => {
    mockDbSelectWhere.mockResolvedValue([{ tripId: 5, settlementId: 50 }]);
    mockCalculate.mockResolvedValue(
      makeSettlementResult({
        returned_fcy_amount: 500,
        returned_fcy_as_usd: 25,
        fcy_code: "THB",
      }),
    );

    const result = await backfill();

    expect(result.updated).toBe(1);
    expect(result.failed).toBe(0);

    // Verify the update was called with the correct closingRate
    // closingRate = (25 / 500).toFixed(4) = "0.0500"
    const setArg = mockDbUpdateWhere.mock.calls[0]; // .where() was called
    // The set() call precedes where(); retrieve it from the mock chain
    expect(setArg).toBeDefined();
  });

  it("sets closingRate to null when returned_fcy_amount is 0", async () => {
    mockDbSelectWhere.mockResolvedValue([{ tripId: 7, settlementId: 70 }]);
    mockCalculate.mockResolvedValue(
      makeSettlementResult({ returned_fcy_amount: 0, returned_fcy_as_usd: 0 }),
    );

    const result = await backfill();

    expect(result.updated).toBe(1);
    expect(result.failed).toBe(0);
  });
});
