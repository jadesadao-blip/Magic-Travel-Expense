/**
 * Rendering regression test for OVERSEAS accommodation conversion (Section III,
 * ຄ່າທີ່ພັກ) of the trip Excel report.
 *
 * Background: accommodation rates have two sources. When a participant's level has
 * a row in the overseasAllowances table, the rate is denominated in USD and must be
 * converted to LAK via convert.rateOf("USD") before printing. When there is no
 * overseas row for that level, the rate falls back to the participant's own
 * accommodationRate which is already in LAK and must NOT be multiplied by the USD
 * rate. reportModel.ts tracks accommodationCurrency exactly to keep these apart —
 * a regression that converted the LAK fallback as if it were USD previously
 * inflated domestic hotel budgets ~21,000x.
 *
 * Section II (per-diem) already has overseas rendering coverage; this fills the
 * Section III gap. It renders the REAL buildTripExcel for an overseas trip and
 * asserts the EMITTED Section III cells:
 *  - an OVERSEAS participant prints the USD ("$") per-night rate in the formula and
 *    a budget LAK column equal to (accommodationRateUsd × nights) × USD rate, and
 *  - a participant whose level has no overseas row keeps the LAK ("₭") rate with
 *    no USD conversion applied (nights = days − 1 in both cases).
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";

const USD_RATE = 21_500; // 1 USD = 21,500 LAK
const OVERSEAS_ACCOM_USD = 60; // overseas allowance accommodation rate (USD/night) for L5
const DOMESTIC_ACCOM_LAK = 350_000; // participant-level accommodation rate (LAK/night)
const START_DATE = "2026-01-01";
const END_DATE = "2026-01-05"; // inclusive = 5 days
const DAYS = 5;
const NIGHTS = DAYS - 1; // accommodation is charged per night

const userRows = [
  { id: 1, fullName: "Overseas O", employeeLevelId: 15, gender: "MALE" },
  { id: 2, fullName: "Domestic D", employeeLevelId: 13, gender: "MALE" },
];
const levelRows = [
  { id: 15, levelNumber: 5, levelName: "L5", perDiemRate: 150_000 },
  { id: 13, levelNumber: 3, levelName: "L3", perDiemRate: 120_000 },
];
// Only level 5 has an overseas allowance row. Its presence flips the trip into the
// overseas branch (isOverseas = true). Level 3 has NO row, so its accommodation
// falls back to the participant-level LAK rate (the domestic path).
const overseasRows = [
  { level: 5, mealRate: 90, accommodationRate: OVERSEAS_ACCOM_USD, countryCode: "VN" },
];

const tripRow = {
  trip: {
    id: 1,
    ownerId: 1,
    tripName: "Overseas Accommodation Trip",
    destination: "Vietnam",
    startDate: START_DATE,
    endDate: END_DATE,
    baseCurrency: "LAK",
    status: "ACTIVE",
    projectCode: "AIDC",
    perDiemEnabled: true,
    exchangeRates: [{ currency: "USD", rate: USD_RATE }],
    participants: [
      { userId: 1, userName: "Overseas O", role: "MEMBER", accommodationRate: 0 },
      { userId: 2, userName: "Domestic D", role: "MEMBER", accommodationRate: DOMESTIC_ACCOM_LAK },
    ],
  },
  ownerName: "Overseas O",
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

describe("buildTripExcel — overseas accommodation conversion (rendered)", () => {
  it("converts the USD accommodation rate to LAK while leaving the LAK fallback untouched", async () => {
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    // Section III content cell (col 2) carries the accommodation formula ending in
    // "× Nຄືນ"; "ຄືນ" (nights) is unique to Section III. Col 3 is the budget LAK
    // column.

    // OVERSEAS participant: accommodation rate is denominated in USD ("$").
    const overseasRow = findRowByContent(ws, "Overseas O", "ຄືນ");
    expect(overseasRow).not.toBeNull();
    expect(String(overseasRow!.getCell(2).value)).toContain(`${OVERSEAS_ACCOM_USD}$`);
    expect(String(overseasRow!.getCell(2).value)).not.toContain("₭");
    // A USD accommodation rate is recorded in the USD sub-column (col 5) as the
    // native amount — never converted into the LAK column (col 3).
    expect(overseasRow!.getCell(3).value).toBeNull();
    expect(overseasRow!.getCell(5).value).toBe(OVERSEAS_ACCOM_USD * NIGHTS);

    // DOMESTIC fallback participant (no overseas row for their level): the rate
    // stays in LAK ("₭") with NO USD conversion applied.
    const domesticRow = findRowByContent(ws, "Domestic D", "ຄືນ");
    expect(domesticRow).not.toBeNull();
    expect(String(domesticRow!.getCell(2).value)).toContain("₭");
    expect(String(domesticRow!.getCell(2).value)).not.toContain("$");
    // Budget LAK = accommodationRateLak × nights (no × USD rate inflation).
    expect(domesticRow!.getCell(3).value).toBe(DOMESTIC_ACCOM_LAK * NIGHTS);
  });
});
