/**
 * Rendering regression test for the OVERSEAS female-with-president per-diem rule.
 *
 * Background: the overseas branch of calculatePerDiem (perDiem.ts) has a rule the
 * domestic branch does NOT share — when a president is on an overseas trip, every
 * FEMALE participant's per-diem is reduced to 70% (ruleApplied
 * "female_70pct_with_president"). A sibling test
 * (report-overseas-perdiem-render.test.ts) proves MALE participants keep the full
 * 100% USD rate on the same kind of trip. This test fills the remaining gap: it
 * proves the PRINTED Excel report actually shows the reduced 70% figure for a
 * woman.
 *
 * A regression here would silently overpay or misreport women's allowances — the
 * report would print the full 100% USD figure (and drop the "*70%" adjustment)
 * while the auto-generated per-diem expense applies the reduction, breaking the
 * budget-vs-actual parity. This test renders the REAL buildTripExcel for an
 * overseas trip with an L8 president and asserts the EMITTED Section II cells:
 *  - the FEMALE non-president carries the "*70%" adjustment in the formula and a
 *    budget LAK column equal to (mealRateUsd × 70% × days) × USD rate, and
 *  - a MALE non-president on the SAME trip keeps the full 100% figure (no "%").
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";

const USD_RATE = 21_500; // 1 USD = 21,500 LAK
const PRES_MEAL_USD = 120; // overseas allowance meal rate for L8
const MEMBER_MEAL_USD = 90; // overseas allowance meal rate for L5
const FEMALE_MULTIPLIER = 0.7; // overseas female-with-president reduction
const START_DATE = "2026-01-01";
const END_DATE = "2026-01-05"; // inclusive = 5 days
const DAYS = 5;

const userRows = [
  { id: 1, fullName: "President P", employeeLevelId: 18, gender: "MALE" },
  { id: 2, fullName: "Member M", employeeLevelId: 15, gender: "MALE" },
  { id: 3, fullName: "Member F", employeeLevelId: 15, gender: "FEMALE" },
];
const levelRows = [
  { id: 18, levelNumber: 8, levelName: "L8", perDiemRate: 200_000 },
  { id: 15, levelNumber: 5, levelName: "L5", perDiemRate: 150_000 },
];
// Overseas allowance rows keyed by level (countryCode VN = Vietnam). Their
// presence is what flips the trip into the overseas branch (isOverseas = true).
const overseasRows = [
  { level: 8, mealRate: PRES_MEAL_USD, accommodationRate: 80, countryCode: "VN" },
  { level: 5, mealRate: MEMBER_MEAL_USD, accommodationRate: 60, countryCode: "VN" },
];

const tripRow = {
  trip: {
    id: 1,
    ownerId: 1,
    tripName: "Overseas President Trip",
    destination: "Vietnam",
    startDate: START_DATE,
    endDate: END_DATE,
    baseCurrency: "LAK",
    status: "ACTIVE",
    projectCode: "AIDC",
    perDiemEnabled: true,
    exchangeRates: [{ currency: "USD", rate: USD_RATE }],
    participants: [
      { userId: 1, userName: "President P", role: "LEADER", accommodationRate: 0 },
      { userId: 2, userName: "Member M", role: "MEMBER", accommodationRate: 0 },
      { userId: 3, userName: "Member F", role: "MEMBER", accommodationRate: 0 },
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
            // Legacy-style unnamed per-diem plan row: keeps every participant in
            // Section II (the saved plan now filters Section II rows).
            return { where: () => ({ orderBy: () => Promise.resolve([
          {
            id: 99,
            tripId: 1,
            categoryName: "II. ອັດຕາກິນຂອງພະນັກງານ",
            subItem: null,
            participantUserId: null,
            allocatedAmount: 0,
            currency: "LAK",
            rateSnapshot: 1,
          },
            ]) }) };
          case "dailyExpenses":
            return { leftJoin: () => ({ where: () => ({ orderBy: () => Promise.resolve([]) }) }) };
          case "advanceCashRecords":
            return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
          case "exchangeLogs":
            return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
          case "users":
            return { where: () => Promise.resolve(userRows) };
          case "overseasAllowances":
            return { where: () => Promise.resolve(overseasRows) };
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

import { buildTripExcel } from "../lib/reportExcel";
import { assertPerDiemFixtureWillGenerate } from "./helpers/perDiemFixtureGuard";

const PLAN_SHEET = "ແຜນງົບ & ສະສາງ";

async function loadWorkbook(buf: Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb;
}

/** Find the first row whose column-2 text contains every given fragment. */
function findRowByContent(ws: ExcelJS.Worksheet, ...fragments: string[]): ExcelJS.Row | null {
  let found: ExcelJS.Row | null = null;
  ws.eachRow((row) => {
    if (found) return;
    const c2 = row.getCell(2).value;
    if (c2 != null && fragments.every((f) => String(c2).includes(f))) found = row;
  });
  return found;
}

describe("buildTripExcel — overseas female-with-president per-diem (rendered)", () => {
  // The per-diem generator early-returns (generates ZERO rows) for several
  // conditions: perDiemEnabled false, Vientiane Capital destination, empty
  // participants, or a non-positive day span. If this fixture ever drifted into
  // any of those states the rendered report would have no per-diem to print,
  // yet the assertions below could still pass trivially. This guard fails
  // loudly the moment that happens, so the render assertions always run against
  // a fixture that genuinely produces per-diem rows.
  it("guard: base fixture does NOT trip any generator early-return branch", () => {
    assertPerDiemFixtureWillGenerate(tripRow.trip);
  });

  it("prints the *70% reduction for a woman and keeps the full 100% for a man on the same trip", async () => {
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    // Section II content cell (col 2) carries the per-diem formula; col 3 is the
    // budget LAK column (= USD perDiemTotal × USD rate for an overseas trip).
    // "ອັດຕາກິນ" is the per-diem formula prefix, unique to Section II (Section I
    // airfare prints "Member F (ໄປ-ກັບ)" which also contains the name).

    // FEMALE non-president: overseas president rule reduces her to 70%.
    const femaleRow = findRowByContent(ws, "Member F", "ອັດຕາກິນ");
    expect(femaleRow).not.toBeNull();
    // Formula is denominated in USD: it carries the "$" marker, not "₭".
    expect(String(femaleRow!.getCell(2).value)).toContain("$");
    expect(String(femaleRow!.getCell(2).value)).not.toContain("₭");
    // The reduction is printed as a "*70%" adjustment in the formula.
    expect(String(femaleRow!.getCell(2).value)).toContain("*70%");
    // USD per-diem is recorded in the USD sub-column (col 5) as the native
    // amount — never converted into the LAK column (col 3).
    expect(femaleRow!.getCell(3).value).toBeNull();
    expect(femaleRow!.getCell(5).value).toBe(
      Math.round(MEMBER_MEAL_USD * FEMALE_MULTIPLIER * DAYS * 100) / 100,
    );

    // MALE non-president on the SAME trip: full 100% overseas rate, no reduction.
    const maleRow = findRowByContent(ws, "Member M", "ອັດຕາກິນ");
    expect(maleRow).not.toBeNull();
    expect(String(maleRow!.getCell(2).value)).toContain("$");
    expect(String(maleRow!.getCell(2).value)).not.toContain("₭");
    // No reduction for a man even though an L8 president is present.
    expect(String(maleRow!.getCell(2).value)).not.toContain("%");
    // Full USD per-diem total recorded in the USD sub-column, LAK col empty.
    expect(maleRow!.getCell(3).value).toBeNull();
    expect(maleRow!.getCell(5).value).toBe(
      Math.round(MEMBER_MEAL_USD * DAYS * 100) / 100,
    );
  });
});
