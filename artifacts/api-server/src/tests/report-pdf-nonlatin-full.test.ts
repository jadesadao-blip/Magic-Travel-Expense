/**
 * Comprehensive non-Latin (Lao + Vietnamese) PDF rendering regression test.
 *
 * Background: the production PDF export once crashed because a bold label
 * containing Lao text was drawn with the WinAnsi-only Helvetica-Bold
 * StandardFont (`WinAnsi cannot encode "\u0eaa"`). That specific reserve-label
 * path was fixed and covered by report-pdf-lao-bold.test.ts, but the PDF
 * renders many other user-driven strings: trip name, destination, category
 * names, expense descriptions, participant names, settlement note and bank
 * reference, status-history notes and names. If any future code draws one of
 * these with the WinAnsi bold font, the whole export 500s again — and only for
 * real-world Lao/foreign data, so it slips past English-only testing.
 *
 * This suite renders a FULL trip PDF where every user-driven string contains
 * Lao (and a mix of Vietnamese Latin-Extended characters) and asserts that
 * buildTripPdf and buildBatchPdf resolve without throwing.
 *
 * Like report-pdf-lao-bold.test.ts, this uses the REAL pdf-lib,
 * @pdf-lib/fontkit and the real embedded Phetsarath OT font file so the
 * WinAnsi encoder is actually exercised. Only the data sources (DB, tripData,
 * reportModel) are mocked; `fs` is mocked only to serve the real font bytes.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";

// Lao + Vietnamese strings for every user-driven field the PDF renders.
const LAO_VI = vi.hoisted(() => ({
  tripName: "ການເດີນທາງໄປ Hà Nội — ປະຊຸມປະຈຳປີ",
  destination: "ຮ່າໂນ້ຍ (Hà Nội, Việt Nam)",
  ownerName: "ທ້າວ ສົມສະຫວັນ Nguyễn Văn Thắng",
  projectCode: "ໂຄງການ-2026",
  categoryReserve: "ເງິນແຮ",
  categoryMeals: "ອັດຕາກິນ (ăn uống)",
  categoryHotel: "ຄ່າທີ່ພັກ Khách sạn",
  descLao: "ຄ່າອາຫານຄ່ຳຮ່ວມກັບຄູ່ຮ່ວມງານ",
  descVi: "Tiền phở bò và cà phê sữa đá",
  descMixed: "ຄ່າແທັກຊີ từ sân bay Nội Bài ເຂົ້າເມືອງ",
  settlementNote: "ຈ່າຍຄືນແລ້ວ — đã thanh toán đầy đủ ຂອບໃຈ",
  bankReference: "ທຄຕລ-REF-ẤĐ-00123",
  historyNote: "ອະນຸມັດໂດຍຫົວໜ້າພະແນກ (trưởng phòng phê duyệt)",
  historyName: "ນາງ ຄຳຫຼ້າ Trần Thị Hồng",
  participant1: "ທ້າວ ບຸນມີ ວົງພະຈັນ",
  participant2: "Phạm Quỳnh Hương (ຜູ້ປະສານງານ)",
  participant3: "ນາງ ດວງໃຈ — Đặng Hữu Phước",
  levelName: "ຫົວໜ້າພະແນກ",
  role: "ຫົວໜ້າຄະນະ",
}));

vi.mock("@workspace/db", () => ({
  db: {
    select: (_fields?: unknown) => ({
      from: (table: any) => {
        if (table.__table === "trips") {
          // buildTripPdf: select({trip, ownerName}).from(trips).innerJoin(users).where()
          // buildBatchPdf: select({id}).from(trips).where().orderBy()
          return {
            innerJoin: () => ({
              where: () =>
                Promise.resolve([
                  {
                    trip: {
                      id: 1,
                      ownerId: 1,
                      tripName: LAO_VI.tripName,
                      destination: LAO_VI.destination,
                      startDate: "2026-01-01",
                      endDate: "2026-01-05",
                      baseCurrency: "LAK",
                      status: "COMPLETED",
                      projectCode: LAO_VI.projectCode,
                    },
                    ownerName: LAO_VI.ownerName,
                  },
                ]),
            }),
            where: () => ({ orderBy: () => Promise.resolve([{ id: 1 }]) }),
          };
        }
        if (table.__table === "budgetCategories") {
          return {
            where: () => ({
              orderBy: () =>
                Promise.resolve([
                  {
                    id: 10,
                    tripId: 1,
                    categoryName: LAO_VI.categoryMeals,
                    allocatedAmount: 2000000,
                    rateSnapshot: 1,
                    currency: "LAK",
                  },
                  {
                    id: 11,
                    tripId: 1,
                    categoryName: LAO_VI.categoryHotel,
                    allocatedAmount: 300,
                    rateSnapshot: 22000,
                    currency: "USD",
                  },
                  {
                    id: 12,
                    tripId: 1,
                    categoryName: LAO_VI.categoryReserve,
                    allocatedAmount: 500,
                    rateSnapshot: 22000,
                    currency: "USD",
                  },
                ]),
            }),
          };
        }
        if (table.__table === "dailyExpenses") {
          return {
            leftJoin: () => ({
              where: () => ({
                orderBy: () =>
                  Promise.resolve([
                    {
                      exp: {
                        id: 100,
                        tripId: 1,
                        expenseDate: "2026-01-02",
                        description: LAO_VI.descLao,
                        amountPaid: 350000,
                        currency: "LAK",
                        exchangeRate: 1,
                        amountLak: 350000,
                      },
                      catName: LAO_VI.categoryMeals,
                    },
                    {
                      exp: {
                        id: 101,
                        tripId: 1,
                        expenseDate: "2026-01-02",
                        description: LAO_VI.descVi,
                        amountPaid: 500000,
                        currency: "VND",
                        exchangeRate: 0.85,
                        amountLak: 425000,
                      },
                      // Advance-cash category with a spent currency (VND) that
                      // differs from the drawn currency (USD) exercises the
                      // "show in drawn currency" conversion path.
                      catName: LAO_VI.categoryReserve,
                    },
                    {
                      exp: {
                        id: 102,
                        tripId: 1,
                        expenseDate: "2026-01-03",
                        description: LAO_VI.descMixed,
                        amountPaid: 25,
                        currency: "USD",
                        exchangeRate: 22000,
                        amountLak: 550000,
                      },
                      catName: LAO_VI.categoryHotel,
                    },
                  ]),
              }),
            }),
          };
        }
        if (table.__table === "exchangeLogs") {
          return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
        }
        if (table.__table === "tripStatusHistory") {
          return {
            where: () => ({
              orderBy: () =>
                Promise.resolve([
                  {
                    id: 1,
                    tripId: 1,
                    fromStatus: "DRAFT",
                    toStatus: "ACTIVE",
                    changedByName: LAO_VI.historyName,
                    note: LAO_VI.historyNote,
                    createdAt: new Date("2026-01-01T08:00:00Z"),
                  },
                ]),
            }),
          };
        }
        if (table.__table === "tripSettlements") {
          return {
            where: () => ({
              limit: () =>
                Promise.resolve([
                  {
                    id: 1,
                    tripId: 1,
                    settlementAmount: 1200000,
                    paymentMethod: "BANK_TRANSFER",
                    bankReference: LAO_VI.bankReference,
                    paymentNote: LAO_VI.settlementNote,
                  },
                ]),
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
    gte: (..._args: unknown[]) => ({ __op: "gte" }),
    lte: (..._args: unknown[]) => ({ __op: "lte" }),
  };
});

vi.mock("../lib/tripData", () => ({
  spentByCategories: async () =>
    new Map<number, number>([
      [10, 350000],
      [11, 550000],
      [12, 425000],
    ]),
}));

vi.mock("../lib/reportModel", async (importOriginal) => ({
  // Real buildCurrencySummary etc. — shared helpers stay un-mocked so the PDF
  // exercises the same currency-summary source of truth as the Excel export.
  ...(await importOriginal<typeof import("../lib/reportModel")>()),
  buildTripReportModel: async () => ({
    trip: {
      id: 1,
      ownerId: 1,
      tripName: LAO_VI.tripName,
      destination: LAO_VI.destination,
      startDate: "2026-01-01",
      endDate: "2026-01-05",
      baseCurrency: "LAK",
      status: "COMPLETED",
      projectCode: LAO_VI.projectCode,
    },
    ownerName: LAO_VI.ownerName,
    company: {
      companyName: "ບໍລິສັດ ທົດສອບ ຈຳກັດ",
      companyAddress: "Vientiane, ນະຄອນຫຼວງວຽງຈັນ",
      companyPhone: "021-000000",
      companyFax: "021-000001",
    },
    projectCode: LAO_VI.projectCode,
    destination: LAO_VI.destination,
    expenses: [
      {
        date: "2026-01-02",
        description: LAO_VI.descLao,
        categoryName: LAO_VI.categoryMeals,
        amountPaid: 350000,
        currency: "LAK",
        amountLak: 350000,
        isNoBill: false,
        remark: null,
      },
      {
        date: "2026-01-02",
        description: LAO_VI.descVi,
        categoryName: LAO_VI.categoryReserve,
        amountPaid: 500000,
        currency: "VND",
        amountLak: 425000,
        isNoBill: false,
        remark: null,
      },
      {
        date: "2026-01-03",
        description: LAO_VI.descMixed,
        categoryName: LAO_VI.categoryHotel,
        amountPaid: 25,
        currency: "USD",
        amountLak: 550000,
        isNoBill: true,
        remark: LAO_VI.historyNote,
      },
    ],
    noBillExpenses: [
      {
        date: "2026-01-03",
        description: LAO_VI.descMixed,
        categoryName: LAO_VI.categoryHotel,
        amountPaid: 25,
        currency: "USD",
        amountLak: 550000,
        isNoBill: true,
        remark: LAO_VI.historyNote,
      },
    ],
    participants: [
      {
        fullName: LAO_VI.participant1,
        levelNumber: 8,
        levelName: LAO_VI.levelName,
        role: LAO_VI.role,
        mealRateUsd: 60,
      },
      {
        fullName: LAO_VI.participant2,
        levelNumber: 5,
        levelName: LAO_VI.levelName,
        role: "",
        mealRateUsd: 40,
      },
      {
        fullName: LAO_VI.participant3,
        levelNumber: 0,
        levelName: LAO_VI.levelName,
        role: LAO_VI.role,
        mealRateUsd: 0,
      },
    ],
    advancesByCurrency: [],
    multiCurrencyLedger: [],
    ledgerCurrencies: [],
    reserveRemaining: {
      budgetLak: 11000000,
      spentLak: 425000,
      remainingLak: 10575000, // positive => Lao bold "ສົ່ງຄືນ (LAK)" label
      byCurrency: [],
    },
    totals: { budgetLak: 0, actualLak: 0, remainingLak: 0 },
    fcy: "USD",
    convert: {
      rateOf: (currency: string) => (currency === "USD" ? 22000 : currency === "LAK" ? 1 : 0.85),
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

// NOTE: pdf-lib and @pdf-lib/fontkit are intentionally NOT mocked here so the
// real WinAnsi encoder is exercised. `fs` is mocked only to serve the REAL
// Phetsarath OT font bytes (which live at artifacts/api-server/fonts/,
// resolved via ../fonts from the bundled dist/ at runtime — not present under
// src/). Each .ttf request is served by basename so Regular and Bold stay
// distinct.
vi.mock("fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fs")>();
  const path = await import("path");
  const url = await import("url");
  const fontsDir = path.join(
    path.dirname(url.fileURLToPath(import.meta.url)),
    "../../fonts",
  );
  const readFileSync = (p: unknown, ...rest: unknown[]) =>
    typeof p === "string" && p.endsWith(".ttf")
      ? actual.readFileSync(path.join(fontsDir, path.basename(p)))
      : (actual.readFileSync as any)(p, ...rest);
  return { ...actual, default: { ...actual, readFileSync }, readFileSync };
});

import { buildTripPdf, buildBatchPdf } from "../lib/reportPdf";

describe("PDF export — full trip with Lao + Vietnamese in every user-driven field", () => {
  it("buildTripPdf renders trip name, destination, categories, descriptions, participants, settlement note/bank ref and history without throwing", async () => {
    const bytes = await buildTripPdf(1);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBeGreaterThan(0);
  });

  it("buildBatchPdf merges the Lao/Vietnamese trip PDF behind a Lao cover page without throwing", async () => {
    const result = await buildBatchPdf({
      status: ["COMPLETED"],
      from: "2026-01-01",
      to: "2026-01-31",
    });
    expect(result.bytes).toBeInstanceOf(Uint8Array);
    expect(result.bytes.length).toBeGreaterThan(0);
    expect(result.tripCount).toBe(1);
    expect(result.tripIds).toEqual([1]);
  });

  it("buildBatchPdf with no filters (cover page fallback Lao text) resolves too", async () => {
    const result = await buildBatchPdf();
    expect(result.bytes).toBeInstanceOf(Uint8Array);
    expect(result.tripCount).toBe(1);
  });
});
