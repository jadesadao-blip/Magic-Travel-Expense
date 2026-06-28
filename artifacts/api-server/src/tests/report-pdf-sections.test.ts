/**
 * Unit tests for buildTripPdf — Participants (Section 6), Status History
 * (Section 5) and the Multi-currency Ledger (Section VI).
 *
 * What is covered:
 *  - Section 6 draws one row per participant with level, president marker,
 *    role and meal rate; falls back to the level name when levelNumber is 0
 *    and shows "-" for a zero meal rate; draws "ບໍ່ມີຜູ້ຮ່ວມເດີນທາງ" when empty.
 *  - Section 5 draws one line per status transition (formatting both Date and
 *    string timestamps and including notes); draws "No status history
 *    available." when there is none.
 *  - Section VI draws the per-currency in/out/balance columns and the closing
 *    balance summary row; draws "ບໍ່ມີລາຍການ" when the ledger is empty.
 *
 * The status-history rows are driven through the @workspace/db mock (the PDF
 * queries tripStatusHistoryTable directly), while the participants and
 * multi-currency ledger are driven through the ../lib/reportModel mock (the PDF
 * reads model.participants / model.multiCurrencyLedger / model.ledgerCurrencies).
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
  multiCurrencyLedger: [] as Array<{
    date: string;
    description: string;
    kind: string;
    deltas: Record<string, number>;
    snapshot: Record<string, number>;
  }>,
  ledgerCurrencies: [] as string[],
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
// Mock: ../lib/reportModel — supplies participants (Section 6) and the
// multi-currency ledger (Section VI), both driven from hoisted state.
// ---------------------------------------------------------------------------

vi.mock("../lib/reportModel", () => ({
  buildTripReportModel: async () => ({
    participants: [...state.participants],
    advancesByCurrency: [],
    multiCurrencyLedger: [...state.multiCurrencyLedger],
    ledgerCurrencies: [...state.ledgerCurrencies],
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

// Helper: did any drawn string contain all of the given fragments?
function drewLineContaining(...fragments: string[]): boolean {
  return state.drawnTexts.some((t) => fragments.every((f) => t.includes(f)));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("buildTripPdf — participants, status history & multi-currency ledger", () => {
  beforeEach(() => {
    state.statusHistory = [];
    state.participants = [];
    state.multiCurrencyLedger = [];
    state.ledgerCurrencies = [];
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

      // Date instance → "YYYY-MM-DD HH:MM" with note appended.
      expect(drewLineContaining("2026-01-01 08:30", "DRAFT -> ACTIVE", "by Alice", "Note: Trip started")).toBe(true);
      // String timestamp → first 16 chars kept as-is; no note suffix.
      expect(drewLineContaining("2026-01-05T17:00", "ACTIVE -> SUBMITTED", "by Bob")).toBe(true);
      expect(state.drawnTexts.some((t) => t.includes("ACTIVE -> SUBMITTED") && t.includes("Note:"))).toBe(false);
    });

    it("draws 'No status history available.' when there is no history", async () => {
      state.statusHistory = [];

      await buildTripPdf(1);

      expect(state.drawnTexts).toContain("No status history available.");
    });
  });

  // ── Section VI: Multi-currency ledger ─────────────────────────────────────
  describe("Section VI — multi-currency ledger", () => {
    beforeEach(() => {
      state.ledgerCurrencies = ["USD", "LAK"];
      state.multiCurrencyLedger = [
        {
          date: "2026-01-01",
          description: "ກຸ້ມແຮທີ່ໄດ້ຮັບ (USD)",
          kind: "advance",
          deltas: { USD: 1000 },
          snapshot: { USD: 1000, LAK: 0 },
        },
        {
          date: "2026-01-02",
          description: "ແລກ USD to LAK",
          kind: "exchange",
          deltas: { USD: -500, LAK: 11_000_000 },
          snapshot: { USD: 500, LAK: 11_000_000 },
        },
        {
          date: "2026-01-03",
          description: "Hotel payment",
          kind: "expense",
          deltas: { LAK: -2_000_000 },
          snapshot: { USD: 500, LAK: 9_000_000 },
        },
      ];
    });

    it("draws the per-currency column headers", async () => {
      await buildTripPdf(1);

      expect(state.drawnTexts).toContain("USD ເຂົ້າ");
      expect(state.drawnTexts).toContain("USD ອອກ");
      expect(state.drawnTexts).toContain("USD ຍອດ");
      expect(state.drawnTexts).toContain("LAK ເຂົ້າ");
    });

    it("draws each ledger row's date, description and in/out amounts", async () => {
      await buildTripPdf(1);

      expect(state.drawnTexts).toContain("2026-01-01");
      expect(state.drawnTexts).toContain("Hotel payment");
      // USD advance IN of 1,000 (two decimals for a non-zero-decimal currency).
      expect(state.drawnTexts).toContain("1,000.00");
      // LAK exchange IN of 11,000,000 (no decimals).
      expect(state.drawnTexts).toContain("11,000,000");
      // LAK expense OUT of 2,000,000.
      expect(state.drawnTexts).toContain("2,000,000");
    });

    it("draws the closing balance summary row", async () => {
      await buildTripPdf(1);

      expect(state.drawnTexts).toContain("ຍອດຄົງເຫຼືອ");
      // Final snapshot balances: USD 500.00 and LAK 9,000,000.
      expect(state.drawnTexts).toContain("500.00");
      expect(state.drawnTexts).toContain("9,000,000");
    });

    it("draws 'ບໍ່ມີລາຍການ' when the ledger is empty", async () => {
      state.multiCurrencyLedger = [];
      state.ledgerCurrencies = [];

      await buildTripPdf(1);

      expect(state.drawnTexts).toContain("ບໍ່ມີລາຍການ");
    });
  });
});
