/**
 * Regression lock for the false "ເກີນງົບ" / over-budget flag on RENAMED
 * travellers — but for the EXPORT (Excel/PDF) read path rather than the trip
 * detail page.
 *
 * Background: auto per-diem (ອັດຕາກິນ) budget rows store a traveller's NAME
 * snapshot in `sub_item` at generation time. When a traveller is renamed AFTER
 * per-diem is generated, that snapshot goes stale. Task #1498 locked the
 * trip-detail read path (`spentByCategories`) so the per-diem stays on its own
 * budget row — that coverage lives in renamed-traveller-over-budget.test.ts.
 *
 * The export uses a SEPARATE read path: `actualByCategory` inside
 * `buildTripReportModel` (src/lib/reportModel.ts). It calls the SAME
 * `attributeSpendByCategory` helper, but then folds the per-row actuals into the
 * report's section/row aggregation. A future change to that aggregation could
 * reintroduce the regression ONLY in the export while the detail page stays
 * correct. This file drives the REAL `buildTripReportModel` (through a mocked
 * DB) for a trip whose travellers were renamed after per-diem generation, and
 * asserts each per-diem actual lands on THAT traveller's own Section II row
 * (not stacked on the first row) with no row over budget. It covers BOTH:
 *   - the id-match (stamped participant_user_id) path — rename-proof; and
 *   - the legacy name-fallback (null participant_user_id) path — still correct
 *     for un-stamped trips whose names have not drifted,
 * mirroring the trip-detail coverage so the two paths cannot silently diverge.
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  catRows: [] as Array<Record<string, unknown>>,
  // Report's dailyExpenses query selects { exp, catName }, so each row is a
  // { exp: {...}, catName: string | null } envelope.
  expenseRows: [] as Array<Record<string, unknown>>,
  tripParticipants: [] as Array<Record<string, unknown>>,
}));

const START_DATE = "2026-01-01";
const END_DATE = "2026-01-03"; // inclusive = 3 days

const tripRow = {
  trip: {
    id: 1,
    ownerId: 1,
    tripName: "Renamed Traveller Trip",
    destination: "Vientiane Capital", // domestic → no overseas allowance rows
    startDate: START_DATE,
    endDate: END_DATE,
    baseCurrency: "LAK",
    status: "ACTIVE",
    projectCode: "AIDC",
    perDiemEnabled: true,
    exchangeRates: [],
    get participants() {
      return state.tripParticipants;
    },
  },
  ownerName: "President Khamla",
};

// Participant level/gender enrichment. Levels are irrelevant to attribution but
// must resolve so buildTripReportModel does not throw.
const userRows = [
  { id: 1, fullName: "President Khamla", employeeLevelId: 11, gender: "MALE" },
  { id: 2, fullName: "Ms Noy Phimmasone", employeeLevelId: 12, gender: "FEMALE" },
  { id: 3, fullName: "Ms Dao Vongsa", employeeLevelId: 12, gender: "FEMALE" },
];
const levelRows = [
  { id: 11, levelNumber: 1, levelName: "L1", perDiemRate: 0 },
  { id: 12, levelNumber: 2, levelName: "L2", perDiemRate: 0 },
];

vi.mock("@workspace/db", () => ({
  db: {
    select: (_fields?: unknown) => ({
      from: (table: any) => {
        switch (table.__table) {
          case "trips":
            return { innerJoin: () => ({ where: () => Promise.resolve([tripRow]) }) };
          case "budgetCategories":
            return { where: () => ({ orderBy: () => Promise.resolve(state.catRows) }) };
          case "dailyExpenses":
            return {
              leftJoin: () => ({ where: () => ({ orderBy: () => Promise.resolve(state.expenseRows) }) }),
            };
          case "advanceCashRecords":
            return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
          case "exchangeLogs":
            return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
          case "users":
            return { where: () => Promise.resolve(userRows) };
          case "overseasAllowances":
            return { where: () => Promise.resolve([]) };
          case "employeeLevels":
            return { where: () => Promise.resolve(levelRows) };
          case "companySettings":
            return Promise.resolve([]);
          default:
            return { where: () => Promise.resolve([]) };
        }
      },
    }),
  },
  tripsTable: { __table: "trips" },
  usersTable: { __table: "users" },
  budgetCategoriesTable: { __table: "budgetCategories" },
  activitiesTable: {},
  dailyExpensesTable: { __table: "dailyExpenses" },
  advanceCashRecordsTable: { __table: "advanceCashRecords" },
  exchangeLogsTable: { __table: "exchangeLogs" },
  employeeLevelsTable: { __table: "employeeLevels" },
  overseasAllowancesTable: { __table: "overseasAllowances" },
  companySettingsTable: { __table: "companySettings" },
  tripStatusHistoryTable: { __table: "tripStatusHistory" },
  tripSettlementsTable: { __table: "tripSettlements" },
  attachmentsTable: { __name: "attachmentsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  perDiemRecordsTable: { __name: "perDiemRecordsTable" },
  tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
  tripTemplatesTable: { __name: "tripTemplatesTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
  exportLogsTable: { __name: "exportLogsTable" },
  notificationsTable: { __name: "notificationsTable" },
  aiJobsTable: { __name: "aiJobsTable" },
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

import { buildTripReportModel, type SectionGroup } from "../lib/reportModel";
import { isOverBudget } from "@workspace/budget";
import { logger } from "../lib/logger";

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

const PERDIEM = "II. ອັດຕາກິນ";

function cat(
  id: number,
  categoryName: string,
  subItem: string | null,
  allocatedAmount: number,
  participantUserId: number | null = null,
): Record<string, unknown> {
  return {
    id,
    tripId: 1,
    categoryName,
    subItem,
    allocatedAmount,
    rateSnapshot: 1,
    participantUserId,
  };
}

function exp(row: {
  categoryId: number | null;
  amountLak: number;
  participantUserId?: number | null;
  catName: string | null;
}): Record<string, unknown> {
  return {
    exp: {
      categoryId: row.categoryId,
      amountLak: row.amountLak,
      roomOccupants: null,
      splitDetails: null,
      participantUserId: row.participantUserId ?? null,
      expenseDate: START_DATE,
      id: row.categoryId ?? 0,
      description: "ອັດຕາກິນ",
      amountPaid: row.amountLak,
      currency: "LAK",
      isNoBill: false,
      remark: null,
    },
    catName: row.catName,
  };
}

/** Find the Section II (per-diem) group from the built report model. */
function perDiemSection(sections: SectionGroup[]): SectionGroup {
  const sec = sections.find((s) => s.index === 2);
  expect(sec, "report must have a Section II (per-diem) group").toBeTruthy();
  return sec!;
}

/** Find a per-diem section row by its (stale) sub-item snapshot. */
function rowBySubItem(sec: SectionGroup, subItem: string) {
  const row = sec.rows.find((r) => r.subItem === subItem);
  expect(row, `Section II must contain a row for sub-item "${subItem}"`).toBeTruthy();
  return row!;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("buildTripReportModel — renamed traveller never shows a false over-budget row in the export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.catRows = [];
    state.expenseRows = [];
    state.tripParticipants = [];
  });

  it("id-match path: each renamed traveller's per-diem lands on their own Section II row, no row over budget", async () => {
    // Per-diem was generated when the two members were "Ms Noy" and "Ms Dao";
    // the budget-row sub_item snapshots still carry the OLD names. Both have
    // since been renamed in the participant snapshot. The rows DO carry the
    // stamped participant_user_id, so attribution must use the stable id and
    // ignore the now-stale name snapshot.
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla", role: "LEADER", accommodationRate: 0 },
      { userId: 2, userName: "Ms Noy Phimmasone", role: "MEMBER", accommodationRate: 0 }, // renamed
      { userId: 3, userName: "Ms Dao Vongsa", role: "MEMBER", accommodationRate: 0 }, // renamed
    ];
    state.catRows = [
      cat(101, PERDIEM, "President Khamla", 900000, 1),
      cat(102, PERDIEM, "Ms Noy · 70%", 630000, 2), // stale snapshot
      cat(103, PERDIEM, "Ms Dao · 70%", 630000, 3), // stale snapshot
    ];
    state.expenseRows = [
      exp({ categoryId: 101, amountLak: 900000, participantUserId: 1, catName: PERDIEM }),
      exp({ categoryId: 102, amountLak: 630000, participantUserId: 2, catName: PERDIEM }),
      exp({ categoryId: 103, amountLak: 630000, participantUserId: 3, catName: PERDIEM }),
    ];

    const model = await buildTripReportModel(1);
    const sec = perDiemSection(model.sections);

    // Each traveller's per-diem actual lands on THEIR own row despite the rename.
    expect(rowBySubItem(sec, "President Khamla").actualLak).toBe(900000);
    expect(rowBySubItem(sec, "Ms Noy · 70%").actualLak).toBe(630000);
    expect(rowBySubItem(sec, "Ms Dao · 70%").actualLak).toBe(630000);
    // No name-drift warning: the stable id matched cleanly.
    expect(logger.warn).not.toHaveBeenCalled();

    // No row is over budget: each row's actual equals its own allocation.
    for (const row of sec.rows) {
      expect(isOverBudget(row.budgetLak, row.actualLak)).toBe(false);
    }
  });

  it("id-match path: rescues a legacy mis-stamp under a rename so no single Section II row is falsely over budget", async () => {
    // Worst legacy case: BOTH members' per-diem expenses were mis-stamped onto
    // the president's row (101), AND both members were renamed after generation.
    // Without the stamped id this would pile 2,160,000 onto the president's
    // 900,000 row → a glaring false over-budget in the export. The stable id
    // moves each back onto its own row.
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla", role: "LEADER", accommodationRate: 0 },
      { userId: 2, userName: "Ms Noy Phimmasone", role: "MEMBER", accommodationRate: 0 },
      { userId: 3, userName: "Ms Dao Vongsa", role: "MEMBER", accommodationRate: 0 },
    ];
    state.catRows = [
      cat(101, PERDIEM, "President Khamla", 900000, 1),
      cat(102, PERDIEM, "Ms Noy · 70%", 630000, 2),
      cat(103, PERDIEM, "Ms Dao · 70%", 630000, 3),
    ];
    state.expenseRows = [
      exp({ categoryId: 101, amountLak: 900000, participantUserId: 1, catName: PERDIEM }),
      exp({ categoryId: 101, amountLak: 630000, participantUserId: 2, catName: PERDIEM }), // mis-stamped
      exp({ categoryId: 101, amountLak: 630000, participantUserId: 3, catName: PERDIEM }), // mis-stamped
    ];

    const model = await buildTripReportModel(1);
    const sec = perDiemSection(model.sections);

    expect(rowBySubItem(sec, "President Khamla").actualLak).toBe(900000);
    expect(rowBySubItem(sec, "Ms Noy · 70%").actualLak).toBe(630000);
    expect(rowBySubItem(sec, "Ms Dao · 70%").actualLak).toBe(630000);
    expect(logger.warn).not.toHaveBeenCalled();

    // The president's row must NOT have absorbed everyone's per-diem.
    expect(rowBySubItem(sec, "President Khamla").actualLak).not.toBe(2160000);
    for (const row of sec.rows) {
      expect(isOverBudget(row.budgetLak, row.actualLak)).toBe(false);
    }
  });

  it("legacy name-fallback path: un-stamped rows still attribute to their own Section II row with no false over-budget", async () => {
    // Older trip whose budget rows were created BEFORE participant_user_id
    // existed (column null). No rename, so the sub_item name snapshot still
    // matches the current participant name. Read-time attribution falls back to
    // participant_user_id → current name → sub_item match and re-routes a
    // mis-stamped per-diem onto its own row — the SAME outcome as the id path.
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla", role: "LEADER", accommodationRate: 0 },
      { userId: 2, userName: "Ms Noy", role: "MEMBER", accommodationRate: 0 },
    ];
    state.catRows = [
      cat(101, PERDIEM, "President Khamla", 900000, null), // legacy: not stamped
      cat(102, PERDIEM, "Ms Noy · 70%", 630000, null), // legacy: not stamped
    ];
    // Member 2's per-diem was mis-stamped onto the president's row (101).
    state.expenseRows = [
      exp({ categoryId: 101, amountLak: 900000, participantUserId: 1, catName: PERDIEM }),
      exp({ categoryId: 101, amountLak: 630000, participantUserId: 2, catName: PERDIEM }),
    ];

    const model = await buildTripReportModel(1);
    const sec = perDiemSection(model.sections);

    expect(rowBySubItem(sec, "President Khamla").actualLak).toBe(900000);
    expect(rowBySubItem(sec, "Ms Noy · 70%").actualLak).toBe(630000);
    // The name still matched (no drift), so there is no warning.
    expect(logger.warn).not.toHaveBeenCalled();

    for (const row of sec.rows) {
      expect(isOverBudget(row.budgetLak, row.actualLak)).toBe(false);
    }
  });

  it("id-match and name-fallback paths produce identical Section II row actuals (cannot diverge)", async () => {
    // Drive the exact same trip twice — once with stamped ids, once with null
    // ids (name-fallback, no rename) — and assert the resulting per-row actuals
    // are identical, guaranteeing the export's two paths stay in lockstep.
    const participants = [
      { userId: 1, userName: "President Khamla", role: "LEADER", accommodationRate: 0 },
      { userId: 2, userName: "Ms Noy", role: "MEMBER", accommodationRate: 0 },
    ];
    const expensesMisStamped = [
      exp({ categoryId: 101, amountLak: 900000, participantUserId: 1, catName: PERDIEM }),
      exp({ categoryId: 101, amountLak: 630000, participantUserId: 2, catName: PERDIEM }),
    ];

    // Stamped (id-match) run.
    state.tripParticipants = participants;
    state.catRows = [
      cat(101, PERDIEM, "President Khamla", 900000, 1),
      cat(102, PERDIEM, "Ms Noy · 70%", 630000, 2),
    ];
    state.expenseRows = expensesMisStamped;
    const stampedSec = perDiemSection((await buildTripReportModel(1)).sections);
    const stamped = Object.fromEntries(stampedSec.rows.map((r) => [r.subItem, r.actualLak]));

    // Legacy (name-fallback) run.
    state.tripParticipants = participants;
    state.catRows = [
      cat(101, PERDIEM, "President Khamla", 900000, null),
      cat(102, PERDIEM, "Ms Noy · 70%", 630000, null),
    ];
    state.expenseRows = expensesMisStamped;
    const legacySec = perDiemSection((await buildTripReportModel(1)).sections);
    const legacy = Object.fromEntries(legacySec.rows.map((r) => [r.subItem, r.actualLak]));

    expect(stamped).toEqual(legacy);
  });
});
