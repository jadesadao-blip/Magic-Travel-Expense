/**
 * Rendering regression test for the trip Excel report's Section VI
 * ("ສະສາງກຸ້ມແຮ") — the multi-currency cash-clearing ledger.
 *
 * Background: Section VI is a running per-currency cash ledger. Each event
 * (opening advance IN, exchange OUT/IN, expense OUT) contributes a signed delta
 * to its currency, and reportModel accumulates those deltas into a running
 * snapshot printed in the ເຂົ້າ (in) / ອອກ (out) / ຍອດ (balance) columns. The
 * final ຍອດ for each currency is the cash position readers trust at a glance.
 *
 * Sections I–V have render coverage plus a grand-total reconciliation test, but
 * nothing pins Section VI's running balances. A regression in how each row's
 * balance accumulates (wrong sign, dropped delta, stale carry) would mis-state
 * the final cash position with nothing to catch it.
 *
 * This renders the REAL buildTripExcel for a trip with genuine multi-currency
 * activity (USD + VND advances, a USD→VND exchange, and USD + VND expenses) so
 * Section VI emits multiple ledger rows across two currencies. It then asserts,
 * per currency, that the final running balance (ຍອດ) equals cumulative
 * ເຂົ້າ − ອອກ across every ledger row, and that the summary row agrees.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";

const USD_RATE = 21_500; // 1 USD = 21,500 LAK
const VND_RATE = 1.2; // 1 VND = 1.2 LAK (display only; ledger uses native deltas)
const START_DATE = "2026-01-01";
const END_DATE = "2026-01-03"; // inclusive = 3 days, 2 nights

// ── Multi-currency cash events ────────────────────────────────────────────────
// USD: +1000 advance, −200 exchange-out, −300 expense  ⇒ final 500
// VND: +5,000,000 advance, +1,000,000 exchange-in, −2,000,000 expense ⇒ final 4,000,000
const USD_ADVANCE = 1_000;
const VND_ADVANCE = 5_000_000;
const EXCHANGE_USD_OUT = 200;
const EXCHANGE_VND_IN = 1_000_000;
const USD_EXPENSE = 300;
const VND_EXPENSE = 2_000_000;

const EXPECTED_USD_BALANCE = USD_ADVANCE - EXCHANGE_USD_OUT - USD_EXPENSE; // 500
const EXPECTED_VND_BALANCE = VND_ADVANCE + EXCHANGE_VND_IN - VND_EXPENSE; // 4,000,000

const mockUserRows = [
  { id: 1, fullName: "Traveller T", employeeLevelId: 15, gender: "MALE" },
];
const mockLevelRows = [
  { id: 15, levelNumber: 5, levelName: "L5", perDiemRate: 150_000 },
];

// No budget categories — Section VI depends only on advances / exchange / expense
// activity, not on the budget plan. Sections I–V simply emit nothing here.
const mockCategoryRows: unknown[] = [];

// Two advances (one per currency) feed the opening IN rows.
const mockAdvanceRows = [
  { tripId: 1, currency: "USD", amount: USD_ADVANCE, amountLak: USD_ADVANCE * USD_RATE, givenAt: START_DATE },
  { tripId: 1, currency: "VND", amount: VND_ADVANCE, amountLak: Math.round(VND_ADVANCE * VND_RATE), givenAt: START_DATE },
];

// One exchange log: USD OUT, VND IN.
const mockExchangeLogRows = [
  {
    id: 1,
    tripId: 1,
    exchangeDate: "2026-01-02",
    fromCurrency: "USD",
    fromAmount: EXCHANGE_USD_OUT,
    toCurrency: "VND",
    toAmount: EXCHANGE_VND_IN,
    notes: "Exchange USD to VND",
  },
];

// One expense per currency (OUT, in native currency via amountPaid).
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
      expenseDate: "2026-01-02",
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
      expenseDate: "2026-01-03",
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
    tripName: "Multi-Currency Ledger Trip",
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

describe("buildTripExcel — Section VI ledger balance reconciliation", () => {
  it("each currency's final ຍອດ equals cumulative ເຂົ້າ − ອອກ across all ledger rows", async () => {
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

    // The ledger column header row is the first row after the section header that
    // carries the "<CCY> ເຂົ້າ" markers. Find it and parse its currency columns.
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

    // Two distinct currencies must move so we genuinely exercise the per-currency
    // accumulation, not a single-column degenerate case.
    expect(currencyCols.has("USD")).toBe(true);
    expect(currencyCols.has("VND")).toBe(true);

    // Locate the summary row ("ຍອດຄົງເຫຼືອ" in col 1).
    let summaryRowNumber = 0;
    ws.eachRow((row) => {
      if (summaryRowNumber || row.number <= headerRowNumber) return;
      if (String(row.getCell(1).value ?? "") === SUMMARY_LABEL) summaryRowNumber = row.number;
    });
    expect(summaryRowNumber).toBeGreaterThan(0);

    // Walk every ledger data row (between the header and the summary), summing
    // ເຂົ້າ − ອອກ per currency and tracking the last ຍອດ printed for each.
    const cumulative: Record<string, number> = {};
    const lastBalance: Record<string, number> = {};
    let dataRowCount = 0;
    for (const [currency] of currencyCols) {
      cumulative[currency] = 0;
    }
    ws.eachRow((row) => {
      if (row.number <= headerRowNumber || row.number >= summaryRowNumber) return;
      // A ledger data row carries a date in col 1; skip any spacer rows.
      if (row.getCell(1).value == null) return;
      let isDataRow = false;
      for (const [currency, cols] of currencyCols) {
        const inVal = row.getCell(cols.inCol).value;
        const outVal = row.getCell(cols.outCol).value;
        const balVal = row.getCell(cols.balCol).value;
        if (typeof inVal === "number") cumulative[currency] += inVal;
        if (typeof outVal === "number") cumulative[currency] -= outVal;
        if (typeof balVal === "number") {
          lastBalance[currency] = balVal;
          isDataRow = true;
        }
      }
      if (isDataRow) dataRowCount += 1;
    });

    // Sanity: advance + exchange + expense per currency means several rows.
    expect(dataRowCount).toBeGreaterThanOrEqual(4);

    // Core invariant: per currency, the last running balance must equal the
    // cumulative ins minus outs — the balance cannot silently drift from the flow.
    for (const [currency] of currencyCols) {
      expect(lastBalance[currency]).toBe(cumulative[currency]);
    }

    // The summary row must reprint those same terminal balances.
    for (const [currency, cols] of currencyCols) {
      expect(ws.getRow(summaryRowNumber).getCell(cols.balCol).value).toBe(lastBalance[currency]);
    }

    // Anchor the expected absolute positions so a sign/accumulation regression is
    // caught even if ins and outs drift together.
    expect(lastBalance["USD"]).toBe(EXPECTED_USD_BALANCE);
    expect(lastBalance["VND"]).toBe(EXPECTED_VND_BALANCE);
  });
});
