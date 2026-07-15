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
  // the per-expense rows ({categoryId, amountLak, roomOccupants, splitDetails,
  // participantUserId}).
  expenseRows: [] as Array<Record<string, unknown>>,
  // Budget category rows for spentByCategories:
  // {id, categoryName, subItem, participantUserId}. participantUserId is the
  // stable per-traveller owner stamped at plan time; legacy rows leave it null.
  catRows: [] as Array<Record<string, unknown>>,
  // Trip participant snapshot ({userId, userName}) used by spentByCategories to
  // resolve auto per-diem expenses to their traveller's budget row.
  tripParticipants: [] as Array<Record<string, unknown>>,
  // Table sentinels (defined here so the hoisted vi.mock factory can use them).
  BUDGET_TABLE: { __table: "budgetCategories" } as Record<string, unknown>,
  TRIPS_TABLE: { __table: "trips" } as Record<string, unknown>,
  EXPENSE_TABLE: {
    __table: "dailyExpenses",
    tripId: "tripId",
    categoryId: "categoryId",
    amountLak: "amountLak",
    roomOccupants: "roomOccupants",
    splitDetails: "splitDetails",
    participantUserId: "participantUserId",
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
          const rows =
            table === state.BUDGET_TABLE
              ? state.catRows
              : table === state.TRIPS_TABLE
                ? [{ participants: state.tripParticipants }]
                : state.expenseRows;
          return {
            where: function (_cond: unknown) {
              // Awaitable (spentByCategories awaits .where() directly),
              // chainable with .groupBy() (spentByTrips path) AND with
              // .limit() (the trips participants lookup).
              const p = Promise.resolve(rows) as Promise<unknown> & {
                groupBy?: (...c: unknown[]) => Promise<unknown>;
                limit?: (n: number) => Promise<unknown>;
              };
              p.groupBy = (..._c: unknown[]) => Promise.resolve(rows);
              p.limit = (_n: number) => Promise.resolve(rows);
              return p;
            },
          };
        },
      };
    },
  },
  tripsTable: state.TRIPS_TABLE,
  usersTable: { __table: "users" },
  budgetCategoriesTable: state.BUDGET_TABLE,
  dailyExpensesTable: state.EXPENSE_TABLE,
  attachmentsTable: { __table: "attachments" },
  activitiesTable: {},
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
  participantUserId?: number | null;
}): Record<string, unknown> {
  return {
    categoryId: row.categoryId,
    amountLak: row.amountLak,
    roomOccupants: row.roomOccupants ?? null,
    splitDetails: row.splitDetails ?? null,
    participantUserId: row.participantUserId ?? null,
  };
}
function cat(
  id: number,
  categoryName: string,
  subItem: string | null,
  participantUserId: number | null = null,
): Record<string, unknown> {
  return { id, categoryName, subItem, participantUserId };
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

  // A doublePrecision column can hold 'NaN'/'Infinity' in Postgres; a SUM over
  // such a row comes back as NaN/Infinity. The total must degrade to a finite 0
  // rather than poisoning the trip's totalSpent (and the summary balance).
  it("degrades a NaN total to 0 instead of returning NaN", async () => {
    state.expenseRows = [{ tripId: 5, total: Number.NaN }];
    const result = await spentByTrips([5]);
    expect(result.get(5)).toBe(0);
    expect(Number.isFinite(result.get(5)!)).toBe(true);
  });

  it("degrades an Infinity total to 0 instead of returning Infinity", async () => {
    state.expenseRows = [{ tripId: 6, total: Number.POSITIVE_INFINITY }];
    const result = await spentByTrips([6]);
    expect(result.get(6)).toBe(0);
    expect(Number.isFinite(result.get(6)!)).toBe(true);
  });

  it("degrades a null/empty total to 0", async () => {
    state.expenseRows = [
      { tripId: 7, total: null },
      { tripId: 8, total: "" },
    ];
    const result = await spentByTrips([7, 8]);
    expect(result.get(7)).toBe(0);
    expect(result.get(8)).toBe(0);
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
    state.tripParticipants = [];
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

  it("skips rows where categoryId is null when no reserve category exists", async () => {
    state.catRows = [cat(5, "A", null)];
    state.expenseRows = [
      exp({ categoryId: 5, amountLak: 100000 }),
      exp({ categoryId: null, amountLak: 999999 }),
    ];
    const result = await spentByCategories(2);
    expect(result.get(5)).toBe(100000);
    expect(result.size).toBe(1);
  });

  // Uncategorized expenses (orphaned by a legacy plan-edit FK SET NULL) are
  // spent from the cash on hand, i.e. the reserve — fold them onto the reserve
  // row instead of silently dropping them from the category table.
  it("folds null-categoryId rows into the reserve (ເງິນແຮ) category", async () => {
    state.catRows = [cat(5, "A", null), cat(9, "ເງິນແຮ", null)];
    state.expenseRows = [
      exp({ categoryId: 5, amountLak: 100000 }),
      exp({ categoryId: 9, amountLak: 50000 }),
      exp({ categoryId: null, amountLak: 999999 }),
      exp({ categoryId: null, amountLak: 1 }),
    ];
    const result = await spentByCategories(2);
    expect(result.get(5)).toBe(100000);
    expect(result.get(9)).toBe(50000 + 999999 + 1);
    expect(result.size).toBe(2);
  });

  it('folds null-categoryId rows into a "V." prefixed reserve category', async () => {
    state.catRows = [cat(3, "V. ເງິນສຳຮອງ", null)];
    state.expenseRows = [
      exp({ categoryId: null, amountLak: 250000 }),
    ];
    const result = await spentByCategories(2);
    expect(result.get(3)).toBe(250000);
  });

  it("coerces string amountLak values via Number()", async () => {
    state.catRows = [cat(8, "A", null)];
    state.expenseRows = [exp({ categoryId: 8, amountLak: "320000" })];
    const result = await spentByCategories(4);
    expect(result.get(8)).toBe(320000);
  });

  // A malformed amountLak (NaN/Infinity in a doublePrecision column, or a
  // null/empty string) must not poison the category total. The good rows still
  // sum correctly and the bad row contributes a finite 0.
  it("degrades NaN/Infinity/null amountLak to 0 without poisoning the category total", async () => {
    state.catRows = [cat(8, "A", null)];
    state.expenseRows = [
      exp({ categoryId: 8, amountLak: 100000 }),
      exp({ categoryId: 8, amountLak: Number.NaN }),
      exp({ categoryId: 8, amountLak: Number.POSITIVE_INFINITY }),
      exp({ categoryId: 8, amountLak: null as unknown as number }),
      exp({ categoryId: 8, amountLak: "" }),
    ];
    const result = await spentByCategories(4);
    expect(result.get(8)).toBe(100000);
    expect(Number.isFinite(result.get(8)!)).toBe(true);
  });

  it("degrades a malformed split share to 0 while preserving the other shares", async () => {
    state.catRows = [
      cat(1, "ຄ່າປີ້ຍົນ", "Mr A"),
      cat(2, "ຄ່າປີ້ຍົນ", "Mr B"),
    ];
    state.expenseRows = [
      exp({
        categoryId: 1,
        amountLak: 100000,
        splitDetails: [
          { userId: 1, userName: "Mr A", allocatedRate: 0.5, allocatedAmountLak: Number.NaN },
          { userId: 2, userName: "Mr B", allocatedRate: 0.5, allocatedAmountLak: 100000 },
        ],
      }),
    ];
    const result = await spentByCategories(1);
    expect(result.get(1)).toBe(0);
    expect(result.get(2)).toBe(100000);
    expect(Number.isFinite(result.get(1)!)).toBe(true);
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

  it("keeps a renamed traveller's flight split on their own row via participant_user_id with no warning", async () => {
    // Budget rows carry the stable participant_user_id (stamped at plan time)
    // but their sub-item name snapshot is the OLD name "Mr A". The expense was
    // recorded after the traveller was renamed, so its split share carries the
    // NEW name "Somchai Renamed" — name-only matching would miss the row and
    // warn, but the stable userId match lands it on the right row silently.
    state.catRows = [
      cat(1, "ຄ່າປີ້ຍົນ", "Mr A", 1),
      cat(2, "ຄ່າປີ້ຍົນ", "Mr B", 2),
    ];
    state.expenseRows = [
      exp({
        categoryId: 1,
        amountLak: 200000,
        splitDetails: [
          { userId: 1, userName: "Somchai Renamed", allocatedRate: 0.5, allocatedAmountLak: 100000 },
          { userId: 2, userName: "Mr B", allocatedRate: 0.5, allocatedAmountLak: 100000 },
        ],
      }),
    ];
    const result = await spentByCategories(1);
    // The renamed traveller's share still lands on HER own row (id 1)...
    expect(result.get(1)).toBe(100000);
    expect(result.get(2)).toBe(100000);
    // ...and no drift warning is raised because the stable id matched.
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

  // -------------------------------------------------------------------------
  // Auto per-diem (ອັດຕາກິນ) per-traveller attribution — the bug this task
  // fixes. Auto per-diem expenses carry NO split_details and NO room_occupants,
  // only a participant_user_id. They must be attributed to each traveller's own
  // per-diem budget row via participant_user_id → name, so no single row is
  // falsely flagged over budget.
  // -------------------------------------------------------------------------

  it("attributes overseas auto per-diem (president + two female employees) to each traveller's own row", async () => {
    // Overseas trip: one L8 president (full rate) + two female employees (· 70%).
    // Budget carries one per-diem row per traveller; the female rows carry the
    // "· 70%" suffix that must be stripped before name matching.
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla" },
      { userId: 2, userName: "Ms Noy" },
      { userId: 3, userName: "Ms Dao" },
    ];
    state.catRows = [
      cat(101, "II. ອັດຕາກິນ", "President Khamla"),
      cat(102, "II. ອັດຕາກິນ", "Ms Noy · 70%"),
      cat(103, "II. ອັດຕາກິນ", "Ms Dao · 70%"),
    ];
    state.expenseRows = [
      exp({ categoryId: 101, amountLak: 900000, participantUserId: 1 }),
      exp({ categoryId: 102, amountLak: 630000, participantUserId: 2 }),
      exp({ categoryId: 103, amountLak: 630000, participantUserId: 3 }),
    ];
    const result = await spentByCategories(1);
    expect(result.get(101)).toBe(900000);
    expect(result.get(102)).toBe(630000);
    expect(result.get(103)).toBe(630000);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("re-attributes legacy auto per-diem that was mis-stamped onto the first row", async () => {
    // Legacy data: ALL three per-diem expenses were stamped onto row 101 (the
    // president's), but each carries the correct participant_user_id. Read-time
    // attribution must move each onto its own traveller's row so the president's
    // row no longer shows the whole category's spend (the false over-budget).
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla" },
      { userId: 2, userName: "Ms Noy" },
      { userId: 3, userName: "Ms Dao" },
    ];
    state.catRows = [
      cat(101, "II. ອັດຕາກິນ", "President Khamla"),
      cat(102, "II. ອັດຕາກິນ", "Ms Noy · 70%"),
      cat(103, "II. ອັດຕາກິນ", "Ms Dao · 70%"),
    ];
    state.expenseRows = [
      exp({ categoryId: 101, amountLak: 900000, participantUserId: 1 }),
      exp({ categoryId: 101, amountLak: 630000, participantUserId: 2 }),
      exp({ categoryId: 101, amountLak: 630000, participantUserId: 3 }),
    ];
    const result = await spentByCategories(1);
    // Each traveller's per-diem lands on THEIR own row, not all on 101.
    expect(result.get(101)).toBe(900000);
    expect(result.get(102)).toBe(630000);
    expect(result.get(103)).toBe(630000);
    // Category-name total is preserved.
    expect(
      (result.get(101) ?? 0) + (result.get(102) ?? 0) + (result.get(103) ?? 0),
    ).toBe(2160000);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("folds auto per-diem onto its own row and warns when the traveller cannot be resolved (guest)", async () => {
    // A guest per-diem row carries participant_user_id = null, so it cannot be
    // resolved to a traveller name at read time. It must fold onto its own row
    // and surface a diagnostic rather than being silently misplaced.
    state.tripParticipants = [{ userId: 1, userName: "President Khamla" }];
    state.catRows = [
      cat(101, "II. ອັດຕາກິນ", "President Khamla"),
      cat(102, "II. ອັດຕາກິນ", "Guest"),
    ];
    state.expenseRows = [
      exp({ categoryId: 101, amountLak: 900000, participantUserId: 1 }),
      exp({ categoryId: 102, amountLak: 450000, participantUserId: null }),
    ];
    const result = await spentByCategories(1);
    expect(result.get(101)).toBe(900000);
    expect(result.get(102)).toBe(450000);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    const [ctx, msg] = (logger.warn as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(ctx).toMatchObject({ tripId: 1, categoryId: 102, participantUserId: null });
    expect(String(msg)).toContain("matched no traveller budget row");
  });

  it("maps two travellers sharing a name to distinct per-diem rows", async () => {
    state.tripParticipants = [
      { userId: 1, userName: "Mr A" },
      { userId: 2, userName: "Mr A" },
    ];
    state.catRows = [
      cat(201, "II. ອັດຕາກິນ", "Mr A"),
      cat(202, "II. ອັດຕາກິນ", "Mr A"),
    ];
    state.expenseRows = [
      exp({ categoryId: 201, amountLak: 500000, participantUserId: 1 }),
      exp({ categoryId: 201, amountLak: 400000, participantUserId: 2 }),
    ];
    const result = await spentByCategories(1);
    // Each per-diem expense consumes a distinct row instead of stacking on 201.
    expect(result.get(201)).toBe(500000);
    expect(result.get(202)).toBe(400000);
  });

  // -------------------------------------------------------------------------
  // Renamed traveller / name-divergence: the per-diem budget row's sub-item is
  // a NAME SNAPSHOT taken at generation time, while attribution resolves the
  // current name via participant_user_id → the trip's live participant snapshot.
  // If a traveller is renamed AFTER per-diem generation the two diverge, so the
  // name match fails and the expense folds back onto its stored category_id.
  //
  // Outcome depends on WHICH row the expense was stamped onto:
  //   - filed under its OWN per-diem row (the normal case): the fallback lands
  //     on exactly the right row, so the budget stays correct even though the
  //     name no longer matches — a diagnostic is still logged for visibility;
  //   - mis-stamped onto another traveller's row (legacy data): the fallback
  //     can no longer rescue it, so it stays on the wrong row. This documents
  //     the known limitation; the warning is the signal that it needs a fix.
  // Either way the category-NAME total is preserved.
  // -------------------------------------------------------------------------

  it("keeps a renamed traveller's per-diem on the right row when the expense is filed under its own row", async () => {
    // Budget row 102 was generated when the traveller was "Ms Noy · 70%"; she
    // has since been renamed to "Ms Noy Phimmasone". The expense is correctly
    // filed under its own row (102). The current name no longer matches the
    // snapshot, so attribution falls back to the stored category_id — which is
    // 102, i.e. exactly the right row — and warns about the divergence.
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla" },
      { userId: 2, userName: "Ms Noy Phimmasone" },
    ];
    state.catRows = [
      cat(101, "II. ອັດຕາກິນ", "President Khamla"),
      cat(102, "II. ອັດຕາກິນ", "Ms Noy · 70%"),
    ];
    state.expenseRows = [
      exp({ categoryId: 101, amountLak: 900000, participantUserId: 1 }),
      exp({ categoryId: 102, amountLak: 630000, participantUserId: 2 }),
    ];
    const result = await spentByCategories(1);
    // The renamed traveller's per-diem still counts against HER own row...
    expect(result.get(101)).toBe(900000);
    expect(result.get(102)).toBe(630000);
    // Category-name total preserved.
    expect((result.get(101) ?? 0) + (result.get(102) ?? 0)).toBe(1530000);
    // ...but the name divergence is surfaced rather than silent.
    expect(logger.warn).toHaveBeenCalledTimes(1);
    const [ctx, msg] = (logger.warn as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(ctx).toMatchObject({
      tripId: 1,
      categoryId: 102,
      participantUserId: 2,
      userName: "Ms Noy Phimmasone",
    });
    expect(String(msg)).toContain("matched no traveller budget row");
  });

  it("documents that a renamed traveller's mis-stamped per-diem stays on the wrong row (the fallback cannot rescue it)", async () => {
    // Legacy data: traveller 2's per-diem was mis-stamped onto the president's
    // row (101) instead of her own (102). Normally read-time attribution would
    // move it back via participant_user_id → name, but she was renamed after
    // generation, so the snapshot "Ms Noy · 70%" no longer matches her current
    // name. Attribution can no longer rescue it, so it folds back onto the
    // stored (wrong) category_id 101 and warns.
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla" },
      { userId: 2, userName: "Ms Noy Phimmasone" },
    ];
    state.catRows = [
      cat(101, "II. ອັດຕາກິນ", "President Khamla"),
      cat(102, "II. ອັດຕາກິນ", "Ms Noy · 70%"),
    ];
    state.expenseRows = [
      exp({ categoryId: 101, amountLak: 900000, participantUserId: 1 }),
      exp({ categoryId: 101, amountLak: 630000, participantUserId: 2 }),
    ];
    const result = await spentByCategories(1);
    // Her per-diem stays stacked on the president's row (the known limitation)...
    expect(result.get(101)).toBe(1530000);
    expect(result.get(102)).toBeUndefined();
    // ...but the category-NAME total is still preserved...
    expect((result.get(101) ?? 0) + (result.get(102) ?? 0)).toBe(1530000);
    // ...and the divergence that caused it is surfaced as a warning.
    expect(logger.warn).toHaveBeenCalledTimes(1);
    const [ctx, msg] = (logger.warn as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(ctx).toMatchObject({
      tripId: 1,
      categoryId: 101,
      participantUserId: 2,
      userName: "Ms Noy Phimmasone",
    });
    expect(String(msg)).toContain("matched no traveller budget row");
  });

  it("rescues a renamed traveller's mis-stamped per-diem via the stable participant_user_id on the budget row", async () => {
    // Same scenario as the legacy-limitation test above, but the budget rows now
    // carry participant_user_id (stamped at plan time). Traveller 2 was renamed
    // after generation so the sub-item snapshot "Ms Noy · 70%" no longer matches
    // her current name, AND her per-diem was mis-stamped onto the president's row
    // (101). The stable-key match on participant_user_id moves it onto HER own
    // row (102) anyway — no name match needed, no false over-budget, no warning.
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla" },
      { userId: 2, userName: "Ms Noy Phimmasone" },
    ];
    state.catRows = [
      cat(101, "II. ອັດຕາກິນ", "President Khamla", 1),
      cat(102, "II. ອັດຕາກິນ", "Ms Noy · 70%", 2),
    ];
    state.expenseRows = [
      exp({ categoryId: 101, amountLak: 900000, participantUserId: 1 }),
      exp({ categoryId: 101, amountLak: 630000, participantUserId: 2 }),
    ];
    const result = await spentByCategories(1);
    // Each traveller's per-diem lands on THEIR own row despite the rename and the
    // legacy mis-stamp — the president's row no longer absorbs her spend.
    expect(result.get(101)).toBe(900000);
    expect(result.get(102)).toBe(630000);
    // Category-name total preserved.
    expect((result.get(101) ?? 0) + (result.get(102) ?? 0)).toBe(1530000);
    // No divergence warning: the stable key matched cleanly.
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("prefers the stable participant_user_id over a stale name snapshot even when both are present", async () => {
    // Belt-and-braces: budget rows carry participant_user_id AND a (now stale)
    // name. The id wins, so two travellers whose snapshots both drifted still
    // each land on their own row.
    state.tripParticipants = [
      { userId: 1, userName: "Alpha Renamed" },
      { userId: 2, userName: "Beta Renamed" },
    ];
    state.catRows = [
      cat(201, "II. ອັດຕາກິນ", "Alpha Old", 1),
      cat(202, "II. ອັດຕາກິນ", "Beta Old", 2),
    ];
    state.expenseRows = [
      exp({ categoryId: 201, amountLak: 500000, participantUserId: 2 }),
      exp({ categoryId: 202, amountLak: 400000, participantUserId: 1 }),
    ];
    const result = await spentByCategories(1);
    expect(result.get(201)).toBe(400000);
    expect(result.get(202)).toBe(500000);
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

import { displayExpenseDescription } from "../lib/tripData";

describe("displayExpenseDescription", () => {
  const names = new Map([[1, "Ms Monekeo"]]);
  const base = { isAutoGenerated: true, participantUserId: 1, remark: null };

  it("appends the traveller name to legacy auto per-diem rows", () => {
    expect(
      displayExpenseDescription({ ...base, description: "ອັດຕາກິນ (PRE) 4 ວັນ" }, names),
    ).toBe("ອັດຕາກິນ (PRE) 4 ວັນ — Ms Monekeo");
  });

  it("leaves rows that already carry a name untouched", () => {
    expect(
      displayExpenseDescription(
        { ...base, description: "ອັດຕາກິນ (PRE) 4 ວັນ — Mr X" },
        names,
      ),
    ).toBe("ອັດຕາກິນ (PRE) 4 ວັນ — Mr X");
  });

  it("never rewrites non-per-diem auto-generated rows", () => {
    expect(
      displayExpenseDescription({ ...base, description: "ຄ່າວີຊາ" }, names),
    ).toBe("ຄ່າວີຊາ");
  });

  it("leaves manual rows and unknown participants untouched", () => {
    expect(
      displayExpenseDescription(
        { description: "ອັດຕາກິນ (PRE) 4 ວັນ", isAutoGenerated: false, participantUserId: 1, remark: null },
        names,
      ),
    ).toBe("ອັດຕາກິນ (PRE) 4 ວັນ");
    expect(
      displayExpenseDescription({ ...base, description: "ອັດຕາກິນ (PRE) 4 ວັນ", participantUserId: 99 }, names),
    ).toBe("ອັດຕາກິນ (PRE) 4 ວັນ");
  });
});
