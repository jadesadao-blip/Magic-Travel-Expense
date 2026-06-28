/**
 * Unit tests for the backfill-budget-row-participant-id script.
 *
 * Verifies that existing per-person budget rows whose participant_user_id is
 * still null get stamped with the owning participant's user id (resolved from
 * the row's sub_item name against the trip's participant snapshot, using the
 * same buildParticipantUserIdResolver the plan-time path uses), and that shared
 * / ambiguous / guest rows correctly stay null.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted queues that drive the fluent db mock, in await order.
//  - selectDistinctResults: affectedTrips (selectDistinct().from().where())
//  - whereResults: each awaited select().from().where() (budget rows), in order
//  - limitResults: each select().from().where().limit() (trip participant row)
//  - updateSetCalls: captures the .set() payload of every update
// ---------------------------------------------------------------------------
const { selectDistinctResults, whereResults, limitResults, updateSetCalls } =
  vi.hoisted(() => ({
    selectDistinctResults: [] as unknown[],
    whereResults: [] as unknown[],
    limitResults: [] as unknown[],
    updateSetCalls: [] as unknown[],
  }));

vi.mock("@workspace/db", () => {
  const makeWhereResult = () => ({
    // Awaited directly (budget rows).
    then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
      Promise.resolve(whereResults.shift()).then(resolve, reject),
    // Chained for the trip participant lookup.
    limit: () => Promise.resolve(limitResults.shift()),
  });
  const selectBuilder: Record<string, unknown> = {};
  selectBuilder["from"] = () => selectBuilder;
  selectBuilder["where"] = () => makeWhereResult();

  const selectDistinctBuilder: Record<string, unknown> = {};
  selectDistinctBuilder["from"] = () => selectDistinctBuilder;
  selectDistinctBuilder["where"] = () => ({
    then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
      Promise.resolve(selectDistinctResults.shift()).then(resolve, reject),
  });

  const updateBuilder: Record<string, unknown> = {};
  updateBuilder["set"] = (arg: unknown) => {
    updateSetCalls.push(arg);
    return updateBuilder;
  };
  updateBuilder["where"] = () => Promise.resolve(undefined);

  return {
    db: {
      selectDistinct: () => selectDistinctBuilder,
      select: () => selectBuilder,
      update: () => updateBuilder,
    },
    budgetCategoriesTable: {},
    tripsTable: {},
  };
});

vi.mock("drizzle-orm", () => ({
  and: vi.fn().mockReturnValue({}),
  eq: vi.fn().mockReturnValue({}),
  isNull: vi.fn().mockReturnValue({}),
  isNotNull: vi.fn().mockReturnValue({}),
}));

// Imported AFTER the mocks. buildParticipantUserIdResolver is the REAL helper —
// we want to exercise the actual matching/normalization the plan path uses.
import { backfill } from "../backfill-budget-row-participant-id";

beforeEach(() => {
  selectDistinctResults.length = 0;
  whereResults.length = 0;
  limitResults.length = 0;
  updateSetCalls.length = 0;
});

describe("backfill()", () => {
  it("stamps a null per-person budget row with its traveller's user id", async () => {
    selectDistinctResults.push([{ tripId: 1 }]);
    limitResults.push([
      {
        participants: [
          { userId: 100, userName: "Alice" },
          { userId: 101, userName: "Bob" },
        ],
      },
    ]);
    // budget rows still null with sub-items
    whereResults.push([
      { id: 10, subItem: "Alice" },
      { id: 11, subItem: "Bob" },
    ]);

    const result = await backfill();

    expect(result.rowsExamined).toBe(2);
    expect(result.rowsStamped).toBe(2);
    expect(result.rowsLeftNull).toBe(0);
    expect(result.tripsProcessed).toBe(1);
    expect(updateSetCalls).toEqual([
      { participantUserId: 100 },
      { participantUserId: 101 },
    ]);
  });

  it("matches a sub-item carrying the ' · 70%' female-rate marker", async () => {
    selectDistinctResults.push([{ tripId: 2 }]);
    limitResults.push([{ participants: [{ userId: 200, userName: "Alice" }] }]);
    whereResults.push([{ id: 20, subItem: "Alice · 70%" }]);

    const result = await backfill();

    expect(result.rowsStamped).toBe(1);
    expect(updateSetCalls).toEqual([{ participantUserId: 200 }]);
  });

  it("is rename-proof source: stamps the id so future renames cannot misroute", async () => {
    // The participant snapshot already reflects the (new) name on the row.
    selectDistinctResults.push([{ tripId: 3 }]);
    limitResults.push([{ participants: [{ userId: 300, userName: "Renamed Name" }] }]);
    whereResults.push([{ id: 30, subItem: "Renamed Name" }]);

    const result = await backfill();

    expect(result.rowsStamped).toBe(1);
    expect(updateSetCalls).toEqual([{ participantUserId: 300 }]);
  });

  it("leaves shared accommodation rows null (no single participant match)", async () => {
    selectDistinctResults.push([{ tripId: 4 }]);
    limitResults.push([
      {
        participants: [
          { userId: 400, userName: "Alice" },
          { userId: 401, userName: "Bob" },
        ],
      },
    ]);
    whereResults.push([{ id: 40, subItem: "Alice, Bob" }]);

    const result = await backfill();

    expect(result.rowsStamped).toBe(0);
    expect(result.rowsLeftNull).toBe(1);
    expect(updateSetCalls).toHaveLength(0);
  });

  it("leaves ambiguous duplicate-name rows null", async () => {
    selectDistinctResults.push([{ tripId: 5 }]);
    limitResults.push([
      {
        participants: [
          { userId: 500, userName: "Alice" },
          { userId: 501, userName: "Alice" },
        ],
      },
    ]);
    whereResults.push([{ id: 50, subItem: "Alice" }]);

    const result = await backfill();

    expect(result.rowsStamped).toBe(0);
    expect(result.rowsLeftNull).toBe(1);
    expect(updateSetCalls).toHaveLength(0);
  });

  it("leaves a sub-item with no matching participant null (guest / section header)", async () => {
    selectDistinctResults.push([{ tripId: 6 }]);
    limitResults.push([{ participants: [{ userId: 600, userName: "Alice" }] }]);
    whereResults.push([
      { id: 60, subItem: "I. Section Header" },
      { id: 61, subItem: "External Guest" },
    ]);

    const result = await backfill();

    expect(result.rowsStamped).toBe(0);
    expect(result.rowsLeftNull).toBe(2);
    expect(updateSetCalls).toHaveLength(0);
  });

  it("is idempotent: a second run over already-null shared rows writes nothing", async () => {
    selectDistinctResults.push([{ tripId: 7 }]);
    limitResults.push([{ participants: [{ userId: 700, userName: "Alice" }] }]);
    whereResults.push([{ id: 70, subItem: "Alice, Bob" }]);

    const result = await backfill();

    expect(result.rowsStamped).toBe(0);
    expect(updateSetCalls).toHaveLength(0);
  });

  it("returns all-zero counts when no trips have un-stamped rows", async () => {
    selectDistinctResults.push([]);

    const result = await backfill();

    expect(result.tripsProcessed).toBe(0);
    expect(result.rowsExamined).toBe(0);
    expect(result.rowsStamped).toBe(0);
    expect(result.rowsLeftNull).toBe(0);
  });
});
