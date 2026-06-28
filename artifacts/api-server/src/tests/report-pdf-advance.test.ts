/**
 * Unit tests for buildTripPdf — advance cash section.
 *
 * What is covered:
 *  - totalAdvanceLak is computed as the sum of all advance record amountLak values.
 *  - remainingAdvanceLak equals totalAdvanceLak − totalSpent.
 *  - When advance records are present the advance section labels are drawn onto the page.
 *  - When there are no advance records totalAdvanceLak is 0 and remainingAdvanceLak equals −totalSpent.
 *  - buildTripPdf completes without throwing when advance records are present.
 *
 * All external dependencies (DB, font file system reads, pdf-lib, fontkit) are
 * stubbed so this suite runs entirely offline without a real database or font files.
 * The pdf-lib mock captures every drawText call into `drawnTexts` so tests can
 * assert that the correct label/value strings were emitted.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted state — must be created before vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  advanceRows: [] as Array<{ rec: { amountLak: number; amount: number; currency: string; givenAt: string }; givenByName: string | null }>,
  expenses: [] as Array<{ exp: { categoryId?: number | null; amountLak: number; amountPaid: number; currency: string; exchangeRate: number; description: string | null; expenseDate: string }; catName?: string | null }>,
  categories: [] as Array<{ id: number; tripId: number; categoryName: string; subItem: string | null; currency: string; allocatedAmount: number; rateSnapshot: number }>,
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
                      tripName: "Advance Test Trip",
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
          return {
            where: () => ({ orderBy: () => Promise.resolve([...state.categories]) }),
          };
        }
        if (table.__table === "dailyExpenses") {
          return {
            select: () => ({
              from: () => ({
                leftJoin: () => ({
                  where: () => ({
                    orderBy: () => Promise.resolve([...state.expenses]),
                  }),
                }),
              }),
            }),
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
        if (table.__table === "tripStatusHistory") {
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
// Mock: ../lib/reportModel — the PDF's advance summary (Section 4) is driven by
// the directly-queried advanceRows; the model only supplies the participants
// and per-currency advance breakdown, which these tests leave empty.
// ---------------------------------------------------------------------------

vi.mock("../lib/reportModel", () => ({
  buildTripReportModel: async () => ({
    participants: [],
    advancesByCurrency: [],
    multiCurrencyLedger: [],
    ledgerCurrencies: [],
    convert: {
      rateOf: (currency: string) => (currency === "USD" ? 22000 : currency === "LAK" ? 1 : 0),
      toLak: (amount: number, currency: string) => amount * (currency === "USD" ? 22000 : 1),
      fromLak: (amountLak: number, currency: string) => amountLak / (currency === "USD" ? 22000 : 1),
    },
  }),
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

describe("buildTripPdf — advance cash section", () => {
  beforeEach(() => {
    state.advanceRows = [];
    state.expenses = [];
    state.categories = [];
    state.drawnTexts = [];
  });

  it("completes without throwing when advance records are present", async () => {
    state.advanceRows = [
      { rec: { amountLak: 5_000_000, amount: 5_000_000, currency: "LAK", givenAt: "2026-01-02" }, givenByName: "Finance Manager" },
      { rec: { amountLak: 9_000_000, amount: 500, currency: "USD", givenAt: "2026-01-03" }, givenByName: "Dept Head" },
    ];

    await expect(buildTripPdf(1)).resolves.toBeInstanceOf(Uint8Array);
  });

  it("draws the Total Advance label with the correct sum", async () => {
    state.advanceRows = [
      { rec: { amountLak: 3_000_000, amount: 3_000_000, currency: "LAK", givenAt: "2026-01-02" }, givenByName: "Finance" },
      { rec: { amountLak: 7_000_000, amount: 7_000_000, currency: "LAK", givenAt: "2026-01-03" }, givenByName: "HR" },
    ];

    await buildTripPdf(1);

    expect(state.drawnTexts).toContain("Total Advance (LAK):");
    expect(state.drawnTexts).toContain("10,000,000");
  });

  it("draws the Advance Remaining label with totalAdvance − totalSpent", async () => {
    state.advanceRows = [
      { rec: { amountLak: 8_000_000, amount: 8_000_000, currency: "LAK", givenAt: "2026-01-02" }, givenByName: "Finance" },
    ];
    state.expenses = [
      { exp: { amountLak: 3_000_000, amountPaid: 3_000_000, currency: "LAK", exchangeRate: 1, description: "Hotel", expenseDate: "2026-01-02" } },
    ];

    await buildTripPdf(1);

    expect(state.drawnTexts).toContain("Advance Remaining (LAK):");
    expect(state.drawnTexts).toContain("5,000,000");
  });

  it("draws a negative remaining when totalSpent exceeds totalAdvance", async () => {
    state.advanceRows = [
      { rec: { amountLak: 2_000_000, amount: 2_000_000, currency: "LAK", givenAt: "2026-01-02" }, givenByName: "Finance" },
    ];
    state.expenses = [
      { exp: { amountLak: 5_000_000, amountPaid: 5_000_000, currency: "LAK", exchangeRate: 1, description: "Car", expenseDate: "2026-01-02" } },
    ];

    await buildTripPdf(1);

    expect(state.drawnTexts).toContain("Advance Remaining (LAK):");
    expect(state.drawnTexts).toContain("-3,000,000");
  });

  it("shows advance-cash expenses in the DRAWN currency (USD), not the spent currency (VND)", async () => {
    // Advance cash was drawn in USD ($1 = 22,000 LAK), exchanged to VND, then
    // spent. The timeline must express the spend in USD, not VND.
    state.categories = [
      { id: 1, tripId: 1, categoryName: "ເງິນແຮ", subItem: null, currency: "USD", allocatedAmount: 5000, rateSnapshot: 22000 },
    ];
    state.expenses = [
      { exp: { categoryId: 1, amountLak: 440_000, amountPaid: 500_000, currency: "VND", exchangeRate: 0.88, description: "Meal", expenseDate: "2026-01-02" }, catName: "ເງິນແຮ" },
    ];

    await buildTripPdf(1);

    // 440,000 LAK ÷ 22,000 = 20.00 USD
    expect(state.drawnTexts).toContain("20.00");
    expect(state.drawnTexts).toContain("USD");
    // The raw VND paid amount must NOT appear for the converted advance-cash row.
    expect(state.drawnTexts).not.toContain("500,000");
    // The LAK equivalent is preserved.
    expect(state.drawnTexts).toContain("440,000");
  });

  it("leaves non-advance-cash expenses in their original currency", async () => {
    state.categories = [
      { id: 2, tripId: 1, categoryName: "ຄ່າທີ່ພັກ", subItem: null, currency: "USD", allocatedAmount: 500, rateSnapshot: 22000 },
    ];
    state.expenses = [
      { exp: { categoryId: 2, amountLak: 220_000, amountPaid: 10, currency: "USD", exchangeRate: 22000, description: "Hotel", expenseDate: "2026-01-02" }, catName: "ຄ່າທີ່ພັກ" },
    ];

    await buildTripPdf(1);

    // Regular USD expense keeps its recorded amount (10.00), untouched by the
    // advance-cash conversion logic.
    expect(state.drawnTexts).toContain("10.00");
  });

  it("does not re-convert an advance-cash expense already in the drawn currency", async () => {
    state.categories = [
      { id: 1, tripId: 1, categoryName: "ເງິນແຮ", subItem: null, currency: "USD", allocatedAmount: 5000, rateSnapshot: 22000 },
    ];
    state.expenses = [
      { exp: { categoryId: 1, amountLak: 220_000, amountPaid: 15, currency: "USD", exchangeRate: 22000, description: "Taxi", expenseDate: "2026-01-02" }, catName: "ເງິນແຮ" },
    ];

    await buildTripPdf(1);

    // currency already matches drawn currency → keep recorded amountPaid (15.00),
    // do NOT recompute from amountLak (which would yield 10.00).
    expect(state.drawnTexts).toContain("15.00");
    expect(state.drawnTexts).not.toContain("10.00");
  });

  it("leaves a VND expense in VND when there is no advance-cash category", async () => {
    state.categories = [
      { id: 3, tripId: 1, categoryName: "ຄ່າອາຫານ", subItem: null, currency: "LAK", allocatedAmount: 1_000_000, rateSnapshot: 1 },
    ];
    state.expenses = [
      { exp: { categoryId: 3, amountLak: 440_000, amountPaid: 500_000, currency: "VND", exchangeRate: 0.88, description: "Dinner", expenseDate: "2026-01-02" }, catName: "ຄ່າອາຫານ" },
    ];

    await buildTripPdf(1);

    // No advance-cash category → no conversion; original VND amount shown.
    expect(state.drawnTexts).toContain("500,000");
    expect(state.drawnTexts).toContain("VND");
  });

  it("draws totalAdvanceLak = 0 and remainingAdvanceLak = 0 when there are no advance records", async () => {
    state.advanceRows = [];
    state.expenses = [];

    await buildTripPdf(1);

    expect(state.drawnTexts).toContain("Total Advance (LAK):");
    expect(state.drawnTexts).toContain("Advance Remaining (LAK):");

    const zeros = state.drawnTexts.filter((t) => t === "0");
    expect(zeros.length).toBeGreaterThanOrEqual(2);
  });
});
