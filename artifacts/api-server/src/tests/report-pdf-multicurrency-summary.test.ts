/**
 * Unit tests for buildTripPdf — Section 1 per-currency trip summary.
 *
 * What is covered:
 *  - A trip whose plan-table grand totals carry USD amounts renders the USD
 *    budget/spent/remaining rows plus a "ທຽບເທົ່າກີບ (USD)" kip-equivalent line
 *    computed via model.convert.toLak.
 *  - A kip-only trip (totals only in the LAK slots) keeps the plain LAK layout
 *    and emits NO kip-equivalence line.
 *
 * All external dependencies (DB, font file system reads, pdf-lib, fontkit) are
 * stubbed so this suite runs entirely offline. The pdf-lib mock captures every
 * drawText call into `drawnTexts` so tests can assert the emitted strings.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted state — must be created before vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  // Plan-table grand totals: [budget LAK, FCY, USD, actual LAK, FCY, USD,
  // remaining LAK, FCY, USD] — same 9-slot layout as buildPlanTable.
  planTotals: [0, 0, 0, 0, 0, 0, 0, 0, 0] as number[],
  totals: { budgetLak: 0, actualLak: 0, remainingLak: 0 },
  drawnTexts: [] as string[],
}));

const USD_RATE = 16_500;

// ---------------------------------------------------------------------------
// Mock: @workspace/db (only the direct PDF queries; all empty)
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
                      tripName: "Summary Test Trip",
                      destination: "Singapore",
                      startDate: "2026-01-01",
                      endDate: "2026-01-03",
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
            leftJoin: () => ({ where: () => ({ orderBy: () => Promise.resolve([]) }) }),
            where: () => ({ orderBy: () => Promise.resolve([]) }),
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
            leftJoin: () => ({ where: () => ({ orderBy: () => Promise.resolve([]) }) }),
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

// ---------------------------------------------------------------------------
// Mock: drizzle-orm operators (pass-through stubs)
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
  };
});

vi.mock("../lib/tripData", () => ({
  spentByCategories: async () => new Map<number, number>(),
}));

// ---------------------------------------------------------------------------
// Mock: ../lib/reportModel — Section 1 reads buildPlanTable(model).totals and
// model.convert.toLak, both driven by hoisted state.
// ---------------------------------------------------------------------------

vi.mock("../lib/reportModel", async (importOriginal) => {
  // Keep the REAL buildCurrencySummary (the shared currency-block source of
  // truth) so this test exercises the same helper the Excel export consumes.
  const actual = await importOriginal<typeof import("../lib/reportModel")>();
  return {
  ...actual,
  buildTripReportModel: async () => ({
    trip: {
      id: 1,
      ownerId: 1,
      tripName: "Summary Test Trip",
      destination: "Singapore",
      startDate: "2026-01-01",
      endDate: "2026-01-03",
      baseCurrency: "LAK",
      status: "ACTIVE",
      projectCode: "AIDC",
    },
    ownerName: "Alice",
    company: {
      companyName: "ບໍລິສັດ ທົດສອບ",
      companyAddress: "Vientiane",
      companyPhone: "021-000000",
      companyFax: "021-000001",
    },
    projectCode: "AIDC",
    destination: "Singapore",
    expenses: [],
    noBillExpenses: [],
    reserveRemaining: null,
    participants: [],
    advancesByCurrency: [],
    multiCurrencyLedger: [],
    ledgerCurrencies: [],
    totals: state.totals,
    fcy: "SGD",
    convert: {
      rateOf: (currency: string) => (currency === "USD" ? USD_RATE : currency === "LAK" ? 1 : 0),
      toLak: (amount: number, currency: string) => amount * (currency === "USD" ? USD_RATE : 1),
      fromLak: (amountLak: number, currency: string) => amountLak / (currency === "USD" ? USD_RATE : 1),
    },
  }),
  buildPlanTable: () => ({ sections: [], totals: [...state.planTotals] }),
  currencySlot: (fcy: string, currency: string, nativeAmount: number, lakAmount: number) =>
    currency === "USD"
      ? { offset: 2, value: nativeAmount, isLak: false }
      : currency !== "LAK" && currency === fcy
        ? { offset: 1, value: nativeAmount, isLak: false }
        : { offset: 0, value: lakAmount, isLak: true },
  };
});

vi.mock("../lib/receiptImages", () => ({
  fetchTripReceiptImages: async () => ({ images: [], skipped: [] }),
}));

// ---------------------------------------------------------------------------
// Mock: fs — prevents font file system reads
// ---------------------------------------------------------------------------

vi.mock("fs", () => ({
  default: { readFileSync: (_path: string) => Buffer.alloc(64, 0) },
  readFileSync: (_path: string) => Buffer.alloc(64, 0),
}));

vi.mock("@pdf-lib/fontkit", () => ({ default: {} }));

// ---------------------------------------------------------------------------
// Mock: pdf-lib — captures drawText calls into state.drawnTexts
// ---------------------------------------------------------------------------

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
    PDFDocument: { create: vi.fn(async () => doc) },
    StandardFonts: { HelveticaBold: "Helvetica-Bold" },
    rgb: vi.fn((_r: number, _g: number, _b: number) => ({ r: 0, g: 0, b: 0 })),
  };
});

// ---------------------------------------------------------------------------
// Import subject under test — AFTER all mocks
// ---------------------------------------------------------------------------

import { buildTripPdf } from "../lib/reportPdf";

describe("buildTripPdf — Section 1 per-currency summary", () => {
  beforeEach(() => {
    state.planTotals = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    state.totals = { budgetLak: 0, actualLak: 0, remainingLak: 0 };
    state.drawnTexts = [];
  });

  it("renders USD budget/spent/remaining rows with a kip-equivalent line", async () => {
    // USD slots: budget 51,847 / actual 17,233.70 / remaining 34,613.30
    state.planTotals = [0, 0, 51_847, 0, 0, 17_233.7, 0, 0, 34_613.3];
    state.totals = {
      budgetLak: 51_847 * USD_RATE,
      actualLak: 17_233.7 * USD_RATE,
      remainingLak: 34_613.3 * USD_RATE,
    };

    await buildTripPdf(1);

    expect(state.drawnTexts).toContain("ງົບປະມານລວມ (USD):");
    expect(state.drawnTexts).toContain("51,847.00");
    expect(state.drawnTexts).toContain("ໃຊ້ຈ່າຍລວມ (USD):");
    expect(state.drawnTexts).toContain("17,233.70");
    expect(state.drawnTexts).toContain("ຍັງເຫຼືອ (USD):");
    expect(state.drawnTexts).toContain("34,613.30");

    // Kip-equivalent line uses model.convert.toLak at the configured rate.
    expect(state.drawnTexts).toContain("ທຽບເທົ່າກີບ (USD):");
    const eqLine = state.drawnTexts.find((t) => t.includes("ທຽບເທົ່າກີບ") === false && t.startsWith("ງົບປະມານ ") && t.includes("ກີບ"));
    expect(eqLine).toBeTruthy();
    expect(eqLine).toContain(`ງົບປະມານ ${(51_847 * USD_RATE).toLocaleString("en-US")} ກີບ`);

    // The plain kip-only labels must NOT appear for a USD trip.
    expect(state.drawnTexts).not.toContain("ງົບປະມານລວມ (ກີບ):");
  });

  it("keeps the plain LAK layout with no equivalence line for kip-only trips", async () => {
    state.planTotals = [5_000_000, 0, 0, 3_000_000, 0, 0, 2_000_000, 0, 0];
    state.totals = { budgetLak: 5_000_000, actualLak: 3_000_000, remainingLak: 2_000_000 };

    await buildTripPdf(1);

    expect(state.drawnTexts).toContain("ງົບປະມານລວມ (ກີບ):");
    expect(state.drawnTexts).toContain("5,000,000");
    expect(state.drawnTexts).toContain("ໃຊ້ຈ່າຍລວມ (ກີບ):");
    expect(state.drawnTexts).toContain("3,000,000");
    expect(state.drawnTexts).toContain("ຍັງເຫຼືອ (ກີບ):");
    expect(state.drawnTexts).toContain("2,000,000");

    // No kip-equivalence line for a kip-only trip.
    expect(state.drawnTexts.some((t) => t.includes("ທຽບເທົ່າກີບ"))).toBe(false);
  });
});
