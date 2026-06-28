/**
 * Rendering regression test for the EMPTY-state branch of Section VI
 * (ສະສາງກຸ້ມແຮ) of the trip Excel report.
 *
 * Section VI normally renders a multi-currency cash-clearing ledger. But when a
 * trip has had no cash movement at all — no advances, no exchange-log entries,
 * and no expenses moving any currency — `ledgerCurrencies` is empty
 * (`nCur === 0`) and the report takes a separate branch that prints a single
 * "ບໍ່ມີລາຍການ" (no entries) row instead of any currency header.
 *
 * That empty-state path is otherwise untested, so a regression that crashed or
 * emitted a malformed header for a brand-new / zero-activity trip would go
 * unnoticed. This test renders the REAL buildTripExcel for such a trip and
 * asserts:
 *   - the Section VI heading (ສະສາງກຸ້ມແຮ) is still present, and
 *   - the empty-state row ("ບໍ່ມີລາຍການ") is emitted instead of a currency
 *     header (i.e. no "ວັນທີ" header row exists).
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";

const START_DATE = "2026-01-01";
const END_DATE = "2026-01-03"; // inclusive = 3 days

const mockUserRows = [
  { id: 1, fullName: "Empty E", employeeLevelId: 15, gender: "MALE" },
];
const mockLevelRows = [
  { id: 15, levelNumber: 5, levelName: "L5", perDiemRate: 150_000 },
];

// No advances, no exchange logs, no expenses → zero cash movement.
const mockAdvanceRows: unknown[] = [];
const mockExchangeLogRows: unknown[] = [];
const mockExpenseRows: unknown[] = [];

const mockTripRow = {
  trip: {
    id: 1,
    ownerId: 1,
    tripName: "Zero Activity Trip",
    destination: "Vientiane",
    startDate: START_DATE,
    endDate: END_DATE,
    baseCurrency: "LAK",
    status: "ACTIVE",
    projectCode: "AIDC",
    perDiemEnabled: true,
    exchangeRates: [],
    participants: [
      { userId: 1, userName: "Empty E", role: "MEMBER", accommodationRate: 0 },
    ],
  },
  ownerName: "Empty E",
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

/** Find the first row whose column-N text exactly equals the given value. */
function findRowByCell(ws: ExcelJS.Worksheet, col: number, value: string): ExcelJS.Row | null {
  let found: ExcelJS.Row | null = null;
  ws.eachRow((row) => {
    if (found) return;
    const c = row.getCell(col).value;
    if (c != null && String(c) === value) found = row;
  });
  return found;
}

describe("buildTripExcel — empty cash-clearing ledger (Section VI empty state)", () => {
  it("emits the Section VI heading and a 'ບໍ່ມີລາຍການ' row instead of a currency header", async () => {
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    // ── Section VI heading is still present (col 1 = "VI", col 2 = heading) ──────
    const headingRow = findRowByCell(ws, 1, "VI");
    expect(headingRow).not.toBeNull();
    expect(headingRow!.getCell(2).value).toBe("ສະສາງກຸ້ມແຮ");

    // ── Empty-state row is emitted (col 2 = "ບໍ່ມີລາຍການ") ───────────────────────
    const emptyRow = findRowByCell(ws, 2, "ບໍ່ມີລາຍການ");
    expect(emptyRow).not.toBeNull();

    // ── No currency header row was emitted (the "ວັນທີ" header is absent) ────────
    const headerRow = findRowByCell(ws, 1, "ວັນທີ");
    expect(headerRow).toBeNull();
  });
});
