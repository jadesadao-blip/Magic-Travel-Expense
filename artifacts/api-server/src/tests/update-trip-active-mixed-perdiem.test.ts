/**
 * Integration test: editing an ACTIVE trip with a mixed participant array
 * (regular employee + external guest) regenerates per-diem rows with the
 * correct amounts for each traveler.
 *
 * Covers the post-update regeneration block in PATCH /api/trips/:tripId:
 *   if (isPlanMutation && updated.status === "ACTIVE") {
 *     await deletePerDiemExpenses(updated.id);
 *     await generatePerDiemExpenses(updated.id);
 *   }
 *
 * The real deletePerDiemExpenses / generatePerDiemExpenses
 * (src/lib/perDiemExpenseGenerator.ts) run against the DB mock — they are NOT
 * stubbed — so this proves the regenerated auto per-diem rows pick up every
 * participant's preserved level/rate correctly after an edit.
 *
 * What is verified:
 *  - Domestic trip: employee gets level.perDiemRate × inclusive days (LAK);
 *    guest gets participant.perDiemRate × inclusive days (LAK).
 *  - Overseas trip: employee gets overseas allowance mealRate × inclusive days
 *    (USD, converted to LAK at the trip exchange rate); guest keeps their
 *    manual LAK rate (not overridden by the overseas lookup).
 *  - Meals use INCLUSIVE days (start–end inclusive, e.g. Jul 1–4 = 4 days).
 *    Lodging uses NIGHTS (days − 1 = 3) in the budget-category allocation;
 *    we assert meals ≠ rate × nights to guard against an off-by-one regression.
 *  - deletePerDiemExpenses always fires BEFORE generatePerDiemExpenses
 *    (call-sequence capture asserts the order).
 *  - Both rows are inserted in one batch after a single delete cycle.
 *  - A participants-only PATCH (no plan field) does NOT trigger regeneration.
 *
 * A plan field (tripName or destination) is sent alongside participants to set
 * isPlanMutation, because a participants-only PATCH does not trigger
 * regeneration.
 *
 * All DB interactions are stubbed — no real Postgres calls are made. The
 * dailyExpensesTable insert from the generator is captured for assertions.
 *
 * DB call sequence for PATCH /api/trips/:tripId (ACTIVE + plan edit):
 *   select #1  → loadTripWithOwner (tripsTable innerJoin usersTable)
 *   update #1  → tripsTable UPDATE … RETURNING (echoes .set() values)
 *   delete #1  → deletePerDiemExpenses (dailyExpensesTable DELETE)
 *   select #2  → generatePerDiemExpenses: tripsTable by id (.limit(1))
 *   select #3  → generatePerDiemExpenses: budgetCategoriesTable (per-diem cat)
 *   select #4a → generatePerDiemExpenses: usersTable (Promise.all branch)
 *   select #4b → generatePerDiemExpenses: overseasAllowancesTable (Promise.all)
 *   select #5  → generatePerDiemExpenses: employeeLevelsTable
 *   select #6  → generatePerDiemExpenses: dailyExpensesTable (existing rows)
 *   insert #1  → generatePerDiemExpenses: dailyExpensesTable (new per-diem rows)
 *   select #7  → budgetCategoriesTable (categories for the response .orderBy())
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import { VIENTIANE_CAPITAL } from "../constants/destinations";
import { assertPerDiemFixtureWillGenerate } from "./helpers/perDiemFixtureGuard";

// ---------------------------------------------------------------------------
// Hoisted shared state
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: {
    id: 1,
    role: "EMPLOYEE" as string,
    clerkUserId: "test_clerk_user",
    fullName: "Trip Owner",
    email: null as string | null,
  },

  // loadTripWithOwner (innerJoin path)
  tripWithOwner: null as null | { trip: Record<string, unknown>; ownerName: string },

  // Returned from tripsTable UPDATE … RETURNING; mock merges .set() values on top.
  updatedTripRow: null as null | Record<string, unknown>,

  // Re-read by generatePerDiemExpenses after the update.
  generatorTripRow: null as null | Record<string, unknown>,

  // Per-diem budget category rows.
  categoryRows: [] as Record<string, unknown>[],

  // User rows (looked up by userId[] for employee participants).
  userRows: [] as Record<string, unknown>[],

  // Employee-level rows (looked up by employeeLevelId[]).
  levelRows: [] as Record<string, unknown>[],

  // Overseas allowance rows (empty → domestic trip).
  overseasRows: [] as Record<string, unknown>[],

  // Ordered record of which table operations fired and in what order.
  // Entries: "delete:dailyExpensesTable" | "insert:dailyExpensesTable"
  callSequence: [] as string[],

  // Captures from the DB mock.
  insertedPerDiem: null as Record<string, unknown>[] | null,
}));

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock("pino-http", () => ({
  default: () => (req: any, _res: any, next: any) => {
    req.log = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
    next();
  },
}));

vi.mock("../lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: () => ({ userId: "test_clerk_user" }),
  clerkClient: {},
}));

vi.mock("../lib/auth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.appUser = { ...state.requestingUser };
    next();
  },
  canSeeAllTrips: (user: any) =>
    user.role === "PRESIDENT" || user.role === "FINANCE",
  isSuperAdmin: (user: any) => user.role === "SUPER_ADMIN",
  canManageAllTrips: (user: any) =>
    user.role === "ADMIN" || user.role === "SUPER_ADMIN",
}));

vi.mock("../lib/tripData", () => ({
  buildParticipantUserIdResolver: () => () => null,
  budgetByTrips: async (tripIds: number[]) => {
    const map = new Map<number, number>();
    for (const id of tripIds) map.set(id, 0);
    return map;
  },
  spentByTrips: async (tripIds: number[]) => {
    const map = new Map<number, number>();
    for (const id of tripIds) map.set(id, 0);
    return map;
  },
  spentByCategories: async () => new Map<number, number>(),
  serializeTrip: (trip: any, ownerName: string, totalBudget: number, totalSpent: number) => ({
    id: trip.id,
    tripName: trip.tripName,
    destination: trip.destination,
    startDate: trip.startDate,
    endDate: trip.endDate,
    baseCurrency: trip.baseCurrency,
    status: trip.status,
    ownerId: trip.ownerId,
    ownerName,
    totalBudget,
    totalSpent,
    exchangeRates: trip.exchangeRates ?? [],
    createdAt: trip.createdAt,
    planEdited: trip.planEdited ?? false,
    participants: trip.participants ?? undefined,
  }),
  serializeCategory: (cat: any, spent: number) => ({
    id: cat.id,
    tripId: cat.tripId,
    categoryName: cat.categoryName,
    subItem: cat.subItem ?? null,
    currency: cat.currency ?? "LAK",
    allocatedAmount: cat.allocatedAmount ?? 0,
    allocatedAmountLak: cat.allocatedAmount ?? 0,
    spentAmount: spent,
    remaining: (cat.allocatedAmount ?? 0) - spent,
  }),
  serializeExpense: vi.fn(),
  attachmentsByExpenses: async () => new Map(),
}));

// Drizzle DB mock. select() dispatches by table.__name:
//   tripsTable  + innerJoin → loadTripWithOwner
//   tripsTable  + where     → generatePerDiemExpenses trip re-read (.limit(1))
//   budgetCategoriesTable   → per-diem category (.where) / response (.orderBy)
//   usersTable              → employee user rows (inArray lookup)
//   employeeLevelsTable     → employee level rows (inArray lookup)
//   overseasAllowancesTable → empty (domestic) or configured rows (overseas)
//   dailyExpensesTable      → existing auto rows (idempotency check)
//
// .where() returns a thenable that also exposes .limit() and .orderBy() so the
// generator's `.limit(1)` and the route's `.orderBy()` both resolve correctly.
function makeWhereResult(result: unknown[]) {
  const p = Promise.resolve(result);
  return Object.assign(p, {
    limit: (_n: number) => Promise.resolve(result),
    orderBy: () => Promise.resolve(result),
  });
}

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (table: any) {
          const name = table?.__name as string | undefined;
          return {
            innerJoin: function () {
              return {
                where: function () {
                  return Promise.resolve(
                    state.tripWithOwner ? [state.tripWithOwner] : [],
                  );
                },
              };
            },
            where: function () {
              switch (name) {
                case "tripsTable":
                  return makeWhereResult(
                    state.generatorTripRow ? [state.generatorTripRow] : [],
                  );
                case "budgetCategoriesTable":
                  return makeWhereResult(state.categoryRows);
                case "usersTable":
                  return makeWhereResult(state.userRows);
                case "employeeLevelsTable":
                  return makeWhereResult(state.levelRows);
                case "overseasAllowancesTable":
                  return makeWhereResult(state.overseasRows);
                case "dailyExpensesTable":
                  return makeWhereResult([]);
                default:
                  return makeWhereResult([]);
              }
            },
          };
        },
      };
    },

    update: function (_table: unknown) {
      return {
        set: function (values: Record<string, unknown>) {
          return {
            where: function () {
              return {
                returning: function () {
                  const base = state.updatedTripRow ?? {};
                  return Promise.resolve([{ ...base, ...values }]);
                },
              };
            },
          };
        },
      };
    },

    delete: function (table: any) {
      return {
        where: function () {
          if (table?.__name === "dailyExpensesTable") {
            state.callSequence.push("delete:dailyExpensesTable");
          }
          return Promise.resolve();
        },
      };
    },

    insert: function (table: any) {
      return {
        values: function (vals: Record<string, unknown>[]) {
          if (table?.__name === "dailyExpensesTable") {
            state.callSequence.push("insert:dailyExpensesTable");
            state.insertedPerDiem = vals;
          }
          // addParticipantViewers chains .onConflictDoNothing() on the
          // tripCollaborators insert; per-diem inserts await values() directly.
          // Return a thenable that also carries onConflictDoNothing so both work.
          const p = Promise.resolve() as Promise<void> & {
            onConflictDoNothing: () => Promise<void>;
          };
          p.onConflictDoNothing = () => Promise.resolve();
          return p;
        },
      };
    },

    transaction: async function (callback: (tx: unknown) => Promise<unknown>) {
      const self = this as any;
      const tx = {
        execute: function () {
          return Promise.resolve({ rows: [{ acquired: true }] });
        },
        update: (t: unknown) => self.update(t),
        select: (f?: unknown) => self.select(f),
        delete: (t: unknown) => self.delete(t),
        insert: (t: unknown) => self.insert(t),
      };
      return callback(tx);
    },
  },

  tripsTable: { __name: "tripsTable" },
  budgetCategoriesTable: { __name: "budgetCategoriesTable" },
  activitiesTable: {},
  dailyExpensesTable: { __name: "dailyExpensesTable" },
  attachmentsTable: { __name: "attachmentsTable" },
  usersTable: { __name: "usersTable" },
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashRecordsTable: { __name: "advanceCashRecordsTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  perDiemRecordsTable: { __name: "perDiemRecordsTable" },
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
// Import app AFTER all mocks
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

// Trip: 4 days inclusive (Jul 1–4, 2025).
//   Meals  = inclusive days = 4  (what the per-diem generator uses)
//   Nights = days − 1       = 3  (what lodging budget allocation uses)
const START_DATE = "2025-07-01";
const END_DATE = "2025-07-04";
const INCLUSIVE_DAYS = 4; // Jul 1, Jul 2, Jul 3, Jul 4
const NIGHTS = INCLUSIVE_DAYS - 1; // 3 — used for lodging budget allocation

// Regular employee linked to a user account. The generator looks up their
// perDiemRate from employeeLevelsTable (not from the participant record).
const EMPLOYEE_PARTICIPANT = {
  userId: 7,
  userName: "Regular Employee",
  role: "TRAVELER",
  accommodationRate: 250000,
  levelNumber: 3,
  perDiemRate: null,
  isExternalGuest: false,
};

// Employee's DB user row — points to their level.
const EMPLOYEE_USER_ROW = {
  id: 7,
  fullName: "Regular Employee",
  employeeLevelId: 13, // level ID for L3
  gender: "MALE",
};

// Employee's level row — carries the domestic perDiemRate used by the generator.
const EMPLOYEE_LEVEL_RATE = 150000; // LAK/day
const EMPLOYEE_LEVEL_ROW = {
  id: 13,
  levelName: "Officer",
  levelNumber: 3,
  perDiemRate: EMPLOYEE_LEVEL_RATE,
  accommodationRate: 250000,
};

// External guest: no userId, manual LAK perDiemRate, levelNumber null.
const GUEST_PARTICIPANT = {
  userId: null,
  userName: "Consultant",
  role: "GUEST",
  accommodationRate: 300000,
  levelNumber: null,
  perDiemRate: 175000,
  isExternalGuest: true,
};
const GUEST_DAILY_RATE = 175000; // LAK/day

// Overseas-trip constants.
const USD_RATE = 21000; // 1 USD = 21,000 LAK
const OVERSEAS_MEAL_RATE_USD = 50; // USD/day for level 3

const PER_DIEM_CATEGORY_NAME = "ອັດຕາກິນ";

function makeBaseTrip(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    ownerId: 1,
    tripName: "Field Visit",
    destination: "ຫຼວງພະບາງ",
    startDate: START_DATE,
    endDate: END_DATE,
    baseCurrency: "LAK",
    status: "ACTIVE",
    perDiemEnabled: true,
    exchangeRates: [],
    participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT],
    createdAt: "2025-06-01T00:00:00Z",
    ...overrides,
  };
}

const PATCH_ROUTE = "/api/trips/10";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("PATCH /api/trips/:tripId — per-diem regeneration for ACTIVE trip with mixed participants", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.callSequence = [];
    state.insertedPerDiem = null;
    state.overseasRows = [];

    state.categoryRows = [
      {
        id: 1,
        tripId: 10,
        categoryName: PER_DIEM_CATEGORY_NAME,
        subItem: null,
        currency: "LAK",
        allocatedAmount: 0,
      },
    ];
    state.userRows = [EMPLOYEE_USER_ROW];
    state.levelRows = [EMPLOYEE_LEVEL_ROW];
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "Trip Owner",
      email: null,
    };
  });

  // -------------------------------------------------------------------------
  // Fixture sanity guard — prevents silent test rot
  // -------------------------------------------------------------------------

  // The per-diem generator early-returns (generates ZERO rows) for several
  // conditions: perDiemEnabled false, Vientiane Capital destination, empty
  // participants, or a non-positive day span. If the base fixture ever drifted
  // into any of those states, every "regeneration" test below would stop
  // exercising the insert path — yet many could still pass trivially against an
  // empty result. This guard fails loudly the moment that happens, so the
  // regeneration assertions in this file always run against real generated rows.
  it("guard: base fixture does NOT trip any generator early-return branch", () => {
    assertPerDiemFixtureWillGenerate(makeBaseTrip());
  });

  // -------------------------------------------------------------------------
  // Operation ordering
  // -------------------------------------------------------------------------

  it("delete fires before insert — stale rows cleared before new ones are generated", async () => {
    const tripRow = makeBaseTrip();
    state.tripWithOwner = { trip: tripRow, ownerName: "Trip Owner" };
    state.updatedTripRow = tripRow;
    state.generatorTripRow = { ...tripRow };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ tripName: "Field Visit (Edited)", participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT] });

    expect(res.status).toBe(200);

    // Strict ordering: delete must precede insert.
    expect(state.callSequence).toEqual([
      "delete:dailyExpensesTable",
      "insert:dailyExpensesTable",
    ]);
  });

  // -------------------------------------------------------------------------
  // Domestic trip (LAK) — employee + manual-rate guest
  // -------------------------------------------------------------------------

  it("domestic: generates one per-diem row per participant (employee + guest)", async () => {
    const tripRow = makeBaseTrip();
    state.tripWithOwner = { trip: tripRow, ownerName: "Trip Owner" };
    state.updatedTripRow = tripRow;
    state.generatorTripRow = { ...tripRow };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ tripName: "Field Visit (Edited)", participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT] });

    expect(res.status).toBe(200);
    expect(state.insertedPerDiem).toHaveLength(2);
  });

  it("domestic: employee per-diem uses level rate × inclusive meal days (not nights)", async () => {
    const tripRow = makeBaseTrip();
    state.tripWithOwner = { trip: tripRow, ownerName: "Trip Owner" };
    state.updatedTripRow = tripRow;
    state.generatorTripRow = { ...tripRow };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ tripName: "Field Visit (Edited)", participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT] });

    expect(res.status).toBe(200);

    const employeeRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === EMPLOYEE_PARTICIPANT.userId,
    );
    expect(employeeRow).toBeDefined();

    // Meals use INCLUSIVE days (Jul 1–4 = 4).
    // Lodging uses NIGHTS (Jul 1–4 = 3 nights); the generator must NOT use nights
    // for meals — we guard this by asserting the amount ≠ rate × nights.
    expect(employeeRow!.currency).toBe("LAK");
    expect(employeeRow!.amountPaid).toBe(EMPLOYEE_LEVEL_RATE * INCLUSIVE_DAYS); // 600 000
    expect(employeeRow!.amountPaid).not.toBe(EMPLOYEE_LEVEL_RATE * NIGHTS);     // ≠ 450 000
    expect(employeeRow!.amountLak).toBe(EMPLOYEE_LEVEL_RATE * INCLUSIVE_DAYS);
    expect(employeeRow!.exchangeRate).toBe(1);
    expect(employeeRow!.isAutoGenerated).toBe(true);
    expect(employeeRow!.amountPaid as number).toBeGreaterThan(0);
  });

  it("domestic: guest per-diem uses carried perDiemRate × inclusive meal days (not nights)", async () => {
    const tripRow = makeBaseTrip();
    state.tripWithOwner = { trip: tripRow, ownerName: "Trip Owner" };
    state.updatedTripRow = tripRow;
    state.generatorTripRow = { ...tripRow };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ tripName: "Field Visit (Edited)", participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT] });

    expect(res.status).toBe(200);

    const guestRow = state.insertedPerDiem!.find((r) => r.participantUserId === null);
    expect(guestRow).toBeDefined();

    // Meals: inclusive days = 4.  Lodging (budget category): nights = 3.
    // Assert the meal row uses inclusive days, not nights.
    expect(guestRow!.currency).toBe("LAK");
    expect(guestRow!.amountPaid).toBe(GUEST_DAILY_RATE * INCLUSIVE_DAYS); // 700 000
    expect(guestRow!.amountPaid).not.toBe(GUEST_DAILY_RATE * NIGHTS);     // ≠ 525 000
    expect(guestRow!.amountLak).toBe(GUEST_DAILY_RATE * INCLUSIVE_DAYS);
    expect(guestRow!.exchangeRate).toBe(1);
    expect(guestRow!.isAutoGenerated).toBe(true);
    expect(guestRow!.amountPaid as number).toBeGreaterThan(0);
  });

  it("domestic: employee per-diem uses level rate from DB — not participant-record levelNumber", async () => {
    // A different rate in the DB proves the generator resolves via the
    // DB user→level chain, not via a shortcut off the participant row.
    state.levelRows = [{ ...EMPLOYEE_LEVEL_ROW, perDiemRate: 200000 }];

    const tripRow = makeBaseTrip();
    state.tripWithOwner = { trip: tripRow, ownerName: "Trip Owner" };
    state.updatedTripRow = tripRow;
    state.generatorTripRow = { ...tripRow };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ tripName: "Field Visit (Edited)", participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT] });

    expect(res.status).toBe(200);

    const employeeRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === EMPLOYEE_PARTICIPANT.userId,
    );
    expect(employeeRow!.amountPaid).toBe(200000 * INCLUSIVE_DAYS);
    expect(employeeRow!.amountPaid).not.toBe(EMPLOYEE_LEVEL_RATE * INCLUSIVE_DAYS);
  });

  // -------------------------------------------------------------------------
  // Overseas trip (USD employee + manual LAK guest)
  // -------------------------------------------------------------------------

  it("overseas: employee gets USD overseas allowance rate × days; guest keeps manual LAK rate", async () => {
    const overseasTrip = makeBaseTrip({
      destination: "ໄທ (Thailand)",
      exchangeRates: [{ currency: "USD", rate: USD_RATE }],
    });
    state.tripWithOwner = { trip: overseasTrip, ownerName: "Trip Owner" };
    state.updatedTripRow = overseasTrip;
    state.generatorTripRow = { ...overseasTrip };
    // Overseas allowance for level 3: 50 USD/day meal rate.
    state.overseasRows = [
      { id: 1, countryCode: "TH", level: 3, mealRate: OVERSEAS_MEAL_RATE_USD },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({
        destination: "ໄທ (Thailand)",
        participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT],
      });

    expect(res.status).toBe(200);
    expect(state.insertedPerDiem).toHaveLength(2);

    // Employee → overseas USD per-diem.
    const employeeRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === EMPLOYEE_PARTICIPANT.userId,
    );
    expect(employeeRow).toBeDefined();
    expect(employeeRow!.currency).toBe("USD");
    expect(employeeRow!.amountPaid).toBe(OVERSEAS_MEAL_RATE_USD * INCLUSIVE_DAYS); // 200 USD
    expect(employeeRow!.amountLak).toBe(OVERSEAS_MEAL_RATE_USD * INCLUSIVE_DAYS * USD_RATE); // 200 × 21 000
    expect(employeeRow!.exchangeRate).toBe(USD_RATE);
    expect(employeeRow!.isAutoGenerated).toBe(true);
    expect(employeeRow!.amountPaid as number).toBeGreaterThan(0);

    // Guest → manual LAK rate unchanged; overseas lookup does not override it.
    const guestRow = state.insertedPerDiem!.find((r) => r.participantUserId === null);
    expect(guestRow).toBeDefined();
    expect(guestRow!.currency).toBe("LAK");
    expect(guestRow!.amountPaid).toBe(GUEST_DAILY_RATE * INCLUSIVE_DAYS); // 700 000 LAK
    expect(guestRow!.amountPaid as number).toBeGreaterThan(0);
  });

  it("overseas: employee whose level has no overseas allowance row is silently skipped; other participants still get rows", async () => {
    // Set up a second employee whose level IS fully resolved (user row + level row
    // both present), but whose levelNumber (7) has NO entry in overseasAllowancesTable.
    //
    // Generator flow for this employee on an overseas trip:
    //   1. level    = levelMap.get(17)          → { levelNumber: 7, perDiemRate: 0 }
    //   2. levelNumber                          → 7
    //   3. overseas = hasOverseas && 7 > 0
    //                ? overseasByLevel.get(7)  → undefined  (no TH row for level 7)
    //                : null                    → undefined (falsy)
    //   4. if (overseas)        → false   (no overseas allowance row for this level)
    //   5. else if (level)      → true    (level row was resolved)
    //      calculatePerDiem({ tripType: "domestic", mealRateLak: 0 })
    //                          → totalAmount = 0 * days = 0
    //   6. amountPaid = 0 → `if (amountPaid <= 0) continue` guard fires → SKIP
    //
    // The domestic perDiemRate of 0 on the level row is intentional: it models an
    // employee whose level has no configured overseas allowance AND no domestic
    // rate, so the generator silently produces $0 and skips them.
    const SECOND_EMPLOYEE = {
      userId: 8,
      userName: "No-Allowance Employee",
      role: "TRAVELER",
      accommodationRate: 200000,
      levelNumber: 7,
      perDiemRate: null,
      isExternalGuest: false,
    };
    const SECOND_EMPLOYEE_USER_ROW = {
      id: 8,
      fullName: "No-Allowance Employee",
      employeeLevelId: 17, // resolved in levelMap → level row with levelNumber 7
      gender: "MALE",
    };
    // Level row for id 17: levelNumber 7, perDiemRate 0.
    // This is the key fixture: level resolves, but overseas lookup misses (no TH
    // row for level 7) and the domestic fall-through also yields 0.
    const SECOND_EMPLOYEE_LEVEL_ROW = {
      id: 17,
      levelName: "Senior Director",
      levelNumber: 7,
      perDiemRate: 0, // no domestic rate configured → amountPaid = 0 × days = 0
      accommodationRate: 0,
    };

    const overseasTrip = makeBaseTrip({
      destination: "ໄທ (Thailand)",
      exchangeRates: [{ currency: "USD", rate: USD_RATE }],
      participants: [EMPLOYEE_PARTICIPANT, SECOND_EMPLOYEE, GUEST_PARTICIPANT],
    });
    state.tripWithOwner = { trip: overseasTrip, ownerName: "Trip Owner" };
    state.updatedTripRow = overseasTrip;
    state.generatorTripRow = { ...overseasTrip };

    // Both employees have user rows; both level rows are present in levelRows so
    // the generator fully resolves each employee's level — proving the skip is
    // caused by the missing overseas allowance row, not missing level resolution.
    state.userRows = [EMPLOYEE_USER_ROW, SECOND_EMPLOYEE_USER_ROW];
    state.levelRows = [EMPLOYEE_LEVEL_ROW, SECOND_EMPLOYEE_LEVEL_ROW];

    // Overseas allowance: only level 3 (EMPLOYEE_PARTICIPANT) has an entry for TH.
    // Level 7 (SECOND_EMPLOYEE) is absent from overseasAllowancesTable — this is
    // the root cause of the silent skip.
    state.overseasRows = [
      { id: 1, countryCode: "TH", level: 3, mealRate: OVERSEAS_MEAL_RATE_USD },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({
        destination: "ໄທ (Thailand)",
        participants: [EMPLOYEE_PARTICIPANT, SECOND_EMPLOYEE, GUEST_PARTICIPANT],
      });

    expect(res.status).toBe(200);

    // Only 2 inserts: EMPLOYEE_PARTICIPANT (overseas USD) + GUEST_PARTICIPANT
    // (manual LAK). SECOND_EMPLOYEE is silently skipped — amountPaid = 0 because
    // their level has no overseas allowance row and their domestic rate is also 0.
    expect(state.insertedPerDiem).toHaveLength(2);

    // Employee A (level 3, matching overseas allowance) → overseas USD per-diem.
    const employeeARow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === EMPLOYEE_PARTICIPANT.userId,
    );
    expect(employeeARow).toBeDefined();
    expect(employeeARow!.currency).toBe("USD");
    expect(employeeARow!.amountPaid).toBe(OVERSEAS_MEAL_RATE_USD * INCLUSIVE_DAYS);
    expect(employeeARow!.amountPaid as number).toBeGreaterThan(0);

    // Employee B (level 7, no overseas allowance → domestic fallthrough → 0 LAK)
    // must produce NO insert row.
    const employeeBRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === SECOND_EMPLOYEE.userId,
    );
    expect(employeeBRow).toBeUndefined();

    // Guest → manual LAK rate is unaffected.
    const guestRow = state.insertedPerDiem!.find((r) => r.participantUserId === null);
    expect(guestRow).toBeDefined();
    expect(guestRow!.currency).toBe("LAK");
    expect(guestRow!.amountPaid).toBe(GUEST_DAILY_RATE * INCLUSIVE_DAYS);
    expect(guestRow!.amountPaid as number).toBeGreaterThan(0);
  });

  // -------------------------------------------------------------------------
  // Overseas trip — missing USD exchange rate (fallback = 1)
  // -------------------------------------------------------------------------

  it("overseas: missing USD rate falls back to 1:1 — amountLak equals amountPaid", async () => {
    // Overseas trip whose exchangeRates array is empty (no USD entry).
    // The generator falls back to usdRate = 1, so amountLak === amountPaid
    // (e.g. 200 LAK instead of ~4,200,000 LAK for a real overseas rate).
    // This test makes the silent fallback visible: if the default ever changes
    // the assertion will catch it.
    const overseasTripNoRate = makeBaseTrip({
      destination: "ໄທ (Thailand)",
      exchangeRates: [], // <-- no USD rate configured
    });
    state.tripWithOwner = { trip: overseasTripNoRate, ownerName: "Trip Owner" };
    state.updatedTripRow = overseasTripNoRate;
    state.generatorTripRow = { ...overseasTripNoRate };
    // Overseas allowance rows exist (destination resolves to TH), so the
    // employee IS subject to the overseas per-diem path — just without a rate.
    state.overseasRows = [
      { id: 1, countryCode: "TH", level: 3, mealRate: OVERSEAS_MEAL_RATE_USD },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({
        destination: "ໄທ (Thailand)",
        participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT],
      });

    expect(res.status).toBe(200);
    expect(state.insertedPerDiem).toHaveLength(2);

    const employeeRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === EMPLOYEE_PARTICIPANT.userId,
    );
    expect(employeeRow).toBeDefined();

    // With usdRate = 1 (fallback), amountLak must equal amountPaid exactly.
    // This is the bug: the LAK total is understated by ~21,000× vs. a real rate.
    expect(employeeRow!.currency).toBe("USD");
    const expectedPaid = OVERSEAS_MEAL_RATE_USD * INCLUSIVE_DAYS; // 200 USD
    expect(employeeRow!.amountPaid).toBe(expectedPaid);
    expect(employeeRow!.amountLak).toBe(expectedPaid * 1); // fallback rate = 1
    expect(employeeRow!.exchangeRate).toBe(1);

    // The fallback rate must NOT produce the same LAK total as a real USD rate
    // would — this line documents the magnitude of the silent error.
    expect(employeeRow!.amountLak).not.toBe(expectedPaid * USD_RATE);
  });

  it("overseas: missing USD rate triggers a logger.warn so the gap is detectable", async () => {
    const { logger } = await import("../lib/logger");

    const overseasTripNoRate = makeBaseTrip({
      destination: "ໄທ (Thailand)",
      exchangeRates: [],
    });
    state.tripWithOwner = { trip: overseasTripNoRate, ownerName: "Trip Owner" };
    state.updatedTripRow = overseasTripNoRate;
    state.generatorTripRow = { ...overseasTripNoRate };
    state.overseasRows = [
      { id: 1, countryCode: "TH", level: 3, mealRate: OVERSEAS_MEAL_RATE_USD },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({
        destination: "ໄທ (Thailand)",
        participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT],
      });

    expect(res.status).toBe(200);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ tripId: 10 }),
      expect.stringContaining("no USD exchange rate configured"),
    );
  });

  it("overseas: trip WITH a USD rate does NOT trigger the missing-rate warning", async () => {
    const { logger } = await import("../lib/logger");

    const overseasTrip = makeBaseTrip({
      destination: "ໄທ (Thailand)",
      exchangeRates: [{ currency: "USD", rate: USD_RATE }],
    });
    state.tripWithOwner = { trip: overseasTrip, ownerName: "Trip Owner" };
    state.updatedTripRow = overseasTrip;
    state.generatorTripRow = { ...overseasTrip };
    state.overseasRows = [
      { id: 1, countryCode: "TH", level: 3, mealRate: OVERSEAS_MEAL_RATE_USD },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({
        destination: "ໄທ (Thailand)",
        participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT],
      });

    expect(res.status).toBe(200);
    expect(logger.warn).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining("no USD exchange rate configured"),
    );
  });

  // -------------------------------------------------------------------------
  // Roster-only PATCH DOES trigger regeneration: removing/adding travellers
  // must be reflected in the auto per-diem rows (plan is source of truth).
  // -------------------------------------------------------------------------

  it("participants-only PATCH (no plan field) regenerates per-diem for the new roster", async () => {
    const tripRow = makeBaseTrip();
    state.tripWithOwner = { trip: tripRow, ownerName: "Trip Owner" };
    state.updatedTripRow = tripRow;
    state.generatorTripRow = { ...tripRow };

    // Send ONLY participants — no plan field. Roster changes still regenerate
    // so removed travellers lose their auto per-diem rows.
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT] });

    expect(res.status).toBe(200);
    expect(state.callSequence).toEqual([
      "delete:dailyExpensesTable",
      "insert:dailyExpensesTable",
    ]);
  });

  // -------------------------------------------------------------------------
  // Vientiane Capital: editing destination TO Vientiane Capital clears stale
  // per-diem and generates none (domestic destination with no per-diem).
  // -------------------------------------------------------------------------

  it("editing destination TO Vientiane Capital deletes stale per-diem and generates none", async () => {
    // Trip starts as an ordinary domestic trip (Luang Prabang) that HAS auto
    // per-diem. The user edits its destination to Vientiane Capital — the one
    // domestic destination that receives no per-diem (only advance cash).
    //
    // Route flow for PATCH /api/trips/:tripId (ACTIVE + plan edit):
    //   deletePerDiemExpenses(id)  → clears any stale auto rows  (delete fires)
    //   generatePerDiemExpenses(id) → re-reads the trip, sees destination is
    //                                 Vientiane Capital, and early-returns 0
    //                                 BEFORE any insert (isVientianeCapital guard
    //                                 in perDiemExpenseGenerator.ts).
    //
    // So delete MUST fire (stale rows cleared) but NO insert may happen.
    const updatedTrip = makeBaseTrip({ destination: VIENTIANE_CAPITAL });
    // loadTripWithOwner returns the PRE-edit trip; the UPDATE … RETURNING merges
    // the .set() values, and the generator re-reads the post-edit destination.
    state.tripWithOwner = {
      trip: makeBaseTrip(),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = updatedTrip;
    state.generatorTripRow = { ...updatedTrip };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({
        destination: VIENTIANE_CAPITAL,
        participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT],
      });

    expect(res.status).toBe(200);

    // Stale per-diem must be deleted, but the Vientiane Capital guard means no
    // new rows are generated: only the delete fired — no insert.
    expect(state.callSequence).toEqual(["delete:dailyExpensesTable"]);
    expect(state.insertedPerDiem).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Vientiane Capital: editing destination AWAY FROM Vientiane Capital must
  // regenerate per-diem (reverse of the case above). A user who mistakenly set
  // a trip to Vientiane Capital and then corrects it to a real domestic
  // destination must NOT be left with zero per-diem.
  // -------------------------------------------------------------------------

  it("editing destination AWAY FROM Vientiane Capital regenerates per-diem rows", async () => {
    // Trip starts as a Vientiane Capital trip (the one domestic destination with
    // no per-diem). The user corrects the destination to Luang Prabang — a normal
    // domestic destination that DOES receive per-diem.
    //
    // Route flow for PATCH /api/trips/:tripId (ACTIVE + plan edit):
    //   deletePerDiemExpenses(id)  → clears any stale auto rows  (delete fires)
    //   generatePerDiemExpenses(id) → re-reads the trip, sees destination is no
    //                                 longer Vientiane Capital, so the
    //                                 isVientianeCapital guard does NOT early-return
    //                                 and it generates one row per participant.
    //
    // So delete MUST fire AND insert MUST fire with one row per participant.
    const updatedTrip = makeBaseTrip({ destination: "ຫຼວງພະບາງ" });
    // loadTripWithOwner returns the PRE-edit trip (Vientiane Capital); the
    // UPDATE … RETURNING merges the .set() values, and the generator re-reads the
    // post-edit destination (Luang Prabang).
    state.tripWithOwner = {
      trip: makeBaseTrip({ destination: VIENTIANE_CAPITAL }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = updatedTrip;
    state.generatorTripRow = { ...updatedTrip };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({
        destination: "ຫຼວງພະບາງ",
        participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT],
      });

    expect(res.status).toBe(200);

    // Delete must fire BEFORE insert, and exactly one insert batch happens.
    expect(state.callSequence).toEqual([
      "delete:dailyExpensesTable",
      "insert:dailyExpensesTable",
    ]);

    // One per-diem row per participant (employee + guest).
    expect(state.insertedPerDiem).toHaveLength(2);

    // Employee row uses the DB level rate × inclusive meal days (LAK).
    const employeeRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === EMPLOYEE_PARTICIPANT.userId,
    );
    expect(employeeRow).toBeDefined();
    expect(employeeRow!.currency).toBe("LAK");
    expect(employeeRow!.amountPaid).toBe(EMPLOYEE_LEVEL_RATE * INCLUSIVE_DAYS);
    expect(employeeRow!.isAutoGenerated).toBe(true);

    // Guest row uses their carried manual LAK rate × inclusive meal days.
    const guestRow = state.insertedPerDiem!.find((r) => r.participantUserId === null);
    expect(guestRow).toBeDefined();
    expect(guestRow!.currency).toBe("LAK");
    expect(guestRow!.amountPaid).toBe(GUEST_DAILY_RATE * INCLUSIVE_DAYS);
    expect(guestRow!.isAutoGenerated).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Domestic <-> overseas destination switch: editing an ACTIVE trip's
  // destination across the domestic/overseas boundary must flip the per-diem
  // rate SOURCE (employee level perDiemRate in LAK ↔ overseas allowance
  // mealRate in USD) and the currency/exchange-rate handling. A regression here
  // could silently leave LAK rows on an overseas trip (or USD rows on a
  // domestic one). These cover the destination FLIP itself — unlike the
  // overseas tests above where the trip was overseas both before and after.
  // -------------------------------------------------------------------------

  it("editing destination domestic -> overseas switches employee per-diem to USD overseas rate", async () => {
    // PRE-edit: an ordinary domestic trip (Luang Prabang) whose employee per-diem
    //   came from the level perDiemRate in LAK, with no USD exchange rate.
    // POST-edit: an overseas trip (Thailand) with a configured USD exchange rate.
    //
    // Route flow for PATCH /api/trips/:tripId (ACTIVE + plan edit):
    //   deletePerDiemExpenses(id)  → clears the stale LAK auto rows (delete fires)
    //   generatePerDiemExpenses(id) → re-reads the POST-edit overseas destination,
    //                                 resolves the TH overseas allowance, and
    //                                 generates USD per-diem converted at the
    //                                 trip USD rate (insert fires).
    const updatedTrip = makeBaseTrip({
      destination: "ໄທ (Thailand)",
      exchangeRates: [{ currency: "USD", rate: USD_RATE }],
    });
    // loadTripWithOwner returns the PRE-edit domestic trip; the UPDATE … RETURNING
    // merges the .set() values, and the generator re-reads the post-edit overseas
    // destination + exchange rate.
    state.tripWithOwner = { trip: makeBaseTrip(), ownerName: "Trip Owner" };
    state.updatedTripRow = updatedTrip;
    state.generatorTripRow = { ...updatedTrip };
    // Overseas allowance for level 3 in TH (only queried once destination flips).
    state.overseasRows = [
      { id: 1, countryCode: "TH", level: 3, mealRate: OVERSEAS_MEAL_RATE_USD },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({
        destination: "ໄທ (Thailand)",
        participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT],
      });

    expect(res.status).toBe(200);

    // Delete must fire BEFORE insert, exactly one insert batch.
    expect(state.callSequence).toEqual([
      "delete:dailyExpensesTable",
      "insert:dailyExpensesTable",
    ]);
    expect(state.insertedPerDiem).toHaveLength(2);

    // Employee row flipped from LAK level rate → USD overseas mealRate.
    const employeeRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === EMPLOYEE_PARTICIPANT.userId,
    );
    expect(employeeRow).toBeDefined();
    expect(employeeRow!.currency).toBe("USD");
    expect(employeeRow!.amountPaid).toBe(OVERSEAS_MEAL_RATE_USD * INCLUSIVE_DAYS); // 200 USD
    expect(employeeRow!.amountLak).toBe(
      OVERSEAS_MEAL_RATE_USD * INCLUSIVE_DAYS * USD_RATE,
    ); // 200 × 21 000
    expect(employeeRow!.exchangeRate).toBe(USD_RATE);
    expect(employeeRow!.isAutoGenerated).toBe(true);
    // Must NOT still be the pre-edit domestic LAK level rate.
    expect(employeeRow!.currency).not.toBe("LAK");
    expect(employeeRow!.amountPaid).not.toBe(EMPLOYEE_LEVEL_RATE * INCLUSIVE_DAYS);

    // Guest keeps their manual LAK rate; overseas lookup does not override it.
    const guestRow = state.insertedPerDiem!.find((r) => r.participantUserId === null);
    expect(guestRow).toBeDefined();
    expect(guestRow!.currency).toBe("LAK");
    expect(guestRow!.amountPaid).toBe(GUEST_DAILY_RATE * INCLUSIVE_DAYS);
  });

  it("editing destination overseas -> domestic switches employee per-diem back to LAK level rate", async () => {
    // PRE-edit: an overseas trip (Thailand) whose employee per-diem came from the
    //   TH overseas allowance mealRate in USD, with a configured USD exchange rate.
    // POST-edit: an ordinary domestic trip (Luang Prabang) with no USD rate.
    //
    // Route flow for PATCH /api/trips/:tripId (ACTIVE + plan edit):
    //   deletePerDiemExpenses(id)  → clears the stale USD auto rows (delete fires)
    //   generatePerDiemExpenses(id) → re-reads the POST-edit domestic destination,
    //                                 whose country code has no overseas allowance
    //                                 rows (overseasRows is empty), so hasOverseas
    //                                 is false and it generates LAK per-diem from
    //                                 the level rate at exchangeRate 1 (insert fires).
    const updatedTrip = makeBaseTrip({
      destination: "ຫຼວງພະບາງ",
      exchangeRates: [],
    });
    // loadTripWithOwner returns the PRE-edit overseas trip; the generator re-reads
    // the post-edit domestic destination.
    state.tripWithOwner = {
      trip: makeBaseTrip({
        destination: "ໄທ (Thailand)",
        exchangeRates: [{ currency: "USD", rate: USD_RATE }],
      }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = updatedTrip;
    state.generatorTripRow = { ...updatedTrip };
    // The overseas allowance lookup returns NO rows for the domestic destination's
    // country code (a real query for a Lao country code matches no overseas rows),
    // so the generator falls through to the domestic LAK level rate.
    state.overseasRows = [];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({
        destination: "ຫຼວງພະບາງ",
        participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT],
      });

    expect(res.status).toBe(200);

    // Delete must fire BEFORE insert, exactly one insert batch.
    expect(state.callSequence).toEqual([
      "delete:dailyExpensesTable",
      "insert:dailyExpensesTable",
    ]);
    expect(state.insertedPerDiem).toHaveLength(2);

    // Employee row flipped back from USD overseas → LAK level rate.
    const employeeRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === EMPLOYEE_PARTICIPANT.userId,
    );
    expect(employeeRow).toBeDefined();
    expect(employeeRow!.currency).toBe("LAK");
    expect(employeeRow!.amountPaid).toBe(EMPLOYEE_LEVEL_RATE * INCLUSIVE_DAYS); // 600 000
    expect(employeeRow!.amountLak).toBe(EMPLOYEE_LEVEL_RATE * INCLUSIVE_DAYS);
    expect(employeeRow!.exchangeRate).toBe(1);
    expect(employeeRow!.isAutoGenerated).toBe(true);
    // Must NOT still be the pre-edit USD overseas rate.
    expect(employeeRow!.currency).not.toBe("USD");
    expect(employeeRow!.amountPaid).not.toBe(OVERSEAS_MEAL_RATE_USD * INCLUSIVE_DAYS);

    // Guest keeps their manual LAK rate.
    const guestRow = state.insertedPerDiem!.find((r) => r.participantUserId === null);
    expect(guestRow).toBeDefined();
    expect(guestRow!.currency).toBe("LAK");
    expect(guestRow!.amountPaid).toBe(GUEST_DAILY_RATE * INCLUSIVE_DAYS);
  });
});
