/**
 * Regression lock for FLIGHT (section I, ຄ່າປີ້ຍົນ) and VISA (section IV, ວີຊ່າ)
 * spend staying on the right traveller after a rename.
 *
 * Flight and visa spend flows through a DIFFERENT branch of
 * `attributeSpendByCategory` (src/lib/tripData.ts) than auto per-diem: the
 * "split-details" branch. Each per-person flight/visa expense carries a
 * `split_details` array (one share per traveller), and there is one per-person
 * budget row per traveller. The branch matches each split SHARE to its budget
 * row by `participant_user_id` first (stamped at plan time — rename-proof
 * because an id cannot drift) and falls back to the `sub_item` NAME snapshot
 * only for legacy rows whose `participant_user_id` is null.
 *
 * The existing per-diem regression lock
 * (renamed-traveller-over-budget.test.ts) only exercises the per-diem branch.
 * This file locks the split-details branch end-to-end: it drives the SAME
 * DB-backed entry point the trip detail page calls (`spentByCategories`) for a
 * trip with per-person flight AND visa rows whose travellers were renamed after
 * planning, then feeds the resulting per-row actuals into the SAME over-budget
 * helper (`isOverBudget` / `computeBudgetSummary` from budgetOverage.ts) the UI
 * and report use, and asserts each traveller's flight/visa share lands on THEIR
 * own budget row with NO false over-budget flag. It covers BOTH:
 *   - the id-match (stamped participant_user_id) path — rename-proof; and
 *   - the legacy name-fallback (null participant_user_id) path — still correct
 *     for un-stamped trips whose names have not drifted,
 * so the two paths cannot silently diverge.
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  expenseRows: [] as Array<Record<string, unknown>>,
  catRows: [] as Array<Record<string, unknown>>,
  tripParticipants: [] as Array<Record<string, unknown>>,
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
// Import the code under test AFTER all mocks are in place
// ---------------------------------------------------------------------------

import { spentByCategories } from "../lib/tripData";
import { isOverBudget, computeBudgetSummary } from "@workspace/budget";
import { logger } from "../lib/logger";

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

type Split = {
  userId: number | null;
  userName: string;
  allocatedRate: number;
  allocatedAmountLak: number;
};

function exp(row: {
  categoryId: number | null;
  amountLak: number | string;
  splitDetails: Split[];
}): Record<string, unknown> {
  return {
    categoryId: row.categoryId,
    amountLak: row.amountLak,
    roomOccupants: null,
    splitDetails: row.splitDetails,
    participantUserId: null,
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

const FLIGHT = "I. ຄ່າປີ້ຍົນໄປ-ກັບ";
const VISA = "IV. ຄ່າວີຊ່າ";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("renamed traveller keeps flight & visa spend on their own budget row", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.expenseRows = [];
    state.catRows = [];
    state.tripParticipants = [];
  });

  it("id-match path: a renamed traveller's flight & visa shares stay on their own rows with no false over-budget", async () => {
    // The trip's per-person flight and visa rows were planned when the two
    // employees were "Ms Noy" and "Ms Dao"; the budget-row sub_item snapshots
    // still carry those OLD names. Both employees have since been renamed in the
    // participant snapshot, so the flight/visa expenses recorded afterwards
    // carry their NEW names in split_details. The rows DO carry
    // participant_user_id (stamped at plan time), so attribution must use the
    // stable id and ignore the now-stale name snapshot.
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla" },
      { userId: 2, userName: "Ms Noy Phimmasone" }, // renamed after planning
      { userId: 3, userName: "Ms Dao Vongsa" }, // renamed after planning
    ];
    state.catRows = [
      // Flight rows — stale OLD name snapshots, but stamped with the stable id.
      cat(101, FLIGHT, "President Khamla", 1),
      cat(102, FLIGHT, "Ms Noy", 2),
      cat(103, FLIGHT, "Ms Dao", 3),
      // Visa rows — same story.
      cat(201, VISA, "President Khamla", 1),
      cat(202, VISA, "Ms Noy", 2),
      cat(203, VISA, "Ms Dao", 3),
    ];
    // One flight expense and one visa expense, each split per traveller. The
    // split shares carry the NEW (renamed) names — name-only matching would
    // miss the stale-snapshot rows, but the stable id lands every share.
    state.expenseRows = [
      exp({
        categoryId: 101,
        amountLak: 3000000,
        splitDetails: [
          { userId: 1, userName: "President Khamla", allocatedRate: 1, allocatedAmountLak: 1200000 },
          { userId: 2, userName: "Ms Noy Phimmasone", allocatedRate: 1, allocatedAmountLak: 900000 },
          { userId: 3, userName: "Ms Dao Vongsa", allocatedRate: 1, allocatedAmountLak: 900000 },
        ],
      }),
      exp({
        categoryId: 201,
        amountLak: 900000,
        splitDetails: [
          { userId: 1, userName: "President Khamla", allocatedRate: 1, allocatedAmountLak: 300000 },
          { userId: 2, userName: "Ms Noy Phimmasone", allocatedRate: 1, allocatedAmountLak: 300000 },
          { userId: 3, userName: "Ms Dao Vongsa", allocatedRate: 1, allocatedAmountLak: 300000 },
        ],
      }),
    ];

    const actualByCategory = await spentByCategories(1);

    // Each traveller's flight share lands on THEIR own flight row despite the rename.
    expect(actualByCategory.get(101)).toBe(1200000);
    expect(actualByCategory.get(102)).toBe(900000);
    expect(actualByCategory.get(103)).toBe(900000);
    // ...and likewise for visa.
    expect(actualByCategory.get(201)).toBe(300000);
    expect(actualByCategory.get(202)).toBe(300000);
    expect(actualByCategory.get(203)).toBe(300000);
    // No name-drift warning: the stable id matched cleanly for every share.
    expect(logger.warn).not.toHaveBeenCalled();

    // Now drive the SAME over-budget helper the UI and report use. Each row's
    // allocation equals its own attributed actual, so no row may be over budget.
    const allocatedByCategory = new Map<number, number>([
      [101, 1200000],
      [102, 900000],
      [103, 900000],
      [201, 300000],
      [202, 300000],
      [203, 300000],
    ]);
    for (const [id, allocated] of allocatedByCategory) {
      expect(isOverBudget(allocated, actualByCategory.get(id) ?? 0)).toBe(false);
    }
    const summary = computeBudgetSummary([
      { categoryName: `${FLIGHT} — President Khamla`, allocatedLak: 1200000, actualLak: actualByCategory.get(101) ?? 0 },
      { categoryName: `${FLIGHT} — Ms Noy`, allocatedLak: 900000, actualLak: actualByCategory.get(102) ?? 0 },
      { categoryName: `${FLIGHT} — Ms Dao`, allocatedLak: 900000, actualLak: actualByCategory.get(103) ?? 0 },
      { categoryName: `${VISA} — President Khamla`, allocatedLak: 300000, actualLak: actualByCategory.get(201) ?? 0 },
      { categoryName: `${VISA} — Ms Noy`, allocatedLak: 300000, actualLak: actualByCategory.get(202) ?? 0 },
      { categoryName: `${VISA} — Ms Dao`, allocatedLak: 300000, actualLak: actualByCategory.get(203) ?? 0 },
    ]);
    expect(summary.overBudgetCount).toBe(0);
  });

  it("legacy name-fallback path: un-stamped flight & visa rows still attribute by name with no false over-budget", async () => {
    // Older trip whose per-person flight/visa rows were created BEFORE
    // participant_user_id existed (column is null). No rename has happened, so
    // the sub_item name snapshot still matches the split share's userName.
    // Read-time attribution must fall back to the name match and land each share
    // on its own row — the SAME outcome as the id-match path, so the two paths
    // cannot diverge.
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla" },
      { userId: 2, userName: "Ms Noy" },
    ];
    state.catRows = [
      cat(101, FLIGHT, "President Khamla", null), // legacy: not stamped
      cat(102, FLIGHT, "Ms Noy", null), // legacy: not stamped
      cat(201, VISA, "President Khamla", null),
      cat(202, VISA, "Ms Noy", null),
    ];
    state.expenseRows = [
      exp({
        categoryId: 101,
        amountLak: 2000000,
        splitDetails: [
          { userId: 1, userName: "President Khamla", allocatedRate: 1, allocatedAmountLak: 1200000 },
          { userId: 2, userName: "Ms Noy", allocatedRate: 1, allocatedAmountLak: 800000 },
        ],
      }),
      exp({
        categoryId: 201,
        amountLak: 600000,
        splitDetails: [
          { userId: 1, userName: "President Khamla", allocatedRate: 1, allocatedAmountLak: 300000 },
          { userId: 2, userName: "Ms Noy", allocatedRate: 1, allocatedAmountLak: 300000 },
        ],
      }),
    ];

    const actualByCategory = await spentByCategories(1);

    // Name fallback lands each share on its own row.
    expect(actualByCategory.get(101)).toBe(1200000);
    expect(actualByCategory.get(102)).toBe(800000);
    expect(actualByCategory.get(201)).toBe(300000);
    expect(actualByCategory.get(202)).toBe(300000);
    // The name still matched (no drift), so there is no warning.
    expect(logger.warn).not.toHaveBeenCalled();

    const allocatedByCategory = new Map<number, number>([
      [101, 1200000],
      [102, 800000],
      [201, 300000],
      [202, 300000],
    ]);
    for (const [id, allocated] of allocatedByCategory) {
      expect(isOverBudget(allocated, actualByCategory.get(id) ?? 0)).toBe(false);
    }
  });

  it("id-match and name-fallback paths produce identical per-row actuals (cannot diverge)", async () => {
    // Drive the exact same flight+visa trip twice — once with stamped ids, once
    // with null ids (name-fallback, no rename) — and assert the resulting
    // per-row actual map is byte-for-byte identical. This is the guarantee the
    // task locks in: a future change to one path that breaks parity with the
    // other will fail here.
    const participants = [
      { userId: 1, userName: "President Khamla" },
      { userId: 2, userName: "Ms Noy" },
    ];
    const expenses = [
      exp({
        categoryId: 101,
        amountLak: 2000000,
        splitDetails: [
          { userId: 1, userName: "President Khamla", allocatedRate: 1, allocatedAmountLak: 1200000 },
          { userId: 2, userName: "Ms Noy", allocatedRate: 1, allocatedAmountLak: 800000 },
        ],
      }),
      exp({
        categoryId: 201,
        amountLak: 600000,
        splitDetails: [
          { userId: 1, userName: "President Khamla", allocatedRate: 1, allocatedAmountLak: 300000 },
          { userId: 2, userName: "Ms Noy", allocatedRate: 1, allocatedAmountLak: 300000 },
        ],
      }),
    ];

    // Stamped (id-match) run.
    state.tripParticipants = participants;
    state.catRows = [
      cat(101, FLIGHT, "President Khamla", 1),
      cat(102, FLIGHT, "Ms Noy", 2),
      cat(201, VISA, "President Khamla", 1),
      cat(202, VISA, "Ms Noy", 2),
    ];
    state.expenseRows = expenses;
    const stamped = await spentByCategories(1);

    // Legacy (name-fallback) run.
    state.tripParticipants = participants;
    state.catRows = [
      cat(101, FLIGHT, "President Khamla", null),
      cat(102, FLIGHT, "Ms Noy", null),
      cat(201, VISA, "President Khamla", null),
      cat(202, VISA, "Ms Noy", null),
    ];
    state.expenseRows = expenses;
    const legacy = await spentByCategories(1);

    expect(Object.fromEntries(stamped)).toEqual(Object.fromEntries(legacy));
  });
});
