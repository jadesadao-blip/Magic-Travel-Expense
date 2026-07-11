/**
 * Regression test for the domestic president per-diem reduction in the trip
 * report model (buildTripReportModel).
 *
 * Background: when an L8 president is on a DOMESTIC trip, every non-president's
 * per-diem is reduced to 70% — this reduction is applied to the auto-generated
 * per-diem expense (perDiemExpenseGenerator) and to the planned budget. The
 * shared calculatePerDiem helper deliberately leaves its domestic branch at the
 * full rate (per_diem_records relies on that), so reportModel must apply the
 * reduction itself. Previously it did not, and the printed PDF/Excel report
 * showed 100% per-diem for non-presidents while the actual recorded expenses
 * showed 70% — making the report disagree with reality.
 *
 * This test drives the real buildTripReportModel against a mocked DB for a
 * domestic trip with an L8 president and one L5 member, and asserts:
 *  - the non-president's report per-diem == the actual generated per-diem (70%)
 *  - the president still shows 100%
 *
 * The "actual" value is computed here using the exact same formula the
 * perDiemExpenseGenerator domestic branch uses (calculatePerDiem total ×
 * domesticReduction), so the assertion genuinely proves report == actual.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";
import { calculatePerDiem } from "../lib/perDiem";

const PRES_RATE_LAK = 200_000;
const MEMBER_RATE_LAK = 150_000;
const START_DATE = "2026-01-01";
const END_DATE = "2026-01-05"; // inclusive = 5 days
const DAYS = 5;

const userRows = [
  { id: 1, fullName: "President P", employeeLevelId: 18, gender: "MALE" },
  { id: 2, fullName: "Member M", employeeLevelId: 15, gender: "MALE" },
];
const levelRows = [
  { id: 18, levelNumber: 8, levelName: "L8", perDiemRate: PRES_RATE_LAK },
  { id: 15, levelNumber: 5, levelName: "L5", perDiemRate: MEMBER_RATE_LAK },
];

const tripRow = {
  trip: {
    id: 1,
    ownerId: 1,
    tripName: "Domestic President Trip",
    destination: "Luang Prabang",
    startDate: START_DATE,
    endDate: END_DATE,
    baseCurrency: "LAK",
    status: "ACTIVE",
    projectCode: "AIDC",
    perDiemEnabled: true,
    exchangeRates: [],
    participants: [
      { userId: 1, userName: "President P", role: "LEADER", accommodationRate: 0 },
      { userId: 2, userName: "Member M", role: "MEMBER", accommodationRate: 0 },
    ],
  },
  ownerName: "President P",
};

vi.mock("@workspace/db", () => ({
  db: {
    select: (_fields?: unknown) => ({
      from: (table: any) => {
        switch (table.__table) {
          case "trips":
            return { innerJoin: () => ({ where: () => Promise.resolve([tripRow]) }) };
          case "budgetCategories":
            return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
          case "dailyExpenses":
            return { leftJoin: () => ({ where: () => ({ orderBy: () => Promise.resolve([]) }) }) };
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

import { buildTripReportModel } from "../lib/reportModel";
import { assertPerDiemFixtureWillGenerate } from "./helpers/perDiemFixtureGuard";

/**
 * Mirror of the perDiemExpenseGenerator domestic branch: the "actual" amount
 * recorded for a participant on a domestic trip with a president.
 */
function actualDomesticPerDiem(perDiemRateLak: number, isPresident: boolean, tripHasPresident: boolean): number {
  const result = calculatePerDiem({
    tripType: "domestic",
    employeeLevel: 5,
    gender: "MALE",
    tripHasPresident,
    numberOfDays: DAYS,
    mealRateLak: perDiemRateLak,
  });
  const domesticReduction = tripHasPresident && !isPresident ? 0.7 : 1;
  return result.totalAmount * domesticReduction;
}

describe("buildTripReportModel — domestic president per-diem reduction", () => {
  // The per-diem generator early-returns (generates ZERO rows) for several
  // conditions: perDiemEnabled false, Vientiane Capital destination, empty
  // participants, or a non-positive day span. If this fixture ever drifted into
  // any of those states the report would have no per-diem to reduce, yet the
  // assertions below could still pass trivially. This guard fails loudly the
  // moment that happens, so the reduction assertions always run against a
  // fixture that genuinely produces per-diem rows.
  it("guard: base fixture does NOT trip any generator early-return branch", () => {
    assertPerDiemFixtureWillGenerate(tripRow.trip);
  });

  it("reduces non-president per-diem to 70% to match the actual generated expense", async () => {
    const model = await buildTripReportModel(1);

    const president = model.participants.find((p) => p.userId === 1)!;
    const member = model.participants.find((p) => p.userId === 2)!;

    expect(model.tripHasPresident).toBe(true);
    expect(model.isOverseas).toBe(false);

    // President: full rate (100%).
    expect(president.perDiemMultiplier).toBe(1);
    expect(president.perDiemTotal).toBe(actualDomesticPerDiem(PRES_RATE_LAK, true, true));
    expect(president.perDiemTotal).toBe(PRES_RATE_LAK * DAYS);

    // Non-president: reduced to 70%, matching the actual generated per-diem.
    expect(member.perDiemMultiplier).toBe(0.7);
    expect(member.perDiemTotal).toBe(actualDomesticPerDiem(MEMBER_RATE_LAK, false, true));
    expect(member.perDiemTotal).toBe(MEMBER_RATE_LAK * DAYS * 0.7);

    // The formula string surfaces the 70% adjustment so the printed report is
    // self-explanatory.
    expect(member.perDiemFormula).toContain("*70%");
    expect(president.perDiemFormula).not.toContain("%");
  });
});
