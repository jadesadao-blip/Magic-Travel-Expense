/**
 * Integration test for per-diem regeneration after an ACTIVE trip's plan +
 * participants are edited to include an external guest.
 *
 * Covers PATCH /api/trips/:tripId → the post-update regeneration block:
 *   if (isPlanMutation && updated.status === "ACTIVE") {
 *     await deletePerDiemExpenses(updated.id);
 *     await generatePerDiemExpenses(updated.id);
 *   }
 *
 * The real deletePerDiemExpenses / generatePerDiemExpenses
 * (src/lib/perDiemExpenseGenerator.ts) run against the DB mock — they are NOT
 * stubbed — so this proves the regenerated auto per-diem rows pick up an
 * external guest's rate rather than collapsing to zero or a wrong default.
 *
 * External guests have userId === null and carry their rate on the participant
 * record itself (not via an employee DB lookup):
 *   • level-chosen guest  → levelNumber set, perDiemRate null. On an OVERSEAS
 *     trip this resolves to the matching overseas allowance meal rate (USD).
 *   • no-level manual guest → perDiemRate set, levelNumber null. Resolves to
 *     the manually-entered LAK rate × days regardless of destination.
 *
 * A plan field (destination) is sent alongside participants because
 * isPlanMutation is driven by plan fields — a participants-only PATCH does not
 * trigger regeneration.
 *
 * All DB and helper-module interactions are stubbed — no real Postgres calls
 * are made. The dailyExpensesTable insert from the generator is captured for
 * assertions.
 *
 * DB call sequence for PATCH /api/trips/:tripId (ACTIVE + plan edit):
 *   select #1  → loadTripWithOwner (tripsTable innerJoin usersTable)
 *   update #1  → tripsTable UPDATE … RETURNING (echoes .set() values)
 *   delete #1  → deletePerDiemExpenses (dailyExpensesTable DELETE)
 *   select #2  → generatePerDiemExpenses: tripsTable by id (.limit(1))
 *   select #3  → generatePerDiemExpenses: budgetCategoriesTable (per-diem cat)
 *   select #4  → generatePerDiemExpenses: overseasAllowancesTable (destination)
 *   select #5  → generatePerDiemExpenses: dailyExpensesTable (existing auto rows)
 *   insert #1  → generatePerDiemExpenses: dailyExpensesTable (new per-diem rows)
 *   select #6  → budgetCategoriesTable (categories for the response)
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import { assertPerDiemFixtureWillGenerate } from "./helpers/perDiemFixtureGuard";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: {
    id: 1,
    role: "EMPLOYEE" as string,
    clerkUserId: "test_clerk_user",
    fullName: "Test User",
    email: null as string | null,
  },

  // loadTripWithOwner result (null → 404)
  tripWithOwner: null as null | {
    trip: Record<string, unknown>;
    ownerName: string;
  },

  // Base row from the tripsTable UPDATE … RETURNING. The mock merges the
  // captured .set() values on top so the returned row reflects the write.
  updatedTripRow: null as null | Record<string, unknown>,

  // Trip re-read by generatePerDiemExpenses (post-update state, with the new
  // external-guest participants).
  generatorTripRow: null as null | Record<string, unknown>,

  // Per-diem budget category rows for the trip.
  categoryRows: [] as Record<string, unknown>[],

  // Overseas allowance rows keyed by level (empty → domestic).
  overseasRows: [] as Record<string, unknown>[],

  // Captures
  deletedPerDiem: false,
  insertedPerDiem: null as Record<string, unknown>[] | null,
}));

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock("pino-http", () => ({
  default: () => (req: any, _res: any, next: any) => {
    req.log = {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    };
    next();
  },
}));

vi.mock("../lib/logger", () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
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
  serializeTrip: (
    trip: any,
    ownerName: string,
    totalBudget: number,
    totalSpent: number,
  ) => ({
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

// Drizzle mock. select() resolves by the table passed to .from():
//   tripsTable + innerJoin → loadTripWithOwner
//   tripsTable + where     → generatePerDiemExpenses trip re-read (.limit(1))
//   budgetCategoriesTable  → per-diem category (terminal) / categories (.orderBy)
//   overseasAllowancesTable → overseas allowance rows
//   dailyExpensesTable     → existing auto per-diem rows (terminal)
// .where() returns a thenable that also exposes .limit() and .orderBy().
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
          const tableName = table?.__name as string | undefined;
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
              switch (tableName) {
                case "tripsTable":
                  return makeWhereResult(
                    state.generatorTripRow ? [state.generatorTripRow] : [],
                  );
                case "budgetCategoriesTable":
                  return makeWhereResult(state.categoryRows);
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
            state.deletedPerDiem = true;
          }
          return Promise.resolve();
        },
      };
    },

    insert: function (table: any) {
      return {
        values: function (vals: Record<string, unknown>[]) {
          if (table?.__name === "dailyExpensesTable") {
            state.insertedPerDiem = vals;
          }
          return Promise.resolve();
        },
      };
    },

    transaction: async function (callback: (tx: unknown) => Promise<unknown>) {
      const self = this as any;
      const tx = {
        execute: function () {
          return Promise.resolve({ rows: [{ acquired: true }] });
        },
        update: function (t: unknown) {
          return self.update(t);
        },
        select: function (f?: unknown) {
          return self.select(f);
        },
        delete: function (t: unknown) {
          return self.delete(t);
        },
        insert: function (t: unknown) {
          return self.insert(t);
        },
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
// Import the Express app AFTER all mocks are in place
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

// A level-chosen external guest: levelNumber set, rate auto-derived from the
// overseas allowance, no manual perDiemRate.
const LEVEL_GUEST = {
  userId: null,
  userName: "Consultant A",
  role: "GUEST",
  accommodationRate: 400000,
  levelNumber: 5,
  perDiemRate: null,
  isExternalGuest: true,
};

// A no-level manual-rate external guest: perDiemRate entered by hand,
// levelNumber null.
const MANUAL_GUEST = {
  userId: null,
  userName: "Consultant B",
  role: "GUEST",
  accommodationRate: 300000,
  levelNumber: null,
  perDiemRate: 175000,
  isExternalGuest: true,
};

const PER_DIEM_CATEGORY = "ອັດຕາກິນຂອງພະນັກງານ";

// 2-day inclusive trip (2025-07-01 → 2025-07-02).
const START_DATE = "2025-07-01";
const END_DATE = "2025-07-02";
const DAYS = 2;
const USD_RATE = 21000;

function makeBaseTrip(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    ownerId: 1,
    tripName: "Active Trip",
    destination: "ໄທ (Thailand)",
    startDate: START_DATE,
    endDate: END_DATE,
    baseCurrency: "LAK",
    status: "ACTIVE",
    perDiemEnabled: true,
    exchangeRates: [{ currency: "USD", rate: USD_RATE }],
    participants: [
      {
        userId: 1,
        userName: "Test User",
        role: "TRAVELER",
        accommodationRate: 250000,
        levelNumber: 3,
        perDiemRate: null,
        isExternalGuest: false,
      },
    ],
    createdAt: "2025-06-01T00:00:00Z",
    ...overrides,
  };
}

const PATCH_ROUTE = "/api/trips/10";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("PATCH /api/trips/:tripId — per-diem regeneration uses external-guest rates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.deletedPerDiem = false;
    state.insertedPerDiem = null;
    state.categoryRows = [
      {
        id: 1,
        tripId: 10,
        categoryName: PER_DIEM_CATEGORY,
        subItem: null,
        currency: "LAK",
        allocatedAmount: 0,
      },
    ];
    state.overseasRows = [];
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: null,
    };
  });

  // The per-diem generator early-returns (generates ZERO rows) for several
  // conditions: perDiemEnabled false, Vientiane Capital destination, empty
  // participants, or a non-positive day span. If the base fixture ever drifted
  // into any of those states, the regeneration tests below would stop
  // exercising the insert path — yet could still pass trivially against an
  // empty result. This guard fails loudly the moment that happens, so the
  // regeneration assertions always run against real generated rows.
  it("guard: base fixture does NOT trip any generator early-return branch", () => {
    assertPerDiemFixtureWillGenerate(makeBaseTrip());
  });

  it("regenerates a level-chosen guest's per-diem row from the overseas allowance rate (not zero)", async () => {
    // Overseas trip → the guest's chosen level resolves to the allowance meal rate.
    const overseasTrip = makeBaseTrip({
      destination: "ໄທ (Thailand)",
      participants: [LEVEL_GUEST],
    });
    state.tripWithOwner = { trip: overseasTrip, ownerName: "Test User" };
    state.updatedTripRow = overseasTrip;
    state.generatorTripRow = { ...overseasTrip, participants: [LEVEL_GUEST] };
    // Allowance row for level 5: meal rate 50 USD/day.
    state.overseasRows = [
      { id: 1, countryCode: "TH", level: 5, mealRate: 50 },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ destination: "ໄທ (Thailand)", participants: [LEVEL_GUEST] });

    expect(res.status).toBe(200);
    // The stale auto rows were dropped and new ones regenerated.
    expect(state.deletedPerDiem).toBe(true);
    expect(state.insertedPerDiem).not.toBeNull();
    expect(state.insertedPerDiem).toHaveLength(1);

    const row = state.insertedPerDiem![0];
    // Level-based overseas rate: 50 USD × 2 days = 100 USD → LAK at the trip rate.
    expect(row.currency).toBe("USD");
    expect(row.amountPaid).toBe(50 * DAYS);
    expect(row.amountLak).toBe(50 * DAYS * USD_RATE);
    expect(row.exchangeRate).toBe(USD_RATE);
    expect(row.isAutoGenerated).toBe(true);
    expect(row.participantUserId).toBeNull();
    // Guard against the regression this test targets: a zero / wrong default.
    expect(row.amountPaid as number).toBeGreaterThan(0);
  });

  it("regenerates a no-level manual-rate guest's per-diem row from perDiemRate (not zero)", async () => {
    // Domestic trip → the guest's manually-entered LAK rate is used directly.
    const domesticTrip = makeBaseTrip({
      destination: "ຫຼວງພະບາງ",
      participants: [MANUAL_GUEST],
    });
    state.tripWithOwner = { trip: domesticTrip, ownerName: "Test User" };
    state.updatedTripRow = domesticTrip;
    state.generatorTripRow = { ...domesticTrip, participants: [MANUAL_GUEST] };
    // No overseas allowance rows for a domestic destination.
    state.overseasRows = [];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ destination: "ຫຼວງພະບາງ", participants: [MANUAL_GUEST] });

    expect(res.status).toBe(200);
    expect(state.deletedPerDiem).toBe(true);
    expect(state.insertedPerDiem).not.toBeNull();
    expect(state.insertedPerDiem).toHaveLength(1);

    const row = state.insertedPerDiem![0];
    // Manual rate: 175000 LAK × 2 days = 350000 LAK.
    expect(row.currency).toBe("LAK");
    expect(row.amountPaid).toBe(175000 * DAYS);
    expect(row.amountLak).toBe(175000 * DAYS);
    expect(row.exchangeRate).toBe(1);
    expect(row.isAutoGenerated).toBe(true);
    expect(row.participantUserId).toBeNull();
    // Guard against the regression this test targets: a zero / wrong default.
    expect(row.amountPaid as number).toBeGreaterThan(0);
  });

  it("regenerates both a level-chosen and a manual-rate guest in a single edit", async () => {
    // Overseas trip carrying both guest kinds at once.
    const overseasTrip = makeBaseTrip({
      destination: "ໄທ (Thailand)",
      participants: [LEVEL_GUEST, MANUAL_GUEST],
    });
    state.tripWithOwner = { trip: overseasTrip, ownerName: "Test User" };
    state.updatedTripRow = overseasTrip;
    state.generatorTripRow = {
      ...overseasTrip,
      participants: [LEVEL_GUEST, MANUAL_GUEST],
    };
    state.overseasRows = [{ id: 1, countryCode: "TH", level: 5, mealRate: 50 }];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({
        destination: "ໄທ (Thailand)",
        participants: [LEVEL_GUEST, MANUAL_GUEST],
      });

    expect(res.status).toBe(200);
    expect(state.insertedPerDiem).toHaveLength(2);

    const byName = Object.fromEntries(
      state.insertedPerDiem!.map((r) => [
        r.currency === "USD" ? "level" : "manual",
        r,
      ]),
    );

    // Level-chosen guest → overseas USD rate.
    expect(byName.level.currency).toBe("USD");
    expect(byName.level.amountPaid).toBe(50 * DAYS);
    // Manual guest → LAK manual rate.
    expect(byName.manual.currency).toBe("LAK");
    expect(byName.manual.amountPaid).toBe(175000 * DAYS);
  });
});
