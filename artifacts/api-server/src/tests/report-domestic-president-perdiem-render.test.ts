/**
 * Rendering regression test for the domestic president per-diem reduction.
 *
 * Background: the model-level test (report-domestic-president-perdiem.test.ts)
 * proves buildTripReportModel reduces a non-president's per-diem to 70% on a
 * DOMESTIC trip that has an L8 president. But the user-visible documents are
 * rendered by buildTripExcel (reportExcel.ts), which reads
 * model.participants[].perDiemTotal / perDiemFormula and prints them in
 * Section II ("ອັດຕາກິນຂອງພະນັກງານ"). A rendering regression could silently
 * print 100% even though the model is correct, so this test renders the actual
 * Excel for a domestic L8-president trip and asserts the EMITTED cells contain
 * the reduced per-diem total and the "*70%" adjustment for the non-president,
 * and the full 100% figure (no percentage adjustment) for the president.
 *
 * It drives the REAL buildTripReportModel through the REAL buildTripExcel via a
 * mocked DB (the same fixture shape as the model test), so the assertion proves
 * the printed document — not just the model — shows the reduced figure.
 *
 * The PDF renderer (reportPdf.ts) does NOT print per-diem totals/formulas — its
 * Section 2 budget-vs-actual table reads from budget categories and its
 * participants section only prints the meal rate — so the per-diem reduction is
 * only observable in the Excel output, which is what this test covers.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";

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

describe("buildTripExcel — domestic president per-diem reduction (rendered)", () => {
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

  it("prints the reduced 70% per-diem for the non-president and 100% for the president", async () => {
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    // Section II content cell (col 2) carries the per-diem formula; col 3 is the
    // budget LAK column (= perDiemTotal for a domestic LAK trip).

    // Non-president: the "*70%" adjustment is printed and the LAK total is the
    // reduced figure (150,000 × 5 days × 70% = 525,000).
    const memberRow = findRowByContent(ws, "Member M", "*70%");
    expect(memberRow).not.toBeNull();
    expect(memberRow!.getCell(3).value).toBe(MEMBER_RATE_LAK * DAYS * 0.7);
    expect(String(memberRow!.getCell(2).value)).toContain("*70%");

    // President: full rate, no percentage adjustment, full LAK total
    // (200,000 × 5 days = 1,000,000).
    const presidentRow = findRowByContent(ws, "President P", "(ປະທານ)");
    expect(presidentRow).not.toBeNull();
    expect(presidentRow!.getCell(3).value).toBe(PRES_RATE_LAK * DAYS);
    expect(String(presidentRow!.getCell(2).value)).not.toContain("%");
  });
});
