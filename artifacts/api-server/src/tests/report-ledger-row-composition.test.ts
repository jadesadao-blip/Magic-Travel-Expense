/**
 * Row-composition regression test for the trip Excel report's Section VI
 * ("ສະສາງກຸ້ມແຮ") — the multi-currency cash-clearing ledger.
 *
 * Background: report-ledger-balance-render.test.ts already pins that each
 * currency's running balance (ຍອດ) equals cumulative ເຂົ້າ − ອອກ across the
 * printed rows. But that invariant only checks the balances are internally
 * consistent with whatever rows happen to exist. It would NOT catch a
 * regression that drops a source event entirely (e.g. an exchange's OUT leg, or
 * a whole expense): the surviving rows could still reconcile to a balance that
 * is simply wrong about the underlying cash flow.
 *
 * This test pins the ledger's *row composition* instead. It builds the REAL
 * buildTripExcel for a trip with a known set of cash events — one advance IN,
 * one exchange (USD OUT + VND IN in a single row), and two expense OUTs — and
 * asserts:
 *   1. The ledger emits exactly one data row per source event.
 *   2. Rows are ordered by date, then by kind within a day (advance → exchange
 *      → expense), so all three same-day kinds land in the expected sequence.
 *   3. Each event lands in the correct ເຂົ້າ (in) vs ອອກ (out) column for its
 *      currency — including the exchange row carrying BOTH an OUT leg (from
 *      currency) and an IN leg (to currency) simultaneously.
 *
 * Reuses the DB-mock + workbook-load + header-parse pattern from
 * report-ledger-balance-render.test.ts.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";

const USD_RATE = 21_500; // 1 USD = 21,500 LAK
const VND_RATE = 1.2; // 1 VND = 1.2 LAK (display only; ledger uses native deltas)
const START_DATE = "2026-01-01";
const END_DATE = "2026-01-03"; // inclusive = 3 days, 2 nights

// ── Cash events with distinct native amounts so each maps to exactly one row ───
// Day 1 (START_DATE): advance USD IN, exchange (USD OUT + VND IN), expense USD OUT
// Day 2: expense VND OUT
// Distinct amounts let the assertions pin each event to its row unambiguously.
const USD_ADVANCE = 1_000;
const EXCHANGE_USD_OUT = 200;
const EXCHANGE_VND_IN = 400_000;
const USD_EXPENSE = 50;
const VND_EXPENSE = 100_000;

const EXCHANGE_DATE = START_DATE; // same day as advance + a USD expense → exercises kind ordering
const USD_EXPENSE_DATE = START_DATE;
const VND_EXPENSE_DATE = "2026-01-02";

const mockUserRows = [
  { id: 1, fullName: "Traveller T", employeeLevelId: 15, gender: "MALE" },
];
const mockLevelRows = [
  { id: 15, levelNumber: 5, levelName: "L5", perDiemRate: 150_000 },
];

// No budget categories — Section VI depends only on advance / exchange / expense
// activity, not on the budget plan.
const mockCategoryRows: unknown[] = [];

// One advance (USD only) → exactly one opening IN row.
const mockAdvanceRows = [
  { tripId: 1, currency: "USD", amount: USD_ADVANCE, amountLak: USD_ADVANCE * USD_RATE, givenAt: START_DATE },
];

// One exchange log: USD OUT, VND IN — must surface as a single row with both legs.
const mockExchangeLogRows = [
  {
    id: 1,
    tripId: 1,
    exchangeDate: EXCHANGE_DATE,
    fromCurrency: "USD",
    fromAmount: EXCHANGE_USD_OUT,
    toCurrency: "VND",
    toAmount: EXCHANGE_VND_IN,
    notes: "Exchange USD to VND",
  },
];

// One USD expense (day 1) + one VND expense (day 2), each OUT in native currency.
const mockExpenseRows = [
  {
    exp: {
      categoryId: null,
      amountLak: USD_EXPENSE * USD_RATE,
      amountPaid: USD_EXPENSE,
      currency: "USD",
      roomOccupants: null,
      splitDetails: null,
      participantUserId: null,
      expenseDate: USD_EXPENSE_DATE,
      description: "USD spend",
      isNoBill: false,
      remark: null,
    },
    catName: null,
  },
  {
    exp: {
      categoryId: null,
      amountLak: Math.round(VND_EXPENSE * VND_RATE),
      amountPaid: VND_EXPENSE,
      currency: "VND",
      roomOccupants: null,
      splitDetails: null,
      participantUserId: null,
      expenseDate: VND_EXPENSE_DATE,
      description: "VND spend",
      isNoBill: false,
      remark: null,
    },
    catName: null,
  },
];

const mockTripRow = {
  trip: {
    id: 1,
    ownerId: 1,
    tripName: "Ledger Row Composition Trip",
    destination: "", // domestic — keeps the report out of the overseas branch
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

// Parse the ledger header row (ວັນທີ | ລາຍການ | [CCY ເຂົ້າ | CCY ອອກ | CCY ຍອດ]…)
// into a column map keyed by currency, so the assertions don't hard-code the
// column ordering reportModel happens to choose.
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

// One captured ledger data row: its date plus the in/out amount (or null) seen
// in each currency's column. Balance columns are intentionally ignored here —
// the running balance is the other test's concern; this one is about which
// events appear and in which direction.
interface LedgerDataRow {
  date: string;
  usdIn: number | null;
  usdOut: number | null;
  vndIn: number | null;
  vndOut: number | null;
}

function numOrNull(value: ExcelJS.CellValue): number | null {
  return typeof value === "number" ? value : null;
}

describe("buildTripExcel — Section VI ledger row composition", () => {
  it("emits one correctly-directed row per source event in date→kind order", async () => {
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    // Locate the Section VI header ("VI" in col 1, label in col 2).
    let sectionRowNumber = 0;
    ws.eachRow((row) => {
      if (sectionRowNumber) return;
      if (String(row.getCell(2).value ?? "") === LEDGER_LABEL) sectionRowNumber = row.number;
    });
    expect(sectionRowNumber).toBeGreaterThan(0);

    // The ledger column header row is the first row after the section header
    // that carries the "<CCY> ເຂົ້າ" markers. Find it and parse its columns.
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

    // Both currencies must have a full in/out/balance column triple.
    const usd = currencyCols.get("USD");
    const vnd = currencyCols.get("VND");
    expect(usd).toBeTruthy();
    expect(vnd).toBeTruthy();

    // Locate the summary row ("ຍອດຄົງເຫຼືອ" in col 1).
    let summaryRowNumber = 0;
    ws.eachRow((row) => {
      if (summaryRowNumber || row.number <= headerRowNumber) return;
      if (String(row.getCell(1).value ?? "") === SUMMARY_LABEL) summaryRowNumber = row.number;
    });
    expect(summaryRowNumber).toBeGreaterThan(0);

    // Capture every ledger data row between the header and the summary, in the
    // exact order they were emitted.
    const rows: LedgerDataRow[] = [];
    ws.eachRow((row) => {
      if (row.number <= headerRowNumber || row.number >= summaryRowNumber) return;
      if (row.getCell(1).value == null) return; // skip any spacer rows
      rows.push({
        date: String(row.getCell(1).value),
        usdIn: numOrNull(row.getCell(usd!.inCol).value),
        usdOut: numOrNull(row.getCell(usd!.outCol).value),
        vndIn: numOrNull(row.getCell(vnd!.inCol).value),
        vndOut: numOrNull(row.getCell(vnd!.outCol).value),
      });
    });

    // 1. Exactly one row per source event: advance + exchange + 2 expenses = 4.
    expect(rows).toHaveLength(4);

    // 2 + 3. The full ordered composition: date order (day1 ×3 → day2), kind
    // order within day 1 (advance → exchange → expense), and each event in the
    // correct in/out column for its currency. The exchange row (index 1) must
    // carry BOTH a USD OUT leg and a VND IN leg.
    expect(rows[0]).toEqual({
      date: START_DATE,
      usdIn: USD_ADVANCE, // advance IN
      usdOut: null,
      vndIn: null,
      vndOut: null,
    });
    expect(rows[1]).toEqual({
      date: EXCHANGE_DATE,
      usdIn: null,
      usdOut: EXCHANGE_USD_OUT, // exchange from-leg OUT
      vndIn: EXCHANGE_VND_IN, // exchange to-leg IN, same row
      vndOut: null,
    });
    expect(rows[2]).toEqual({
      date: USD_EXPENSE_DATE,
      usdIn: null,
      usdOut: USD_EXPENSE, // expense OUT
      vndIn: null,
      vndOut: null,
    });
    expect(rows[3]).toEqual({
      date: VND_EXPENSE_DATE,
      usdIn: null,
      usdOut: null,
      vndIn: null,
      vndOut: VND_EXPENSE, // expense OUT, next day
    });
  });
});
