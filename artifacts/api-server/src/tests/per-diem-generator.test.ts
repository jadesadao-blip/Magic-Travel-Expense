/**
 * Unit tests for the per-diem generation logic.
 *
 * Covers generatePerDiemRecords() in src/lib/perDiemGenerator.ts:
 *
 *  - Returns 0 when the trip has no participants
 *  - Returns 0 when the date range is empty (startDate === endDate handled,
 *    and zero-day trips produce zero records)
 *  - Uses the overseas allowance rate (meal + accommodation + transport)
 *    when the trip destination matches a country in overseas_allowances
 *    and the participant has a matching level
 *  - Falls back to the employee-level perDiemRate when the destination is
 *    overseas but no allowance row exists for that level
 *  - Uses the domestic employee-level perDiemRate when there are no overseas
 *    allowance rows at all (domestic trip)
 *  - Is idempotent: a second call for the same trip/participant/date combos
 *    inserts 0 new records (returns 0)
 *  - Inserts one record per participant × day
 *  - Sets isHalfDay: false and amountLak === rateUsed on the initial insert
 *  - Sets rateSource to "OVERSEAS_ALLOWANCE" for overseas rows and
 *    "EMPLOYEE_LEVEL" for domestic rows
 *
 * All DB interactions are stubbed via vi.mock("@workspace/db").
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
 * No real Postgres calls are made.
 *
 * DB call sequence inside generatePerDiemRecords:
 *   select #1  → tripsTable by id (with .limit(1))
 *   select #2  → usersTable where id IN (userIds)        ─┐ Promise.all
 *   select #3  → overseasAllowancesTable where country=?  ─┘
 *   select #4  → employeeLevelsTable where id IN (levelIds)
 *   select #5  → perDiemRecordsTable (existing rows for idempotency)
 *   insert #1  → perDiemRecordsTable (only when inserts.length > 0)
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted shared state
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  // Queue of result arrays; each select().where() call pops one entry.
  selectQueue: [] as unknown[][],

  // Values passed to db.insert().values(…) — captured for assertions.
  insertedValues: null as unknown,
  insertCallCount: 0,
}));

// ---------------------------------------------------------------------------
// Module mock — @workspace/db
// ---------------------------------------------------------------------------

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
  activitiesTable: { __name: "activitiesTable" },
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

// ---------------------------------------------------------------------------
// Import the function under test AFTER mocks are in place
// ---------------------------------------------------------------------------

import { generatePerDiemRecords } from "../lib/perDiemGenerator";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeTripRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    ownerId: 1,
    tripName: "Test Trip",
    destination: "Thailand", // recognised overseas destination → getCountryCode "TH"
    startDate: "2025-06-01",
    endDate: "2025-06-02", // 2 days
    baseCurrency: "LAK",
    status: "ACTIVE",
    perDiemEnabled: true,
    participants: [
      { userId: 1, userName: "Alice", role: "EMPLOYEE", accommodationRate: 0 },
    ],
    ...overrides,
  };
}

function makeUserRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    fullName: "Alice",
    employeeLevelId: 11,
    ...overrides,
  };
}

function makeLevelRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 11,
    levelName: "Officer",
    levelNumber: 3,
    perDiemRate: 150000,
    accommodationRate: 50000,
    ...overrides,
  };
}

function makeOverseasRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    country: "bangkok",
    level: 3,
    mealRate: 100000,
    accommodationRate: 200000,
    transportRate: 50000,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Helpers to set up the select queue for a standard 5-call sequence
// ---------------------------------------------------------------------------

function queueDomestic(tripRow: object, userRow: object, levelRow: object) {
  // #1 trip, #2 users, #3 overseas (empty → domestic), #4 levels, #5 existing (empty)
  state.selectQueue = [[tripRow], [userRow], [], [levelRow], []];
}

function queueOverseas(
  tripRow: object,
  userRow: object,
  overseasRow: object,
  levelRow: object,
) {
  // #1 trip, #2 users, #3 overseas (matched), #4 levels, #5 existing (empty)
  state.selectQueue = [[tripRow], [userRow], [overseasRow], [levelRow], []];
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("generatePerDiemRecords()", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectQueue = [];
    state.insertedValues = null;
    state.insertCallCount = 0;
  });

  // -------------------------------------------------------------------------
  // Edge cases — zero work
  // -------------------------------------------------------------------------

  it("returns 0 when the trip has no participants", async () => {
    state.selectQueue = [[makeTripRow({ participants: [] })]];

    const count = await generatePerDiemRecords(10);

    expect(count).toBe(0);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 0 when the trip date range is empty (startDate after endDate)", async () => {
    state.selectQueue = [
      [makeTripRow({ startDate: "2025-06-10", endDate: "2025-06-09" })],
      [makeUserRow()],
      [],
      [makeLevelRow()],
      [],
    ];

    const count = await generatePerDiemRecords(10);

    expect(count).toBe(0);
    expect(state.insertCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Domestic rate
  // -------------------------------------------------------------------------

  it("uses the domestic employee-level perDiemRate when there are no overseas allowances", async () => {
    queueDomestic(makeTripRow(), makeUserRow(), makeLevelRow({ perDiemRate: 150000 }));

    const count = await generatePerDiemRecords(10);

    // 1 participant × 2 days = 2 records
    expect(count).toBe(2);
    expect(state.insertCallCount).toBe(1);

    const inserts = state.insertedValues as any[];
    expect(inserts).toHaveLength(2);
    expect(inserts[0].rateUsed).toBe(150000);
    expect(inserts[0].rateSource).toBe("EMPLOYEE_LEVEL");
    expect(inserts[0].amountLak).toBe(150000);
  });

  it("sets isHalfDay: false on every initial insert", async () => {
    queueDomestic(makeTripRow(), makeUserRow(), makeLevelRow());

    await generatePerDiemRecords(10);

    const inserts = state.insertedValues as any[];
    expect(inserts.every((r: any) => r.isHalfDay === false)).toBe(true);
  });

  it("sets amountLak equal to rateUsed on initial domestic insert", async () => {
    queueDomestic(makeTripRow(), makeUserRow(), makeLevelRow({ perDiemRate: 200000 }));

    await generatePerDiemRecords(10);

    const inserts = state.insertedValues as any[];
    expect(inserts.every((r: any) => r.amountLak === r.rateUsed)).toBe(true);
  });

  it("inserts one record per participant per day", async () => {
    const tripWith3Days = makeTripRow({ startDate: "2025-06-01", endDate: "2025-06-03" });
    queueDomestic(tripWith3Days, makeUserRow(), makeLevelRow());

    const count = await generatePerDiemRecords(10);

    expect(count).toBe(3);
    const inserts = state.insertedValues as any[];
    expect(inserts.map((r: any) => r.expenseDate)).toEqual([
      "2025-06-01",
      "2025-06-02",
      "2025-06-03",
    ]);
  });

  // -------------------------------------------------------------------------
  // Overseas rate
  // -------------------------------------------------------------------------

  it("uses the overseas rate (meal + accommodation + transport) when destination matches", async () => {
    const overseas = makeOverseasRow({ level: 3, mealRate: 100000, accommodationRate: 200000, transportRate: 50000 });
    queueOverseas(makeTripRow(), makeUserRow(), overseas, makeLevelRow({ levelNumber: 3 }));

    await generatePerDiemRecords(10);

    const inserts = state.insertedValues as any[];
    expect(inserts[0].rateSource).toBe("OVERSEAS_ALLOWANCE");
    expect(inserts[0].rateUsed).toBe(350000); // 100000 + 200000 + 50000
    expect(inserts[0].amountLak).toBe(350000);
    expect(inserts[0].accommodationRateHint).toBe(200000);
    expect(inserts[0].transportRateHint).toBe(50000);
  });

  it("falls back to domestic employee-level rate when no overseas row matches the participant's level", async () => {
    // Overseas table has an entry for level 5, but the participant is level 3
    const overseas = makeOverseasRow({ level: 5, mealRate: 999999, accommodationRate: 0, transportRate: 0 });
    queueOverseas(
      makeTripRow(),
      makeUserRow(),
      overseas,
      makeLevelRow({ levelNumber: 3, perDiemRate: 150000 }),
    );

    await generatePerDiemRecords(10);

    const inserts = state.insertedValues as any[];
    expect(inserts[0].rateSource).toBe("EMPLOYEE_LEVEL");
    expect(inserts[0].rateUsed).toBe(150000);
  });

  it("sets rateUsed to 0 when the participant has no employee level", async () => {
    // userRow with no employeeLevelId
    const userNoLevel = makeUserRow({ employeeLevelId: null });

    // Queue: trip, users (no level), no overseas, no levels (levelIds empty → skipped), existing empty
    state.selectQueue = [
      [makeTripRow()],
      [userNoLevel],
      [],
      // no level select (levelIds.length === 0 → skips the query)
      [],
    ];

    await generatePerDiemRecords(10);

    const inserts = state.insertedValues as any[];
    expect(inserts[0].rateUsed).toBe(0);
    expect(inserts[0].amountLak).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Idempotency
  // -------------------------------------------------------------------------

  it("returns 0 when all participant/date combos already exist (idempotent)", async () => {
    // Existing records cover all dates for userId=1
    const existing = [
      { tripId: 10, userId: 1, expenseDate: "2025-06-01" },
      { tripId: 10, userId: 1, expenseDate: "2025-06-02" },
    ];

    // Queue: #1 trip, #2 users, #3 overseas(empty), #4 levels, #5 existing (all slots filled)
    state.selectQueue = [
      [makeTripRow()],
      [makeUserRow()],
      [],
      [makeLevelRow()],
      existing,
    ];

    const count = await generatePerDiemRecords(10);

    expect(count).toBe(0);
    expect(state.insertCallCount).toBe(0);
  });

  it("inserts only the missing combos when some dates already exist", async () => {
    // Only day 1 already exists; day 2 is missing
    const existing = [{ tripId: 10, userId: 1, expenseDate: "2025-06-01" }];

    state.selectQueue = [
      [makeTripRow()],      // trip (2 days)
      [makeUserRow()],       // users
      [],                    // overseas (none)
      [makeLevelRow()],      // levels
      existing,              // existing records
    ];

    const count = await generatePerDiemRecords(10);

    expect(count).toBe(1);
    const inserts = state.insertedValues as any[];
    expect(inserts).toHaveLength(1);
    expect(inserts[0].expenseDate).toBe("2025-06-02");
  });

  // -------------------------------------------------------------------------
  // Multi-participant
  // -------------------------------------------------------------------------

  it("inserts records for multiple participants", async () => {
    const tripWith2 = makeTripRow({
      startDate: "2025-06-01",
      endDate: "2025-06-01", // 1 day
      participants: [
        { userId: 1, userName: "Alice", role: "EMPLOYEE", accommodationRate: 0 },
        { userId: 2, userName: "Bob",   role: "EMPLOYEE", accommodationRate: 0 },
      ],
    });

    // users for both participants
    const users = [makeUserRow({ id: 1, employeeLevelId: 11 }), makeUserRow({ id: 2, fullName: "Bob", employeeLevelId: 11 })];
    const levels = [makeLevelRow({ id: 11 })];

    // Queue: trip, users(2), overseas(empty), levels(1), existing(empty)
    state.selectQueue = [[tripWith2], users, [], levels, []];

    const count = await generatePerDiemRecords(10);

    expect(count).toBe(2);
    const inserts = state.insertedValues as any[];
    const userIds = inserts.map((r: any) => r.userId);
    expect(userIds).toContain(1);
    expect(userIds).toContain(2);
  });
});
