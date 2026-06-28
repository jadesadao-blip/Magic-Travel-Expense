/**
 * Rendering regression test for Section VI (ສະສາງກຸ້ມແຮ) of the trip Excel
 * report — the multi-currency cash-clearing ledger.
 *
 * Section VI is the most logic-heavy part of the report: it folds opening
 * advances (IN), exchange-log entries (fromCurrency OUT / toCurrency IN), and
 * expenses (OUT, in their native currency) into per-currency running balances.
 * A regression here would mis-state how much cash is left in each currency,
 * which is the entire reason the section exists. None of the other render tests
 * exercise it, so this fills that gap by rendering the REAL buildTripExcel for
 * an overseas trip with advances in two currencies, one exchange-log entry, and
 * a couple of expenses, then asserting the emitted ledger header currencies and
 * the final running-balance cells per currency.
 *
 * Scenario (all amounts in native currency):
 *   advances:   USD 1,000 (in) + VND 5,000,000 (in) at trip start (2026-01-01)
 *   exchange:   USD 200 → LAK 4,300,000 on 2026-01-02
 *   expenses:   USD 300 out on 2026-01-02, VND 2,000,000 out on 2026-01-03
 *
 * Running balances after every event (sort = date, then advance→exchange→expense):
 *   USD: +1000 → (-200 exchange) 800 → (-300 expense) 500
 *   VND: +5,000,000 → (-2,000,000 expense) 3,000,000
 *   LAK: +4,300,000 (exchange in)
 *
 * Final terminal balances: USD 500, VND 3,000,000, LAK 4,300,000.
 * Currencies are ordered non-LAK alphabetical first, LAK last → [USD, VND, LAK].
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";

const USD_RATE = 21_500; // 1 USD = 21,500 LAK
const VND_RATE = 0.86; // 1 VND = 0.86 LAK
const START_DATE = "2026-01-01";
const END_DATE = "2026-01-03"; // inclusive = 3 days

// ── Advances in two currencies (IN at trip start) ─────────────────────────────
const ADVANCE_USD = 1_000;
const ADVANCE_VND = 5_000_000;

// ── One exchange-log entry: USD 200 → LAK 4,300,000 ───────────────────────────
const EXCHANGE_FROM_USD = 200;
const EXCHANGE_TO_LAK = 4_300_000;

// ── Two expenses (OUT in native currency) ─────────────────────────────────────
const EXPENSE_USD = 300;
const EXPENSE_VND = 2_000_000;

// ── Expected terminal balances ────────────────────────────────────────────────
const FINAL_USD = ADVANCE_USD - EXCHANGE_FROM_USD - EXPENSE_USD; // 500
const FINAL_VND = ADVANCE_VND - EXPENSE_VND; // 3,000,000
const FINAL_LAK = EXCHANGE_TO_LAK; // 4,300,000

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
    givenAt: START_DATE,
  },
  {
    currency: "VND",
    amount: ADVANCE_VND,
    amountLak: ADVANCE_VND * VND_RATE,
    givenAt: START_DATE,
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
    exchangeDate: "2026-01-02",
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
      amountLak: EXPENSE_VND * VND_RATE,
      amountPaid: EXPENSE_VND,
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
    tripName: "Overseas Multi-Currency Trip",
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

/** Find the first row whose column-1 text exactly equals the given value. */
function findRowByCell1(ws: ExcelJS.Worksheet, value: string): ExcelJS.Row | null {
  let found: ExcelJS.Row | null = null;
  ws.eachRow((row) => {
    if (found) return;
    const c1 = row.getCell(1).value;
    if (c1 != null && String(c1) === value) found = row;
  });
  return found;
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

describe("buildTripExcel — overseas multi-currency cash-clearing ledger (Section VI)", () => {
  it("emits per-currency headers and correct terminal running balances", async () => {
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    // ── Header row: ວັນທີ | ລາຍການ | [CCY ເຂົ້າ | CCY ອອກ | CCY ຍອດ] x N ─────────
    const headerRow = findRowByCell1(ws, "ວັນທີ");
    expect(headerRow).not.toBeNull();

    // Column layout (currencies ordered non-LAK alphabetical first, LAK last):
    //   1 ວັນທີ | 2 ລາຍການ
    //   3 USD ເຂົ້າ | 4 USD ອອກ | 5 USD ຍອດ
    //   6 VND ເຂົ້າ | 7 VND ອອກ | 8 VND ຍອດ
    //   9 LAK ເຂົ້າ | 10 LAK ອອກ | 11 LAK ຍອດ
    expect(headerRow!.getCell(3).value).toBe("USD ເຂົ້າ");
    expect(headerRow!.getCell(4).value).toBe("USD ອອກ");
    expect(headerRow!.getCell(5).value).toBe("USD ຍອດ");
    expect(headerRow!.getCell(6).value).toBe("VND ເຂົ້າ");
    expect(headerRow!.getCell(7).value).toBe("VND ອອກ");
    expect(headerRow!.getCell(8).value).toBe("VND ຍອດ");
    expect(headerRow!.getCell(9).value).toBe("LAK ເຂົ້າ");
    expect(headerRow!.getCell(10).value).toBe("LAK ອອກ");
    expect(headerRow!.getCell(11).value).toBe("LAK ຍອດ");

    // ── Summary row: ຍອດຄົງເຫຼືອ with terminal per-currency balances ─────────────
    const summaryRow = findRowByCell1(ws, "ຍອດຄົງເຫຼືອ");
    expect(summaryRow).not.toBeNull();

    // Balance cell per currency = 3 + currencyIndex*3 + 2 → cols 5, 8, 11.
    expect(summaryRow!.getCell(5).value).toBe(FINAL_USD); // 500
    expect(summaryRow!.getCell(8).value).toBe(FINAL_VND); // 3,000,000
    expect(summaryRow!.getCell(11).value).toBe(FINAL_LAK); // 4,300,000
  });

  it("attributes per-row in/out to the correct currency columns and tracks intermediate balances", async () => {
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    // Column layout (currencies ordered [USD, VND, LAK]):
    //   1 ວັນທີ | 2 ລາຍການ
    //   3 USD ເຂົ້າ | 4 USD ອອກ | 5 USD ຍອດ
    //   6 VND ເຂົ້າ | 7 VND ອອກ | 8 VND ຍອດ
    //   9 LAK ເຂົ້າ | 10 LAK ອອກ | 11 LAK ຍອດ

    // ── Exchange row: USD 200 → LAK 4,300,000 ───────────────────────────────────
    // The fromCurrency (USD) must show OUT only; the toCurrency (LAK) must show IN
    // only. A regression that swaps fromCurrency/toCurrency would flip these.
    const exchangeRow = findRowByCell2(ws, "ແລກ USD → LAK");
    expect(exchangeRow).not.toBeNull();
    expect(exchangeRow!.getCell(3).value).toBeNull(); // USD ເຂົ້າ — no IN
    expect(exchangeRow!.getCell(4).value).toBe(EXCHANGE_FROM_USD); // USD ອອກ — 200 OUT
    expect(exchangeRow!.getCell(9).value).toBe(EXCHANGE_TO_LAK); // LAK ເຂົ້າ — 4,300,000 IN
    expect(exchangeRow!.getCell(10).value).toBeNull(); // LAK ອອກ — no OUT

    // Intermediate running balances on the (non-final) exchange row:
    //   USD 1000 − 200 = 800 (differs from final 500)
    //   VND 5,000,000 (untouched, differs from final 3,000,000)
    //   LAK 4,300,000 (just credited)
    expect(exchangeRow!.getCell(5).value).toBe(ADVANCE_USD - EXCHANGE_FROM_USD); // 800
    expect(exchangeRow!.getCell(8).value).toBe(ADVANCE_VND); // 5,000,000
    expect(exchangeRow!.getCell(11).value).toBe(EXCHANGE_TO_LAK); // 4,300,000

    // ── USD expense row: 300 OUT in the USD column only ─────────────────────────
    // A regression applying the expense to the wrong currency column would either
    // leave USD OUT empty or push the spend into VND/LAK.
    const usdExpenseRow = findRowByCell2(ws, "USD spend");
    expect(usdExpenseRow).not.toBeNull();
    expect(usdExpenseRow!.getCell(3).value).toBeNull(); // USD ເຂົ້າ — no IN
    expect(usdExpenseRow!.getCell(4).value).toBe(EXPENSE_USD); // USD ອອກ — 300 OUT
    expect(usdExpenseRow!.getCell(7).value).toBeNull(); // VND ອອກ — untouched
    expect(usdExpenseRow!.getCell(10).value).toBeNull(); // LAK ອອກ — untouched
    expect(usdExpenseRow!.getCell(5).value).toBe(FINAL_USD); // USD ຍອດ 800 − 300 = 500

    // ── VND expense row: 2,000,000 OUT in the VND column only ───────────────────
    const vndExpenseRow = findRowByCell2(ws, "VND spend");
    expect(vndExpenseRow).not.toBeNull();
    expect(vndExpenseRow!.getCell(6).value).toBeNull(); // VND ເຂົ້າ — no IN
    expect(vndExpenseRow!.getCell(7).value).toBe(EXPENSE_VND); // VND ອອກ — 2,000,000 OUT
    expect(vndExpenseRow!.getCell(4).value).toBeNull(); // USD ອອກ — untouched
    expect(vndExpenseRow!.getCell(8).value).toBe(FINAL_VND); // VND ຍອດ 5M − 2M = 3M
  });
});
