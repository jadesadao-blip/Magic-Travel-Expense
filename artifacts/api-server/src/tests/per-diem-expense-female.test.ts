/**
 * Regression test for generatePerDiemExpenses() female-detection parity.
 *
 * Covers the false "over budget" warning for auto-calculated per-diem
 * (ອັດຕາກິນ): the planned budget (web getAutoSubItems) detects a female
 * participant via stored gender OR a courtesy-title prefix (Ms / Mrs / Miss)
 * and applies the overseas 70% reduction when an L8 president is on the trip.
 * The actual per-diem expense must use the SAME detection so the generated
 * amount equals the allocation and is never falsely flagged over budget.
 *
 * Scenario: overseas trip with an L8 president present and a female employee
 * whose DB gender is UNSPECIFIED but whose name starts with "Ms". The actual
 * per-diem expense must be reduced to 70%.
 *
 * DB call sequence inside generatePerDiemExpenses (each select().where() pops
 * one queued result array):
 *   #1 trip (tripsTable, .limit(1))
 *   #2 budget categories (budgetCategoriesTable)
 *   #3 users (usersTable)            ─┐ Promise.all
 *   #4 overseas allowances            ─┘
 *   #5 employee levels (employeeLevelsTable)
 *   #6 existing auto rows (dailyExpensesTable)
 *   insert → dailyExpensesTable
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({
  selectQueue: [] as unknown[][],
  insertedValues: null as unknown,
  insertCallCount: 0,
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
  },

  tripsTable: {},
  usersTable: {},
  employeeLevelsTable: {},
  overseasAllowancesTable: {},
  perDiemRecordsTable: {},
  dailyExpensesTable: { __name: "dailyExpensesTable" },
  attachmentsTable: { __name: "attachmentsTable" },
  budgetCategoriesTable: { __name: "budgetCategoriesTable" },
  activitiesTable: {},
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashRecordsTable: { __name: "advanceCashRecordsTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  tripStatusHistoryTable: { __name: "tripStatusHistoryTable" },
  tripSettlementsTable: { __name: "tripSettlementsTable" },
  tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
  tripTemplatesTable: { __name: "tripTemplatesTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeLogsTable: { __name: "exchangeLogsTable" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
  exportLogsTable: { __name: "exportLogsTable" },
  notificationsTable: { __name: "notificationsTable" },
  aiJobsTable: { __name: "aiJobsTable" },
  companySettingsTable: { __name: "companySettingsTable" },
  externalExchangesTable: {},
} satisfies DbMockModule));

import { generatePerDiemExpenses } from "../lib/perDiemExpenseGenerator";

const USD_RATE = 21000;

function makeTripRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    ownerId: 1,
    tripName: "Hanoi Mission",
    destination: "Vietnam", // recognised overseas destination → getCountryCode "VN"
    startDate: "2025-06-01",
    endDate: "2025-06-04", // 4 inclusive days
    baseCurrency: "LAK",
    status: "ACTIVE",
    perDiemEnabled: true,
    exchangeRates: [{ currency: "USD", rate: USD_RATE }],
    participants: [
      { userId: 1, userName: "Ms Monekeo", role: "EMPLOYEE", accommodationRate: 0 },
      { userId: 2, userName: "Mr President", role: "EMPLOYEE", accommodationRate: 0 },
    ],
    ...overrides,
  };
}

describe("generatePerDiemExpenses() — female detection parity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectQueue = [];
    state.insertedValues = null;
    state.insertCallCount = 0;
  });

  it("applies the overseas 70% reduction to a female (Ms prefix) when DB gender is unset and a president is present", async () => {
    const categories = [{ id: 99, categoryName: "ອັດຕາກິນຂອງພະນັກງານ" }];
    const users = [
      { id: 1, fullName: "Monekeo", employeeLevelId: 13, gender: null },
      { id: 2, fullName: "President", employeeLevelId: 18, gender: "MALE" },
    ];
    const overseas = [
      { level: 3, mealRate: 60 },
      { level: 8, mealRate: 100 },
    ];
    const levels = [
      { id: 13, levelNumber: 3, perDiemRate: 0, accommodationRate: 0 },
      { id: 18, levelNumber: 8, perDiemRate: 0, accommodationRate: 0 },
    ];

    // #1 trip, #2 categories, #3 users, #4 overseas, #5 levels, #6 existing
    state.selectQueue = [
      [makeTripRow()],
      categories,
      users,
      overseas,
      levels,
      [],
    ];

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(2);
    expect(state.insertCallCount).toBe(1);

    const inserts = state.insertedValues as any[];
    const monekeo = inserts.find((r) => r.participantUserId === 1);
    expect(monekeo).toBeDefined();

    // 60 USD/day × 4 days × 70% = 168 USD (NOT the full 240 USD)
    expect(monekeo.currency).toBe("USD");
    expect(monekeo.amountPaid).toBe(168);
    expect(monekeo.amountLak).toBe(168 * USD_RATE);
    expect(monekeo.description).toBe("ອັດຕາກິນ (PRE) 4 ວັນ — Ms Monekeo");
  });

  it("does NOT reduce a male participant under the same trip", async () => {
    const categories = [{ id: 99, categoryName: "ອັດຕາກິນຂອງພະນັກງານ" }];
    const users = [
      { id: 1, fullName: "Monekeo", employeeLevelId: 13, gender: null },
      { id: 2, fullName: "President", employeeLevelId: 18, gender: "MALE" },
    ];
    const overseas = [
      { level: 3, mealRate: 60 },
      { level: 8, mealRate: 100 },
    ];
    const levels = [
      { id: 13, levelNumber: 3, perDiemRate: 0, accommodationRate: 0 },
      { id: 18, levelNumber: 8, perDiemRate: 0, accommodationRate: 0 },
    ];

    state.selectQueue = [
      [makeTripRow()],
      categories,
      users,
      overseas,
      levels,
      [],
    ];

    await generatePerDiemExpenses(10);

    const inserts = state.insertedValues as any[];
    const president = inserts.find((r) => r.participantUserId === 2);
    expect(president).toBeDefined();

    // 100 USD/day × 4 days × 100% = 400 USD (president, male → no reduction)
    expect(president.amountPaid).toBe(400);
    expect(president.description).toBe("ອັດຕາກິນ (PRE) 4 ວັນ — Mr President");
  });
});
