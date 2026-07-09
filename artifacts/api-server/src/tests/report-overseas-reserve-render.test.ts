/**
 * Rendering regression test for the OVERSEAS reserve (Section V, ເງິນແຮ) of the
 * trip Excel report.
 *
 * Background: Section V has TWO distinct rendering paths in reportExcel.ts:
 *   1. Budget-category path — when one or more ເງິນແຮ budget categories exist,
 *      each prints allocatedAmount × rateSnapshot in the budget LAK column and
 *      its attributed expense in the actual LAK column. A foreign-currency
 *      reserve category (e.g. USD) must therefore be converted by its frozen
 *      rate, exactly like Sections I/IV.
 *   2. Advance fallback path — when NO ເງິນແຮ category exists, the section falls
 *      back to advancesByCurrency, printing each advance's pre-computed amountLak
 *      in the budget column and 0 in the actual column. A foreign-currency
 *      advance (USD/VND) must print its stored amountLak unchanged.
 *
 * A regression in either path would silently mis-state the reserve in the
 * printed report, just like the accommodation bug did. Sections I–IV already
 * have overseas rendering coverage; this fills the Section V gap by rendering the
 * REAL buildTripExcel for an overseas trip and asserting the EMITTED budget
 * (col 3) and actual (col 6) LAK cells for both paths.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";

const USD_RATE = 21_500; // 1 USD = 21,500 LAK
const VND_RATE = 0.86; // 1 VND = 0.86 LAK
const START_DATE = "2026-01-01";
const END_DATE = "2026-01-03"; // inclusive = 3 days

// ── Path 1: foreign-currency reserve budget category ──────────────────────────
const RESERVE_USD = 100; // USD-denominated reserve budget
const RESERVE_ACTUAL_LAK = 1_500_000; // attributed actual expense LAK

// ── Path 2: advancesByCurrency fallback (no Section V category) ────────────────
const ADVANCE_USD_LAK = 6_450_000; // stored amountLak for the USD advance
const ADVANCE_VND_LAK = 9_000_000; // stored amountLak for the VND advance

// Toggle, flipped per test, that switches the db mock between the two paths.
let mockUseAdvanceFallback = false;

const mockUserRows = [
  { id: 1, fullName: "Overseas O", employeeLevelId: 15, gender: "MALE" },
];
const mockLevelRows = [
  { id: 15, levelNumber: 5, levelName: "L5", perDiemRate: 150_000 },
];
// One overseas allowance row flips the trip into the overseas branch.
const mockOverseasRows = [
  { level: 5, mealRate: 90, accommodationRate: 60, countryCode: "VN" },
];

// Path 1 only: a single USD reserve budget category. The Latin marker RESV keeps
// the data row findable and distinct from the Lao ເງິນແຮ section-header text.
const mockReserveCategoryRows = [
  {
    id: 30,
    tripId: 1,
    categoryName: "V. ເງິນແຮ",
    subItem: "ເງິນແຮ-RESV",
    participantUserId: null,
    allocatedAmount: RESERVE_USD,
    currency: "USD",
    rateSnapshot: USD_RATE,
  },
];

// Path 1 only: one actual expense for the reserve category so the attributed
// actual LAK is the whole amount (single-row categories attribute as-is).
const mockReserveExpenseRows = [
  {
    exp: {
      categoryId: 30,
      amountLak: RESERVE_ACTUAL_LAK,
      amountPaid: 70,
      currency: "USD",
      roomOccupants: null,
      splitDetails: null,
      participantUserId: null,
      expenseDate: START_DATE,
      description: "Reserve spend",
      isNoBill: false,
      remark: null,
    },
    catName: "V. ເງິນແຮ",
  },
];

// Path 2 only: two foreign-currency advances, each carrying its own pre-computed
// amountLak. The fallback prints these verbatim in the budget column.
const mockAdvanceRows = [
  { currency: "USD", amount: 300, amountLak: ADVANCE_USD_LAK, givenAt: START_DATE },
  { currency: "VND", amount: 5_000_000, amountLak: ADVANCE_VND_LAK, givenAt: START_DATE },
];

const mockTripRow = {
  trip: {
    id: 1,
    ownerId: 1,
    tripName: "Overseas Reserve Trip",
    destination: "Vietnam",
    startDate: START_DATE,
    endDate: END_DATE,
    baseCurrency: "LAK",
    status: "ACTIVE",
    projectCode: "AIDC",
    perDiemEnabled: true,
    exchangeRates: [
      { currency: "USD", rate: USD_RATE },
      { currency: "VND", rate: VND_RATE },
    ],
    participants: [
      { userId: 1, userName: "Overseas O", role: "MEMBER", accommodationRate: 0 },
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
            return { innerJoin: () => ({ where: () => Promise.resolve([mockTripRow]) }) };
          case "budgetCategories":
            return {
              where: () => ({
                orderBy: () =>
                  Promise.resolve(mockUseAdvanceFallback ? [] : mockReserveCategoryRows),
              }),
            };
          case "dailyExpenses":
            return {
              leftJoin: () => ({
                where: () => ({
                  orderBy: () =>
                    Promise.resolve(mockUseAdvanceFallback ? [] : mockReserveExpenseRows),
                }),
              }),
            };
          case "advanceCashRecords":
            return {
              where: () => ({
                orderBy: () =>
                  Promise.resolve(mockUseAdvanceFallback ? mockAdvanceRows : []),
              }),
            };
          case "exchangeLogs":
            return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
          case "users":
            return { where: () => Promise.resolve(mockUserRows) };
          case "overseasAllowances":
            return { where: () => Promise.resolve(mockOverseasRows) };
          case "employeeLevels":
            return { where: () => Promise.resolve(mockLevelRows) };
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

describe("buildTripExcel — overseas reserve (Section V) rendering", () => {
  it("path 1: converts a USD reserve budget category to LAK and emits its actual", async () => {
    mockUseAdvanceFallback = false;
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    // A USD reserve is now recorded in the USD sub-column only — never converted
    // into the LAK column. Budget group: cols 3=LAK, 4=FCY, 5=USD. Actual group:
    // cols 6=LAK, 7=FCY, 8=USD.
    const reserveRow = findRowByContent(ws, "RESV");
    expect(reserveRow).not.toBeNull();
    expect(reserveRow!.getCell(3).value).toBeNull();
    expect(reserveRow!.getCell(5).value).toBe(RESERVE_USD);
    expect(reserveRow!.getCell(6).value).toBeNull();
    // Actual native = attributed actual LAK back-converted at the USD rate.
    expect(reserveRow!.getCell(8).value).toBe(
      Math.round((RESERVE_ACTUAL_LAK / USD_RATE) * 100) / 100,
    );
  });

  it("path 2: falls back to advancesByCurrency, printing each advance's amountLak as budget and 0 actual", async () => {
    mockUseAdvanceFallback = true;
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    // The fallback row label is `ເງິນແຮ <CCY> <amount>`; the Section V header
    // row carries only "ເງິນແຮ", so adding the currency fragment isolates the
    // data row.
    const usdRow = findRowByContent(ws, "ເງິນແຮ", "USD");
    expect(usdRow).not.toBeNull();
    // USD advance goes to the USD budget sub-column (native amount), LAK null.
    expect(usdRow!.getCell(3).value).toBeNull();
    expect(usdRow!.getCell(5).value).toBe(300);
    expect(usdRow!.getCell(6).value).toBeNull();
    expect(usdRow!.getCell(8).value).toBe(0);

    const vndRow = findRowByContent(ws, "ເງິນແຮ", "VND");
    expect(vndRow).not.toBeNull();
    // The trip's FCY is VND (Vietnam), so the VND advance lands in the FCY
    // sub-column (budget col 4) as its native amount, LAK col empty.
    expect(vndRow!.getCell(3).value).toBeNull();
    expect(vndRow!.getCell(4).value).toBe(5_000_000);
    expect(vndRow!.getCell(6).value).toBeNull();
    expect(vndRow!.getCell(7).value).toBe(0);
  });
});
