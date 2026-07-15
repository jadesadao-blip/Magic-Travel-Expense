/**
 * Unit tests for the backfill-orphaned-expense-category script.
 *
 * Verifies that orphaned MANUAL expenses (category_id null after the old
 * delete-first plan-edit bug) are re-pointed to the trip's single top-level
 * reserve category ("ເງິນແຮ"), and that trips with zero or multiple reserve
 * candidates are skipped and reported — never guessed at.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted queues that drive the fluent db mock, in await order.
//  - selectDistinctResults: orphanTrips (selectDistinct().from().where())
//  - whereResults: each awaited select().from().where() — per trip: orphans
//    first, then budget categories
//  - updateSetCalls: captures the .set() payload of every update
// ---------------------------------------------------------------------------
const { selectDistinctResults, whereResults, updateSetCalls } = vi.hoisted(
  () => ({
    selectDistinctResults: [] as unknown[],
    whereResults: [] as unknown[],
    updateSetCalls: [] as unknown[],
  }),
);

vi.mock("@workspace/db", () => {
  const makeWhereResult = () => ({
    then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
      Promise.resolve(whereResults.shift()).then(resolve, reject),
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
  };
});

import { backfill } from "../backfill-orphaned-expense-category";

beforeEach(() => {
  selectDistinctResults.length = 0;
  whereResults.length = 0;
  updateSetCalls.length = 0;
});

describe("backfill-orphaned-expense-category", () => {
  it("re-points orphans to the single top-level reserve category", async () => {
    selectDistinctResults.push([{ tripId: 1 }]);
    // Trip 1: two orphans, then categories with exactly one ເງິນແຮ row.
    whereResults.push([{ id: 101 }, { id: 102 }]);
    whereResults.push([
      { id: 7, categoryName: "ຄ່າປີ້ຍົນໄປ-ກັບ" },
      { id: 8, categoryName: "ເງິນແຮ" },
      { id: 9, categoryName: "V. ຄ່າອື່ນໆ" }, // sub-category — not a competing target
    ]);

    const result = await backfill();

    expect(result.tripsHealed).toBe(1);
    expect(result.rowsRepointed).toBe(2);
    expect(result.skipped).toHaveLength(0);
    expect(updateSetCalls).toEqual([{ categoryId: 8 }, { categoryId: 8 }]);
  });

  it("skips a trip with NO reserve category (reported, no writes)", async () => {
    selectDistinctResults.push([{ tripId: 2 }]);
    whereResults.push([{ id: 201 }]);
    whereResults.push([{ id: 7, categoryName: "ຄ່າທີ່ພັກ" }]);

    const result = await backfill();

    expect(result.tripsHealed).toBe(0);
    expect(result.rowsRepointed).toBe(0);
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0]).toMatchObject({ tripId: 2, orphanCount: 1 });
    expect(updateSetCalls).toHaveLength(0);
  });

  it("skips a trip with only V.-prefixed reserve sub-categories", async () => {
    selectDistinctResults.push([{ tripId: 3 }]);
    whereResults.push([{ id: 301 }]);
    whereResults.push([{ id: 7, categoryName: "V. ຄ່າອື່ນໆ" }]);

    const result = await backfill();

    expect(result.tripsHealed).toBe(0);
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0].reason).toContain("V.");
    expect(updateSetCalls).toHaveLength(0);
  });

  it("skips a trip with MULTIPLE top-level reserve rows (ambiguous)", async () => {
    selectDistinctResults.push([{ tripId: 4 }]);
    whereResults.push([{ id: 401 }]);
    whereResults.push([
      { id: 7, categoryName: "ເງິນແຮ" },
      { id: 8, categoryName: "ເງິນແຮ" },
    ]);

    const result = await backfill();

    expect(result.tripsHealed).toBe(0);
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0].reason).toContain("ambiguous");
    expect(updateSetCalls).toHaveLength(0);
  });

  it("converges: no orphan trips → no work", async () => {
    selectDistinctResults.push([]);
    const result = await backfill();
    expect(result.tripsScanned).toBe(0);
    expect(result.tripsHealed).toBe(0);
    expect(updateSetCalls).toHaveLength(0);
  });
});
