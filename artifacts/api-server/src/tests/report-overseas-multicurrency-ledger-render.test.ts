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
 *   top-up:     USD 500 (in) mid-trip on 2026-01-02 (a later advance)
 *   exchange:   USD 200 → LAK 4,300,000 on 2026-01-02
 *   expenses:   USD 300 out on 2026-01-02, VND 2,000,000 out on 2026-01-03
 *
 * Running balances after every event (sort = date, then advance→exchange→expense).
 * On 2026-01-02 the top-up advance lands first (kind weight), then the exchange,
 * then the expense:
 *   USD: +1000 → (+500 top-up) 1500 → (-200 exchange) 1300 → (-300 expense) 1000
 *   VND: +5,000,000 → (-2,000,000 expense) 3,000,000
 *   LAK: +4,300,000 (exchange in)
 *
 * Final terminal balances: USD 1,000, VND 3,000,000, LAK 4,300,000.
 * Currencies are ordered non-LAK alphabetical first, LAK last → [USD, VND, LAK].
 *
 * The top-up is the regression guard: it must render as its own dated IN row on
 * 2026-01-02 (not folded into the 2026-01-01 opening row) and lift the USD
 * running balance from that date forward.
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

// ── Mid-trip USD top-up (a later advance dated after trip start) ──────────────
const TOPUP_USD = 500;
const TOPUP_DATE = "2026-01-02";

// ── One exchange-log entry: USD 200 → LAK 4,300,000 ───────────────────────────
const EXCHANGE_FROM_USD = 200;
const EXCHANGE_TO_LAK = 4_300_000;

// ── Two expenses (OUT in native currency) ─────────────────────────────────────
const EXPENSE_USD = 300;
const EXPENSE_VND = 2_000_000;

// ── Expected terminal balances ────────────────────────────────────────────────
const FINAL_USD = ADVANCE_USD + TOPUP_USD - EXCHANGE_FROM_USD - EXPENSE_USD; // 1,000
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

// In production, givenAt is a timestamp-with-timezone column so Drizzle returns
// a Date object. Use real Date instances in the mock to exercise that code path;
// String(Date) produces "Mon Jan 02…", not YYYY-MM-DD, so the normalizer must
// call .toISOString().slice(0,10). The string fallback is kept for one row to
// confirm it also works (e.g. serialised paths in integration tests).
const mockAdvanceRows = [
  {
    currency: "USD",
    amount: ADVANCE_USD,
    amountLak: ADVANCE_USD * USD_RATE,
    // Date object at UTC midnight → normalizes to "2026-01-01"
    givenAt: new Date("2026-01-01T00:00:00.000Z"),
  },
  {
    currency: "VND",
    amount: ADVANCE_VND,
    amountLak: ADVANCE_VND * VND_RATE,
    // Plain string fallback — still accepted by the normalizer
    givenAt: START_DATE,
  },
  // Mid-trip USD top-up dated after the trip start — must NOT fold into the
  // 2026-01-01 opening row; it gets its own dated IN row on 2026-01-02.
  {
    currency: "USD",
    amount: TOPUP_USD,
    amountLak: TOPUP_USD * USD_RATE,
    // Date object at UTC midnight → normalizes to "2026-01-02"
    givenAt: new Date("2026-01-02T00:00:00.000Z"),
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

/** Collect every row matching both a column-1 (date) and column-2 (description) value. */
function findRowsByCells1And2(
  ws: ExcelJS.Worksheet,
  date: string,
  description: string,
): ExcelJS.Row[] {
  const rows: ExcelJS.Row[] = [];
  ws.eachRow((row) => {
    const c1 = row.getCell(1).value;
    const c2 = row.getCell(2).value;
    if (c1 != null && c2 != null && String(c1) === date && String(c2) === description) {
      rows.push(row);
    }
  });
  return rows;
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

    // Intermediate running balances on the (non-final) exchange row. The mid-trip
    // top-up (+500 USD) has already landed on 2026-01-02 before the exchange, so:
    //   USD 1000 + 500 − 200 = 1300 (differs from final 1000)
    //   VND 5,000,000 (untouched, differs from final 3,000,000)
    //   LAK 4,300,000 (just credited)
    expect(exchangeRow!.getCell(5).value).toBe(ADVANCE_USD + TOPUP_USD - EXCHANGE_FROM_USD); // 1300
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
    expect(usdExpenseRow!.getCell(5).value).toBe(FINAL_USD); // USD ຍອດ 1300 − 300 = 1000

    // ── VND expense row: 2,000,000 OUT in the VND column only ───────────────────
    const vndExpenseRow = findRowByCell2(ws, "VND spend");
    expect(vndExpenseRow).not.toBeNull();
    expect(vndExpenseRow!.getCell(6).value).toBeNull(); // VND ເຂົ້າ — no IN
    expect(vndExpenseRow!.getCell(7).value).toBe(EXPENSE_VND); // VND ອອກ — 2,000,000 OUT
    expect(vndExpenseRow!.getCell(4).value).toBeNull(); // USD ອອກ — untouched
    expect(vndExpenseRow!.getCell(8).value).toBe(FINAL_VND); // VND ຍອດ 5M − 2M = 3M
  });

  it("renders a mid-trip top-up as its own dated IN row that lifts the running balance", async () => {
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    const advanceLabel = "ກຸ້ມແຮທີ່ໄດ້ຮັບ (USD)";

    // The opening USD advance and the mid-trip USD top-up share the same label,
    // so they are only distinguishable by date. A regression that collapses all
    // advances onto the trip start date would emit a SINGLE USD advance row
    // (₭1,500 folded together on 2026-01-01) instead of two dated rows.
    const openingRows = findRowsByCells1And2(ws, START_DATE, advanceLabel);
    const topUpRows = findRowsByCells1And2(ws, TOPUP_DATE, advanceLabel);
    expect(openingRows).toHaveLength(1); // opening advance on 2026-01-01
    expect(topUpRows).toHaveLength(1); // top-up on its own date, NOT folded in

    const openingRow = openingRows[0];
    const topUpRow = topUpRows[0];

    // ── Opening USD advance row (2026-01-01): IN 1000, balance 1000 ─────────────
    expect(openingRow.getCell(3).value).toBe(ADVANCE_USD); // USD ເຂົ້າ — 1000 IN
    expect(openingRow.getCell(4).value).toBeNull(); // USD ອອກ — no OUT
    expect(openingRow.getCell(5).value).toBe(ADVANCE_USD); // USD ຍອດ — 1000

    // ── Top-up USD advance row (2026-01-02): IN 500 in the USD column only ──────
    expect(topUpRow.getCell(3).value).toBe(TOPUP_USD); // USD ເຂົ້າ — 500 IN
    expect(topUpRow.getCell(4).value).toBeNull(); // USD ອອກ — no OUT
    // The top-up touches USD only: VND/LAK in & out columns stay empty.
    expect(topUpRow.getCell(6).value).toBeNull(); // VND ເຂົ້າ — untouched
    expect(topUpRow.getCell(9).value).toBeNull(); // LAK ເຂົ້າ — untouched

    // ── Running balance lifts from the top-up date onward ──────────────────────
    // It climbs from the opening 1000 to 1500 on the top-up row, and the extra
    // 500 persists all the way to the terminal balance (final 1000 = without the
    // top-up it would have been 500).
    const topUpBalance = topUpRow.getCell(5).value as number; // USD ຍອດ
    expect(topUpBalance).toBe(ADVANCE_USD + TOPUP_USD); // 1500
    expect(topUpBalance).toBeGreaterThan(openingRow.getCell(5).value as number); // 1500 > 1000
    expect(FINAL_USD).toBe(ADVANCE_USD - EXCHANGE_FROM_USD - EXPENSE_USD + TOPUP_USD); // 1000 includes +500
  });
});
