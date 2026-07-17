/**
 * Unit tests for buildTripPdf — Participants (Section 6) and Status History
 * (Section 5).
 *
 * What is covered:
 *  - Section 6 draws one row per participant with level, president marker,
 *    role and meal rate; falls back to the level name when levelNumber is 0
 *    and shows "-" for a zero meal rate; draws "ບໍ່ມີຜູ້ຮ່ວມເດີນທາງ" when empty.
 *  - Section 5 draws one line per status transition (formatting both Date and
 *    string timestamps and including notes); draws "No status history
 *    available." when there is none.
 *
 * The status-history rows are driven through the @workspace/db mock (the PDF
 * queries tripStatusHistoryTable directly), while the participants are driven
 * through the ../lib/reportModel mock (the PDF reads model.participants).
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
  statusHistory: [] as Array<{
    createdAt: Date | string;
    fromStatus: string;
    toStatus: string;
    changedByName: string | null;
    note: string | null;
  }>,
  participants: [] as Array<{
    userId: number | null;
    fullName: string;
    role: string;
    levelNumber: number;
    levelName: string;
    mealRateUsd: number;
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
                      tripName: "Sections Test Trip",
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
          return { where: () => ({ orderBy: () => Promise.resolve([...state.statusHistory]) }) };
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
// Mock: ../lib/reportModel — supplies participants (Section 6), driven from
// hoisted state.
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
    participants: [...state.participants],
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

// Helper: did any drawn string contain all of the given fragments?
function drewLineContaining(...fragments: string[]): boolean {
  return state.drawnTexts.some((t) => fragments.every((f) => t.includes(f)));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("buildTripPdf — participants & status history", () => {
  beforeEach(() => {
    state.statusHistory = [];
    state.participants = [];
    state.drawnTexts = [];
  });

  // ── Section 6: Participants ───────────────────────────────────────────────
  describe("Section 6 — participants", () => {
    it("draws a row for each participant with level, role and meal rate", async () => {
      state.participants = [
        { userId: 11, fullName: "Mary Lao", role: "MEMBER", levelNumber: 5, levelName: "Officer", mealRateUsd: 30 },
      ];

      await buildTripPdf(1);

      expect(drewLineContaining("Mary Lao", "L5", "(MEMBER)", "30$")).toBe(true);
      expect(drewLineContaining("Mary Lao", "ອັດຕາກິນ")).toBe(true);
    });

    it("appends the president marker for a level-8 participant", async () => {
      state.participants = [
        { userId: 10, fullName: "Somchai Vong", role: "MANAGER", levelNumber: 8, levelName: "President", mealRateUsd: 50 },
      ];

      await buildTripPdf(1);

      expect(drewLineContaining("Somchai Vong", "L8", "(ປະທານ)", "(MANAGER)", "50$")).toBe(true);
    });

    it("falls back to the level name and shows '-' when levelNumber and meal rate are 0", async () => {
      state.participants = [
        { userId: null, fullName: "Guest Person", role: "", levelNumber: 0, levelName: "Consultant", mealRateUsd: 0 },
      ];

      await buildTripPdf(1);

      // levelNumber 0 → level name fallback; empty role → no "()" role suffix;
      // mealRateUsd 0 → "-" rate.
      expect(drewLineContaining("Guest Person", "Consultant", "ອັດຕາກິນ -")).toBe(true);
      expect(state.drawnTexts.some((t) => t.includes("Guest Person") && t.includes("()"))).toBe(false);
    });

    it("draws the empty-state label when there are no participants", async () => {
      state.participants = [];

      await buildTripPdf(1);

      expect(state.drawnTexts).toContain("ບໍ່ມີຜູ້ຮ່ວມເດີນທາງ");
    });
  });

  // ── Section 5: Status History ─────────────────────────────────────────────
  describe("Section 5 — status history", () => {
    it("draws a line per status transition, formatting Date and string timestamps with notes", async () => {
      state.statusHistory = [
        {
          createdAt: new Date("2026-01-01T08:30:00Z"),
          fromStatus: "DRAFT",
          toStatus: "ACTIVE",
          changedByName: "Alice",
          note: "Trip started",
        },
        {
          createdAt: "2026-01-05T17:00:00Z",
          fromStatus: "ACTIVE",
          toStatus: "SUBMITTED",
          changedByName: "Bob",
          note: null,
        },
      ];

      await buildTripPdf(1);

      // Date instance → "YYYY-MM-DD HH:MM"; statuses render as Lao labels
      // with note appended.
      expect(drewLineContaining("2026-01-01 08:30", "ຮ່າງ -> ກຳລັງເດີນທາງ", "ໂດຍ Alice", "ໝາຍເຫດ: Trip started")).toBe(true);
      // String timestamp → first 16 chars kept as-is; no note suffix.
      expect(drewLineContaining("2026-01-05T17:00", "ກຳລັງເດີນທາງ -> ລໍຖ້າອະນຸມັດ", "ໂດຍ Bob")).toBe(true);
      expect(state.drawnTexts.some((t) => t.includes("ກຳລັງເດີນທາງ -> ລໍຖ້າອະນຸມັດ") && t.includes("ໝາຍເຫດ:"))).toBe(false);
      // No raw English status codes leak through.
      expect(state.drawnTexts.some((t) => t.includes("DRAFT") || t.includes("SUBMITTED"))).toBe(false);
    });

    it("renders a fromStatus === toStatus row as a creation line", async () => {
      state.statusHistory = [
        {
          createdAt: new Date("2026-01-01T07:00:00Z"),
          fromStatus: "ACTIVE",
          toStatus: "ACTIVE",
          changedByName: "Alice",
          note: null,
        },
      ];

      await buildTripPdf(1);

      expect(drewLineContaining("2026-01-01 07:00", "ສ້າງແຜນ (ກຳລັງເດີນທາງ)", "ໂດຍ Alice")).toBe(true);
      expect(state.drawnTexts.some((t) => t.includes("->"))).toBe(false);
    });

    it("synthesizes a creation line from the trip row when there is no history", async () => {
      state.statusHistory = [];

      await buildTripPdf(1);

      // Legacy trips without any history rows: show trip creation (owner +
      // Lao label of the current status) instead of an empty-state message.
      expect(state.drawnTexts).not.toContain("ບໍ່ມີປະຫວັດສະຖານະ");
      expect(drewLineContaining("ສ້າງແຜນ (ກຳລັງເດີນທາງ)", "ໂດຍ Owner")).toBe(true);
    });
  });

});
