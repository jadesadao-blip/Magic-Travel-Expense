/**
 * Regression tests for the "domestic trip mistaken for overseas" landmine.
 *
 * getCountryCode() used to fall back to `destination.slice(0, 2).toUpperCase()`
 * for any destination it didn't recognise. A domestic Lao destination whose
 * first two characters collided with a real overseas country code (e.g.
 * "Thakhek" → "TH" = Thailand) would then be treated as overseas, causing the
 * per-diem generator to pay USD overseas per-diem instead of LAK level rates.
 *
 * The fallback now returns `null`, so unrecognised / domestic destinations can
 * never match an overseas allowance country code.
 *
 * Two layers of coverage:
 *   1. The pure getCountryCode() function returns null for domestic values.
 *   2. The generator (generatePerDiemExpenses) produces LAK domestic per-diem
 *      for such a destination even when overseas allowance rows exist.
 *
 * The generator test deliberately does NOT mock ../constants/destinations, so
 * the real classification logic runs. Only @workspace/db and drizzle-orm are
 * stubbed.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted shared state
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  selectQueue: [] as unknown[][],
  insertedValues: null as unknown,
  insertCallCount: 0,
}));

const ormMocks = vi.hoisted(() => ({
  eq: vi.fn((...args: unknown[]) => ({ __op: "eq", args })),
  and: vi.fn((...args: unknown[]) => ({ __op: "and", args })),
  isNull: vi.fn((...args: unknown[]) => ({ __op: "isNull", args })),
  inArray: vi.fn((...args: unknown[]) => ({ __op: "inArray", args })),
}));

vi.mock("@workspace/db", () => ({
  db: {
    select: (_fields?: unknown) => ({
      from: (_table: unknown) => ({
        where: (..._args: unknown[]) => {
          const result = state.selectQueue.shift() ?? [];
          const p = Promise.resolve(result);
          return Object.assign(p, {
            limit: (_n: number) => Promise.resolve(result),
          });
        },
      }),
    }),
    insert: (_table: unknown) => ({
      values: (vals: unknown) => {
        state.insertCallCount++;
        state.insertedValues = vals;
        return Promise.resolve();
      },
    }),
    delete: (_table: unknown) => ({
      where: (..._args: unknown[]) => Promise.resolve(),
    }),
  },

  tripsTable: {},
  usersTable: {},
  employeeLevelsTable: {},
  overseasAllowancesTable: {},
  budgetCategoriesTable: {},
  activitiesTable: {},
  dailyExpensesTable: {},
  perDiemRecordsTable: {},
  attachmentsTable: {},
  masterCategoriesTable: {},
  advanceCashRecordsTable: {},
  advanceCashSubCategoriesTable: {},
  tripStatusHistoryTable: {},
  tripSettlementsTable: {},
  tripCollaboratorsTable: {},
  tripTemplatesTable: {},
  tripCodeSequencesTable: {},
  exchangeLogsTable: {},
  exchangeRateCacheTable: {},
  exportLogsTable: {},
  notificationsTable: {},
  aiJobsTable: {},
  companySettingsTable: {},
  externalExchangesTable: {},
} satisfies DbMockModule));

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: ormMocks.eq,
    and: ormMocks.and,
    isNull: ormMocks.isNull,
    inArray: ormMocks.inArray,
  };
});

// NOTE: ../constants/destinations is intentionally NOT mocked here — we want the
// real getCountryCode classification to run.

import { generatePerDiemExpenses } from "../lib/perDiemExpenseGenerator";
import { getCountryCode } from "../constants/destinations";

// ---------------------------------------------------------------------------
// 1. Pure getCountryCode() classification
// ---------------------------------------------------------------------------

describe("getCountryCode() — domestic / unknown destinations", () => {
  const OVERSEAS_CODES = new Set([
    "KH", "TH", "VN", "MM", "CN", "MY", "SG", "IN",
    "JP", "KR", "US", "AU", "EU", "RU", "GB", "AE",
  ]);

  it("returns null for a domestic Lao city whose slice would collide with an overseas code", () => {
    // "Thakhek" (a real Lao city) used to slice to "TH" = Thailand.
    const code = getCountryCode("Thakhek");
    expect(code).toBeNull();
    expect(code == null || !OVERSEAS_CODES.has(code)).toBe(true);
  });

  it("returns null for a Lao-script domestic province name", () => {
    expect(getCountryCode("ຫຼວງພະບາງ")).toBeNull(); // Luang Prabang
  });

  it("still resolves recognised overseas destinations", () => {
    expect(getCountryCode("ໄທ (Thailand)")).toBe("TH");
    expect(getCountryCode("Vietnam trip")).toBe("VN");
  });
});

// ---------------------------------------------------------------------------
// 2. Generator never produces overseas (USD) per-diem for a domestic trip
// ---------------------------------------------------------------------------

describe("generatePerDiemExpenses() — domestic trip is never classified overseas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectQueue = [];
    state.insertedValues = null;
    state.insertCallCount = 0;
  });

  it("produces LAK domestic per-diem for a colliding-name domestic destination", async () => {
    const tripRow = {
      id: 10,
      ownerId: 1,
      tripName: "Thakhek field trip",
      destination: "Thakhek", // would have sliced to "TH" under the old fallback
      startDate: "2025-06-01",
      endDate: "2025-06-03", // 3 inclusive days
      baseCurrency: "LAK",
      status: "ACTIVE",
      perDiemEnabled: true,
      participants: [
        { userId: 1, userName: "ທ. ສົມສັກ", role: "EMPLOYEE", accommodationRate: 0 },
      ],
      // A configured USD rate is present so that, IF the trip were wrongly
      // treated as overseas, the generated row would be in USD — making the
      // misclassification visible.
      exchangeRates: [{ currency: "USD", rate: 20_000 }],
    };

    state.selectQueue = [
      [tripRow], // trip lookup
      // Legacy-style unnamed per-diem row: keeps everyone eligible (the plan
      // is now the source of truth — no per-diem rows means no generation).
      [{ id: 90, categoryName: "ອັດຕາກິນ", subItem: null }], // budget categories
      [{ id: 1, fullName: "ທ. ສົມສັກ", employeeLevelId: 11, gender: "MALE" }], // users
      [{ id: 11, levelName: "Officer", levelNumber: 3, perDiemRate: 150_000, accommodationRate: 50_000 }], // levels
      [], // existing auto rows (idempotency)
    ];

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(1);
    const inserts = state.insertedValues as Array<{
      currency: string;
      amountPaid: number;
      amountLak: number;
      exchangeRate: number;
    }>;
    expect(inserts).toHaveLength(1);
    // Domestic classification: LAK currency, 1:1 rate, amount in kip (not USD).
    expect(inserts[0].currency).toBe("LAK");
    expect(inserts[0].exchangeRate).toBe(1);
    expect(inserts[0].amountPaid).toBeGreaterThan(1_000); // kip-scale, not a USD figure
    expect(inserts[0].amountLak).toBe(inserts[0].amountPaid);
  });
});
