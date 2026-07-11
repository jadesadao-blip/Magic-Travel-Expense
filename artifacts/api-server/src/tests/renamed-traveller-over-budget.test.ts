/**
 * Regression lock for the false "ເກີນງົບ" / over-budget flag on RENAMED
 * travellers.
 *
 * The bug: auto per-diem (ອັດຕາກິນ) budget rows store a traveller's NAME
 * snapshot in `sub_item` at generation time. When a traveller is renamed AFTER
 * per-diem is generated, that snapshot goes stale. The read path
 * (`attributeSpendByCategory` in src/lib/tripData.ts, used by both
 * `spentByCategories` for the trip-detail page and `actualByCategory` in
 * reportModel.ts for the Excel/PDF export) used to re-route the per-diem onto a
 * DIFFERENT row by name, stacking spend on one traveller and falsely flagging
 * them over budget while the others showed zero.
 *
 * The fix stamps `budget_categories.participant_user_id` on per-person rows at
 * plan time (and a one-off backfill,
 * scripts/src/backfill-budget-row-participant-id.ts, does the same for older
 * trips). Read-time attribution prefers that stable id over the stale name
 * snapshot, so a rename can never re-route the per-diem.
 *
 * The backfill itself is unit-tested elsewhere; this file locks in the ACTUAL
 * READ PATH end-to-end: it drives `spentByCategories` (the same DB-backed entry
 * the trip detail page calls) for a trip whose travellers were renamed AFTER
 * per-diem generation, then feeds the resulting per-row actuals into the SAME
 * over-budget helper (`isOverBudget` / `computeBudgetSummary` from
 * budgetOverage.ts) the UI and report use, and asserts NO row is flagged over
 * budget. It covers BOTH:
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

function exp(row: {
  categoryId: number | null;
  amountLak: number | string;
  participantUserId?: number | null;
}): Record<string, unknown> {
  return {
    categoryId: row.categoryId,
    amountLak: row.amountLak,
    roomOccupants: null,
    splitDetails: null,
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

const PERDIEM = "II. ອັດຕາກິນ";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("renamed traveller never shows a false over-budget flag", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.expenseRows = [];
    state.catRows = [];
    state.tripParticipants = [];
  });

  it("id-match path: a renamed traveller's per-diem stays on their own row and no row is over budget", async () => {
    // The trip's per-diem was generated when the two employees were "Ms Noy"
    // and "Ms Dao"; the budget-row sub_item snapshots still carry the OLD names
    // (with the " · 70%" female marker). Both employees have since been renamed
    // in the participant snapshot. The rows DO carry participant_user_id
    // (stamped at plan time), so attribution must use the stable id and ignore
    // the now-stale name snapshot.
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla" },
      { userId: 2, userName: "Ms Noy Phimmasone" }, // renamed after generation
      { userId: 3, userName: "Ms Dao Vongsa" }, // renamed after generation
    ];
    state.catRows = [
      cat(101, PERDIEM, "President Khamla", 1),
      cat(102, PERDIEM, "Ms Noy · 70%", 2), // stale snapshot
      cat(103, PERDIEM, "Ms Dao · 70%", 3), // stale snapshot
    ];
    // Each traveller's per-diem expense carries the correct participant_user_id.
    state.expenseRows = [
      exp({ categoryId: 101, amountLak: 900000, participantUserId: 1 }),
      exp({ categoryId: 102, amountLak: 630000, participantUserId: 2 }),
      exp({ categoryId: 103, amountLak: 630000, participantUserId: 3 }),
    ];

    const actualByCategory = await spentByCategories(1);

    // Each traveller's per-diem lands on THEIR own row despite the rename.
    expect(actualByCategory.get(101)).toBe(900000);
    expect(actualByCategory.get(102)).toBe(630000);
    expect(actualByCategory.get(103)).toBe(630000);
    // No name-drift warning: the stable id matched cleanly.
    expect(logger.warn).not.toHaveBeenCalled();

    // Now drive the SAME over-budget helper the UI and report use. Each row's
    // allocation equals its own per-diem actual, so no row may be over budget.
    const allocatedByCategory = new Map<number, number>([
      [101, 900000],
      [102, 630000],
      [103, 630000],
    ]);
    for (const [id, allocated] of allocatedByCategory) {
      const actual = actualByCategory.get(id) ?? 0;
      expect(isOverBudget(allocated, actual)).toBe(false);
    }
    const summary = computeBudgetSummary([
      { categoryName: `${PERDIEM} — President Khamla`, allocatedLak: 900000, actualLak: actualByCategory.get(101) ?? 0 },
      { categoryName: `${PERDIEM} — Ms Noy`, allocatedLak: 630000, actualLak: actualByCategory.get(102) ?? 0 },
      { categoryName: `${PERDIEM} — Ms Dao`, allocatedLak: 630000, actualLak: actualByCategory.get(103) ?? 0 },
    ]);
    expect(summary.overBudgetCount).toBe(0);
  });

  it("id-match path: rescues a legacy mis-stamp under a rename so no single row is falsely over budget", async () => {
    // The worst legacy case: BOTH employees' per-diem expenses were mis-stamped
    // onto the president's row (101), AND both employees were renamed after
    // generation so the name snapshots are stale. Without the stamped id this
    // would pile 2,160,000 onto the president's 900,000 row → a glaring false
    // over-budget. The stable id moves each back onto its own row.
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla" },
      { userId: 2, userName: "Ms Noy Phimmasone" },
      { userId: 3, userName: "Ms Dao Vongsa" },
    ];
    state.catRows = [
      cat(101, PERDIEM, "President Khamla", 1),
      cat(102, PERDIEM, "Ms Noy · 70%", 2),
      cat(103, PERDIEM, "Ms Dao · 70%", 3),
    ];
    state.expenseRows = [
      exp({ categoryId: 101, amountLak: 900000, participantUserId: 1 }),
      exp({ categoryId: 101, amountLak: 630000, participantUserId: 2 }), // mis-stamped
      exp({ categoryId: 101, amountLak: 630000, participantUserId: 3 }), // mis-stamped
    ];

    const actualByCategory = await spentByCategories(1);

    expect(actualByCategory.get(101)).toBe(900000);
    expect(actualByCategory.get(102)).toBe(630000);
    expect(actualByCategory.get(103)).toBe(630000);
    expect(logger.warn).not.toHaveBeenCalled();

    const allocatedByCategory = new Map<number, number>([
      [101, 900000],
      [102, 630000],
      [103, 630000],
    ]);
    for (const [id, allocated] of allocatedByCategory) {
      expect(isOverBudget(allocated, actualByCategory.get(id) ?? 0)).toBe(false);
    }
    // The president's row must NOT have absorbed everyone's per-diem.
    expect(actualByCategory.get(101)).not.toBe(2160000);
  });

  it("legacy name-fallback path: un-stamped rows still attribute correctly with no false over-budget", async () => {
    // Older trip whose budget rows were created BEFORE participant_user_id
    // existed (column is null). No rename has happened, so the sub_item name
    // snapshot still matches the current participant name. Read-time attribution
    // must fall back to participant_user_id → current name → sub_item match and
    // re-route a mis-stamped per-diem onto its own row — the SAME outcome as the
    // id-match path, so the two paths cannot diverge.
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla" },
      { userId: 2, userName: "Ms Noy" },
    ];
    state.catRows = [
      cat(101, PERDIEM, "President Khamla", null), // legacy: not stamped
      cat(102, PERDIEM, "Ms Noy · 70%", null), // legacy: not stamped
    ];
    // Employee 2's per-diem was mis-stamped onto the president's row (101).
    state.expenseRows = [
      exp({ categoryId: 101, amountLak: 900000, participantUserId: 1 }),
      exp({ categoryId: 101, amountLak: 630000, participantUserId: 2 }),
    ];

    const actualByCategory = await spentByCategories(1);

    // Name fallback re-routes employee 2's per-diem onto her own row.
    expect(actualByCategory.get(101)).toBe(900000);
    expect(actualByCategory.get(102)).toBe(630000);
    // The name still matched (no drift), so there is no warning.
    expect(logger.warn).not.toHaveBeenCalled();

    const allocatedByCategory = new Map<number, number>([
      [101, 900000],
      [102, 630000],
    ]);
    for (const [id, allocated] of allocatedByCategory) {
      expect(isOverBudget(allocated, actualByCategory.get(id) ?? 0)).toBe(false);
    }
  });

  it("id-match and name-fallback paths produce identical per-row actuals (cannot diverge)", async () => {
    // Drive the exact same trip twice — once with stamped ids, once with null
    // ids (name-fallback, no rename) — and assert the resulting per-row actual
    // map is byte-for-byte identical. This is the guarantee the task locks in:
    // a future change to one path that breaks parity with the other will fail.
    const participants = [
      { userId: 1, userName: "President Khamla" },
      { userId: 2, userName: "Ms Noy" },
    ];
    const expensesMisStamped = [
      exp({ categoryId: 101, amountLak: 900000, participantUserId: 1 }),
      exp({ categoryId: 101, amountLak: 630000, participantUserId: 2 }),
    ];

    // Stamped (id-match) run.
    state.tripParticipants = participants;
    state.catRows = [
      cat(101, PERDIEM, "President Khamla", 1),
      cat(102, PERDIEM, "Ms Noy · 70%", 2),
    ];
    state.expenseRows = expensesMisStamped;
    const stamped = await spentByCategories(1);

    // Legacy (name-fallback) run.
    state.tripParticipants = participants;
    state.catRows = [
      cat(101, PERDIEM, "President Khamla", null),
      cat(102, PERDIEM, "Ms Noy · 70%", null),
    ];
    state.expenseRows = expensesMisStamped;
    const legacy = await spentByCategories(1);

    expect(Object.fromEntries(stamped)).toEqual(Object.fromEntries(legacy));
  });
});
