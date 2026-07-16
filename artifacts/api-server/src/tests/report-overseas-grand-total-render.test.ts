/**
 * Rendering regression test for the trip Excel report's grand-total row
 * ("ລວມທັງໝົດ").
 *
 * Background: Sections I–V each emit their own data rows (airfare, per-diem,
 * accommodation, visa, reserve). Every emitted dataRow accumulates into a single
 * running `tot` accumulator, and the bottom total row prints that accumulator's
 * budget LAK (col 3), actual LAK (col 6) and remaining LAK (col 9). The
 * per-section emission tests guarantee individual rows are correct, but nothing
 * pins the total: a regression in any per-section emission could leave the rows
 * right while the grand total silently drifts — and the total is what readers
 * trust at a glance.
 *
 * This renders the REAL buildTripExcel for an overseas trip whose categories span
 * multiple sections (USD airfare in Section I + USD reserve in Section V, plus the
 * always-emitted per-participant per-diem (II) and accommodation (III) rows). It
 * then sums every emitted section data row's LAK columns and asserts the total
 * row equals that sum, section by section. All section amounts resolve to integer
 * LAK (USD rates × integers, integer LAK rates), so the per-row Math.round is a
 * no-op and sum-of-rows exactly equals the rounded accumulator.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";

const USD_RATE = 21_500; // 1 USD = 21,500 LAK
const START_DATE = "2026-01-01";
const END_DATE = "2026-01-03"; // inclusive = 3 days, 2 nights

// ── Section I: USD airfare budget category + its actual expense ────────────────
const AIRFARE_USD = 200; // USD-denominated airfare budget
const AIRFARE_ACTUAL_LAK = 4_128_000;

// ── Section V: USD reserve budget category + its actual expense ────────────────
const RESERVE_USD = 100; // USD-denominated reserve budget
const RESERVE_ACTUAL_LAK = 1_500_000;

const mockUserRows = [
  { id: 1, fullName: "Overseas O", employeeLevelId: 15, gender: "MALE" },
];
const mockLevelRows = [
  { id: 15, levelNumber: 5, levelName: "L5", perDiemRate: 150_000 },
];
// One overseas allowance row flips the trip into the overseas branch. mealRate
// and accommodationRate are USD; converted at USD_RATE they stay integer LAK.
const mockOverseasRows = [
  { level: 5, mealRate: 90, accommodationRate: 60, countryCode: "VN" },
];

// Section I airfare (id 10) + Section V reserve (id 30) budget categories. Unique
// Latin markers in sub_item keep each data row findable and distinct from the Lao
// section-header text.
const mockCategoryRows = [
  {
    id: 10,
    tripId: 1,
    categoryName: "I. ຄ່າປີ້ຍົນໄປ-ກັບ",
    subItem: "ປີ້ຍົນ-AIR",
    participantUserId: null,
    allocatedAmount: AIRFARE_USD,
    currency: "USD",
    rateSnapshot: USD_RATE,
  },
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
  // Legacy-style unnamed per-diem plan row: keeps every participant in
  // Section II (the saved plan now filters Section II rows).
  {
    id: 40,
    tripId: 1,
    categoryName: "II. ອັດຕາກິນຂອງພະນັກງານ",
    subItem: null,
    participantUserId: null,
    allocatedAmount: 0,
    currency: "LAK",
    rateSnapshot: 1,
  },
];

// One actual expense per category so the attributed actual LAK is the whole
// amount (single-row categories attribute as-is).
const mockExpenseRows = [
  {
    exp: {
      categoryId: 10,
      amountLak: AIRFARE_ACTUAL_LAK,
      amountPaid: 192,
      currency: "USD",
      roomOccupants: null,
      splitDetails: null,
      participantUserId: null,
      expenseDate: START_DATE,
      description: "Airfare",
      isNoBill: false,
      remark: null,
    },
    catName: "I. ຄ່າປີ້ຍົນໄປ-ກັບ",
  },
  {
    exp: {
      categoryId: 30,
      amountLak: RESERVE_ACTUAL_LAK,
      amountPaid: 70,
      currency: "USD",
      roomOccupants: null,
      splitDetails: null,
      participantUserId: null,
      expenseDate: END_DATE,
      description: "Reserve spend",
      isNoBill: false,
      remark: null,
    },
    catName: "V. ເງິນແຮ",
  },
];

const mockTripRow = {
  trip: {
    id: 1,
    ownerId: 1,
    tripName: "Overseas Grand Total Trip",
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
            return { where: () => ({ orderBy: () => Promise.resolve(mockCategoryRows) }) };
          case "dailyExpenses":
            return { leftJoin: () => ({ where: () => ({ orderBy: () => Promise.resolve(mockExpenseRows) }) }) };
          case "advanceCashRecords":
            return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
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
  externalExchangesTable: {},
} satisfies DbMockModule));

import { buildTripExcel } from "../lib/reportExcel";

const PLAN_SHEET = "ແຜນງົບ & ສະສາງ";
const TOTAL_LABEL = "ລວມທັງໝົດ";

async function loadWorkbook(buf: Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb;
}

describe("buildTripExcel — grand-total row reconciliation", () => {
  it("the total row's LAK columns equal the sum of every emitted section data row", async () => {
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    // Locate the grand-total row (col-2 label) and remember its row number so we
    // only sum the section data rows that precede it (the ledger lives below it).
    let totalRow: ExcelJS.Row | null = null;
    ws.eachRow((row) => {
      if (!totalRow && String(row.getCell(2).value ?? "") === TOTAL_LABEL) totalRow = row;
    });
    expect(totalRow).not.toBeNull();
    const totalRowNumber = totalRow!.number;

    // Locate the plan-table header row ("ລ/ດ" in col 1) so the per-currency trip
    // summary block above it (which also carries numbers in column 3) is not
    // mistaken for section data rows.
    let headerRowNumber = 0;
    ws.eachRow((row) => {
      if (!headerRowNumber && String(row.getCell(1).value ?? "") === "ລ/ດ") headerRowNumber = row.number;
    });
    expect(headerRowNumber).toBeGreaterThan(0);

    // Each data row now records its amount in ONLY the currency sub-column it was
    // paid in, so the grand-total must reconcile per column. Sum every emitted
    // section data row across all nine currency cells (budget 3-5, actual 6-8,
    // remaining 9-11); non-paid cells are null and count as 0. A data row is any
    // row with a numeric value in one of its budget sub-columns (3-5); section
    // headers and the table header carry text there, so they're skipped.
    const COLS = [3, 4, 5, 6, 7, 8, 9, 10, 11];
    const sums: Record<number, number> = {};
    for (const c of COLS) sums[c] = 0;
    let dataRowCount = 0;
    ws.eachRow((row) => {
      if (row.number <= headerRowNumber || row.number >= totalRowNumber) return;
      const isData = [3, 4, 5].some((c) => typeof row.getCell(c).value === "number");
      if (!isData) return;
      dataRowCount += 1;
      for (const c of COLS) {
        const v = row.getCell(c).value;
        if (typeof v === "number") sums[c] += v;
      }
    });

    // Sanity: the four sections (airfare + per-diem + accommodation + reserve)
    // each emit at least one row, so we're genuinely summing across sections.
    expect(dataRowCount).toBeGreaterThanOrEqual(4);

    // The total row reconciles column-by-column (2-decimal rounding tolerance).
    for (const c of COLS) {
      const total = totalRow!.getCell(c).value;
      expect(typeof total).toBe("number");
      expect(total as number).toBeCloseTo(sums[c], 1);
    }

    // Remaining reconciles as budget − actual within each currency column.
    for (let i = 0; i < 3; i++) {
      const budget = totalRow!.getCell(3 + i).value as number;
      const actual = totalRow!.getCell(6 + i).value as number;
      const remaining = totalRow!.getCell(9 + i).value as number;
      expect(remaining).toBeCloseTo(budget - actual, 1);
    }
  });
});
