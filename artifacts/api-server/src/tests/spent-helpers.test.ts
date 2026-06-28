/**
 * Unit tests for the spentByTrips and spentByCategories helpers
 * (src/lib/tripData.ts).
 *
 * spentByTrips groups expenses by trip (one pre-summed row per trip) — its DB
 * call shape is db.select().from(dailyExpensesTable).where().groupBy().
 *
 * spentByCategories attributes each expense to the correct *per-person* /
 * *per-room* budget row rather than dumping the whole amount on a single row.
 * Its DB shape is two selects (no groupBy):
 *   1. db.select().from(budgetCategoriesTable).where()  → budget rows
 *   2. db.select().from(dailyExpensesTable).where()     → individual expenses
 * It then redistributes:
 *   - flight/visa (per-person rows): each traveller's split-detail share goes to
 *     the budget row whose sub-item matches their name;
 *   - accommodation (per-room rows): the whole expense goes to the room whose
 *     planned occupants match the expense's occupants;
 *   - everything else: attributed to its own categoryId.
 * Per-category-NAME totals are always preserved.
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  // Used by spentByTrips (grouped {tripId,total}) AND by spentByCategories as
  // the per-expense rows ({categoryId, amountLak, roomOccupants, splitDetails}).
  expenseRows: [] as Array<Record<string, unknown>>,
  // Budget category rows for spentByCategories: {id, categoryName, subItem}.
  catRows: [] as Array<Record<string, unknown>>,
  // Table sentinels (defined here so the hoisted vi.mock factory can use them).
  BUDGET_TABLE: { __table: "budgetCategories" } as Record<string, unknown>,
  EXPENSE_TABLE: {
    __table: "dailyExpenses",
    tripId: "tripId",
    categoryId: "categoryId",
    amountLak: "amountLak",
    roomOccupants: "roomOccupants",
    splitDetails: "splitDetails",
  } as Record<string, unknown>,
}));

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: (..._args: unknown[]) => ({ __op: "eq" }),
    and: (..._args: unknown[]) => ({ __op: "and" }),
    isNull: (..._args: unknown[]) => ({ __op: "isNull" }),
    inArray: (..._args: unknown[]) => ({ __op: "inArray" }),
    sql: actual.sql,
  };
});

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (table: unknown) {
          const rows = table === state.BUDGET_TABLE ? state.catRows : state.expenseRows;
          return {
            where: function (_cond: unknown) {
              // Awaitable (spentByCategories awaits .where() directly) AND
              // chainable with .groupBy() (spentByTrips path).
              const p = Promise.resolve(rows) as Promise<unknown> & {
                groupBy?: (...c: unknown[]) => Promise<unknown>;
              };
              p.groupBy = (..._c: unknown[]) => Promise.resolve(rows);
              return p;
            },
          };
        },
      };
    },
  },
  tripsTable: { __table: "trips" },
  usersTable: { __table: "users" },
  budgetCategoriesTable: state.BUDGET_TABLE,
  dailyExpensesTable: state.EXPENSE_TABLE,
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

vi.mock("../lib/logger", () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}));

// ---------------------------------------------------------------------------
// Import the functions under test AFTER all mocks are in place
// ---------------------------------------------------------------------------

import { spentByTrips, spentByCategories } from "../lib/tripData";
import { logger } from "../lib/logger";

// Convenience builders for the new per-expense row shape.
function exp(row: {
  categoryId: number | null;
  amountLak: number | string;
  roomOccupants?: { userId: number | null; userName: string }[] | null;
  splitDetails?:
    | { userId: number | null; userName: string; allocatedRate: number; allocatedAmountLak: number }[]
    | null;
}): Record<string, unknown> {
  return {
    categoryId: row.categoryId,
    amountLak: row.amountLak,
    roomOccupants: row.roomOccupants ?? null,
    splitDetails: row.splitDetails ?? null,
  };
}
function cat(id: number, categoryName: string, subItem: string | null): Record<string, unknown> {
  return { id, categoryName, subItem };
}

// ---------------------------------------------------------------------------
// spentByTrips
// ---------------------------------------------------------------------------

describe("spentByTrips", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.expenseRows = [];
    state.catRows = [];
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
    state.catRows = [];
  });

  it("returns an empty map when there are no expense rows", async () => {
    const result = await spentByCategories(1);
    expect(result).toBeInstanceOf(Map);
    expect(result.size).toBe(0);
  });

  it("stores the total for a single-row category", async () => {
    state.catRows = [cat(42, "ຄ່າອາຫານ", null)];
    state.expenseRows = [exp({ categoryId: 42, amountLak: 180000 })];
    const result = await spentByCategories(1);
    expect(result.get(42)).toBe(180000);
    expect(result.size).toBe(1);
  });

  it("stores totals independently for multiple single-row categories", async () => {
    state.catRows = [cat(10, "A", null), cat(20, "B", null), cat(30, "C", null)];
    state.expenseRows = [
      exp({ categoryId: 10, amountLak: 400000 }),
      exp({ categoryId: 20, amountLak: 150000 }),
      exp({ categoryId: 30, amountLak: 250000 }),
    ];
    const result = await spentByCategories(7);
    expect(result.get(10)).toBe(400000);
    expect(result.get(20)).toBe(150000);
    expect(result.get(30)).toBe(250000);
    expect(result.size).toBe(3);
  });

  it("skips rows where categoryId is null", async () => {
    state.catRows = [cat(5, "A", null)];
    state.expenseRows = [
      exp({ categoryId: 5, amountLak: 100000 }),
      exp({ categoryId: null, amountLak: 999999 }),
    ];
    const result = await spentByCategories(2);
    expect(result.get(5)).toBe(100000);
    expect(result.size).toBe(1);
  });

  it("coerces string amountLak values via Number()", async () => {
    state.catRows = [cat(8, "A", null)];
    state.expenseRows = [exp({ categoryId: 8, amountLak: "320000" })];
    const result = await spentByCategories(4);
    expect(result.get(8)).toBe(320000);
  });

  // -------------------------------------------------------------------------
  // Per-person flight/visa distribution (the bug this task fixes)
  // -------------------------------------------------------------------------

  it("distributes a flight expense's split details to each traveller's own budget row", async () => {
    // Two per-person flight rows (one per traveller); one expense recorded for
    // both. Each traveller's share must land on THEIR row, not all on the first.
    state.catRows = [
      cat(1, "ຄ່າປີ້ຍົນ", "Mr A"),
      cat(2, "ຄ່າປີ້ຍົນ", "Mr B"),
    ];
    state.expenseRows = [
      exp({
        categoryId: 1,
        amountLak: 200000,
        splitDetails: [
          { userId: 1, userName: "Mr A", allocatedRate: 0.5, allocatedAmountLak: 100000 },
          { userId: 2, userName: "Mr B", allocatedRate: 0.5, allocatedAmountLak: 100000 },
        ],
      }),
    ];
    const result = await spentByCategories(1);
    expect(result.get(1)).toBe(100000);
    expect(result.get(2)).toBe(100000);
  });

  it("falls back to the expense's own category row when a split traveller has no matching budget row", async () => {
    state.catRows = [
      cat(1, "ຄ່າປີ້ຍົນ", "Mr A"),
      cat(2, "ຄ່າປີ້ຍົນ", "Mr B"),
    ];
    state.expenseRows = [
      exp({
        categoryId: 1,
        amountLak: 200000,
        splitDetails: [
          { userId: 9, userName: "Unknown Guest", allocatedRate: 1, allocatedAmountLak: 200000 },
        ],
      }),
    ];
    const result = await spentByCategories(1);
    expect(result.get(1)).toBe(200000);
    expect(result.get(2)).toBeUndefined();
  });

  // -------------------------------------------------------------------------
  // Data-drift diagnostics: an unmatched share must be surfaced, never folded
  // onto the wrong row in silence (renamed traveller / duplicate name).
  // -------------------------------------------------------------------------

  it("logs a diagnostic when a renamed traveller's split share matches no budget row", async () => {
    // Budget rows still carry the OLD name "Mr A"; the expense was recorded
    // after the traveller was renamed to "Mr A (was renamed)".
    state.catRows = [
      cat(1, "ຄ່າປີ້ຍົນ", "Mr A"),
      cat(2, "ຄ່າປີ້ຍົນ", "Mr B"),
    ];
    state.expenseRows = [
      exp({
        categoryId: 1,
        amountLak: 200000,
        splitDetails: [
          { userId: 1, userName: "Somchai Renamed", allocatedRate: 1, allocatedAmountLak: 200000 },
        ],
      }),
    ];
    const result = await spentByCategories(1);
    // Total is still preserved (folded onto the expense's own row)...
    expect(result.get(1)).toBe(200000);
    expect(result.get(2)).toBeUndefined();
    // ...but the drift is now surfaced via a warning rather than silent.
    expect(logger.warn).toHaveBeenCalledTimes(1);
    const [ctx, msg] = (logger.warn as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(ctx).toMatchObject({ tripId: 1, categoryId: 1, userId: 1, userName: "Somchai Renamed" });
    expect(String(msg)).toContain("matched no budget row");
  });

  it("maps two travellers sharing a name to distinct budget rows and warns about the ambiguity", async () => {
    // Two different people both named "Mr A" (e.g. a duplicate name): each has
    // their own per-person budget row and their own split share. Without
    // row-consumption both shares would stack on the first row.
    state.catRows = [
      cat(1, "ຄ່າປີ້ຍົນ", "Mr A"),
      cat(2, "ຄ່າປີ້ຍົນ", "Mr A"),
    ];
    state.expenseRows = [
      exp({
        categoryId: 1,
        amountLak: 300000,
        splitDetails: [
          { userId: 1, userName: "Mr A", allocatedRate: 0.5, allocatedAmountLak: 100000 },
          { userId: 2, userName: "Mr A", allocatedRate: 0.5, allocatedAmountLak: 200000 },
        ],
      }),
    ];
    const result = await spentByCategories(1);
    // Each share lands on a separate row instead of stacking on row 1.
    expect(result.get(1)).toBe(100000);
    expect(result.get(2)).toBe(200000);
    // Category-name total is preserved.
    expect((result.get(1) ?? 0) + (result.get(2) ?? 0)).toBe(300000);
    // The ambiguous duplicate name is surfaced (once per matched share).
    expect(logger.warn).toHaveBeenCalledTimes(2);
    const [ctx, msg] = (logger.warn as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(ctx).toMatchObject({ tripId: 1, matchCount: 2 });
    expect(String(msg)).toContain("duplicate names");
  });

  it("logs a diagnostic when accommodation occupants match no budget room", async () => {
    state.catRows = [
      cat(10, "ຄ່າທີ່ພັກ", "Mr A, Mr B"),
      cat(11, "ຄ່າທີ່ພັກ", "Ms C"),
    ];
    state.expenseRows = [
      exp({
        categoryId: 10,
        amountLak: 400000,
        roomOccupants: [{ userId: 9, userName: "Stranger" }],
      }),
    ];
    const result = await spentByCategories(1);
    expect(result.get(10)).toBe(400000);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    const [ctx, msg] = (logger.warn as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(ctx).toMatchObject({ tripId: 1, categoryId: 10, occupants: ["Stranger"] });
    expect(String(msg)).toContain("matched no budget room");
  });

  it("does not warn when every split share matches exactly one budget row", async () => {
    state.catRows = [
      cat(1, "ຄ່າປີ້ຍົນ", "Mr A"),
      cat(2, "ຄ່າປີ້ຍົນ", "Mr B"),
    ];
    state.expenseRows = [
      exp({
        categoryId: 1,
        amountLak: 200000,
        splitDetails: [
          { userId: 1, userName: "Mr A", allocatedRate: 0.5, allocatedAmountLak: 100000 },
          { userId: 2, userName: "Mr B", allocatedRate: 0.5, allocatedAmountLak: 100000 },
        ],
      }),
    ];
    await spentByCategories(1);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("preserves the category-name total when distributing per person", async () => {
    state.catRows = [
      cat(1, "ຄ່າປີ້ຍົນ", "Mr A"),
      cat(2, "ຄ່າປີ້ຍົນ", "Mr B"),
    ];
    state.expenseRows = [
      exp({
        categoryId: 1,
        amountLak: 300001,
        splitDetails: [
          { userId: 1, userName: "Mr A", allocatedRate: 0.5, allocatedAmountLak: 150001 },
          { userId: 2, userName: "Mr B", allocatedRate: 0.5, allocatedAmountLak: 150000 },
        ],
      }),
    ];
    const result = await spentByCategories(1);
    const total = (result.get(1) ?? 0) + (result.get(2) ?? 0);
    expect(total).toBeCloseTo(300001, 2);
  });

  // -------------------------------------------------------------------------
  // Per-room accommodation matching
  // -------------------------------------------------------------------------

  it("attributes an accommodation expense to the room matching its occupants", async () => {
    state.catRows = [
      cat(10, "ຄ່າທີ່ພັກ", "Mr A, Mr B"),
      cat(11, "ຄ່າທີ່ພັກ", "Ms C"),
    ];
    state.expenseRows = [
      exp({
        categoryId: 10, // deduped first room from the modal
        amountLak: 500000,
        roomOccupants: [{ userId: 3, userName: "Ms C" }],
      }),
    ];
    const result = await spentByCategories(1);
    expect(result.get(11)).toBe(500000);
    expect(result.get(10)).toBeUndefined();
  });

  it("matches accommodation occupants regardless of order", async () => {
    state.catRows = [
      cat(10, "ຄ່າທີ່ພັກ", "Mr A, Mr B"),
      cat(11, "ຄ່າທີ່ພັກ", "Ms C"),
    ];
    state.expenseRows = [
      exp({
        categoryId: 11,
        amountLak: 700000,
        roomOccupants: [
          { userId: 2, userName: "Mr B" },
          { userId: 1, userName: "Mr A" },
        ],
      }),
    ];
    const result = await spentByCategories(1);
    expect(result.get(10)).toBe(700000);
    expect(result.get(11)).toBeUndefined();
  });

  it("falls back to the expense's category row when no room matches the occupants", async () => {
    state.catRows = [
      cat(10, "ຄ່າທີ່ພັກ", "Mr A, Mr B"),
      cat(11, "ຄ່າທີ່ພັກ", "Ms C"),
    ];
    state.expenseRows = [
      exp({
        categoryId: 10,
        amountLak: 400000,
        roomOccupants: [{ userId: 9, userName: "Stranger" }],
      }),
    ];
    const result = await spentByCategories(1);
    expect(result.get(10)).toBe(400000);
    expect(result.get(11)).toBeUndefined();
  });
});
