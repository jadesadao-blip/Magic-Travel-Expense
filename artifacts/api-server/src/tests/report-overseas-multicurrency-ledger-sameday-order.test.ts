/**
 * Tie-break ordering regression test for Section VI (ສະສາງກຸ້ມແຮ) of the trip
 * Excel report — the multi-currency cash-clearing ledger.
 *
 * The ledger sorts events by date, then by a per-kind weight so that on a single
 * day the running balance is computed in a sensible order: advance (the cash you
 * receive) → exchange (converting it) → expense (spending it). See the kindWeight
 * sort in reportModel.ts.
 *
 * The companion render test (report-overseas-multicurrency-ledger-render.test.ts)
 * never has more than one event per kind per day, so it cannot catch a regression
 * in that tie-break. If, say, an expense sorted before the advance that funds it,
 * the intermediate running balance would momentarily go negative and no existing
 * test would notice. This test fills that gap by putting an advance, an exchange,
 * and an expense ALL on the same date and asserting both:
 *   (a) the emitted row order is advance → exchange → expense, and
 *   (b) the intermediate running balance after each of those same-day rows.
 *
 * Scenario (all on 2026-01-01, advances are always dated at trip start):
 *   advance:    USD 1,000 in
 *   exchange:   USD 200 → LAK 4,300,000
 *   expense:    USD 300 out
 *
 * Running balances, applied in advance → exchange → expense order:
 *   advance row:   USD 1000          | LAK 0
 *   exchange row:  USD 800           | LAK 4,300,000
 *   expense row:   USD 500           | LAK 4,300,000
 *
 * Currencies that move: USD, LAK → ordered non-LAK alphabetical first, LAK last
 * → [USD, LAK].
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";

const USD_RATE = 21_500; // 1 USD = 21,500 LAK
const SAME_DATE = "2026-01-01";
const END_DATE = "2026-01-03"; // inclusive = 3 days

const ADVANCE_USD = 1_000;
const EXCHANGE_FROM_USD = 200;
const EXCHANGE_TO_LAK = 4_300_000;
const EXPENSE_USD = 300;

// Intermediate USD running balances after each same-day row.
const USD_AFTER_ADVANCE = ADVANCE_USD; // 1000
const USD_AFTER_EXCHANGE = ADVANCE_USD - EXCHANGE_FROM_USD; // 800
const USD_AFTER_EXPENSE = USD_AFTER_EXCHANGE - EXPENSE_USD; // 500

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

const mockAdvanceRows = [
  {
    currency: "USD",
    amount: ADVANCE_USD,
    amountLak: ADVANCE_USD * USD_RATE,
    givenAt: SAME_DATE,
  },
];

const mockExchangeLogRows = [
  {
    id: 1,
    tripId: 1,
    fromCurrency: "USD",
    toCurrency: "LAK",
    fromAmount: EXCHANGE_FROM_USD,
    toAmount: EXCHANGE_TO_LAK,
    exchangeDate: SAME_DATE,
    notes: null,
  },
];

const mockExpenseRows = [
  {
    exp: {
      categoryId: null,
      amountLak: EXPENSE_USD * USD_RATE,
      amountPaid: EXPENSE_USD,
      currency: "USD",
      roomOccupants: null,
      splitDetails: null,
      participantUserId: null,
      expenseDate: SAME_DATE,
      description: "USD spend",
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
    tripName: "Overseas Same-Day Trip",
    destination: "Vietnam",
    startDate: SAME_DATE,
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
            return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
          case "dailyExpenses":
            return {
              leftJoin: () => ({
                where: () => ({ orderBy: () => Promise.resolve(mockExpenseRows) }),
              }),
            };
          case "advanceCashRecords":
            return { where: () => ({ orderBy: () => Promise.resolve(mockAdvanceRows) }) };
          case "exchangeLogs":
            return { where: () => ({ orderBy: () => Promise.resolve(mockExchangeLogRows) }) };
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

/** Find the first row whose column-2 (ລາຍການ / description) text exactly equals the given value. */
function findRowByCell2(ws: ExcelJS.Worksheet, value: string): ExcelJS.Row | null {
  let found: ExcelJS.Row | null = null;
  ws.eachRow((row) => {
    if (found) return;
    const c2 = row.getCell(2).value;
    if (c2 != null && String(c2) === value) found = row;
  });
  return found;
}

describe("buildTripExcel — same-day ledger tie-break ordering (Section VI)", () => {
  it("orders same-day rows advance → exchange → expense with correct intermediate balances", async () => {
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    // Column layout (currencies ordered non-LAK alphabetical first, LAK last → [USD, LAK]):
    //   1 ວັນທີ | 2 ລາຍການ
    //   3 USD ເຂົ້າ | 4 USD ອອກ | 5 USD ຍອດ
    //   6 LAK ເຂົ້າ | 7 LAK ອອກ | 8 LAK ຍອດ

    const advanceRow = findRowByCell2(ws, "ກຸ້ມແຮທີ່ໄດ້ຮັບ (USD)");
    const exchangeRow = findRowByCell2(ws, "ແລກ USD → LAK");
    const expenseRow = findRowByCell2(ws, "USD spend");

    expect(advanceRow).not.toBeNull();
    expect(exchangeRow).not.toBeNull();
    expect(expenseRow).not.toBeNull();

    // ── (a) Row order on the shared date: advance, then exchange, then expense ──
    expect(advanceRow!.number).toBeLessThan(exchangeRow!.number);
    expect(exchangeRow!.number).toBeLessThan(expenseRow!.number);

    // All three share the same date in column 1.
    expect(String(advanceRow!.getCell(1).value)).toBe(SAME_DATE);
    expect(String(exchangeRow!.getCell(1).value)).toBe(SAME_DATE);
    expect(String(expenseRow!.getCell(1).value)).toBe(SAME_DATE);

    // ── (b) Intermediate running balances after each same-day row ───────────────
    // Advance row: USD 1000 in; USD ຍອດ 1000; LAK still 0.
    expect(advanceRow!.getCell(3).value).toBe(ADVANCE_USD); // USD ເຂົ້າ
    expect(advanceRow!.getCell(4).value).toBeNull(); // USD ອອກ
    expect(advanceRow!.getCell(5).value).toBe(USD_AFTER_ADVANCE); // USD ຍອດ 1000
    expect(advanceRow!.getCell(8).value).toBe(0); // LAK ຍອດ 0

    // Exchange row: USD 200 out, LAK 4,300,000 in; USD ຍອດ 800; LAK ຍອດ 4,300,000.
    expect(exchangeRow!.getCell(3).value).toBeNull(); // USD ເຂົ້າ
    expect(exchangeRow!.getCell(4).value).toBe(EXCHANGE_FROM_USD); // USD ອອກ 200
    expect(exchangeRow!.getCell(5).value).toBe(USD_AFTER_EXCHANGE); // USD ຍອດ 800
    expect(exchangeRow!.getCell(6).value).toBe(EXCHANGE_TO_LAK); // LAK ເຂົ້າ 4,300,000
    expect(exchangeRow!.getCell(7).value).toBeNull(); // LAK ອອກ
    expect(exchangeRow!.getCell(8).value).toBe(EXCHANGE_TO_LAK); // LAK ຍອດ 4,300,000

    // Expense row: USD 300 out; USD ຍອດ 500; LAK ຍອດ unchanged at 4,300,000.
    expect(expenseRow!.getCell(3).value).toBeNull(); // USD ເຂົ້າ
    expect(expenseRow!.getCell(4).value).toBe(EXPENSE_USD); // USD ອອກ 300
    expect(expenseRow!.getCell(5).value).toBe(USD_AFTER_EXPENSE); // USD ຍອດ 500
    expect(expenseRow!.getCell(7).value).toBeNull(); // LAK ອອກ
    expect(expenseRow!.getCell(8).value).toBe(EXCHANGE_TO_LAK); // LAK ຍອດ 4,300,000

    // The intermediate USD balance never goes negative, proving the advance is
    // applied before the spend on the same day.
    expect(USD_AFTER_ADVANCE).toBeGreaterThanOrEqual(0);
    expect(USD_AFTER_EXCHANGE).toBeGreaterThanOrEqual(0);
    expect(USD_AFTER_EXPENSE).toBeGreaterThanOrEqual(0);
  });
});
