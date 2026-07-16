/**
 * Unit tests for buildTripExcel — the redesigned AIDC plan / certificate export.
 *
 * The single-trip export was redesigned to produce two Lao sheets:
 *   1. "ແຜນງົບ & ສະສາງ" — the I–VI budget-vs-actual plan + running cash ledger.
 *   2. "ໃບຢັ້ງຢືນ (ບໍ່ມີໃບບິນ)" — the no-bill payment certificate.
 *
 * Rather than re-querying the database, buildTripExcel now consumes the shared
 * TripReportModel from ../lib/reportModel. These tests mock that model so they
 * exercise the rendering layer deterministically:
 *   - Both expected worksheets are present.
 *   - Section V renders advance rows (currency + LAK) when there is no V budget.
 *   - Remaining (budget − actual) is computed per row.
 *   - The total row sums the LAK budget column.
 *   - No-bill expenses surface in the certificate sheet with the correct total.
 *
 * @workspace/db is mocked only to keep module import side-effect free — the DB
 * is never actually queried because the model is mocked.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import ExcelJS from "exceljs";
import type { TripReportModel } from "../lib/reportModel";

// ---------------------------------------------------------------------------
// Hoisted shared state — the model returned by the mocked buildTripReportModel
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  model: null as unknown,
}));

// ---------------------------------------------------------------------------
// Mock: ../lib/reportModel
// ---------------------------------------------------------------------------

vi.mock("../lib/reportModel", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/reportModel")>();
  return {
    ...actual,
    buildTripReportModel: vi.fn(async () => state.model),
  };
});

vi.mock("../lib/receiptImages", () => ({
  fetchTripReceiptImages: async () => ({ images: [], skipped: [] }),
}));

// ---------------------------------------------------------------------------
// Mock: @workspace/db — import side-effect guard only (never queried here)
// ---------------------------------------------------------------------------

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
const CERT_SHEET = "ໃບຢັ້ງຢືນ (ບໍ່ມີໃບບິນ)";

function makeConverter() {
  const rateOf = (currency: string): number =>
    currency === "USD" ? 20_000 : currency === "VND" ? 1.5 : 1;
  return {
    rateOf,
    toLak: (amount: number, currency: string) => amount * rateOf(currency),
    fromLak: (amountLak: number, currency: string) => amountLak / rateOf(currency),
  };
}

function makeModel(over: Partial<TripReportModel> = {}): TripReportModel {
  const base = {
    trip: {
      id: 1,
      tripName: "Advance Excel Trip",
      destination: "Vietnam",
      startDate: "2026-02-01",
      endDate: "2026-02-07",
      baseCurrency: "LAK",
      status: "ACTIVE",
      projectCode: "TEST-VN-26-001",
      exchangeRates: [],
    },
    ownerName: "Bob",
    company: {
      companyName: "Test Co",
      companyAddress: "Test Address",
      companyPhone: "021 000 000",
      companyFax: "021 000 001",
    },
    projectCode: "TEST-VN-26-001",
    destination: "Vietnam",
    fcy: "VND",
    days: 7,
    isOverseas: true,
    tripHasPresident: false,
    convert: makeConverter(),
    participants: [],
    sections: [],
    reserveRemaining: null,
    expenses: [],
    noBillExpenses: [],
    totals: { budgetLak: 0, actualLak: 0, remainingLak: 0 },
    ...over,
  };
  return base as unknown as TripReportModel;
}

async function loadWorkbook(
  buf: Awaited<ReturnType<typeof buildTripExcel>>,
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb;
}

/** Find the first row in a sheet whose column-2 text contains `needle`. */
function findRowByContent(ws: ExcelJS.Worksheet, needle: string): ExcelJS.Row | null {
  let found: ExcelJS.Row | null = null;
  ws.eachRow((row) => {
    if (found) return;
    const c2 = row.getCell(2).value;
    if (c2 != null && String(c2).includes(needle)) found = row;
  });
  return found;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("buildTripExcel — AIDC plan / certificate sheets", () => {
  beforeEach(() => {
    state.model = makeModel();
  });

  it("completes without throwing and produces both expected worksheets", async () => {
    state.model = makeModel();
    const buf = await buildTripExcel(1);
    expect(buf).toBeInstanceOf(Buffer);

    const wb = await loadWorkbook(buf);
    expect(wb.getWorksheet(PLAN_SHEET)).toBeTruthy();
    expect(wb.getWorksheet(CERT_SHEET)).toBeTruthy();
  });

  it("computes remaining (budget − actual) per row", async () => {
    state.model = makeModel({
      sections: [
        {
          index: 4,
          roman: "IV",
          title: "ຄ່າວີຊ່າ",
          rows: [
            {
              categoryName: "IV. ຄ່າວີຊ່າ",
              subItem: "VISA-FEE-X",
              currency: "LAK",
              budgetNative: 10_000_000,
              actualNative: 12_000_000,
              budgetLak: 10_000_000,
              actualLak: 12_000_000,
            },
          ],
          budgetLak: 10_000_000,
          actualLak: 12_000_000,
        },
      ],
    });

    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;

    const row = findRowByContent(ws, "VISA-FEE-X");
    expect(row).not.toBeNull();
    // Column 9 is the remaining LAK column = 10,000,000 − 12,000,000.
    expect(row!.getCell(9).value).toBe(-2_000_000);
  });

  it("surfaces no-bill expenses in the certificate sheet with the correct total", async () => {
    state.model = makeModel({
      noBillExpenses: [
        {
          date: "2026-02-03",
          dayNumber: 1,
          description: "Taxi (no receipt)",
          categoryName: null,
          amountPaid: 1_000_000,
          currency: "LAK",
          amountLak: 1_000_000,
          isNoBill: true,
          remark: "Driver",
        },
      ],
    });

    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(CERT_SHEET)!;

    const itemRow = findRowByContent(ws, "Taxi (no receipt)");
    expect(itemRow).not.toBeNull();
    expect(itemRow!.getCell(4).value).toBe(1_000_000);

    const totalRow = findRowByContent(ws, "ລວມທັງໝົດ");
    expect(totalRow).not.toBeNull();
    expect(totalRow!.getCell(4).value).toBe(1_000_000);
  });

  it("renders one reserve advance/spent/return block per disbursed currency", async () => {
    state.model = makeModel({
      reserveRemaining: {
        currency: "LAK",
        budgetLak: 264_000_000,
        spentLak: 210_000_000,
        remainingLak: 54_000_000,
        budgetOrig: 264_000_000,
        remainingOrig: 54_000_000,
        byCurrency: [
          {
            currency: "LAK",
            budget: 220_000_000,
            spent: 202_180_770,
            remaining: 17_819_230,
            budgetLak: 220_000_000,
            spentLak: 202_180_770,
            remainingLak: 17_819_230,
          },
          {
            currency: "USD",
            budget: 2_200,
            spent: 2_500,
            remaining: -300,
            budgetLak: 44_000_000,
            spentLak: 50_000_000,
            remainingLak: -6_000_000,
          },
        ],
      },
    });

    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;

    // LAK block: advance, spent, and a positive remaining => ສົ່ງຄືນ.
    const lakAdvance = findRowByContent(ws, "ຮັບເງິນແຮ (LAK)");
    expect(lakAdvance).not.toBeNull();
    expect(lakAdvance!.getCell(3).value).toBe(220_000_000);
    const lakReturn = findRowByContent(ws, "ສົ່ງຄືນ (LAK)");
    expect(lakReturn).not.toBeNull();
    expect(lakReturn!.getCell(3).value).toBe(17_819_230);

    // USD block rendered as well: negative remaining => ເງິນບໍ່ພໍ, native amounts.
    const usdAdvance = findRowByContent(ws, "ຮັບເງິນແຮ (USD)");
    expect(usdAdvance).not.toBeNull();
    expect(Number(usdAdvance!.getCell(3).value)).toBeCloseTo(2_200, 2);
    const usdSpent = findRowByContent(ws, "ໃຊ້ຈ່າຍຕົວຈິງ (USD)");
    expect(usdSpent).not.toBeNull();
    expect(Number(usdSpent!.getCell(3).value)).toBeCloseTo(2_500, 2);
    const usdShort = findRowByContent(ws, "ເງິນບໍ່ພໍ (USD)");
    expect(usdShort).not.toBeNull();
    expect(Number(usdShort!.getCell(3).value)).toBeCloseTo(300, 2);

    // No LAK-collapsed shortfall row for USD.
    expect(findRowByContent(ws, "ເງິນບໍ່ພໍ (LAK)")).toBeNull();
  });

  it("renders an empty certificate sheet when there are no no-bill expenses", async () => {
    state.model = makeModel({ noBillExpenses: [] });

    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(CERT_SHEET)!;

    expect(findRowByContent(ws, "ບໍ່ມີລາຍການທີ່ບໍ່ມີໃບບິນ")).not.toBeNull();
  });

  it("names a Lao-capable font on every bold/italic cell so Lao emphasis matches the PDF", async () => {
    state.model = makeModel({
      noBillExpenses: [
        {
          date: "2026-02-03",
          dayNumber: 1,
          description: "Taxi (no receipt)",
          categoryName: null,
          amountPaid: 1_000_000,
          currency: "LAK",
          amountLak: 1_000_000,
          isNoBill: true,
          remark: "Driver",
        },
      ],
    });

    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);

    for (const sheetName of [PLAN_SHEET, CERT_SHEET]) {
      const ws = wb.getWorksheet(sheetName)!;
      let styledCells = 0;
      ws.eachRow((row) => {
        row.eachCell({ includeEmpty: false }, (cell) => {
          const f = cell.font;
          if (f && (f.bold || f.italic)) {
            styledCells++;
            expect(f.name, `${sheetName} row ${row.number} cell ${cell.address}`).toBe(
              "Phetsarath OT",
            );
          }
        });
      });
      // Sanity: each sheet actually has bold Lao headings to check.
      expect(styledCells).toBeGreaterThan(0);
    }
  });
});
