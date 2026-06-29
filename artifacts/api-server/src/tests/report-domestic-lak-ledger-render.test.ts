/**
 * Rendering regression test for Section VI (ສະສາງກຸ້ມແຮ) of the trip Excel
 * report — the common DOMESTIC single-currency case.
 *
 * The two existing render tests cover the extremes: a populated overseas
 * multi-currency ledger (advances in two currencies + an exchange log) and a
 * completely empty ledger (zero cash movement). The everyday middle case — a
 * domestic trip that only ever moves LAK (a single advance and a couple of kip
 * expenses, no exchange logs, no foreign currency) — is still untested.
 *
 * A regression that mis-ordered the single LAK column triple, dropped the
 * running-balance summary, or emitted a spurious extra currency header for a
 * LAK-only trip would go unnoticed. This test renders the REAL buildTripExcel
 * for such a trip and asserts:
 *   - the single-currency header shows exactly the LAK column triple
 *     (LAK ເຂົ້າ / LAK ອອກ / LAK ຍອດ) and no further currency columns, and
 *   - the ຍອດຄົງເຫຼືອ summary row holds the correct terminal LAK balance.
 *
 * Scenario (all amounts in LAK):
 *   advance:    10,000,000 (in) at trip start (2026-01-01)
 *   expenses:    3,000,000 out on 2026-01-02, 2,000,000 out on 2026-01-03
 *
 * Running balance after every event (sort = date, then advance→exchange→expense):
 *   +10,000,000 → (-3,000,000) 7,000,000 → (-2,000,000) 5,000,000
 *
 * Final terminal balance: LAK 5,000,000. Only one currency moves, so the ledger
 * has exactly one column triple at cols 3–5.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";

const START_DATE = "2026-01-01";
const END_DATE = "2026-01-03"; // inclusive = 3 days

// ── Single LAK advance (IN at trip start) ─────────────────────────────────────
const ADVANCE_LAK = 10_000_000;

// ── Two LAK expenses (OUT) ────────────────────────────────────────────────────
const EXPENSE_LAK_1 = 3_000_000;
const EXPENSE_LAK_2 = 2_000_000;

// ── Expected terminal balance ─────────────────────────────────────────────────
const BALANCE_AFTER_1 = ADVANCE_LAK - EXPENSE_LAK_1; // 7,000,000
const FINAL_LAK = ADVANCE_LAK - EXPENSE_LAK_1 - EXPENSE_LAK_2; // 5,000,000

const mockUserRows = [
  { id: 1, fullName: "Domestic D", employeeLevelId: 15, gender: "MALE" },
];
const mockLevelRows = [
  { id: 15, levelNumber: 5, levelName: "L5", perDiemRate: 150_000 },
];

const mockAdvanceRows = [
  {
    currency: "LAK",
    amount: ADVANCE_LAK,
    amountLak: ADVANCE_LAK,
    givenAt: START_DATE,
  },
];

// No exchange logs at all — domestic trips never leave LAK.
const mockExchangeLogRows: unknown[] = [];

const mockExpenseRows = [
  {
    exp: {
      categoryId: null,
      amountLak: EXPENSE_LAK_1,
      amountPaid: EXPENSE_LAK_1,
      currency: "LAK",
      roomOccupants: null,
      splitDetails: null,
      participantUserId: null,
      expenseDate: "2026-01-02",
      description: "ຄ່າອາຫານ",
      isNoBill: false,
      remark: null,
    },
    catName: null,
  },
  {
    exp: {
      categoryId: null,
      amountLak: EXPENSE_LAK_2,
      amountPaid: EXPENSE_LAK_2,
      currency: "LAK",
      roomOccupants: null,
      splitDetails: null,
      participantUserId: null,
      expenseDate: "2026-01-03",
      description: "ຄ່າທີ່ພັກ",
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
    tripName: "Domestic LAK-Only Trip",
    destination: "Vientiane",
    startDate: START_DATE,
    endDate: END_DATE,
    baseCurrency: "LAK",
    status: "ACTIVE",
    projectCode: "AIDC",
    perDiemEnabled: true,
    exchangeRates: [],
    participants: [
      { userId: 1, userName: "Domestic D", role: "MEMBER", accommodationRate: 0 },
    ],
  },
  ownerName: "Domestic D",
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
          // No overseas allowance rows → trip stays in the domestic branch.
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

describe("buildTripExcel — domestic LAK-only cash-clearing ledger (Section VI)", () => {
  it("emits exactly the single LAK column triple and no other currency columns", async () => {
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    // ── Header row: ວັນທີ | ລາຍການ | LAK ເຂົ້າ | LAK ອອກ | LAK ຍອດ ───────────────
    const headerRow = findRowByCell1(ws, "ວັນທີ");
    expect(headerRow).not.toBeNull();

    // Only one currency moves, so the column layout is:
    //   1 ວັນທີ | 2 ລາຍການ | 3 LAK ເຂົ້າ | 4 LAK ອອກ | 5 LAK ຍອດ
    expect(headerRow!.getCell(3).value).toBe("LAK ເຂົ້າ");
    expect(headerRow!.getCell(4).value).toBe("LAK ອອກ");
    expect(headerRow!.getCell(5).value).toBe("LAK ຍອດ");

    // No second currency column triple should be emitted (cols 6+ are empty).
    expect(headerRow!.getCell(6).value).toBeNull();
    expect(headerRow!.getCell(7).value).toBeNull();
    expect(headerRow!.getCell(8).value).toBeNull();
  });

  it("tracks per-row LAK in/out and the running balance down to the summary row", async () => {
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    // ── Opening advance row: 10,000,000 IN, running balance 10,000,000 ──────────
    const advanceRow = findRowByCell2(ws, "ກຸ້ມແຮທີ່ໄດ້ຮັບ (LAK)");
    expect(advanceRow).not.toBeNull();
    expect(advanceRow!.getCell(3).value).toBe(ADVANCE_LAK); // LAK ເຂົ້າ — 10,000,000 IN
    expect(advanceRow!.getCell(4).value).toBeNull(); // LAK ອອກ — no OUT
    expect(advanceRow!.getCell(5).value).toBe(ADVANCE_LAK); // LAK ຍອດ — 10,000,000

    // ── First expense row: 3,000,000 OUT, running balance 7,000,000 ────────────
    const expenseRow1 = findRowByCell2(ws, "ຄ່າອາຫານ");
    expect(expenseRow1).not.toBeNull();
    expect(expenseRow1!.getCell(3).value).toBeNull(); // LAK ເຂົ້າ — no IN
    expect(expenseRow1!.getCell(4).value).toBe(EXPENSE_LAK_1); // LAK ອອກ — 3,000,000 OUT
    expect(expenseRow1!.getCell(5).value).toBe(BALANCE_AFTER_1); // LAK ຍອດ — 7,000,000

    // ── Second expense row: 2,000,000 OUT, running balance 5,000,000 ───────────
    const expenseRow2 = findRowByCell2(ws, "ຄ່າທີ່ພັກ");
    expect(expenseRow2).not.toBeNull();
    expect(expenseRow2!.getCell(3).value).toBeNull(); // LAK ເຂົ້າ — no IN
    expect(expenseRow2!.getCell(4).value).toBe(EXPENSE_LAK_2); // LAK ອອກ — 2,000,000 OUT
    expect(expenseRow2!.getCell(5).value).toBe(FINAL_LAK); // LAK ຍອດ — 5,000,000

    // ── Summary row: ຍອດຄົງເຫຼືອ with the terminal LAK balance ──────────────────
    const summaryRow = findRowByCell1(ws, "ຍອດຄົງເຫຼືອ");
    expect(summaryRow).not.toBeNull();
    // Balance cell for the single currency = 3 + 0*3 + 2 = col 5.
    expect(summaryRow!.getCell(5).value).toBe(FINAL_LAK); // 5,000,000
    // No second currency balance column.
    expect(summaryRow!.getCell(8).value).toBeNull();
  });
});
