/**
 * Unit tests for buildTripExcel — advance cash rows in the Summary sheet.
 *
 * What is covered:
 *  - "Total Advance (LAK)" row appears in the Summary sheet with the correct value.
 *  - "Advance Remaining (LAK)" row appears in the Summary sheet with the correct value.
 *  - When advance records are absent both values are 0.
 *  - Negative remaining (overspent) is stored correctly as a negative number.
 *  - buildTripExcel completes without throwing when advance records are present.
 *
 * The ExcelJS output is parsed back from the Buffer so we verify the actual cell
 * values that would appear when a user opens the file — not just the function's
 * internal arithmetic.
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
    rec: {
      amountLak: number;
      amount: number;
      currency: string;
      givenAt: string;
      note?: string | null;
    };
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
// Mock: @workspace/db
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => ({
  db: {
    select: (_fields?: unknown) => ({
      from: (table: any) => {
        if (table.__table === "trips") {
          return {
            innerJoin: () => ({
              where: () =>
                Promise.resolve([
                  {
                    trip: {
                      id: 1,
                      ownerId: 1,
                      tripName: "Advance Excel Trip",
                      destination: "Luang Prabang",
                      startDate: "2026-02-01",
                      endDate: "2026-02-07",
                      baseCurrency: "LAK",
                      status: "ACTIVE",
                      projectCode: "TEST",
                    },
                    ownerName: "Bob",
                  },
                ]),
            }),
          };
        }
        if (table.__table === "budgetCategories") {
          return {
            where: () => ({ orderBy: () => Promise.resolve([]) }),
          };
        }
        if (table.__table === "dailyExpenses") {
          return {
            leftJoin: () => ({
              where: () => ({
                orderBy: () => Promise.resolve([...state.expenses]),
              }),
            }),
            where: () => ({ orderBy: () => Promise.resolve([]) }),
          };
        }
        if (table.__table === "exchangeLogs") {
          return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
        }
        if (table.__table === "tripSettlements") {
          return { where: () => ({ limit: () => Promise.resolve([]) }) };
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

import { buildTripExcel } from "../lib/reportExcel";

// ---------------------------------------------------------------------------
// Helper — parse Excel buffer and get the Summary sheet cell map
// ---------------------------------------------------------------------------

async function parseSummarySheet(
  buf: Awaited<ReturnType<typeof buildTripExcel>>,
): Promise<Map<string, ExcelJS.CellValue>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.getWorksheet("Summary");
  if (!ws) throw new Error("Summary worksheet not found");

  const cells = new Map<string, ExcelJS.CellValue>();
  ws.eachRow((row) => {
    const label = row.getCell(1).value;
    const value = row.getCell(2).value;
    if (label) cells.set(String(label), value);
  });
  return cells;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("buildTripExcel — advance cash rows in Summary sheet", () => {
  beforeEach(() => {
    state.advanceRows = [];
    state.expenses = [];
  });

  it("completes without throwing when advance records are present", async () => {
    state.advanceRows = [
      {
        rec: { amountLak: 5_000_000, amount: 5_000_000, currency: "LAK", givenAt: "2026-02-01", note: null },
        givenByName: "Finance",
      },
    ];
    await expect(buildTripExcel(1)).resolves.toBeInstanceOf(Buffer);
  });

  it("writes the correct Total Advance (LAK) value when advance records are present", async () => {
    state.advanceRows = [
      {
        rec: { amountLak: 3_000_000, amount: 3_000_000, currency: "LAK", givenAt: "2026-02-01", note: null },
        givenByName: "Finance",
      },
      {
        rec: { amountLak: 7_000_000, amount: 7_000_000, currency: "LAK", givenAt: "2026-02-02", note: null },
        givenByName: "HR",
      },
    ];

    const buf = await buildTripExcel(1);
    const cells = await parseSummarySheet(buf);

    expect(cells.get("Total Advance (LAK)")).toBe(10_000_000);
  });

  it("writes the correct Advance Remaining (LAK) value (advance − spent)", async () => {
    state.advanceRows = [
      {
        rec: { amountLak: 8_000_000, amount: 8_000_000, currency: "LAK", givenAt: "2026-02-01", note: null },
        givenByName: "Finance",
      },
    ];
    state.expenses = [
      {
        exp: {
          amountLak: 3_000_000,
          amountPaid: 3_000_000,
          currency: "LAK",
          exchangeRate: 1,
          description: "Hotel",
          expenseDate: "2026-02-03",
          isNoBill: false,
          budgetAmount: null,
          roomType: null,
          recordedBy: null,
          remark: null,
        },
        catName: null,
      },
    ];

    const buf = await buildTripExcel(1);
    const cells = await parseSummarySheet(buf);

    expect(cells.get("Total Advance (LAK)")).toBe(8_000_000);
    expect(cells.get("Advance Remaining (LAK)")).toBe(5_000_000);
  });

  it("writes 0 for both advance rows when no advance records exist", async () => {
    state.advanceRows = [];
    state.expenses = [];

    const buf = await buildTripExcel(1);
    const cells = await parseSummarySheet(buf);

    expect(cells.get("Total Advance (LAK)")).toBe(0);
    expect(cells.get("Advance Remaining (LAK)")).toBe(0);
  });

  it("writes a negative Advance Remaining when totalSpent exceeds totalAdvance", async () => {
    state.advanceRows = [
      {
        rec: { amountLak: 2_000_000, amount: 2_000_000, currency: "LAK", givenAt: "2026-02-01", note: null },
        givenByName: "Finance",
      },
    ];
    state.expenses = [
      {
        exp: {
          amountLak: 5_000_000,
          amountPaid: 5_000_000,
          currency: "LAK",
          exchangeRate: 1,
          description: "Car rental",
          expenseDate: "2026-02-02",
          isNoBill: false,
          budgetAmount: null,
          roomType: null,
          recordedBy: null,
          remark: null,
        },
        catName: null,
      },
    ];

    const buf = await buildTripExcel(1);
    const cells = await parseSummarySheet(buf);

    expect(cells.get("Total Advance (LAK)")).toBe(2_000_000);
    expect(cells.get("Advance Remaining (LAK)")).toBe(-3_000_000);
  });

  it("includes both Total Advance and Advance Remaining rows in the sheet (label presence)", async () => {
    const buf = await buildTripExcel(1);
    const cells = await parseSummarySheet(buf);

    expect(cells.has("Total Advance (LAK)")).toBe(true);
    expect(cells.has("Advance Remaining (LAK)")).toBe(true);
  });
});
