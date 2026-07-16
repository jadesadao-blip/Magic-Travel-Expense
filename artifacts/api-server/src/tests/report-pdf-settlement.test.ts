/**
 * Unit tests for buildTripPdf — Settlement section (Section 4,
 * "ເງິນແຮ ແລະ ການສະສາງ" settlement record block, lines ~344-364).
 *
 * What is covered:
 *  - All four settlement fields (settlementAmount, paymentMethod, bankReference,
 *    paymentNote) are drawn when a settlement row is present.
 *  - Optional fields (bankReference, paymentNote) are omitted when absent.
 *  - "ຍັງບໍ່ມີການສະສາງ" is drawn when there is no settlement row.
 *
 * All external dependencies (DB, fonts, pdf-lib, fontkit) are stubbed so the
 * suite runs entirely offline. The pdf-lib mock captures every drawText call
 * into `drawnTexts` so tests can assert the emitted strings.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted state — must be created before vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  settlementRows: [] as Array<{
    settlementAmount: number;
    paymentMethod: string;
    bankReference: string | null;
    paymentNote: string | null;
  }>,
  drawnTexts: [] as string[],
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
                      tripName: "Settlement Test Trip",
                      destination: "Vientiane",
                      startDate: "2026-01-01",
                      endDate: "2026-01-05",
                      baseCurrency: "LAK",
                      status: "ACTIVE",
                      projectCode: "TEST",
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
          return {
            where: () => ({
              limit: () => Promise.resolve([...state.settlementRows]),
            }),
          };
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

// ---------------------------------------------------------------------------
// Mock: ../lib/tripData
// ---------------------------------------------------------------------------

vi.mock("../lib/tripData", () => ({
  spentByCategories: async () => new Map<number, number>(),
}));

// ---------------------------------------------------------------------------
// Mock: ../lib/reportModel
// ---------------------------------------------------------------------------

vi.mock("../lib/reportModel", async (importOriginal) => ({
  // Real buildCurrencySummary etc. — shared helpers stay un-mocked so the PDF
  // exercises the same currency-summary source of truth as the Excel export.
  ...(await importOriginal<typeof import("../lib/reportModel")>()),
  buildTripReportModel: async () => ({
    trip: {
      id: 1,
      ownerId: 1,
      tripName: "ການເດີນທາງທົດສອບ",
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
    expenses: [],
    noBillExpenses: [],
    reserveRemaining: null,
    participants: [],
    advancesByCurrency: [],
    multiCurrencyLedger: [],
    ledgerCurrencies: [],
    totals: { budgetLak: 0, actualLak: 0, remainingLak: 0 },
    fcy: "USD",
    convert: {
      rateOf: (currency: string) => (currency === "USD" ? 22000 : currency === "LAK" ? 1 : 0),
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

// ---------------------------------------------------------------------------
// Mock: fs — prevents font file system reads
// ---------------------------------------------------------------------------

vi.mock("fs", () => ({
  default: {
    readFileSync: (_path: string) => Buffer.alloc(64, 0),
  },
  readFileSync: (_path: string) => Buffer.alloc(64, 0),
}));

// ---------------------------------------------------------------------------
// Mock: @pdf-lib/fontkit
// ---------------------------------------------------------------------------

vi.mock("@pdf-lib/fontkit", () => ({
  default: {},
}));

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
    PDFDocument: {
      create: vi.fn(async () => doc),
    },
    StandardFonts: { HelveticaBold: "Helvetica-Bold" },
    rgb: vi.fn((_r: number, _g: number, _b: number) => ({ r: 0, g: 0, b: 0 })),
  };
});

// ---------------------------------------------------------------------------
// Import subject under test — AFTER all mocks
// ---------------------------------------------------------------------------

import { buildTripPdf } from "../lib/reportPdf";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("buildTripPdf — settlement section", () => {
  beforeEach(() => {
    state.settlementRows = [];
    state.drawnTexts = [];
  });

  describe("with a settlement row", () => {
    it("draws the Settlement Amount label and formatted value", async () => {
      state.settlementRows = [
        {
          settlementAmount: 1500000,
          paymentMethod: "CASH",
          bankReference: null,
          paymentNote: null,
        },
      ];

      await buildTripPdf(1);

      expect(state.drawnTexts).toContain("ມູນຄ່າສະສາງ (ກີບ):");
      expect(state.drawnTexts).toContain("1,500,000");
    });

    it("draws the Payment Method label and value", async () => {
      state.settlementRows = [
        {
          settlementAmount: 500000,
          paymentMethod: "BANK_TRANSFER",
          bankReference: null,
          paymentNote: null,
        },
      ];

      await buildTripPdf(1);

      expect(state.drawnTexts).toContain("ວິທີການຈ່າຍ:");
      expect(state.drawnTexts).toContain("ໂອນຜ່ານທະນາຄານ");
    });

    it("draws Bank Reference when present", async () => {
      state.settlementRows = [
        {
          settlementAmount: 750000,
          paymentMethod: "BANK_TRANSFER",
          bankReference: "TXN-20260115",
          paymentNote: null,
        },
      ];

      await buildTripPdf(1);

      expect(state.drawnTexts).toContain("ເລກອ້າງອີງທະນາຄານ:");
      expect(state.drawnTexts).toContain("TXN-20260115");
    });

    it("draws Payment Note when present", async () => {
      state.settlementRows = [
        {
          settlementAmount: 300000,
          paymentMethod: "CASH",
          bankReference: null,
          paymentNote: "Paid at head office",
        },
      ];

      await buildTripPdf(1);

      expect(state.drawnTexts).toContain("ໝາຍເຫດການຈ່າຍ:");
      expect(state.drawnTexts).toContain("Paid at head office");
    });

    it("draws all four fields when all are present", async () => {
      state.settlementRows = [
        {
          settlementAmount: 2000000,
          paymentMethod: "SALARY_DEDUCTION",
          bankReference: "REF-9999",
          paymentNote: "Deducted from March salary",
        },
      ];

      await buildTripPdf(1);

      expect(state.drawnTexts).toContain("ມູນຄ່າສະສາງ (ກີບ):");
      expect(state.drawnTexts).toContain("2,000,000");
      expect(state.drawnTexts).toContain("ວິທີການຈ່າຍ:");
      expect(state.drawnTexts).toContain("ຫັກເງິນເດືອນ");
      expect(state.drawnTexts).toContain("ເລກອ້າງອີງທະນາຄານ:");
      expect(state.drawnTexts).toContain("REF-9999");
      expect(state.drawnTexts).toContain("ໝາຍເຫດການຈ່າຍ:");
      expect(state.drawnTexts).toContain("Deducted from March salary");
    });

    it("omits Bank Reference when not present", async () => {
      state.settlementRows = [
        {
          settlementAmount: 100000,
          paymentMethod: "CASH",
          bankReference: null,
          paymentNote: null,
        },
      ];

      await buildTripPdf(1);

      expect(state.drawnTexts.some((t) => t.includes("ເລກອ້າງອີງທະນາຄານ"))).toBe(false);
    });

    it("omits Payment Note when not present", async () => {
      state.settlementRows = [
        {
          settlementAmount: 100000,
          paymentMethod: "CASH",
          bankReference: null,
          paymentNote: null,
        },
      ];

      await buildTripPdf(1);

      expect(state.drawnTexts.some((t) => t.includes("ໝາຍເຫດການຈ່າຍ"))).toBe(false);
    });

    it("does not draw 'ຍັງບໍ່ມີການສະສາງ' when a row is present", async () => {
      state.settlementRows = [
        {
          settlementAmount: 100000,
          paymentMethod: "CASH",
          bankReference: null,
          paymentNote: null,
        },
      ];

      await buildTripPdf(1);

      expect(state.drawnTexts.some((t) => t.includes("ຍັງບໍ່ມີການສະສາງ"))).toBe(false);
    });
  });

  describe("without a settlement row", () => {
    it("draws 'ຍັງບໍ່ມີການສະສາງ' when settlementRows is empty", async () => {
      state.settlementRows = [];

      await buildTripPdf(1);

      expect(state.drawnTexts).toContain("ຍັງບໍ່ມີການສະສາງ");
    });

    it("does not draw any settlement field labels when there is no row", async () => {
      state.settlementRows = [];

      await buildTripPdf(1);

      expect(state.drawnTexts.some((t) => t.includes("ມູນຄ່າສະສາງ (ກີບ)"))).toBe(false);
      expect(state.drawnTexts.some((t) => t.includes("ວິທີການຈ່າຍ"))).toBe(false);
      expect(state.drawnTexts.some((t) => t.includes("ເລກອ້າງອີງທະນາຄານ"))).toBe(false);
      expect(state.drawnTexts.some((t) => t.includes("ໝາຍເຫດການຈ່າຍ"))).toBe(false);
    });
  });
});
