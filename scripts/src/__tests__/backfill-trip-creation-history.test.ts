/**
 * Unit tests for the backfill-trip-creation-history script.
 *
 * Verifies that:
 * - Trips returned by the "no history rows" query each get one creation row
 *   inserted with fromStatus === toStatus, the owner as changedBy, and the
 *   trip's createdAt as the row timestamp.
 * - Trips whose insert throws are counted as failed without aborting the rest.
 * - Zero matching trips → zero inserts.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockSelectWhere, mockInsertValues } = vi.hoisted(() => ({
  mockSelectWhere: vi.fn(),
  mockInsertValues: vi.fn(),
}));

vi.mock("@workspace/db", () => {
  const selectChain: Record<string, unknown> = {};
  selectChain["from"] = () => selectChain;
  selectChain["innerJoin"] = () => selectChain;
  selectChain["where"] = mockSelectWhere;

  return {
    db: {
      select: () => selectChain,
      insert: () => ({ values: mockInsertValues }),
    },
    tripsTable: {},
    tripStatusHistoryTable: {},
    usersTable: {},
  };
});

vi.mock("drizzle-orm", () => ({
  eq: vi.fn().mockReturnValue({}),
  notExists: vi.fn().mockReturnValue({}),
}));

import { backfill } from "../backfill-trip-creation-history";

const createdAt = new Date("2025-03-01T04:00:00Z");

const tripRow = (overrides: Partial<Record<string, unknown>> = {}) => ({
  tripId: 1,
  status: "ACTIVE",
  createdAt,
  ownerId: 42,
  ownerName: "Somchai K",
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  mockInsertValues.mockResolvedValue(undefined);
});

describe("backfill-trip-creation-history", () => {
  it("inserts a creation row per history-less trip with the correct shape", async () => {
    mockSelectWhere.mockResolvedValue([
      tripRow(),
      tripRow({ tripId: 2, status: "DRAFT", ownerId: 7, ownerName: "Noy" }),
    ]);

    const result = await backfill();

    expect(result).toEqual({ found: 2, inserted: 2, failed: 0 });
    expect(mockInsertValues).toHaveBeenCalledTimes(2);
    expect(mockInsertValues).toHaveBeenNthCalledWith(1, {
      tripId: 1,
      fromStatus: "ACTIVE",
      toStatus: "ACTIVE",
      changedById: 42,
      changedByName: "Somchai K",
      note: null,
      createdAt,
    });
    expect(mockInsertValues).toHaveBeenNthCalledWith(2, {
      tripId: 2,
      fromStatus: "DRAFT",
      toStatus: "DRAFT",
      changedById: 7,
      changedByName: "Noy",
      note: null,
      createdAt,
    });
  });

  it("counts insert failures without aborting remaining trips", async () => {
    mockSelectWhere.mockResolvedValue([
      tripRow(),
      tripRow({ tripId: 2 }),
      tripRow({ tripId: 3 }),
    ]);
    mockInsertValues
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(undefined);

    const result = await backfill();

    expect(result).toEqual({ found: 3, inserted: 2, failed: 1 });
    expect(mockInsertValues).toHaveBeenCalledTimes(3);
  });

  it("does nothing when every trip already has history rows", async () => {
    mockSelectWhere.mockResolvedValue([]);

    const result = await backfill();

    expect(result).toEqual({ found: 0, inserted: 0, failed: 0 });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
});
