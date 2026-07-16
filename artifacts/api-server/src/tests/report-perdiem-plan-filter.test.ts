/**
 * Regression lock for PDF/Excel Section II (per-diem) following the SAVED PLAN
 * (Task: "deleted meal rates stay deleted"), including the rename edge case.
 *
 * Rules under test (buildPlanTable in src/lib/reportModel.ts):
 *  1. A traveller whose named per-diem budget row (subItem = name) was deleted
 *     from the plan is OMITTED from Section II.
 *  2. A traveller whose named row exists is kept — even if the user was
 *     RENAMED in the users table after planning (the plan row carries the
 *     old snapshot name, so matching must accept the participant's snapshot
 *     userName, not only the current fullName).
 *  3. A legacy unnamed per-diem row (subItem = null) keeps EVERY traveller.
 *  4. No per-diem plan rows at all → Section II is empty.
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({
  catRows: [] as Array<Record<string, unknown>>,
}));

const START_DATE = "2026-01-01";
const END_DATE = "2026-01-03"; // inclusive = 3 days

const tripRow = {
  trip: {
    id: 1,
    ownerId: 1,
    tripName: "Plan Filter Trip",
    destination: "Luang Prabang", // domestic, per-diem eligible
    startDate: START_DATE,
    endDate: END_DATE,
    baseCurrency: "LAK",
    status: "ACTIVE",
    projectCode: "AIDC",
    perDiemEnabled: true,
    exchangeRates: [],
    participants: [
      // Snapshot names as they were at plan time. User 2 was RENAMED in the
      // users table afterwards (see userRows below).
      { userId: 1, userName: "President Khamla", role: "LEADER", accommodationRate: 0 },
      { userId: 2, userName: "Ms Noy (Old)", role: "MEMBER", accommodationRate: 0 },
      { userId: 3, userName: "Mr Bounmy", role: "MEMBER", accommodationRate: 0 },
    ],
  },
  ownerName: "President Khamla",
};

const userRows = [
  { id: 1, fullName: "President Khamla", employeeLevelId: 11, gender: "MALE" },
  // Renamed AFTER planning — current fullName differs from the plan snapshot.
  { id: 2, fullName: "Ms Noy Phimmasone (New)", employeeLevelId: 12, gender: "FEMALE" },
  { id: 3, fullName: "Mr Bounmy", employeeLevelId: 12, gender: "MALE" },
];
const levelRows = [
  { id: 11, levelNumber: 1, levelName: "L1", perDiemRate: 200_000 },
  { id: 12, levelNumber: 2, levelName: "L2", perDiemRate: 150_000 },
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
              leftJoin: () => ({ where: () => ({ orderBy: () => Promise.resolve([]) }) }),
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

import { buildTripReportModel, buildPlanTable } from "../lib/reportModel";

function perDiemCat(id: number, subItem: string | null) {
  return {
    id,
    tripId: 1,
    categoryName: "II. ອັດຕາກິນຂອງພະນັກງານ",
    subItem,
    participantUserId: null,
    allocatedAmount: 0,
    currency: "LAK",
    rateSnapshot: 1,
  };
}

async function sectionIIContents(): Promise<string[]> {
  const model = await buildTripReportModel(1);
  const plan = buildPlanTable(model);
  const secII = plan.sections.find((s) => s.roman === "II")!;
  return secII.rows.map((r) => r.content);
}

describe("buildPlanTable — Section II follows the saved per-diem plan", () => {
  beforeEach(() => {
    state.catRows = [];
  });

  it("omits a traveller whose named per-diem row was deleted from the plan", async () => {
    // Rows for Khamla and Bounmy only — Ms Noy's row was deleted.
    state.catRows = [
      perDiemCat(101, "President Khamla"),
      perDiemCat(102, "Mr Bounmy"),
    ];

    const contents = await sectionIIContents();

    expect(contents.some((c) => c.includes("President Khamla"))).toBe(true);
    expect(contents.some((c) => c.includes("Mr Bounmy"))).toBe(true);
    expect(contents.some((c) => c.includes("Ms Noy"))).toBe(false);
  });

  it("keeps a RENAMED traveller whose plan row carries the old snapshot name", async () => {
    // Ms Noy's row exists under her plan-time snapshot name; she was renamed
    // in the users table afterwards. She must still appear in Section II
    // (rendered under her CURRENT name).
    state.catRows = [
      perDiemCat(101, "President Khamla"),
      perDiemCat(102, "Ms Noy (Old)"),
      perDiemCat(103, "Mr Bounmy"),
    ];

    const contents = await sectionIIContents();

    expect(contents).toHaveLength(3);
    expect(contents.some((c) => c.includes("Ms Noy Phimmasone (New)"))).toBe(true);
  });

  it("keeps every traveller when a legacy unnamed per-diem row exists (unnamed-only plan)", async () => {
    state.catRows = [perDiemCat(101, null)];

    const contents = await sectionIIContents();

    expect(contents).toHaveLength(3);
  });

  it("named rows win: a stale unnamed row does NOT resurrect a deleted traveller", async () => {
    // Mixed plan — named rows exist for Khamla and Bounmy; Ms Noy's named row
    // was deleted but a legacy unnamed row lingers. She must stay omitted.
    state.catRows = [
      perDiemCat(100, null),
      perDiemCat(101, "President Khamla"),
      perDiemCat(102, "Mr Bounmy"),
    ];

    const contents = await sectionIIContents();

    expect(contents).toHaveLength(2);
    expect(contents.some((c) => c.includes("President Khamla"))).toBe(true);
    expect(contents.some((c) => c.includes("Mr Bounmy"))).toBe(true);
    expect(contents.some((c) => c.includes("Ms Noy"))).toBe(false);
  });

  it("renders an empty Section II when the plan has no per-diem rows at all", async () => {
    state.catRows = [];

    const contents = await sectionIIContents();

    expect(contents).toHaveLength(0);
  });
});
