/**
 * Regression test: malformed amountLak / amountPaid values (Postgres float8
 * can legitimately hold NaN or Infinity) must not poison the rendered report.
 *
 * reportModel guards against this with toFiniteNumber, but nothing was pinning
 * that protection against a regression that reintroduces raw Number() coercion.
 * A single bad row could silently corrupt Section VI's per-currency running
 * balances AND the grand-total ("ລວມທັງໝົດ") actual LAK with NaN or Infinity.
 *
 * Setup:
 *   - One Section V budget category ("V. ເງິນແຮ", 2,000,000 LAK), so at least
 *     one rendered section carries the expense actuals through tot.aL.
 *   - One normal USD expense  (50 USD, amountLak = 1,075,000) linked to that
 *     category — flows through attributeSpendByCategory into section V actual.
 *   - One malformed USD expense (amountPaid = Infinity, amountLak = NaN) also
 *     linked to the same category — must be clamped to 0 by toFiniteNumber so
 *     it does NOT inflate the category actual or tot.aL.
 *   - One USD advance (1,000 USD → opening IN in the Section VI ledger).
 *
 * Domestic trip, L5 participant, 2 days / 1 night → Section II per-diem
 * budget/actual = 150,000 × 2 = 300,000 LAK (always computed, no DB records
 * needed). Accommodation rate = 0 → Section III adds 0 to both columns.
 *
 * Expected grand-total values (all rendered by reportExcel.ts):
 *   budget  = 2,300,000  (Sec V 2,000,000 + Sec II per-diem 300,000)
 *   actual  = 1,375,000  (Sec V 1,075,000 + Sec II per-diem 300,000)
 *             — malformed expense contributes 0, not NaN / Infinity
 *   remaining = 925,000  (= budget − actual)
 *
 * Two surfaces are asserted:
 *   1. Grand-total row: budget, actual, remaining are finite and match the
 *      expected values computed with the malformed row excluded.
 *   2. Section VI ledger: all numeric cells finite, USD OUT contains only the
 *      normal expense (50), and the final balance = 1,000 − 50 = 950.
 *
 * Reuses the DB-mock + workbook-load + header-parse pattern from
 * report-ledger-balance-render.test.ts, report-ledger-row-composition.test.ts,
 * and report-overseas-grand-total-render.test.ts.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";

const USD_RATE = 21_500;
const START_DATE = "2026-01-01";
const END_DATE = "2026-01-02"; // 2 days / 1 night

// Section V budget category (LAK-denominated so rateSnapshot=1, no FCY maths).
const CATEGORY_BUDGET_LAK = 2_000_000;

// Participant is L5, domestic, 2 days — per-diem = 150,000 × 2 = 300,000.
const PER_DIEM_LAK = 150_000 * 2; // 300,000

const USD_ADVANCE = 1_000;
const NORMAL_EXPENSE_PAID = 50; // USD
const NORMAL_EXPENSE_LAK = NORMAL_EXPENSE_PAID * USD_RATE; // 1,075,000

// The malformed row: Postgres float8 edge values toFiniteNumber must clamp to 0.
const MALFORMED_PAID = Infinity;
const MALFORMED_LAK = NaN;

// Grand-total expected values (Section II per-diem + Section V normal expense;
// malformed expense contributes 0 after clamping).
const EXPECTED_GRAND_BUDGET = CATEGORY_BUDGET_LAK + PER_DIEM_LAK; // 2,300,000
const EXPECTED_GRAND_ACTUAL = NORMAL_EXPENSE_LAK + PER_DIEM_LAK; // 1,375,000
const EXPECTED_GRAND_REMAINING = EXPECTED_GRAND_BUDGET - EXPECTED_GRAND_ACTUAL; // 925,000

// Section VI expected: advance − normal expense only (malformed → 0).
const EXPECTED_USD_BALANCE = USD_ADVANCE - NORMAL_EXPENSE_PAID; // 950

const mockUserRows = [
  { id: 1, fullName: "Traveller T", employeeLevelId: 15, gender: "MALE" },
];
const mockLevelRows = [
  { id: 15, levelNumber: 5, levelName: "L5", perDiemRate: 150_000 },
];

// Section V category — rendered by reportExcel so its actuals reach tot.aL.
const mockCategoryRows = [
  {
    id: 1,
    tripId: 1,
    categoryName: "V. ເງິນແຮ",
    subItem: "ເງິນແຮ-TEST",
    participantUserId: null,
    allocatedAmount: CATEGORY_BUDGET_LAK,
    currency: "LAK",
    rateSnapshot: 1,
  },
];

const mockAdvanceRows = [
  {
    tripId: 1,
    currency: "USD",
    amount: USD_ADVANCE,
    amountLak: USD_ADVANCE * USD_RATE,
    givenAt: START_DATE,
  },
];

const mockExchangeLogRows: unknown[] = [];

// Both expenses linked to the same category so attributeSpendByCategory
// accumulates their amountLak values into catId=1. The malformed row's NaN
// is clamped to 0 by toFiniteNumber before reaching the section V actual.
const mockExpenseRows = [
  {
    exp: {
      categoryId: 1,
      amountLak: NORMAL_EXPENSE_LAK,
      amountPaid: NORMAL_EXPENSE_PAID,
      currency: "USD",
      roomOccupants: null,
      splitDetails: null,
      participantUserId: null,
      expenseDate: START_DATE,
      description: "Normal USD spend",
      isNoBill: false,
      remark: null,
    },
    catName: "V. ເງິນແຮ",
  },
  {
    exp: {
      categoryId: 1, // linked to same category — clamped to 0 by toFiniteNumber
      amountLak: MALFORMED_LAK,
      amountPaid: MALFORMED_PAID,
      currency: "USD",
      roomOccupants: null,
      splitDetails: null,
      participantUserId: null,
      expenseDate: START_DATE,
      description: "Malformed USD spend",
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
    tripName: "Malformed Amount Guard Trip",
    destination: "", // domestic — avoids the overseas branch
    startDate: START_DATE,
    endDate: END_DATE,
    baseCurrency: "LAK",
    status: "ACTIVE",
    projectCode: "TEST",
    perDiemEnabled: true,
    exchangeRates: [{ currency: "USD", rate: USD_RATE }],
    participants: [
      { userId: 1, userName: "Traveller T", role: "MEMBER", accommodationRate: 0 },
    ],
  },
  ownerName: "Traveller T",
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
            return { where: () => ({ orderBy: () => Promise.resolve(mockAdvanceRows) }) };
          case "exchangeLogs":
            return { where: () => ({ orderBy: () => Promise.resolve(mockExchangeLogRows) }) };
          case "users":
            return { where: () => Promise.resolve(mockUserRows) };
          case "overseasAllowances":
            return { where: () => Promise.resolve([]) };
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
const TOTAL_LABEL = "ລວມທັງໝົດ";
const LEDGER_LABEL = "ສະສາງກຸ້ມແຮ";
const SUMMARY_LABEL = "ຍອດຄົງເຫຼືອ";
const IN_SUFFIX = "ເຂົ້າ";
const OUT_SUFFIX = "ອອກ";
const BAL_SUFFIX = "ຍອດ";

async function loadWorkbook(buf: Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb;
}

interface CurrencyCols {
  currency: string;
  inCol: number;
  outCol: number;
  balCol: number;
}

function parseLedgerHeader(headerRow: ExcelJS.Row): Map<string, CurrencyCols> {
  const map = new Map<string, CurrencyCols>();
  headerRow.eachCell((cell, col) => {
    const text = String(cell.value ?? "");
    const spaceIdx = text.lastIndexOf(" ");
    if (spaceIdx <= 0) return;
    const currency = text.slice(0, spaceIdx);
    const suffix = text.slice(spaceIdx + 1);
    if (![IN_SUFFIX, OUT_SUFFIX, BAL_SUFFIX].includes(suffix)) return;
    const entry =
      map.get(currency) ?? { currency, inCol: 0, outCol: 0, balCol: 0 };
    if (suffix === IN_SUFFIX) entry.inCol = col;
    else if (suffix === OUT_SUFFIX) entry.outCol = col;
    else entry.balCol = col;
    map.set(currency, entry);
  });
  return map;
}

describe("buildTripExcel — malformed amountLak/amountPaid guard", () => {
  it("grand-total and Section VI ledger stay finite when an expense has NaN/Infinity amounts", async () => {
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    // ── 1. Grand-total row ("ລວມທັງໝົດ") ─────────────────────────────────────
    // Col 3 = budget LAK, col 6 = actual LAK, col 9 = remaining LAK.
    // If toFiniteNumber is removed, the malformed expense's NaN amountLak would
    // flow through attributeSpendByCategory → section V actual → tot.aL, making
    // the rendered cell NaN. These assertions catch that regression.
    let grandTotalRow: ExcelJS.Row | null = null;
    ws.eachRow((row) => {
      if (!grandTotalRow && String(row.getCell(2).value ?? "") === TOTAL_LABEL)
        grandTotalRow = row;
    });
    expect(grandTotalRow).not.toBeNull();

    const totalBudget = grandTotalRow!.getCell(3).value;
    const totalActual = grandTotalRow!.getCell(6).value;
    const totalRemaining = grandTotalRow!.getCell(9).value;

    // All three must be finite JS numbers (no NaN or Infinity leak through).
    expect(typeof totalBudget === "number" && isFinite(totalBudget)).toBe(true);
    expect(typeof totalActual === "number" && isFinite(totalActual)).toBe(true);
    expect(typeof totalRemaining === "number" && isFinite(totalRemaining)).toBe(true);

    // Grand-total actual = per-diem (300K) + normal expense (1,075K) only.
    // The malformed expense contributes 0 (toFiniteNumber clamps NaN to 0).
    expect(totalActual).toBe(EXPECTED_GRAND_ACTUAL);

    // Grand-total budget = category (2,000K) + per-diem (300K) only.
    expect(totalBudget).toBe(EXPECTED_GRAND_BUDGET);

    // Grand-total remaining = budget − actual.
    expect(totalRemaining).toBe(EXPECTED_GRAND_REMAINING);

    // ── 2. Section VI ledger ───────────────────────────────────────────────────
    let sectionRowNumber = 0;
    ws.eachRow((row) => {
      if (sectionRowNumber) return;
      if (String(row.getCell(2).value ?? "") === LEDGER_LABEL) sectionRowNumber = row.number;
    });
    expect(sectionRowNumber).toBeGreaterThan(0);

    let headerRowNumber = 0;
    let currencyCols: Map<string, CurrencyCols> = new Map();
    ws.eachRow((row) => {
      if (headerRowNumber || row.number <= sectionRowNumber) return;
      const parsed = parseLedgerHeader(row);
      if (parsed.size > 0) {
        headerRowNumber = row.number;
        currencyCols = parsed;
      }
    });
    expect(headerRowNumber).toBeGreaterThan(0);

    const usd = currencyCols.get("USD");
    expect(usd).toBeTruthy();

    let summaryRowNumber = 0;
    ws.eachRow((row) => {
      if (summaryRowNumber || row.number <= headerRowNumber) return;
      if (String(row.getCell(1).value ?? "") === SUMMARY_LABEL) summaryRowNumber = row.number;
    });
    expect(summaryRowNumber).toBeGreaterThan(0);

    const usdOutValues: number[] = [];
    let finalUsdBalance: number | null = null;

    ws.eachRow((row) => {
      if (row.number <= headerRowNumber || row.number >= summaryRowNumber) return;
      if (row.getCell(1).value == null) return;

      const outVal = row.getCell(usd!.outCol).value;
      const balVal = row.getCell(usd!.balCol).value;
      const inVal = row.getCell(usd!.inCol).value;

      // Every numeric cell in the Section VI ledger must be a finite number.
      for (const v of [inVal, outVal, balVal]) {
        if (v == null) continue;
        if (typeof v === "number") {
          expect(isFinite(v)).toBe(true);
        }
      }

      if (typeof outVal === "number" && outVal > 0) usdOutValues.push(outVal);
      if (typeof balVal === "number") finalUsdBalance = balVal;
    });

    // Only the normal expense contributes to USD OUT; malformed → 0 (not listed).
    expect(usdOutValues).toEqual([NORMAL_EXPENSE_PAID]);

    // Final running balance = advance − normal expense only.
    expect(finalUsdBalance).toBe(EXPECTED_USD_BALANCE);

    // Summary row balance is also finite and agrees.
    const summaryRow = ws.getRow(summaryRowNumber);
    const summaryBal = summaryRow.getCell(usd!.balCol).value;
    expect(typeof summaryBal === "number" && isFinite(summaryBal)).toBe(true);
    expect(summaryBal).toBe(EXPECTED_USD_BALANCE);
  });
});
