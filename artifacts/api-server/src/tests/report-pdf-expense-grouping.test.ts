/**
 * Unit tests for buildTripPdf — Section 3 grouped expense list.
 *
 * Section 3 ("ລາຍການຄ່າໃຊ້ຈ່າຍທັງໝົດ") is now rendered as one table per group
 * (pre-trip first, then Day 1, Day 2, …), mirroring the in-app timeline and
 * the Excel expense-list sheet. These tests drive model.expenses through the
 * mocked reportModel and assert on the captured drawText calls:
 *   - a Lao group heading is drawn per non-empty group, in order,
 *   - empty days get no heading,
 *   - row numbering restarts per group,
 *   - the grand total row still sums every expense across all groups.
 *
 * All external dependencies (DB, font reads, pdf-lib, fontkit) are stubbed so
 * the suite runs entirely offline — same harness as report-pdf-sections.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ExpenseRow } from "../lib/reportModel";

const state = vi.hoisted(() => ({
  expenses: [] as unknown[],
  drawnTexts: [] as string[],
}));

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
                      tripName: "Grouped PDF Trip",
                      destination: "Vientiane",
                      startDate: "2026-01-01",
                      endDate: "2026-01-05",
                      baseCurrency: "LAK",
                      status: "ACTIVE",
                      projectCode: "AIDC",
                    },
                    ownerName: "Alice",
                  },
                ]),
            }),
          };
        }
        if (table.__table === "budgetCategories") {
          return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
        }
        if (table.__table === "dailyExpenses") {
          return {
            leftJoin: () => ({
              where: () => ({ orderBy: () => Promise.resolve([]) }),
            }),
          };
        }
        if (table.__table === "exchangeLogs") {
          return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
        }
        if (table.__table === "tripStatusHistory") {
          return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
        }
        if (table.__table === "tripSettlements") {
          return { where: () => ({ limit: () => Promise.resolve([]) }) };
        }
        if (table.__table === "advanceCashRecords") {
          return {
            leftJoin: () => ({
              where: () => ({ orderBy: () => Promise.resolve([]) }),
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
  tripStatusHistoryTable: { __table: "tripStatusHistory" },
  tripSettlementsTable: { __table: "tripSettlements" },
  advanceCashRecordsTable: { __table: "advanceCashRecords" },
  attachmentsTable: { __name: "attachmentsTable" },
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  perDiemRecordsTable: { __name: "perDiemRecordsTable" },
  tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
  tripTemplatesTable: { __name: "tripTemplatesTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
  exportLogsTable: { __name: "exportLogsTable" },
  notificationsTable: { __name: "notificationsTable" },
  aiJobsTable: { __name: "aiJobsTable" },
  companySettingsTable: { __name: "companySettingsTable" },
  externalExchangesTable: {},
} satisfies DbMockModule));

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: (..._args: unknown[]) => ({ __op: "eq" }),
    and: (..._args: unknown[]) => ({ __op: "and" }),
    asc: (col: unknown) => ({ __order: "asc", col }),
    isNull: (..._args: unknown[]) => ({ __op: "isNull" }),
    inArray: (..._args: unknown[]) => ({ __op: "inArray" }),
  };
});

vi.mock("../lib/tripData", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/tripData")>();
  return {
    ...actual,
    spentByCategories: async () => new Map<number, number>(),
  };
});

vi.mock("../lib/reportModel", async (importOriginal) => ({
  // Real buildCurrencySummary etc. — shared helpers stay un-mocked so the PDF
  // exercises the same currency-summary source of truth as the Excel export.
  ...(await importOriginal<typeof import("../lib/reportModel")>()),
  buildTripReportModel: async () => ({
    trip: {
      id: 1,
      ownerId: 1,
      tripName: "Grouped PDF Trip",
      destination: "ນະຄອນຫຼວງວຽງຈັນ",
      startDate: "2026-01-01",
      endDate: "2026-01-05",
      baseCurrency: "LAK",
      status: "ACTIVE",
      projectCode: "TEST",
    },
    ownerName: "Owner",
    company: {
      companyName: "ບໍລິສັດ ທົດສອບ",
      companyAddress: "Vientiane",
      companyPhone: "021-000000",
      companyFax: "021-000001",
    },
    projectCode: "TEST",
    destination: "ນະຄອນຫຼວງວຽງຈັນ",
    expenses: [...state.expenses],
    noBillExpenses: [],
    reserveRemaining: null,
    participants: [],
    totals: { budgetLak: 0, actualLak: 0, remainingLak: 0 },
    fcy: "USD",
    convert: {
      rateOf: (currency: string) => (currency === "USD" ? 22000 : 1),
      toLak: (amount: number, currency: string) => amount * (currency === "USD" ? 22000 : 1),
      fromLak: (amountLak: number, currency: string) => amountLak / (currency === "USD" ? 22000 : 1),
    },
  }),
  buildPlanTable: () => ({ sections: [], totals: [0, 0, 0, 0, 0, 0, 0, 0, 0] }),
  currencySlot: (fcy: string, currency: string, nativeAmount: number, lakAmount: number) =>
    currency === "USD"
      ? { offset: 2, value: nativeAmount, isLak: false }
      : currency !== "LAK" && currency === fcy
        ? { offset: 1, value: nativeAmount, isLak: false }
        : { offset: 0, value: lakAmount, isLak: true },
}));

vi.mock("../lib/receiptImages", () => ({
  fetchTripReceiptImages: async () => ({ images: [], skipped: [] }),
}));

vi.mock("fs", () => ({
  default: {
    readFileSync: (_path: string) => Buffer.alloc(64, 0),
  },
  readFileSync: (_path: string) => Buffer.alloc(64, 0),
}));

vi.mock("@pdf-lib/fontkit", () => ({
  default: {},
}));

vi.mock("pdf-lib", () => {
  function makePage() {
    return {
      drawText: vi.fn((text: string) => {
        state.drawnTexts.push(text ?? "");
      }),
      drawRectangle: vi.fn(),
      drawLine: vi.fn(),
    };
  }

  const page = makePage();

  const doc = {
    registerFontkit: vi.fn(),
    addPage: vi.fn(() => makePage()),
    embedFont: vi.fn(async () => ({
      widthOfTextAtSize: vi.fn(() => 50),
      encodeText: vi.fn(() => new Uint8Array()),
    })),
    getPages: vi.fn(() => [page]),
    save: vi.fn(async () => new Uint8Array([0x25, 0x50, 0x44, 0x46])),
  };

  return {
    PDFDocument: {
      create: vi.fn(async () => doc),
    },
    StandardFonts: { HelveticaBold: "Helvetica-Bold" },
    rgb: vi.fn((_r: number, _g: number, _b: number) => ({ r: 0, g: 0, b: 0 })),
  };
});

import { buildTripPdf } from "../lib/reportPdf";

function expRow(over: Partial<ExpenseRow>): ExpenseRow {
  return {
    date: "2026-01-01",
    dayNumber: 1,
    description: "expense",
    categoryName: null,
    amountPaid: 100_000,
    currency: "LAK",
    amountLak: 100_000,
    isNoBill: false,
    remark: null,
    ...over,
  };
}

describe("buildTripPdf — Section 3 grouped expense list", () => {
  beforeEach(() => {
    state.expenses = [];
    state.drawnTexts = [];
  });

  it("draws a heading per non-empty group in order (pre-trip, then days)", async () => {
    state.expenses = [
      expRow({ dayNumber: 0, description: "Auto flight", amountLak: 5_000_000, amountPaid: 5_000_000 }),
      expRow({ dayNumber: 1, date: "2026-01-01", description: "Taxi day1", amountLak: 300_000, amountPaid: 300_000 }),
      expRow({ dayNumber: 3, date: "2026-01-03", description: "Dinner day3", amountLak: 700_000, amountPaid: 700_000 }),
    ];

    await buildTripPdf(1);

    const texts = state.drawnTexts;
    const preIdx = texts.indexOf("ກ່ອນເດີນທາງ");
    const d1Idx = texts.indexOf("ມື້ທີ 1 (2026-01-01)");
    const d3Idx = texts.indexOf("ມື້ທີ 3 (2026-01-03)");
    expect(preIdx).toBeGreaterThan(-1);
    expect(d1Idx).toBeGreaterThan(preIdx);
    expect(d3Idx).toBeGreaterThan(d1Idx);
    // Empty day 2 → no heading at all.
    expect(texts.some((t) => t.startsWith("ມື້ທີ 2"))).toBe(false);
    // Rows land under their group.
    expect(texts.indexOf("Auto flight")).toBeGreaterThan(preIdx);
    expect(texts.indexOf("Auto flight")).toBeLessThan(d1Idx);
    expect(texts.indexOf("Taxi day1")).toBeGreaterThan(d1Idx);
    expect(texts.indexOf("Taxi day1")).toBeLessThan(d3Idx);
    expect(texts.indexOf("Dinner day3")).toBeGreaterThan(d3Idx);
  });

  it("restarts row numbering per group and keeps the grand total across groups", async () => {
    state.expenses = [
      expRow({ dayNumber: 0, description: "Pre A", amountLak: 1_000_000, amountPaid: 1_000_000 }),
      expRow({ dayNumber: 0, description: "Pre B", amountLak: 2_000_000, amountPaid: 2_000_000 }),
      expRow({ dayNumber: 2, date: "2026-01-02", description: "Day2 X", amountLak: 500_000, amountPaid: 500_000 }),
    ];

    await buildTripPdf(1);

    const texts = state.drawnTexts;
    const preBIdx = texts.indexOf("Pre B");
    const day2Idx = texts.indexOf("Day2 X");
    // "2" is drawn for Pre B, then numbering restarts: the "1" before Day2 X
    // (its ລ/ດ cell) comes after Pre B's index cell.
    const onesAfterPreB = texts.slice(preBIdx, day2Idx + 1).filter((t) => t === "1");
    expect(onesAfterPreB.length).toBeGreaterThan(0);

    // Grand total 3,500,000 LAK still drawn once for the whole list.
    expect(texts).toContain("ລວມທັງໝົດ");
    expect(texts.some((t) => t.includes("3,500,000"))).toBe(true);
  });

  it("draws only the empty-state line when there are no expenses", async () => {
    state.expenses = [];

    await buildTripPdf(1);

    expect(state.drawnTexts).toContain("ບໍ່ມີລາຍການຄ່າໃຊ້ຈ່າຍ");
    expect(state.drawnTexts).not.toContain("ກ່ອນເດີນທາງ");
  });
});
