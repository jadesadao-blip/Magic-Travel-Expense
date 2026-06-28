/**
 * Regression test for generatePerDiemExpenses() DOMESTIC president parity.
 *
 * Covers the false "over budget" warning for auto-calculated domestic per-diem
 * (ອັດຕາກິນ). For domestic trips the planned budget (web getAutoSubItems)
 * reduces EVERY non-president to 70% when an L8 president is on the trip
 * (`hasPresident && !isPresident`) — this rule is gender-independent. The
 * actual per-diem expense must apply the SAME reduction so the generated
 * amount equals the allocation and is never falsely flagged over budget.
 *
 * Scenario: a domestic trip with an L8 president present and a female employee
 * (level 3). The female employee's actual per-diem must be reduced to 70% to
 * match the planned domestic budget, while the president stays at 100%.
 *
 * DB call sequence inside generatePerDiemExpenses (each select().where() pops
 * one queued result array):
 *   #1 trip (tripsTable, .limit(1))
 *   #2 budget categories (budgetCategoriesTable)
 *   #3 users (usersTable)            ─┐ Promise.all
 *   #4 overseas allowances            ─┘ (empty for a domestic trip)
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
} satisfies DbMockModule));

import { generatePerDiemExpenses } from "../lib/perDiemExpenseGenerator";

const MEAL_RATE_LAK = 200_000;

function makeTripRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 20,
    ownerId: 1,
    tripName: "Luang Prabang Mission",
    destination: "luang prabang",
    startDate: "2025-06-01",
    endDate: "2025-06-04", // 4 inclusive days
    baseCurrency: "LAK",
    status: "ACTIVE",
    perDiemEnabled: true,
    exchangeRates: [],
    participants: [
      { userId: 1, userName: "Ms Monekeo", role: "EMPLOYEE", accommodationRate: 0 },
      { userId: 2, userName: "Mr President", role: "EMPLOYEE", accommodationRate: 0 },
    ],
    ...overrides,
  };
}

describe("generatePerDiemExpenses() — domestic president parity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectQueue = [];
    state.insertedValues = null;
    state.insertCallCount = 0;
  });

  it("reduces a female non-president to 70% domestically when an L8 president is present (budget == actual)", async () => {
    const categories = [{ id: 99, categoryName: "ອັດຕາກິນຂອງພະນັກງານ" }];
    const users = [
      { id: 1, fullName: "Monekeo", employeeLevelId: 13, gender: "FEMALE" },
      { id: 2, fullName: "President", employeeLevelId: 18, gender: "MALE" },
    ];
    const overseas: unknown[] = []; // domestic trip → no overseas allowances
    const levels = [
      { id: 13, levelNumber: 3, perDiemRate: MEAL_RATE_LAK, accommodationRate: 0 },
      { id: 18, levelNumber: 8, perDiemRate: MEAL_RATE_LAK, accommodationRate: 0 },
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

    const count = await generatePerDiemExpenses(20);

    expect(count).toBe(2);
    expect(state.insertCallCount).toBe(1);

    const inserts = state.insertedValues as any[];
    const monekeo = inserts.find((r) => r.participantUserId === 1);
    expect(monekeo).toBeDefined();

    // Planned web budget for the female non-president:
    //   200,000 LAK/day × 4 days × 70% = 560,000 LAK
    // The actual auto per-diem expense must equal it exactly.
    const expectedReduced = MEAL_RATE_LAK * 4 * 0.7;
    expect(monekeo.currency).toBe("LAK");
    expect(monekeo.amountPaid).toBe(expectedReduced);
    expect(monekeo.amountLak).toBe(expectedReduced);
    expect(monekeo.exchangeRate).toBe(1);
    expect(monekeo.description).toBe("ອັດຕາກິນ (PRE) 4 ວັນ");
  });

  it("keeps the president at 100% under the same domestic trip", async () => {
    const categories = [{ id: 99, categoryName: "ອັດຕາກິນຂອງພະນັກງານ" }];
    const users = [
      { id: 1, fullName: "Monekeo", employeeLevelId: 13, gender: "FEMALE" },
      { id: 2, fullName: "President", employeeLevelId: 18, gender: "MALE" },
    ];
    const overseas: unknown[] = [];
    const levels = [
      { id: 13, levelNumber: 3, perDiemRate: MEAL_RATE_LAK, accommodationRate: 0 },
      { id: 18, levelNumber: 8, perDiemRate: MEAL_RATE_LAK, accommodationRate: 0 },
    ];

    state.selectQueue = [
      [makeTripRow()],
      categories,
      users,
      overseas,
      levels,
      [],
    ];

    await generatePerDiemExpenses(20);

    const inserts = state.insertedValues as any[];
    const president = inserts.find((r) => r.participantUserId === 2);
    expect(president).toBeDefined();

    // 200,000 LAK/day × 4 days × 100% = 800,000 LAK (president → no reduction)
    expect(president.amountPaid).toBe(MEAL_RATE_LAK * 4);
    expect(president.amountLak).toBe(MEAL_RATE_LAK * 4);
  });

  it("does NOT reduce a domestic trip that has no president (all at 100%)", async () => {
    const categories = [{ id: 99, categoryName: "ອັດຕາກິນຂອງພະນັກງານ" }];
    const users = [
      { id: 1, fullName: "Monekeo", employeeLevelId: 13, gender: "FEMALE" },
      { id: 2, fullName: "Somchai", employeeLevelId: 14, gender: "MALE" },
    ];
    const overseas: unknown[] = [];
    const levels = [
      { id: 13, levelNumber: 3, perDiemRate: MEAL_RATE_LAK, accommodationRate: 0 },
      { id: 14, levelNumber: 4, perDiemRate: MEAL_RATE_LAK, accommodationRate: 0 },
    ];

    state.selectQueue = [
      [makeTripRow()],
      categories,
      users,
      overseas,
      levels,
      [],
    ];

    await generatePerDiemExpenses(20);

    const inserts = state.insertedValues as any[];
    // No L8 president present → every participant stays at the full rate.
    for (const row of inserts) {
      expect(row.amountPaid).toBe(MEAL_RATE_LAK * 4);
    }
  });
});
