/**
 * Unit tests for buildBatchExcel — advance cash rows in per-trip sheets.
 *
 * What is covered:
 *  - Per-trip sheet includes "Total Advance (LAK)" row with the correct value.
 *  - Per-trip sheet includes "Advance Remaining (LAK)" row with the correct value.
 *  - When advance records are absent both values are 0.
 *  - Negative remaining (overspent) is stored correctly.
 *  - buildBatchExcel completes without throwing when advance records are present.
 *
 * All DB interactions are stubbed; no real Postgres connection is needed.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import ExcelJS from "exceljs";

// ---------------------------------------------------------------------------
// Hoisted shared state
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  advanceRows: [] as Array<{
    rec: { amountLak: number; amount: number; currency: string; givenAt: string; note?: string | null };
    givenByName: string | null;
  }>,
  expenses: [] as Array<{
    exp: {
      amountLak: number;
      amountPaid: number;
      currency: string;
      exchangeRate: number;
      description: string | null;
      expenseDate: string;
      isNoBill: boolean;
      budgetAmount: number | null;
      roomType: string | null;
      recordedBy: string | null;
      remark: string | null;
    };
    catName: string | null;
  }>,
}));

// ---------------------------------------------------------------------------
// Shared trip fixture used by the mock
// ---------------------------------------------------------------------------

const TRIP = {
  id: 42,
  ownerId: 1,
  tripName: "Batch Trip Alpha",
  destination: "Vientiane",
  startDate: "2026-03-01",
  endDate: "2026-03-07",
  baseCurrency: "LAK",
  status: "SUBMITTED",
  projectCode: "BATCH",
};

// ---------------------------------------------------------------------------
// Mock: @workspace/db
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => ({
  db: {
    select: (_fields?: unknown) => ({
      from: (table: any) => {
        if (table.__table === "trips") {
          return {
            innerJoin: () => ({
              where: () => ({
                orderBy: () =>
                  Promise.resolve([{ trip: TRIP, ownerName: "Alice" }]),
              }),
            }),
          };
        }
        if (table.__table === "budgetCategories") {
          return {
            where: () => Promise.resolve([]),
          };
        }
        if (table.__table === "dailyExpenses") {
          return {
            leftJoin: () => ({
              where: () => ({
                orderBy: () => Promise.resolve([...state.expenses]),
              }),
            }),
          };
        }
        if (table.__table === "advanceCashRecords") {
          return {
            leftJoin: () => ({
              where: () => ({
                orderBy: () => Promise.resolve([...state.advanceRows]),
              }),
            }),
          };
        }
        return { where: () => Promise.resolve([]) };
      },
    }),
  },
  tripsTable: { __table: "trips" },
  usersTable: { __table: "users" },
  budgetCategoriesTable: { __table: "budgetCategories" },
  activitiesTable: {},
  dailyExpensesTable: { __table: "dailyExpenses" },
  exchangeLogsTable: { __table: "exchangeLogs" },
  tripSettlementsTable: { __table: "tripSettlements" },
  advanceCashRecordsTable: { __table: "advanceCashRecords" },
  attachmentsTable: { __name: "attachmentsTable" },
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  perDiemRecordsTable: { __name: "perDiemRecordsTable" },
  tripStatusHistoryTable: { __name: "tripStatusHistoryTable" },
  tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
  tripTemplatesTable: { __name: "tripTemplatesTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
  exportLogsTable: { __name: "exportLogsTable" },
  notificationsTable: { __name: "notificationsTable" },
  aiJobsTable: { __name: "aiJobsTable" },
  companySettingsTable: { __name: "companySettingsTable" },
} satisfies DbMockModule));

// ---------------------------------------------------------------------------
// Mock: drizzle-orm operators
// ---------------------------------------------------------------------------

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: (..._args: unknown[]) => ({ __op: "eq" }),
    and: (..._args: unknown[]) => ({ __op: "and" }),
    asc: (col: unknown) => ({ __order: "asc", col }),
    isNull: (..._args: unknown[]) => ({ __op: "isNull" }),
    inArray: (..._args: unknown[]) => ({ __op: "inArray" }),
    gte: (..._args: unknown[]) => ({ __op: "gte" }),
    lte: (..._args: unknown[]) => ({ __op: "lte" }),
  };
});

// ---------------------------------------------------------------------------
// Mock: ../lib/tripData
// ---------------------------------------------------------------------------

vi.mock("../lib/tripData", () => ({
  spentByCategories: async () => new Map<number, number>(),
}));

// ---------------------------------------------------------------------------
// Import subject under test — AFTER all mocks
// ---------------------------------------------------------------------------

import { buildBatchExcel } from "../lib/reportExcel";

// ---------------------------------------------------------------------------
// Helper — parse a named worksheet and return its info-block cell map
// (reads label→value pairs from the leading key/value rows)
// ---------------------------------------------------------------------------

async function parseTripSheet(
  buf: Buffer,
  sheetName: string,
): Promise<Map<string, ExcelJS.CellValue>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.getWorksheet(sheetName);
  if (!ws) throw new Error(`Worksheet "${sheetName}" not found`);

  const cells = new Map<string, ExcelJS.CellValue>();
  ws.eachRow((row) => {
    const label = row.getCell(1).value;
    const value = row.getCell(2).value;
    if (label && typeof label === "string" && label.trim()) {
      cells.set(label.trim(), value);
    }
  });
  return cells;
}

function tripSheetName(): string {
  return `${TRIP.id}_${TRIP.tripName}`
    .replace(/[*?:/\\[\]]/g, "_")
    .substring(0, 31);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("buildBatchExcel — advance cash rows in per-trip sheets", () => {
  beforeEach(() => {
    state.advanceRows = [];
    state.expenses = [];
  });

  it("completes without throwing when advance records are present", async () => {
    state.advanceRows = [
      {
        rec: { amountLak: 5_000_000, amount: 5_000_000, currency: "LAK", givenAt: "2026-03-01", note: null },
        givenByName: "Finance",
      },
    ];
    await expect(buildBatchExcel()).resolves.toBeInstanceOf(Buffer);
  });

  it("writes the correct Total Advance (LAK) value into the per-trip sheet", async () => {
    state.advanceRows = [
      {
        rec: { amountLak: 4_000_000, amount: 4_000_000, currency: "LAK", givenAt: "2026-03-01", note: null },
        givenByName: "Finance",
      },
      {
        rec: { amountLak: 6_000_000, amount: 6_000_000, currency: "LAK", givenAt: "2026-03-02", note: null },
        givenByName: "HR",
      },
    ];

    const buf = await buildBatchExcel();
    const cells = await parseTripSheet(buf, tripSheetName());

    expect(cells.get("Total Advance (LAK)")).toBe(10_000_000);
  });

  it("writes the correct Advance Remaining (LAK) value (advance − spent)", async () => {
    state.advanceRows = [
      {
        rec: { amountLak: 9_000_000, amount: 9_000_000, currency: "LAK", givenAt: "2026-03-01", note: null },
        givenByName: "Finance",
      },
    ];
    state.expenses = [
      {
        exp: {
          amountLak: 3_500_000,
          amountPaid: 3_500_000,
          currency: "LAK",
          exchangeRate: 1,
          description: "Hotel",
          expenseDate: "2026-03-03",
          isNoBill: false,
          budgetAmount: null,
          roomType: null,
          recordedBy: null,
          remark: null,
        },
        catName: null,
      },
    ];

    const buf = await buildBatchExcel();
    const cells = await parseTripSheet(buf, tripSheetName());

    expect(cells.get("Total Advance (LAK)")).toBe(9_000_000);
    expect(cells.get("Advance Remaining (LAK)")).toBe(5_500_000);
  });

  it("writes 0 for both advance rows when no advance records exist", async () => {
    state.advanceRows = [];
    state.expenses = [];

    const buf = await buildBatchExcel();
    const cells = await parseTripSheet(buf, tripSheetName());

    expect(cells.get("Total Advance (LAK)")).toBe(0);
    expect(cells.get("Advance Remaining (LAK)")).toBe(0);
  });

  it("writes a negative Advance Remaining when totalSpent exceeds totalAdvance", async () => {
    state.advanceRows = [
      {
        rec: { amountLak: 1_000_000, amount: 1_000_000, currency: "LAK", givenAt: "2026-03-01", note: null },
        givenByName: "Finance",
      },
    ];
    state.expenses = [
      {
        exp: {
          amountLak: 4_000_000,
          amountPaid: 4_000_000,
          currency: "LAK",
          exchangeRate: 1,
          description: "Transport",
          expenseDate: "2026-03-02",
          isNoBill: false,
          budgetAmount: null,
          roomType: null,
          recordedBy: null,
          remark: null,
        },
        catName: null,
      },
    ];

    const buf = await buildBatchExcel();
    const cells = await parseTripSheet(buf, tripSheetName());

    expect(cells.get("Total Advance (LAK)")).toBe(1_000_000);
    expect(cells.get("Advance Remaining (LAK)")).toBe(-3_000_000);
  });

  it("includes both Total Advance and Advance Remaining label rows in the per-trip sheet", async () => {
    const buf = await buildBatchExcel();
    const cells = await parseTripSheet(buf, tripSheetName());

    expect(cells.has("Total Advance (LAK)")).toBe(true);
    expect(cells.has("Advance Remaining (LAK)")).toBe(true);
  });
});
