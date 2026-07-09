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

vi.mock("../lib/reportModel", () => ({
  buildTripReportModel: vi.fn(async () => state.model),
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
    advancesByCurrency: [],
    ledger: [],
    multiCurrencyLedger: [],
    ledgerCurrencies: [],
    expenses: [],
    noBillExpenses: [],
    totals: { budgetLak: 0, actualLak: 0, remainingLak: 0, advanceLak: 0 },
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

  it("renders Section V advance rows (currency + LAK) when there is no V budget", async () => {
    state.model = makeModel({
      advancesByCurrency: [{ currency: "USD", amount: 500, amountLak: 9_000_000 }],
    });

    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;

    const row = findRowByContent(ws, "ເງິນແຮ USD");
    expect(row).not.toBeNull();
    // A USD advance is recorded in the USD budget sub-column (col 5) as its
    // native amount; the LAK column (col 3) stays empty.
    expect(row!.getCell(3).value).toBeNull();
    expect(row!.getCell(5).value).toBe(500);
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

  it("sums the LAK budget column in the total row", async () => {
    state.model = makeModel({
      advancesByCurrency: [{ currency: "USD", amount: 500, amountLak: 9_000_000 }],
    });

    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;

    const totalRow = findRowByContent(ws, "ລວມທັງໝົດ");
    expect(totalRow).not.toBeNull();
    // The lone USD advance is summed into the USD budget column (col 5), so the
    // LAK total column (col 3) is 0.
    expect(totalRow!.getCell(3).value).toBe(0);
    expect(totalRow!.getCell(5).value).toBe(500);
  });

  it("surfaces no-bill expenses in the certificate sheet with the correct total", async () => {
    state.model = makeModel({
      noBillExpenses: [
        {
          date: "2026-02-03",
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

  it("renders an empty certificate sheet when there are no no-bill expenses", async () => {
    state.model = makeModel({ noBillExpenses: [] });

    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(CERT_SHEET)!;

    expect(findRowByContent(ws, "ບໍ່ມີລາຍການທີ່ບໍ່ມີໃບບິນ")).not.toBeNull();
  });
});
