/**
 * Regression test for the production PDF export crash on Lao text.
 *
 * Bug: buildTripPdf drew the reserve-section label ("ສົ່ງຄືນ (LAK)" /
 * "ເງິນບໍ່ພໍ (LAK)") with the WinAnsi-encoded Helvetica-Bold StandardFont, which
 * throws `WinAnsi cannot encode "\u0eaa"` on any Lao code point.
 *
 * Unlike the other reportPdf suites, this test uses the REAL pdf-lib, @pdf-lib/
 * fontkit and the real embedded Noto Sans Lao font file so the WinAnsi encoder is
 * actually exercised. Only the data sources (DB, tripData, reportModel) are
 * mocked. The assertion is simply that buildTripPdf resolves with PDF bytes
 * instead of throwing.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";

const state = vi.hoisted(() => ({
  remainingLak: -500000, // negative => shortfall => Lao "ເງິນບໍ່ພໍ (LAK)" bold label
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
                      tripName: "ການເດີນທາງທົດສອບ",
                      destination: "ນະຄອນຫຼວງວຽງຈັນ",
                      startDate: "2026-01-01",
                      endDate: "2026-01-05",
                      baseCurrency: "LAK",
                      status: "ACTIVE",
                      projectCode: "TEST",
                    },
                    ownerName: "ອາລີ",
                  },
                ]),
            }),
          };
        }
        if (table.__table === "budgetCategories") {
          return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
        }
        if (table.__table === "dailyExpenses") {
          return { leftJoin: () => ({ where: () => ({ orderBy: () => Promise.resolve([]) }) }) };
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
    ownerName: "ອາລີ",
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
    participants: [],
    advancesByCurrency: [],
    multiCurrencyLedger: [],
    ledgerCurrencies: [],
    reserveRemaining: {
      budgetLak: 1000000,
      spentLak: 1500000,
      remainingLak: state.remainingLak,
      byCurrency: [],
    },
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

// NOTE: pdf-lib and @pdf-lib/fontkit are intentionally NOT mocked here so the
// real font encoders are exercised. `fs` is mocked only to serve the REAL
// Phetsarath OT font bytes (which live at artifacts/api-server/fonts/,
// resolved via ../fonts from the bundled dist/ at runtime — not present under
// src/). Each .ttf request is served by basename so the Regular and Bold files
// stay distinct.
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

import { buildTripPdf } from "../lib/reportPdf";
import zlib from "zlib";

// Extracts all /BaseFont names from the PDF, inflating FlateDecode object
// streams so subset font names (e.g. "PhetsarathOT-Bold-1234") are visible.
function extractBaseFonts(bytes: Uint8Array): string[] {
  const buf = Buffer.from(bytes);
  const s = buf.toString("latin1");
  const names = new Set<string>();
  const scan = (t: string) => {
    const r = /\/BaseFont\s*\/([A-Za-z0-9+-]+)/g;
    let x: RegExpExecArray | null;
    while ((x = r.exec(t))) names.add(x[1]);
  };
  scan(s);
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length;
    const end = s.indexOf("endstream", start);
    try {
      scan(zlib.inflateSync(buf.subarray(start, end)).toString("latin1"));
    } catch {
      /* not a flate stream */
    }
  }
  return [...names];
}

describe("buildTripPdf — Lao text in bold reserve label (WinAnsi regression)", () => {
  it("renders a shortfall reserve (Lao bold label) without throwing", async () => {
    state.remainingLak = -500000; // "ເງິນບໍ່ພໍ (LAK)"
    const bytes = await buildTripPdf(1);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBeGreaterThan(0);
  });

  it("renders a positive reserve (Lao bold 'ສົ່ງຄືນ' label) without throwing", async () => {
    state.remainingLak = 500000; // "ສົ່ງຄືນ (LAK)" — contains \u0eaa that crashed prod
    const bytes = await buildTripPdf(1);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBeGreaterThan(0);
  });

  it("embeds Phetsarath OT Bold so bold Lao labels render truly bold (no Helvetica)", async () => {
    state.remainingLak = 500000; // Lao bold label "ສົ່ງຄືນ (LAK)" is drawn
    const bytes = await buildTripPdf(1);
    const fonts = extractBaseFonts(bytes);
    expect(fonts.some((f) => f.includes("PhetsarathOT-Bold"))).toBe(true);
    expect(fonts.some((f) => f.includes("PhetsarathOT-Regular"))).toBe(true);
    expect(fonts.some((f) => f.includes("Helvetica"))).toBe(false);
  });
});
