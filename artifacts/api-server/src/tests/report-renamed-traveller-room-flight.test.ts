/**
 * Regression lock for ACCOMMODATION (per-room) and FLIGHT/VISA (per-person)
 * attribution in the EXPORT (Excel/PDF) read path, for a trip whose travellers
 * were renamed AFTER planning.
 *
 * Background: the export builds its section/row actuals through
 * `buildTripReportModel` → `attributeSpendByCategory` (src/lib/tripData.ts).
 * That helper re-attributes three kinds of expense away from the stored
 * category_id and onto the correct per-person / per-room budget row:
 *   - AUTO PER-DIEM (ອັດຕາກິນ): matched by participant_user_id → name. This is
 *     already locked for the export in report-renamed-traveller-over-budget.test.ts.
 *   - ACCOMMODATION (ຄ່າທີ່ພັກ): one budget row per ROOM, matched by the
 *     order-independent SET of occupant names on the expense vs. the room's
 *     sub_item. Both are frozen name snapshots, so a later participant rename
 *     never affects the match.
 *   - FLIGHT / VISA (per-person split_details): each traveller's share lands on
 *     THEIR own budget row, matched by the stable split-share userId → budget-row
 *     participant_user_id (rename-proof), with a legacy name fallback for rows
 *     created before participant_user_id existed (the column is null there).
 *
 * Those last two branches were covered for the trip-detail page but NOT for the
 * export's section/row aggregation, so a future change to the report could
 * mis-place a renamed traveller's room or flight share only in the Excel/PDF.
 * This file drives the REAL `buildTripReportModel` (through a mocked DB) and
 * asserts each share lands on the correct Section I (flight) / III
 * (accommodation) / IV (visa) row, with no row falsely over budget — covering
 * BOTH the id-match and legacy name-fallback paths for the per-person split,
 * mirroring the per-diem coverage so the two read paths cannot silently diverge.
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
// Section category names (must satisfy sectionIndexOf + the attribution branch)
// ---------------------------------------------------------------------------

const FLIGHT = "I. ຄ່າປີ້ຍົນໄປ-ກັບ"; // Section I, per-person split branch
const ACCOM = "III. ຄ່າທີ່ພັກ"; // Section III, accommodation (per-room) branch
const VISA = "IV. ຄ່າວີຊ່າ"; // Section IV, per-person split branch

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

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

type Occupant = { userId: number | null; userName: string };
type Split = {
  userId: number | null;
  userName: string;
  allocatedRate: number;
  allocatedAmountLak: number;
};

function exp(row: {
  categoryId: number | null;
  amountLak: number;
  catName: string | null;
  participantUserId?: number | null;
  roomOccupants?: Occupant[] | null;
  splitDetails?: Split[] | null;
  description?: string;
}): Record<string, unknown> {
  return {
    exp: {
      categoryId: row.categoryId,
      amountLak: row.amountLak,
      roomOccupants: row.roomOccupants ?? null,
      splitDetails: row.splitDetails ?? null,
      participantUserId: row.participantUserId ?? null,
      expenseDate: START_DATE,
      id: row.categoryId ?? 0,
      description: row.description ?? "ຄ່າໃຊ້ຈ່າຍ",
      amountPaid: row.amountLak,
      currency: "LAK",
      isNoBill: false,
      remark: null,
    },
    catName: row.catName,
  };
}

/** A split share helper (allocatedRate is irrelevant to attribution). */
function share(userId: number | null, userName: string, allocatedAmountLak: number): Split {
  return { userId, userName, allocatedRate: 0, allocatedAmountLak };
}

/** Find a section group by its 1..6 index from the built report model. */
function sectionByIndex(sections: SectionGroup[], index: number): SectionGroup {
  const sec = sections.find((s) => s.index === index);
  expect(sec, `report must have a Section with index ${index}`).toBeTruthy();
  return sec!;
}

/** Find a section row by its (possibly stale) sub-item snapshot. */
function rowBySubItem(sec: SectionGroup, subItem: string) {
  const row = sec.rows.find((r) => r.subItem === subItem);
  expect(row, `section must contain a row for sub-item "${subItem}"`).toBeTruthy();
  return row!;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("buildTripReportModel — room & flight costs land on the right traveller in the export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.catRows = [];
    state.expenseRows = [];
    state.tripParticipants = [];
  });

  // ── Accommodation (Section III, per-room occupant-set match) ───────────────

  it("accommodation: each room expense lands on its own Section III room row even when mis-filed and travellers were renamed", async () => {
    // Two rooms were planned: the president alone, and the two members sharing.
    // The members have SINCE been renamed in the participant snapshot. The room
    // sub_item snapshots and the expenses' room_occupants both still carry the
    // OLD planning-era names — accommodation matching is purely by occupant SET,
    // so it is independent of the current participant names and the rename never
    // breaks it. Both expenses are deliberately mis-filed under the FIRST room
    // (categoryId 301); the occupant set must re-route the shared-room expense
    // onto room 302.
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla", role: "LEADER", accommodationRate: 500000 },
      { userId: 2, userName: "Ms Noy RENAMED", role: "MEMBER", accommodationRate: 600000 }, // renamed
      { userId: 3, userName: "Ms Dao RENAMED", role: "MEMBER", accommodationRate: 600000 }, // renamed
    ];
    state.catRows = [
      cat(301, ACCOM, "President Khamla", 1000000, 1),
      cat(302, ACCOM, "Ms Noy Phimmasone, Ms Dao Vongsa", 1200000, null), // shared room
    ];
    state.expenseRows = [
      exp({
        categoryId: 301,
        amountLak: 900000,
        catName: ACCOM,
        description: "ຄ່າທີ່ພັກ ຫ້ອງ 1",
        roomOccupants: [{ userId: 1, userName: "President Khamla" }],
      }),
      exp({
        categoryId: 301, // mis-filed onto room 1
        amountLak: 1200000,
        catName: ACCOM,
        description: "ຄ່າທີ່ພັກ ຫ້ອງ 2",
        roomOccupants: [
          { userId: 2, userName: "Ms Noy Phimmasone" },
          { userId: 3, userName: "Ms Dao Vongsa" },
        ],
      }),
    ];

    const sec = sectionByIndex((await buildTripReportModel(1)).sections, 3);

    expect(rowBySubItem(sec, "President Khamla").actualLak).toBe(900000);
    expect(rowBySubItem(sec, "Ms Noy Phimmasone, Ms Dao Vongsa").actualLak).toBe(1200000);
    // The president's room must NOT have absorbed the shared room's spend.
    expect(rowBySubItem(sec, "President Khamla").actualLak).not.toBe(2100000);
    expect(logger.warn).not.toHaveBeenCalled();

    for (const row of sec.rows) {
      expect(isOverBudget(row.budgetLak, row.actualLak)).toBe(false);
    }
  });

  it("accommodation: occupant matching is order-independent (reversed occupant list still finds the room)", async () => {
    state.tripParticipants = [
      { userId: 2, userName: "Ms Noy", role: "MEMBER", accommodationRate: 600000 },
      { userId: 3, userName: "Ms Dao", role: "MEMBER", accommodationRate: 600000 },
    ];
    state.catRows = [
      cat(301, ACCOM, "Ms Noy Phimmasone", 700000, 2),
      // Room sub_item lists Noy first, Dao second.
      cat(302, ACCOM, "Ms Noy Phimmasone, Ms Dao Vongsa", 1200000, null),
    ];
    state.expenseRows = [
      exp({
        categoryId: 302,
        amountLak: 1100000,
        catName: ACCOM,
        // Expense lists the occupants in the OPPOSITE order (Dao first).
        roomOccupants: [
          { userId: 3, userName: "Ms Dao Vongsa" },
          { userId: 2, userName: "Ms Noy Phimmasone" },
        ],
      }),
    ];

    const sec = sectionByIndex((await buildTripReportModel(1)).sections, 3);

    expect(rowBySubItem(sec, "Ms Noy Phimmasone, Ms Dao Vongsa").actualLak).toBe(1100000);
    expect(rowBySubItem(sec, "Ms Noy Phimmasone").actualLak).toBe(0);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  // ── Flight (Section I, per-person split) ───────────────────────────────────

  it("flight id-match path: each renamed traveller's split share lands on their own Section I row, no row over budget", async () => {
    // Flight budget rows were stamped with participant_user_id at plan time; the
    // two members have since been renamed (sub_item snapshots now stale). The
    // single flight expense's split_details carry each share's userId, so the
    // stable id — not the drifted name — must route each share to its own row.
    // The whole expense is filed under the FIRST row (101).
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla", role: "LEADER", accommodationRate: 0 },
      { userId: 2, userName: "Ms Noy RENAMED", role: "MEMBER", accommodationRate: 0 }, // renamed
      { userId: 3, userName: "Ms Dao RENAMED", role: "MEMBER", accommodationRate: 0 }, // renamed
    ];
    state.catRows = [
      cat(101, FLIGHT, "President Khamla", 2000000, 1),
      cat(102, FLIGHT, "Ms Noy Phimmasone", 1500000, 2), // stale snapshot
      cat(103, FLIGHT, "Ms Dao Vongsa", 1500000, 3), // stale snapshot
    ];
    state.expenseRows = [
      exp({
        categoryId: 101, // whole expense filed under the first row
        amountLak: 5000000,
        catName: FLIGHT,
        description: "ຄ່າປີ້ຍົນ",
        splitDetails: [
          share(1, "President Khamla", 2000000),
          share(2, "Ms Noy Phimmasone", 1500000),
          share(3, "Ms Dao Vongsa", 1500000),
        ],
      }),
    ];

    const sec = sectionByIndex((await buildTripReportModel(1)).sections, 1);

    expect(rowBySubItem(sec, "President Khamla").actualLak).toBe(2000000);
    expect(rowBySubItem(sec, "Ms Noy Phimmasone").actualLak).toBe(1500000);
    expect(rowBySubItem(sec, "Ms Dao Vongsa").actualLak).toBe(1500000);
    // The president's row must NOT have absorbed the whole expense.
    expect(rowBySubItem(sec, "President Khamla").actualLak).not.toBe(5000000);
    expect(logger.warn).not.toHaveBeenCalled();

    for (const row of sec.rows) {
      expect(isOverBudget(row.budgetLak, row.actualLak)).toBe(false);
    }
  });

  it("flight legacy name-fallback path: un-stamped rows still attribute each split share to its own Section I row", async () => {
    // Older trip whose flight budget rows predate participant_user_id (column
    // null). No rename, so the sub_item name snapshot still matches the current
    // participant name. Attribution falls back to matching the split share's
    // userName against the sub_item — the SAME per-row outcome as the id path.
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla", role: "LEADER", accommodationRate: 0 },
      { userId: 2, userName: "Ms Noy", role: "MEMBER", accommodationRate: 0 },
    ];
    state.catRows = [
      cat(101, FLIGHT, "President Khamla", 2000000, null), // legacy: not stamped
      cat(102, FLIGHT, "Ms Noy", 1500000, null), // legacy: not stamped
    ];
    state.expenseRows = [
      exp({
        categoryId: 101,
        amountLak: 3500000,
        catName: FLIGHT,
        splitDetails: [
          share(1, "President Khamla", 2000000),
          share(2, "Ms Noy", 1500000),
        ],
      }),
    ];

    const sec = sectionByIndex((await buildTripReportModel(1)).sections, 1);

    expect(rowBySubItem(sec, "President Khamla").actualLak).toBe(2000000);
    expect(rowBySubItem(sec, "Ms Noy").actualLak).toBe(1500000);
    expect(logger.warn).not.toHaveBeenCalled();

    for (const row of sec.rows) {
      expect(isOverBudget(row.budgetLak, row.actualLak)).toBe(false);
    }
  });

  it("flight id-match and name-fallback paths produce identical Section I row actuals (cannot diverge)", async () => {
    // Drive the same mis-filed flight expense twice — once with stamped ids, once
    // with null ids (name-fallback, no rename) — and assert the resulting per-row
    // actuals are identical, guaranteeing the export's two paths stay in lockstep.
    const participants = [
      { userId: 1, userName: "President Khamla", role: "LEADER", accommodationRate: 0 },
      { userId: 2, userName: "Ms Noy", role: "MEMBER", accommodationRate: 0 },
    ];
    const expensesMisFiled = [
      exp({
        categoryId: 101,
        amountLak: 3500000,
        catName: FLIGHT,
        splitDetails: [
          share(1, "President Khamla", 2000000),
          share(2, "Ms Noy", 1500000),
        ],
      }),
    ];

    // Stamped (id-match) run.
    state.tripParticipants = participants;
    state.catRows = [
      cat(101, FLIGHT, "President Khamla", 2000000, 1),
      cat(102, FLIGHT, "Ms Noy", 1500000, 2),
    ];
    state.expenseRows = expensesMisFiled;
    const stampedSec = sectionByIndex((await buildTripReportModel(1)).sections, 1);
    const stamped = Object.fromEntries(stampedSec.rows.map((r) => [r.subItem, r.actualLak]));

    // Legacy (name-fallback) run.
    state.tripParticipants = participants;
    state.catRows = [
      cat(101, FLIGHT, "President Khamla", 2000000, null),
      cat(102, FLIGHT, "Ms Noy", 1500000, null),
    ];
    state.expenseRows = expensesMisFiled;
    const legacySec = sectionByIndex((await buildTripReportModel(1)).sections, 1);
    const legacy = Object.fromEntries(legacySec.rows.map((r) => [r.subItem, r.actualLak]));

    expect(stamped).toEqual(legacy);
  });

  // ── Visa (Section IV, per-person split — same mechanism as flight) ─────────

  it("visa id-match path: each renamed traveller's split share lands on their own Section IV row", async () => {
    state.tripParticipants = [
      { userId: 1, userName: "President Khamla", role: "LEADER", accommodationRate: 0 },
      { userId: 2, userName: "Ms Noy RENAMED", role: "MEMBER", accommodationRate: 0 }, // renamed
    ];
    state.catRows = [
      cat(401, VISA, "President Khamla", 400000, 1),
      cat(402, VISA, "Ms Noy Phimmasone", 400000, 2), // stale snapshot
    ];
    state.expenseRows = [
      exp({
        categoryId: 401, // filed under the first row
        amountLak: 800000,
        catName: VISA,
        description: "ຄ່າວີຊ່າ",
        splitDetails: [
          share(1, "President Khamla", 400000),
          share(2, "Ms Noy Phimmasone", 400000),
        ],
      }),
    ];

    const sec = sectionByIndex((await buildTripReportModel(1)).sections, 4);

    expect(rowBySubItem(sec, "President Khamla").actualLak).toBe(400000);
    expect(rowBySubItem(sec, "Ms Noy Phimmasone").actualLak).toBe(400000);
    expect(rowBySubItem(sec, "President Khamla").actualLak).not.toBe(800000);
    expect(logger.warn).not.toHaveBeenCalled();

    for (const row of sec.rows) {
      expect(isOverBudget(row.budgetLak, row.actualLak)).toBe(false);
    }
  });
});
