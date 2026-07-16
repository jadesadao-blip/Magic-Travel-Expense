/**
 * Unit tests for buildBatchPdf — the real merge logic.
 *
 * The route-level suite (export-report.test.ts) stubs the entire reportPdf
 * module, so the actual merge is never exercised there. This suite imports the
 * REAL buildBatchPdf and only stubs the data layer (@workspace/db, drizzle-orm
 * operators, ../lib/tripData, ../lib/reportModel). pdf-lib, fontkit and the
 * font file are intentionally left UN-mocked so that:
 *   - each trip's single-trip PDF is a genuine, reloadable PDF, and
 *   - the merged document's real page count can be asserted.
 *
 * What is verified:
 *   - A cover page is prepended (merged pages === 1 + sum of each trip's pages).
 *   - Every page of every trip is copied in (works for multi-page trips too).
 *   - Trips are emitted in start-date then id order.
 *   - The empty-filter case returns tripCount 0 with a cover page only (no trip
 *     pages) and an empty tripIds list.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { PDFDocument } from "pdf-lib";

// ---------------------------------------------------------------------------
// Hoisted state — created before vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  // Trips returned by the batch list query (intentionally unsorted so the
  // ordering assertion is meaningful).
  tripList: [] as Array<{ id: number; startDate: string }>,
  // Expenses returned for EVERY single-trip build (drives per-trip page count).
  expenses: [] as Array<{
    exp: {
      categoryId?: number | null;
      amountLak: number;
      amountPaid: number;
      currency: string;
      exchangeRate: number;
      description: string | null;
      expenseDate: string;
    };
    catName?: string | null;
  }>,
}));

// ---------------------------------------------------------------------------
// Mock: @workspace/db
//
// The trips table serves two different query shapes:
//   - buildTripPdf:  select({...}).from(trips).innerJoin(users).where()
//                    → a single trip-detail row.
//   - buildBatchPdf: select({id}).from(trips).where().orderBy(...)
//                    → the list of trip ids, sorted by startDate then id
//                      (mirrors the real SQL ordering).
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => ({
  db: {
    select: (_fields?: unknown) => ({
      from: (table: any) => {
        if (table.__table === "trips") {
          return {
            // Single-trip detail query (has innerJoin).
            innerJoin: () => ({
              where: () =>
                Promise.resolve([
                  {
                    trip: {
                      id: 1,
                      ownerId: 1,
                      tripName: "Batch Test Trip",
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
            // Batch list query (no innerJoin, ends in orderBy). Sort the
            // configured trips by startDate then id to mirror the real SQL.
            where: () => ({
              orderBy: () => {
                const sorted = [...state.tripList].sort((a, b) =>
                  a.startDate < b.startDate
                    ? -1
                    : a.startDate > b.startDate
                      ? 1
                      : a.id - b.id,
                );
                return Promise.resolve(sorted.map((t) => ({ id: t.id })));
              },
            }),
          };
        }
        if (table.__table === "budgetCategories") {
          return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
        }
        if (table.__table === "dailyExpenses") {
          return {
            leftJoin: () => ({
              where: () => ({ orderBy: () => Promise.resolve([...state.expenses]) }),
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
  tripsTable: { __table: "trips", id: "id", status: "status", startDate: "startDate", endDate: "endDate" },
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
    gte: (..._args: unknown[]) => ({ __op: "gte" }),
    lte: (..._args: unknown[]) => ({ __op: "lte" }),
  };
});

// ---------------------------------------------------------------------------
// Mock: fs — redirect the Phetsarath OT font reads to their real on-disk
// location.
//
// reportPdf.ts resolves the fonts as `<dir>/../fonts/PhetsarathOT-*.ttf`, which
// points at src/fonts when running from source. The fonts actually live at the
// package root (fonts/). Redirect only those reads (by basename, so Regular and
// Bold stay distinct); every other read (pdf-lib, fontkit, etc.) hits the real
// fs so genuine PDFs are produced.
// ---------------------------------------------------------------------------

vi.mock("fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fs")>();
  const path = await import("path");
  const fontsDir = path.join(process.cwd(), "fonts");
  const wrapped = {
    ...actual,
    readFileSync: (p: unknown, ...rest: unknown[]) =>
      typeof p === "string" && p.endsWith(".ttf")
        ? (actual.readFileSync as (...a: unknown[]) => unknown)(path.join(fontsDir, path.basename(p)))
        : (actual.readFileSync as (...a: unknown[]) => unknown)(p, ...rest),
  };
  return { ...wrapped, default: wrapped };
});

// ---------------------------------------------------------------------------
// Mock: ../lib/tripData  and  ../lib/reportModel
// ---------------------------------------------------------------------------

vi.mock("../lib/tripData", () => ({
  spentByCategories: async () => new Map<number, number>(),
}));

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
    expenses: state.expenses.map(({ exp, catName }) => ({
      date: exp.expenseDate,
      description: exp.description,
      categoryName: catName ?? null,
      amountPaid: exp.amountPaid,
      currency: exp.currency,
      amountLak: exp.amountLak,
      isNoBill: false,
      remark: null,
    })),
    noBillExpenses: [],
    reserveRemaining: null,
    participants: [],
    advancesByCurrency: [],
    multiCurrencyLedger: [],
    ledgerCurrencies: [],
    totals: { budgetLak: 0, actualLak: 0, remainingLak: 0 },
    fcy: "USD",
    convert: {
      rateOf: (_currency: string) => 0,
      toLak: (amount: number) => amount,
      fromLak: (amountLak: number) => amountLak,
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
// Import subject under test — AFTER all mocks
// ---------------------------------------------------------------------------

import { buildBatchPdf, buildTripPdf } from "../lib/reportPdf";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function pageCount(bytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPageCount();
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("buildBatchPdf — merge logic", () => {
  beforeEach(() => {
    state.tripList = [];
    state.expenses = [];
  });

  it("prepends a cover page: merged pages === 1 + sum of each trip's pages", async () => {
    state.tripList = [
      { id: 10, startDate: "2026-01-01" },
      { id: 11, startDate: "2026-02-01" },
      { id: 12, startDate: "2026-03-01" },
    ];

    // Every single-trip build uses identical mocked data, so each trip PDF has
    // the same page count. Build one independently to learn that count.
    const perTrip = await pageCount(await buildTripPdf(10));

    const result = await buildBatchPdf();
    const merged = await pageCount(result.bytes);

    expect(result.tripCount).toBe(3);
    // The single extra page beyond all trip pages IS the cover page.
    expect(merged).toBe(1 + 3 * perTrip);
  });

  it("copies every page of a multi-page trip (not just the first)", async () => {
    // Many distinct expense dates force each single-trip PDF to span >1 page.
    state.expenses = Array.from({ length: 60 }, (_, i) => ({
      exp: {
        categoryId: null,
        amountLak: 100_000 + i,
        amountPaid: 100_000 + i,
        currency: "LAK",
        exchangeRate: 1,
        description: `Expense line ${i}`,
        expenseDate: `2026-01-${String((i % 28) + 1).padStart(2, "0")}`,
      },
      catName: null,
    }));
    state.tripList = [
      { id: 20, startDate: "2026-01-01" },
      { id: 21, startDate: "2026-02-01" },
    ];

    const perTrip = await pageCount(await buildTripPdf(20));
    expect(perTrip).toBeGreaterThan(1); // confirm the trip really is multi-page

    const result = await buildBatchPdf();
    const merged = await pageCount(result.bytes);

    expect(result.tripCount).toBe(2);
    expect(merged).toBe(1 + 2 * perTrip);
  });

  it("emits trips in start-date then id order", async () => {
    // Supplied out of order; expected: sort by startDate, then id.
    state.tripList = [
      { id: 3, startDate: "2026-03-10" },
      { id: 1, startDate: "2026-01-05" },
      { id: 4, startDate: "2026-03-10" }, // same date as id 3 → id breaks the tie
      { id: 2, startDate: "2026-02-20" },
    ];

    const result = await buildBatchPdf();

    expect(result.tripIds).toEqual([1, 2, 3, 4]);
    expect(result.tripCount).toBe(4);
  });

  it("returns tripCount 0 with a cover-only PDF when no trips match", async () => {
    state.tripList = [];

    const result = await buildBatchPdf({ status: "CLEARED" });

    expect(result.tripCount).toBe(0);
    expect(result.tripIds).toEqual([]);
    // Only the cover page — no trip pages were appended.
    expect(await pageCount(result.bytes)).toBe(1);
  });
});
