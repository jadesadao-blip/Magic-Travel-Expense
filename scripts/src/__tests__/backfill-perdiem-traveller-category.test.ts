/**
 * Unit tests for the backfill-perdiem-traveller-category script.
 *
 * Verifies that each auto-generated per-diem expense is re-stamped onto the
 * per-person budget row belonging to ITS OWN traveller (matched by
 * participant_user_id -> name -> budget row sub_item, using the same
 * normalization the generator applies), and that rows which cannot be matched
 * (guest with null participant_user_id, deleted user, renamed traveller, no
 * per-diem budget category) are REPORTED rather than silently moved.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted queues that drive the fluent db mock, in await order.
//  - selectDistinctResults: affectedTrips (selectDistinct().from().where())
//  - whereResults: each awaited select().from().where() (perDiemRows / expenses
//    / orphanRows), in call order
//  - limitResults: each select().from().where().limit() (the trip participant row)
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
    // Awaited directly (perDiemRows / expenses / orphanRows).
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
    dailyExpensesTable: {},
    tripsTable: {},
  };
});

vi.mock("drizzle-orm", () => ({
  and: vi.fn().mockReturnValue({}),
  eq: vi.fn().mockReturnValue({}),
  ilike: vi.fn().mockReturnValue({}),
  isNull: vi.fn().mockReturnValue({}),
}));

// Imported AFTER the mocks. normalizePerDiemName + participantNameMap are the
// REAL helpers — we want to exercise the actual matching/normalization.
import { backfill } from "../backfill-perdiem-traveller-category";

const PER_DIEM = "II. ອັດຕາກິນ";

beforeEach(() => {
  selectDistinctResults.length = 0;
  whereResults.length = 0;
  limitResults.length = 0;
  updateSetCalls.length = 0;
});

describe("backfill()", () => {
  it("re-points a mis-stamped per-diem row onto its own traveller's budget row", async () => {
    selectDistinctResults.push([{ tripId: 1 }]);
    // perDiemRows
    whereResults.push([
      { id: 10, subItem: "Alice", categoryName: PER_DIEM },
      { id: 11, subItem: "Bob", categoryName: PER_DIEM },
    ]);
    // tripRow (via .limit)
    limitResults.push([
      {
        participants: [
          { userId: 100, userName: "Alice" },
          { userId: 101, userName: "Bob" },
        ],
      },
    ]);
    // expenses: both mis-stamped onto row 10
    whereResults.push([
      { id: 1000, categoryId: 10, participantUserId: 100 }, // already correct
      { id: 1001, categoryId: 10, participantUserId: 101 }, // → must move to row 11
    ]);

    const result = await backfill();

    expect(result.rowsExamined).toBe(2);
    expect(result.rowsUpdated).toBe(1);
    expect(result.rowsAlreadyCorrect).toBe(1);
    expect(result.unmatched).toHaveLength(0);
    expect(updateSetCalls).toEqual([{ categoryId: 11 }]);
  });

  it("matches names that carry the ' · 70%' female-rate marker on the budget row", async () => {
    selectDistinctResults.push([{ tripId: 2 }]);
    whereResults.push([
      { id: 20, subItem: "Alice · 70%", categoryName: PER_DIEM },
      { id: 21, subItem: "Bob", categoryName: PER_DIEM },
    ]);
    limitResults.push([
      { participants: [{ userId: 200, userName: "Alice" }] },
    ]);
    whereResults.push([{ id: 2000, categoryId: 21, participantUserId: 200 }]);

    const result = await backfill();

    expect(result.rowsUpdated).toBe(1);
    expect(result.unmatched).toHaveLength(0);
    expect(updateSetCalls).toEqual([{ categoryId: 20 }]);
  });

  it("reports (does not move) a guest expense with null participant_user_id", async () => {
    selectDistinctResults.push([{ tripId: 3 }]);
    whereResults.push([{ id: 30, subItem: "Alice", categoryName: PER_DIEM }, { id: 31, subItem: "Bob", categoryName: PER_DIEM }]);
    limitResults.push([{ participants: [{ userId: 300, userName: "Alice" }] }]);
    whereResults.push([{ id: 3000, categoryId: 30, participantUserId: null }]);

    const result = await backfill();

    expect(result.rowsUpdated).toBe(0);
    expect(updateSetCalls).toHaveLength(0);
    expect(result.unmatched).toHaveLength(1);
    expect(result.unmatched[0].reason).toContain("no participant_user_id");
  });

  it("reports a participant_user_id missing from the trip snapshot (deleted user)", async () => {
    selectDistinctResults.push([{ tripId: 4 }]);
    whereResults.push([{ id: 40, subItem: "Alice", categoryName: PER_DIEM }, { id: 41, subItem: "Bob", categoryName: PER_DIEM }]);
    limitResults.push([{ participants: [{ userId: 400, userName: "Alice" }] }]);
    whereResults.push([{ id: 4000, categoryId: 40, participantUserId: 999 }]);

    const result = await backfill();

    expect(result.rowsUpdated).toBe(0);
    expect(result.unmatched).toHaveLength(1);
    expect(result.unmatched[0].reason).toContain("not found in trip participant snapshot");
  });

  it("reports a traveller whose name matches no budget row (renamed / label drift)", async () => {
    selectDistinctResults.push([{ tripId: 5 }]);
    whereResults.push([{ id: 50, subItem: "Alice", categoryName: PER_DIEM }, { id: 51, subItem: "Bob", categoryName: PER_DIEM }]);
    limitResults.push([{ participants: [{ userId: 500, userName: "Charlie" }] }]);
    whereResults.push([{ id: 5000, categoryId: 50, participantUserId: 500 }]);

    const result = await backfill();

    expect(result.rowsUpdated).toBe(0);
    expect(result.unmatched).toHaveLength(1);
    expect(result.unmatched[0].resolvedName).toBe("Charlie");
    expect(result.unmatched[0].reason).toContain("no per-diem budget row matches");
  });

  it("reports every auto per-diem row when the trip has no per-diem budget category", async () => {
    selectDistinctResults.push([{ tripId: 6 }]);
    // perDiemRows empty → orphan branch
    whereResults.push([]);
    // orphanRows
    whereResults.push([
      { id: 6000, participantUserId: 600 },
      { id: 6001, participantUserId: null },
    ]);

    const result = await backfill();

    expect(result.rowsExamined).toBe(2);
    expect(result.rowsUpdated).toBe(0);
    expect(result.unmatched).toHaveLength(2);
    expect(result.unmatched.every((u) => u.reason.includes("no per-diem budget category"))).toBe(true);
  });

  it("is idempotent: rows already on the correct budget row are left untouched", async () => {
    selectDistinctResults.push([{ tripId: 7 }]);
    whereResults.push([
      { id: 70, subItem: "Alice", categoryName: PER_DIEM },
      { id: 71, subItem: "Bob", categoryName: PER_DIEM },
    ]);
    limitResults.push([
      { participants: [{ userId: 700, userName: "Alice" }, { userId: 701, userName: "Bob" }] },
    ]);
    whereResults.push([
      { id: 7000, categoryId: 70, participantUserId: 700 },
      { id: 7001, categoryId: 71, participantUserId: 701 },
    ]);

    const result = await backfill();

    expect(result.rowsUpdated).toBe(0);
    expect(result.rowsAlreadyCorrect).toBe(2);
    expect(updateSetCalls).toHaveLength(0);
    expect(result.unmatched).toHaveLength(0);
  });

  it("returns all-zero counts when no trips have auto per-diem expenses", async () => {
    selectDistinctResults.push([]);

    const result = await backfill();

    expect(result.tripsProcessed).toBe(0);
    expect(result.rowsExamined).toBe(0);
    expect(result.rowsUpdated).toBe(0);
    expect(result.unmatched).toHaveLength(0);
  });
});
