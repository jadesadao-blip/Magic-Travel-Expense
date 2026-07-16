/**
 * Unit tests for generatePerDiemExpenses() in perDiemExpenseGenerator.ts.
 *
 * Specifically covers the per-diem budget-category lookup, which uses a
 * substring match (`includes("ອັດຕາກິນ")`) so that alias category names like
 * "ອັດຕາກິນຊ່ວຍພະນັກງານ" resolve correctly alongside the canonical name.
 *
 * DB call sequence for a domestic trip with one employee participant:
 *   select #1  → tripsTable by id (with .limit(1))
 *   select #2  → budgetCategoriesTable WHERE tripId  (category lookup)
 *   select #3  → usersTable WHERE id IN (userIds)   ─┐ Promise.all
 *   (overseas  → skipped; countryCode is null)       ─┘
 *   select #4  → employeeLevelsTable WHERE id IN (levelIds)
 *   select #5  → dailyExpensesTable (idempotency check)
 *
 * All DB interactions are stubbed via vi.mock("@workspace/db").
 * No real Postgres calls are made.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoisted shared state (created before vi.mock factories run)
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  selectQueue: [] as unknown[][],
  insertedValues: null as unknown,
  insertCallCount: 0,
  deleteCallCount: 0,
  deleteWhereArgs: null as unknown,
}));

const ormMocks = vi.hoisted(() => ({
  eq: vi.fn((...args: unknown[]) => ({ __op: "eq", args })),
  and: vi.fn((...args: unknown[]) => ({ __op: "and", args })),
  isNull: vi.fn((...args: unknown[]) => ({ __op: "isNull", args })),
  inArray: vi.fn((...args: unknown[]) => ({ __op: "inArray", args })),
}));

// ---------------------------------------------------------------------------
// Mock @workspace/db — queue-based select stub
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

    delete: (_table: unknown) => ({
      where: (...args: unknown[]) => {
        state.deleteCallCount++;
        state.deleteWhereArgs = args;
        return Promise.resolve();
      },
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

// ---------------------------------------------------------------------------
// Mock drizzle-orm operators (imported directly by perDiemExpenseGenerator)
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Mock destination lookup — always return null (forces domestic path)
// ---------------------------------------------------------------------------

vi.mock("../constants/destinations", () => ({
  getCountryCode: (_destination: string) => null,
  isVientianeCapital: (destination: string | null | undefined) =>
    typeof destination === "string" &&
    destination.trim() === "ນະຄອນຫຼວງວຽງຈັນ",
}));

// ---------------------------------------------------------------------------
// Import the function under test AFTER all mocks are in place
// ---------------------------------------------------------------------------

import {
  generatePerDiemExpenses,
  deletePerDiemExpenses,
  PER_DIEM_REMARK,
} from "../lib/perDiemExpenseGenerator";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeTripRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    ownerId: 1,
    tripName: "Test Domestic Trip",
    destination: "Vientiane",
    startDate: "2025-06-01",
    endDate: "2025-06-03", // 3 inclusive days
    baseCurrency: "LAK",
    status: "ACTIVE",
    perDiemEnabled: true,
    participants: [
      { userId: 1, userName: "ທ. ສົມສັກ", role: "EMPLOYEE", accommodationRate: 0 },
    ],
    exchangeRates: [],
    ...overrides,
  };
}

function makeUserRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    fullName: "ທ. ສົມສັກ",
    employeeLevelId: 11,
    gender: "MALE",
    ...overrides,
  };
}

function makeLevelRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 11,
    levelName: "Officer",
    levelNumber: 3,
    perDiemRate: 150_000,
    accommodationRate: 50_000,
    ...overrides,
  };
}

/**
 * Push the standard 5-call queue for a domestic trip with one user participant.
 * Overseas allowances are always empty (getCountryCode returns null → skipped).
 *
 * Queue slots:
 *   [0] trip row          → select #1 (via .limit(1))
 *   [1] budget categories → select #2 (via .where() only)
 *   [2] user rows         → select #3 (Promise.all leg 1)
 *   [3] level rows        → select #4
 *   [4] existing rows     → select #5 (idempotency)
 */
function queueDomestic(options: {
  tripRow?: object;
  categories?: object[];
  userRow?: object;
  levelRow?: object;
  existingRows?: object[];
}) {
  const {
    tripRow = makeTripRow(),
    categories = [],
    userRow = makeUserRow(),
    levelRow = makeLevelRow(),
    existingRows = [],
  } = options;

  state.selectQueue = [
    [tripRow],
    categories,
    [userRow],
    [levelRow],
    existingRows,
  ];
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("generatePerDiemExpenses() — budget category lookup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectQueue = [];
    state.insertedValues = null;
    state.insertCallCount = 0;
    state.deleteCallCount = 0;
    state.deleteWhereArgs = null;
  });

  // -------------------------------------------------------------------------
  // Alias name match ("ອັດຕາກິນ" substring in a longer alias)
  // -------------------------------------------------------------------------

  it("sets categoryId from an alias budget category name containing 'ອັດຕາກິນ'", async () => {
    const aliasCategory = {
      id: 99,
      categoryName: "ອັດຕາກິນຊ່ວຍພະນັກງານ", // alias — not the old canonical form
    };

    queueDomestic({ categories: [aliasCategory] });

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(1);
    expect(state.insertCallCount).toBe(1);

    const inserts = state.insertedValues as Array<{ categoryId: number | null }>;
    expect(inserts).toHaveLength(1);
    expect(inserts[0].categoryId).toBe(99);
  });

  // -------------------------------------------------------------------------
  // Canonical name match
  // -------------------------------------------------------------------------

  it("sets categoryId from the canonical budget category name 'ອັດຕາກິນຂອງພະນັກງານ'", async () => {
    const canonicalCategory = {
      id: 88,
      categoryName: "ອັດຕາກິນຂອງພະນັກງານ",
    };

    queueDomestic({ categories: [canonicalCategory] });

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(1);
    expect(state.insertCallCount).toBe(1);

    const inserts = state.insertedValues as Array<{ categoryId: number | null }>;
    expect(inserts).toHaveLength(1);
    expect(inserts[0].categoryId).toBe(88);
  });

  // -------------------------------------------------------------------------
  // First matching category wins when multiple present
  // -------------------------------------------------------------------------

  it("uses the first category whose name contains 'ອັດຕາກິນ' when multiple categories exist", async () => {
    const categories = [
      { id: 1, categoryName: "ທ່ອງທ່ຽວ" },                    // no match
      { id: 77, categoryName: "ອັດຕາກິນຊ່ວຍພະນັກງານ" },       // first match
      { id: 78, categoryName: "ອັດຕາກິນຂອງພະນັກງານ" },        // second match
    ];

    queueDomestic({ categories });

    await generatePerDiemExpenses(10);

    const inserts = state.insertedValues as Array<{ categoryId: number | null }>;
    expect(inserts[0].categoryId).toBe(77);
  });

  // -------------------------------------------------------------------------
  // No matching category → categoryId stays null (not an error)
  // -------------------------------------------------------------------------

  it("generates nothing when no budget category name contains 'ອັດຕາກິນ' (plan is source of truth)", async () => {
    const unrelatedCategories = [
      { id: 10, categoryName: "ທ່ອງທ່ຽວ" },
      { id: 11, categoryName: "ທີ່ພັກ" },
    ];

    queueDomestic({ categories: unrelatedCategories });

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(0);
    expect(state.insertCallCount).toBe(0);
    expect(state.insertedValues).toBeNull();
  });

  it("generates nothing when the trip has no budget categories at all", async () => {
    queueDomestic({ categories: [] });

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(0);
    expect(state.insertedValues).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Smoke-check: correct expense fields are populated alongside categoryId
  // -------------------------------------------------------------------------

  it("populates tripId, amountLak, currency, and isAutoGenerated on the inserted row", async () => {
    queueDomestic({
      categories: [{ id: 55, categoryName: "ອັດຕາກິນຊ່ວຍພະນັກງານ" }],
      levelRow: makeLevelRow({ perDiemRate: 200_000 }),
    });

    await generatePerDiemExpenses(10);

    const inserts = state.insertedValues as Array<Record<string, unknown>>;
    const row = inserts[0];

    expect(row.tripId).toBe(10);
    expect(row.currency).toBe("LAK");
    expect(row.amountLak).toBeGreaterThan(0);
    expect(row.isAutoGenerated).toBe(true);
    expect(row.categoryId).toBe(55);
  });

  // -------------------------------------------------------------------------
  // Per-person attribution: each traveller's per-diem goes to THEIR own
  // budget row (sub-item = name), not all onto the first row.
  // -------------------------------------------------------------------------

  it("attributes each participant's per-diem to their own per-person budget row by name", async () => {
    const tripRow = makeTripRow({
      participants: [
        { userId: 1, userName: "ທ. ສົມສັກ", role: "EMPLOYEE", accommodationRate: 0 },
        { userId: 2, userName: "ນ. ມະນີ", role: "EMPLOYEE", accommodationRate: 0 },
      ],
    });
    state.selectQueue = [
      [tripRow],
      // Two per-diem rows — one per traveller. The female row carries the
      // " · 70%" marker which must be stripped before matching.
      [
        { id: 100, categoryName: "ອັດຕາກິນ", subItem: "ທ. ສົມສັກ" },
        { id: 101, categoryName: "ອັດຕາກິນ", subItem: "ນ. ມະນີ · 70%" },
      ],
      [
        makeUserRow({ id: 1, fullName: "ທ. ສົມສັກ", gender: "MALE" }),
        makeUserRow({ id: 2, fullName: "ນ. ມະນີ", gender: "FEMALE" }),
      ],
      [makeLevelRow()],
      [],
    ];

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(2);
    const inserts = state.insertedValues as Array<{
      participantUserId: number | null;
      categoryId: number | null;
    }>;
    const byUser = new Map(inserts.map((r) => [r.participantUserId, r.categoryId]));
    expect(byUser.get(1)).toBe(100);
    expect(byUser.get(2)).toBe(101);
  });

  it("skips a participant whose named per-diem row was deleted from the plan", async () => {
    state.selectQueue = [
      [makeTripRow()],
      // Only NAMED per-diem rows, none matching the participant — their own
      // row was deleted from the plan, so they get no auto per-diem.
      [
        { id: 200, categoryName: "ອັດຕາກິນ", subItem: "Someone Else" },
        { id: 201, categoryName: "ອັດຕາກິນ", subItem: "Another Person" },
      ],
      [makeUserRow()],
      [makeLevelRow()],
      [],
    ];

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(0);
    expect(state.insertedValues).toBeNull();
  });

  it("falls back to the unnamed (legacy) row ONLY when no named rows exist", async () => {
    state.selectQueue = [
      [makeTripRow()],
      // Unnamed-only legacy plan: the single unnamed row covers everyone.
      [{ id: 200, categoryName: "ອັດຕາກິນ", subItem: null }],
      [makeUserRow()],
      [makeLevelRow()],
      [],
    ];

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(1);
    const inserts = state.insertedValues as Array<{ categoryId: number | null }>;
    expect(inserts[0].categoryId).toBe(200);
  });

  it("skips a traveller without a named row even when a stale unnamed row exists alongside named rows", async () => {
    // Mixed plan: named rows are present, so they are the roster — the
    // participant (ທ. ສົມສັກ) has no named row (deleted), and the lingering
    // unnamed legacy row must NOT resurrect their per-diem.
    state.selectQueue = [
      [makeTripRow()],
      [
        { id: 200, categoryName: "ອັດຕາກິນ", subItem: null },
        { id: 201, categoryName: "ອັດຕາກິນ", subItem: "Another Person" },
      ],
      [makeUserRow()],
      [makeLevelRow()],
      [],
    ];

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(0);
    expect(state.insertedValues).toBeNull();
  });

  it("still generates for a traveller WITH a named row when a stale unnamed row exists", async () => {
    state.selectQueue = [
      [makeTripRow()],
      [
        { id: 200, categoryName: "ອັດຕາກິນ", subItem: null },
        { id: 201, categoryName: "ອັດຕາກິນ", subItem: "ທ. ສົມສັກ" },
      ],
      [makeUserRow()],
      [makeLevelRow()],
      [],
    ];

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(1);
    const inserts = state.insertedValues as Array<{ categoryId: number | null }>;
    // Attributed to the traveller's OWN named row, not the unnamed one.
    expect(inserts[0].categoryId).toBe(201);
  });

  // -------------------------------------------------------------------------
  // Early-exit paths (no category-lookup side-effects)
  // -------------------------------------------------------------------------

  it("returns 0 without touching the DB beyond the trip row when perDiemEnabled is false", async () => {
    state.selectQueue = [[makeTripRow({ perDiemEnabled: false })]];

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(0);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 0 without inserting when the trip has no participants", async () => {
    state.selectQueue = [[makeTripRow({ participants: [] })]];

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(0);
    expect(state.insertCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Vientiane Capital domestic trips generate no per-diem (advance cash only)
  // -------------------------------------------------------------------------

  it("returns 0 and inserts nothing for a domestic Vientiane Capital trip", async () => {
    // Only the trip row is queued; the early return must fire before any
    // category/user/level lookups, so no other selects are consumed.
    state.selectQueue = [
      [makeTripRow({ destination: "ນະຄອນຫຼວງວຽງຈັນ" })],
    ];

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(0);
    expect(state.insertCallCount).toBe(0);
  });

  it("skips per-diem for a Vientiane Capital trip even with surrounding whitespace", async () => {
    state.selectQueue = [
      [makeTripRow({ destination: "  ນະຄອນຫຼວງວຽງຈັນ  " })],
    ];

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(0);
    expect(state.insertCallCount).toBe(0);
  });

  it("still generates per-diem for a non-Vientiane domestic trip", async () => {
    queueDomestic({
      tripRow: makeTripRow({ destination: "ຫຼວງພະບາງ" }),
      categories: [{ id: 55, categoryName: "ອັດຕາກິນຊ່ວຍພະນັກງານ" }],
    });

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(1);
    expect(state.insertCallCount).toBe(1);
  });

  it("still generates per-diem for an overseas trip (Vientiane guard does not fire)", async () => {
    // getCountryCode is mocked to null here, so generation follows the domestic
    // compute path; the assertion's point is that the new Vientiane Capital
    // guard never trips for a non-Vientiane (overseas) destination string.
    queueDomestic({
      tripRow: makeTripRow({ destination: "ໄທ (Thailand)" }),
      categories: [{ id: 55, categoryName: "ອັດຕາກິນຊ່ວຍພະນັກງານ" }],
    });

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(1);
    expect(state.insertCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // Idempotency guard: participants already covered are skipped
  // -------------------------------------------------------------------------

  it("skips a participant that already has an auto-generated per-diem row (insertCallCount stays 0)", async () => {
    queueDomestic({
      categories: [{ id: 55, categoryName: "ອັດຕາກິນຊ່ວຍພະນັກງານ" }],
      existingRows: [{ participantUserId: 1 }],
    });

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(0);
    expect(state.insertCallCount).toBe(0);
  });

  it("inserts only the uncovered participant when one already has a row and one does not", async () => {
    const tripRow = makeTripRow({
      participants: [
        { userId: 1, userName: "ທ. ສົມສັກ", role: "EMPLOYEE", accommodationRate: 0 },
        { userId: 2, userName: "ທ. ວິໄລ", role: "EMPLOYEE", accommodationRate: 0 },
      ],
    });

    state.selectQueue = [
      [tripRow],
      [{ id: 55, categoryName: "ອັດຕາກິນຊ່ວຍພະນັກງານ" }],
      [makeUserRow({ id: 1 }), makeUserRow({ id: 2, employeeLevelId: 11 })],
      [makeLevelRow({ id: 11 })],
      [{ participantUserId: 1 }],
    ];

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(1);
    expect(state.insertCallCount).toBe(1);

    const inserts = state.insertedValues as Array<{ participantUserId: number | null }>;
    expect(inserts).toHaveLength(1);
    expect(inserts[0].participantUserId).toBe(2);
  });

  // -------------------------------------------------------------------------
  // Guest participant idempotency
  // External guests have userId = null, so existingParticipantIds (a Set<number>)
  // can never match them. A dedicated flag tracks whether any null row exists.
  // -------------------------------------------------------------------------

  it("generates a per-diem row for a guest participant when no existing null row is present", async () => {
    const guestTrip = makeTripRow({
      participants: [
        { userId: null, userName: "ທ. ແຂກ", role: "EMPLOYEE", accommodationRate: 0, perDiemRate: 150_000, levelNumber: 3 },
      ],
    });
    // Guest trip: userIds is empty → no usersTable or employeeLevelsTable select;
    // queue slots are: trip, categories, existingRows.
    state.selectQueue = [
      [guestTrip],
      [{ id: 55, categoryName: "ອັດຕາກິນຊ່ວຍພະນັກງານ" }],
      [], // existingRows — no prior auto-generated row
    ];

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(1);
    expect(state.insertCallCount).toBe(1);

    const inserts = state.insertedValues as Array<{ participantUserId: number | null }>;
    expect(inserts).toHaveLength(1);
    expect(inserts[0].participantUserId).toBeNull();
  });

  it("skips a guest participant when an existing auto-generated row with participantUserId = null is present", async () => {
    const guestTrip = makeTripRow({
      participants: [
        { userId: null, userName: "ທ. ແຂກ", role: "EMPLOYEE", accommodationRate: 0, perDiemRate: 150_000, levelNumber: 3 },
      ],
    });
    state.selectQueue = [
      [guestTrip],
      [{ id: 55, categoryName: "ອັດຕາກິນຊ່ວຍພະນັກງານ" }],
      [{ participantUserId: null }], // existing guest row → guard should fire
    ];

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(0);
    expect(state.insertCallCount).toBe(0);
  });

  it("skips all guests but still generates for uncovered employees when a null existing row is present", async () => {
    const mixedTrip = makeTripRow({
      participants: [
        { userId: 1, userName: "ທ. ສົມສັກ", role: "EMPLOYEE", accommodationRate: 0 },
        { userId: null, userName: "ທ. ແຂກ", role: "EMPLOYEE", accommodationRate: 0, perDiemRate: 150_000, levelNumber: 3 },
      ],
    });
    // userId=1 is present → usersTable + employeeLevelsTable selects fire.
    // Queue: trip, categories, users, levels, existingRows.
    state.selectQueue = [
      [mixedTrip],
      [{ id: 55, categoryName: "ອັດຕາກິນຊ່ວຍພະນັກງານ" }],
      [makeUserRow({ id: 1 })],
      [makeLevelRow({ id: 11 })],
      [{ participantUserId: null }], // guest already covered; employee (userId=1) is NOT in the set
    ];

    const count = await generatePerDiemExpenses(10);

    expect(count).toBe(1);
    expect(state.insertCallCount).toBe(1);

    const inserts = state.insertedValues as Array<{ participantUserId: number | null }>;
    expect(inserts).toHaveLength(1);
    expect(inserts[0].participantUserId).toBe(1); // only the employee was inserted
  });
});

// ---------------------------------------------------------------------------
// deletePerDiemExpenses() tests
// ---------------------------------------------------------------------------

describe("deletePerDiemExpenses()", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectQueue = [];
    state.insertedValues = null;
    state.insertCallCount = 0;
    state.deleteCallCount = 0;
    state.deleteWhereArgs = null;
  });

  it("issues exactly one DELETE scoped to the correct tripId and isAutoGenerated=true", async () => {
    await deletePerDiemExpenses(42);

    expect(state.deleteCallCount).toBe(1);

    const eqCalls = ormMocks.eq.mock.calls;
    const eqSecondArgs = eqCalls.map((call) => call[1]);
    expect(eqSecondArgs).toContain(42);
    expect(eqSecondArgs).toContain(true);

    expect(ormMocks.and).toHaveBeenCalledTimes(1);
  });

  it("scopes the DELETE to the per-diem remark so pre-trip rows are preserved", async () => {
    await deletePerDiemExpenses(42);

    const eqCalls = ormMocks.eq.mock.calls;
    const eqSecondArgs = eqCalls.map((call) => call[1]);
    expect(eqSecondArgs).toContain(PER_DIEM_REMARK);
  });

  it("does not error and still issues a DELETE when no matching rows exist", async () => {
    await expect(deletePerDiemExpenses(999)).resolves.toBeUndefined();

    expect(state.deleteCallCount).toBe(1);

    const eqCalls = ormMocks.eq.mock.calls;
    const eqSecondArgs = eqCalls.map((call) => call[1]);
    expect(eqSecondArgs).toContain(999);
    expect(eqSecondArgs).toContain(true);
  });

  it("accepts a custom executor and routes the DELETE through it", async () => {
    let customDeleteCalled = false;
    const customExecutor = {
      select: (() => {}) as unknown,
      insert: (() => {}) as unknown,
      delete: (_table: unknown) => ({
        where: (..._args: unknown[]) => {
          customDeleteCalled = true;
          return Promise.resolve();
        },
      }),
    } as unknown as Parameters<typeof deletePerDiemExpenses>[1];

    await deletePerDiemExpenses(7, customExecutor);

    expect(customDeleteCalled).toBe(true);
    expect(state.deleteCallCount).toBe(0);
  });
});
