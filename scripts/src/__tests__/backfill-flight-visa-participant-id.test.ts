/**
 * Unit tests for the backfill-flight-visa-participant-id script.
 *
 * Verifies that per-person FLIGHT (section I, ຄ່າປີ້ຍົນ) and VISA (section IV,
 * ວີຊ່າ) budget rows whose participant_user_id is still null get stamped with the
 * owning participant's user id (resolved from the row's sub_item name against the
 * trip's participant snapshot, using the same buildParticipantUserIdResolver the
 * plan-time path uses); that non-flight/visa rows are ignored; and that rows that
 * cannot be confidently matched are REPORTED (not guessed at) and left null.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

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

// Imported AFTER the mocks. buildParticipantUserIdResolver and sectionIndexOf are
// the REAL helpers — we want to exercise the actual matching/section mapping the
// app uses.
import { backfill } from "../backfill-flight-visa-participant-id";

// Canonical section titles (so the test stays honest if the markers ever change).
const FLIGHT = "ຄ່າປີ້ຍົນໄປ-ກັບ";
const VISA = "ຄ່າວີຊ່າ";
const PER_DIEM = "ອັດຕາກິນຂອງພະນັກງານ";

beforeEach(() => {
  selectDistinctResults.length = 0;
  whereResults.length = 0;
  limitResults.length = 0;
  updateSetCalls.length = 0;
});

describe("backfill()", () => {
  it("stamps null flight and visa rows with each traveller's user id", async () => {
    selectDistinctResults.push([{ tripId: 1 }]);
    limitResults.push([
      {
        participants: [
          { userId: 100, userName: "Alice" },
          { userId: 101, userName: "Bob" },
        ],
      },
    ]);
    whereResults.push([
      { id: 10, categoryName: FLIGHT, subItem: "Alice" },
      { id: 11, categoryName: VISA, subItem: "Bob" },
    ]);

    const result = await backfill();

    expect(result.rowsExamined).toBe(2);
    expect(result.rowsStamped).toBe(2);
    expect(result.unmatched).toHaveLength(0);
    expect(result.tripsProcessed).toBe(1);
    expect(updateSetCalls).toEqual([
      { participantUserId: 100 },
      { participantUserId: 101 },
    ]);
  });

  it("ignores non-flight/visa rows (per-diem) even when null", async () => {
    selectDistinctResults.push([{ tripId: 2 }]);
    limitResults.push([{ participants: [{ userId: 200, userName: "Alice" }] }]);
    whereResults.push([
      { id: 20, categoryName: PER_DIEM, subItem: "Alice" },
      { id: 21, categoryName: FLIGHT, subItem: "Alice" },
    ]);

    const result = await backfill();

    // Only the flight row is examined/stamped; the per-diem row is skipped.
    expect(result.rowsExamined).toBe(1);
    expect(result.rowsStamped).toBe(1);
    expect(updateSetCalls).toEqual([{ participantUserId: 200 }]);
  });

  it("matches a sub-item carrying the ' · 70%' female-rate marker", async () => {
    selectDistinctResults.push([{ tripId: 3 }]);
    limitResults.push([{ participants: [{ userId: 300, userName: "Alice" }] }]);
    whereResults.push([{ id: 30, categoryName: FLIGHT, subItem: "Alice · 70%" }]);

    const result = await backfill();

    expect(result.rowsStamped).toBe(1);
    expect(updateSetCalls).toEqual([{ participantUserId: 300 }]);
  });

  it("reports (does not guess) a shared/ambiguous flight row and leaves it null", async () => {
    selectDistinctResults.push([{ tripId: 4 }]);
    limitResults.push([
      {
        participants: [
          { userId: 400, userName: "Alice" },
          { userId: 401, userName: "Bob" },
        ],
      },
    ]);
    whereResults.push([
      { id: 40, categoryName: VISA, subItem: "Alice, Bob" },
    ]);

    const result = await backfill();

    expect(result.rowsStamped).toBe(0);
    expect(updateSetCalls).toHaveLength(0);
    expect(result.unmatched).toHaveLength(1);
    expect(result.unmatched[0]).toMatchObject({
      tripId: 4,
      rowId: 40,
      categoryName: VISA,
      subItem: "Alice, Bob",
    });
  });

  it("reports a duplicate-name ambiguous flight row and leaves it null", async () => {
    selectDistinctResults.push([{ tripId: 5 }]);
    limitResults.push([
      {
        participants: [
          { userId: 500, userName: "Alice" },
          { userId: 501, userName: "Alice" },
        ],
      },
    ]);
    whereResults.push([{ id: 50, categoryName: FLIGHT, subItem: "Alice" }]);

    const result = await backfill();

    expect(result.rowsStamped).toBe(0);
    expect(result.unmatched).toHaveLength(1);
    expect(updateSetCalls).toHaveLength(0);
  });

  it("reports a flight row whose sub-item matches no participant (guest)", async () => {
    selectDistinctResults.push([{ tripId: 6 }]);
    limitResults.push([{ participants: [{ userId: 600, userName: "Alice" }] }]);
    whereResults.push([{ id: 60, categoryName: VISA, subItem: "External Guest" }]);

    const result = await backfill();

    expect(result.rowsStamped).toBe(0);
    expect(result.unmatched).toHaveLength(1);
    expect(updateSetCalls).toHaveLength(0);
  });

  it("is idempotent: a re-run over an unmatchable shared row writes nothing", async () => {
    selectDistinctResults.push([{ tripId: 7 }]);
    limitResults.push([{ participants: [{ userId: 700, userName: "Alice" }] }]);
    whereResults.push([{ id: 70, categoryName: FLIGHT, subItem: "Alice, Bob" }]);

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
    expect(result.unmatched).toHaveLength(0);
  });
});
