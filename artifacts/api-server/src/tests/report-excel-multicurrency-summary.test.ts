/**
 * Unit tests for buildTripExcel — plan-sheet per-currency trip summary.
 *
 * Mirrors report-pdf-multicurrency-summary.test.ts: the Excel plan sheet now
 * carries the same summary block as the PDF's Section 1.
 *
 * What is covered:
 *  - A trip whose plan-table grand totals carry USD amounts renders the USD
 *    budget/spent/remaining rows plus a "ທຽບເທົ່າກີບ (USD)" kip-equivalent
 *    line computed via model.convert.toLak.
 *  - A kip-only trip (totals only in the LAK slots) keeps the plain LAK
 *    layout and emits NO kip-equivalence line.
 *
 * buildTripReportModel and buildPlanTable are mocked (driven by hoisted
 * state); the produced workbook is re-read with ExcelJS to assert the actual
 * rendered cell contents.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import ExcelJS from "exceljs";
import type { TripReportModel } from "../lib/reportModel";

// ---------------------------------------------------------------------------
// Hoisted shared state
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  // Plan-table grand totals: [budget LAK, FCY, USD, actual LAK, FCY, USD,
  // remaining LAK, FCY, USD] — same 9-slot layout as buildPlanTable.
  planTotals: [0, 0, 0, 0, 0, 0, 0, 0, 0] as number[],
  totals: { budgetLak: 0, actualLak: 0, remainingLak: 0 },
}));

const USD_RATE = 16_500;

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock("../lib/reportModel", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/reportModel")>();
  return {
    ...actual,
    buildTripReportModel: vi.fn(async () => makeModel()),
    buildPlanTable: vi.fn(() => ({ sections: [], totals: [...state.planTotals] })),
  };
});

vi.mock("../lib/receiptImages", () => ({
  fetchTripReceiptImages: async () => ({ images: [], skipped: [] }),
  imageDimensions: () => null,
}));

vi.mock("@workspace/db", () => ({
  db: {},
  tripsTable: {},
  usersTable: {},
  budgetCategoriesTable: {},
  dailyExpensesTable: {},
  advanceCashRecordsTable: {},
}));

// ---------------------------------------------------------------------------
// Import subject under test — AFTER all mocks
// ---------------------------------------------------------------------------

import { buildTripExcel } from "../lib/reportExcel";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const PLAN_SHEET = "ແຜນງົບ & ສະສາງ";

function makeModel(): TripReportModel {
  const rateOf = (currency: string): number =>
    currency === "USD" ? USD_RATE : currency === "LAK" ? 1 : 0;
  return {
    trip: {
      id: 1,
      tripName: "Summary Test Trip",
      destination: "Singapore",
      startDate: "2026-01-01",
      endDate: "2026-01-03",
      baseCurrency: "LAK",
      status: "ACTIVE",
      projectCode: "AIDC",
      exchangeRates: [],
    },
    ownerName: "Alice",
    company: {
      companyName: "Test Co",
      companyAddress: "Vientiane",
      companyPhone: "021-000000",
      companyFax: "021-000001",
    },
    projectCode: "AIDC",
    destination: "Singapore",
    fcy: "SGD",
    days: 3,
    isOverseas: true,
    tripHasPresident: false,
    convert: {
      rateOf,
      toLak: (amount: number, currency: string) => amount * rateOf(currency),
      fromLak: (amountLak: number, currency: string) => amountLak / (rateOf(currency) || 1),
    },
    participants: [],
    sections: [],
    reserveRemaining: null,
    expenses: [],
    noBillExpenses: [],
    totals: state.totals,
  } as unknown as TripReportModel;
}

/** Collect every rendered cell of a sheet as "value" strings for assertions. */
async function planSheetCells(): Promise<string[]> {
  const buf = await buildTripExcel(1);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.getWorksheet(PLAN_SHEET);
  expect(ws).toBeTruthy();
  const cells: string[] = [];
  ws!.eachRow({ includeEmpty: false }, (row) => {
    row.eachCell({ includeEmpty: false }, (cell) => {
      cells.push(String(cell.value ?? ""));
    });
  });
  return cells;
}

describe("buildTripExcel — plan-sheet per-currency summary", () => {
  beforeEach(() => {
    state.planTotals = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    state.totals = { budgetLak: 0, actualLak: 0, remainingLak: 0 };
  });

  it("renders USD budget/spent/remaining rows with a kip-equivalent line", async () => {
    // USD slots: budget 51,847 / actual 17,233.70 / remaining 34,613.30
    state.planTotals = [0, 0, 51_847, 0, 0, 17_233.7, 0, 0, 34_613.3];
    state.totals = {
      budgetLak: 51_847 * USD_RATE,
      actualLak: 17_233.7 * USD_RATE,
      remainingLak: 34_613.3 * USD_RATE,
    };

    const cells = await planSheetCells();

    expect(cells).toContain("ງົບປະມານລວມ (USD)");
    expect(cells).toContain("51847");
    expect(cells).toContain("ໃຊ້ຈ່າຍລວມ (USD)");
    expect(cells).toContain("17233.7");
    expect(cells).toContain("ຍັງເຫຼືອ (USD)");
    expect(cells).toContain("34613.3");

    // Kip-equivalent line uses model.convert.toLak at the configured rate.
    const eqLine = cells.find((c) => c.startsWith("ທຽບເທົ່າກີບ (USD):"));
    expect(eqLine).toBeTruthy();
    expect(eqLine).toContain(`ງົບປະມານ ${(51_847 * USD_RATE).toLocaleString("en-US")} ກີບ`);
    expect(eqLine).toContain(`ໃຊ້ຈ່າຍ ${Math.round(17_233.7 * USD_RATE).toLocaleString("en-US")} ກີບ`);
    expect(eqLine).toContain(`ຍັງເຫຼືອ ${Math.round(34_613.3 * USD_RATE).toLocaleString("en-US")} ກີບ`);

    // The plain kip-only labels must NOT appear for a USD trip.
    expect(cells).not.toContain("ງົບປະມານລວມ (ກີບ)");
  });

  it("keeps the plain LAK layout with no equivalence line for kip-only trips", async () => {
    state.planTotals = [5_000_000, 0, 0, 3_000_000, 0, 0, 2_000_000, 0, 0];
    state.totals = { budgetLak: 5_000_000, actualLak: 3_000_000, remainingLak: 2_000_000 };

    const cells = await planSheetCells();

    expect(cells).toContain("ງົບປະມານລວມ (ກີບ)");
    expect(cells).toContain("5000000");
    expect(cells).toContain("ໃຊ້ຈ່າຍລວມ (ກີບ)");
    expect(cells).toContain("3000000");
    expect(cells).toContain("ຍັງເຫຼືອ (ກີບ)");
    expect(cells).toContain("2000000");

    // No per-currency USD/FCY summary labels and no kip-equivalence line.
    expect(cells).not.toContain("ງົບປະມານລວມ (LAK)");
    expect(cells.some((c) => c.includes("ທຽບເທົ່າກີບ"))).toBe(false);
  });
});
