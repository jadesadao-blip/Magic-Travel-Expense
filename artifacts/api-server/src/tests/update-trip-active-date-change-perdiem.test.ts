/**
 * Integration test: editing startDate / endDate on an ACTIVE trip regenerates
 * per-diem rows with amounts that correctly reflect the new inclusive-days count.
 *
 * Covers the post-update regeneration block in PATCH /api/trips/:tripId:
 *   if (isPlanMutation && updated.status === "ACTIVE") {
 *     await deletePerDiemExpenses(updated.id);
 *     await generatePerDiemExpenses(updated.id);
 *   }
 *
 * Both startDate and endDate are "plan" fields, so changing either sets
 * isPlanMutation = true and triggers the regeneration path.
 *
 * What is verified:
 *  - Shortening a trip (fewer days) produces smaller per-diem totals.
 *  - Lengthening a trip (more days) produces larger per-diem totals.
 *  - Amounts always equal rate × new inclusive days (end − start + 1),
 *    NOT rate × nights (days − 1) — off-by-one guard.
 *  - Both employee (level-rate lookup) and external guest (carried rate)
 *    are scaled by the same new day count.
 *  - Changing only startDate (not endDate) also re-triggers regeneration.
 *  - delete fires before insert in every scenario (operation ordering).
 *
 * All DB interactions are stubbed — no real Postgres calls are made. The
 * dailyExpensesTable insert from the generator is captured for assertions.
 *
 * DB call sequence for PATCH /api/trips/:tripId (ACTIVE + date edit):
 *   select #1  → loadTripWithOwner (tripsTable innerJoin usersTable)
 *   update #1  → tripsTable UPDATE … RETURNING (echoes .set() values)
 *   delete #1  → deletePerDiemExpenses (dailyExpensesTable DELETE)
 *   select #2  → generatePerDiemExpenses: tripsTable by id (.limit(1))
 *   select #3  → generatePerDiemExpenses: budgetCategoriesTable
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

  tripWithOwner: null as null | { trip: Record<string, unknown>; ownerName: string },
  updatedTripRow: null as null | Record<string, unknown>,
  generatorTripRow: null as null | Record<string, unknown>,

  categoryRows: [] as Record<string, unknown>[],
  userRows: [] as Record<string, unknown>[],
  levelRows: [] as Record<string, unknown>[],
  overseasRows: [] as Record<string, unknown>[],

  callSequence: [] as string[],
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

// Drizzle DB mock — mirrors the same dispatch logic as the mixed-participant
// test so the generator's select chain resolves against the right state.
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

// Original trip: Jul 1–4 (4 inclusive days, 3 nights).
const ORIGINAL_START = "2025-07-01";
const ORIGINAL_END = "2025-07-04";
const ORIGINAL_INCLUSIVE_DAYS = 4;

// Shortened trip: endDate moves from Jul 4 → Jul 3 (3 inclusive days, 2 nights).
const SHORT_END = "2025-07-03";
const SHORT_INCLUSIVE_DAYS = 3;
const SHORT_NIGHTS = SHORT_INCLUSIVE_DAYS - 1; // 2

// Lengthened trip: endDate moves from Jul 4 → Jul 7 (7 inclusive days, 6 nights).
const LONG_END = "2025-07-07";
const LONG_INCLUSIVE_DAYS = 7;
const LONG_NIGHTS = LONG_INCLUSIVE_DAYS - 1; // 6

// startDate-only change: start moves from Jul 1 → Jul 2, keeping end Jul 4
// (3 inclusive days — shortening from the start).
const LATE_START = "2025-07-02";
const LATE_START_INCLUSIVE_DAYS = 3;

// Rates.
const EMPLOYEE_LEVEL_RATE = 150000; // LAK/day for the domestic employee
const GUEST_DAILY_RATE = 175000;    // LAK/day for the external guest

const EMPLOYEE_PARTICIPANT = {
  userId: 7,
  userName: "Regular Employee",
  role: "TRAVELER",
  accommodationRate: 250000,
  levelNumber: 3,
  perDiemRate: null,
  isExternalGuest: false,
};

const EMPLOYEE_USER_ROW = {
  id: 7,
  fullName: "Regular Employee",
  employeeLevelId: 13,
  gender: "MALE",
};

const EMPLOYEE_LEVEL_ROW = {
  id: 13,
  levelName: "Officer",
  levelNumber: 3,
  perDiemRate: EMPLOYEE_LEVEL_RATE,
  accommodationRate: 250000,
};

const GUEST_PARTICIPANT = {
  userId: null,
  userName: "Consultant",
  role: "GUEST",
  accommodationRate: 300000,
  levelNumber: null,
  perDiemRate: GUEST_DAILY_RATE,
  isExternalGuest: true,
};

const PER_DIEM_CATEGORY_NAME = "ອັດຕາກິນ";
const PATCH_ROUTE = "/api/trips/10";

function makeBaseTrip(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    ownerId: 1,
    tripName: "Field Visit",
    destination: "ຫຼວງພະບາງ",
    startDate: ORIGINAL_START,
    endDate: ORIGINAL_END,
    baseCurrency: "LAK",
    status: "ACTIVE",
    perDiemEnabled: true,
    exchangeRates: [],
    participants: [EMPLOYEE_PARTICIPANT, GUEST_PARTICIPANT],
    createdAt: "2025-06-01T00:00:00Z",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("PATCH /api/trips/:tripId — per-diem regeneration when dates change on ACTIVE trip", () => {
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

  it("shortening: delete fires before insert — stale rows cleared before regeneration", async () => {
    const originalTrip = makeBaseTrip();
    state.tripWithOwner = { trip: originalTrip, ownerName: "Trip Owner" };
    state.updatedTripRow = originalTrip;
    state.generatorTripRow = { ...originalTrip, endDate: SHORT_END };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ endDate: SHORT_END });

    expect(res.status).toBe(200);
    expect(state.callSequence).toEqual([
      "delete:dailyExpensesTable",
      "insert:dailyExpensesTable",
    ]);
  });

  it("lengthening: delete fires before insert — stale rows cleared before regeneration", async () => {
    const originalTrip = makeBaseTrip();
    state.tripWithOwner = { trip: originalTrip, ownerName: "Trip Owner" };
    state.updatedTripRow = originalTrip;
    state.generatorTripRow = { ...originalTrip, endDate: LONG_END };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ endDate: LONG_END });

    expect(res.status).toBe(200);
    expect(state.callSequence).toEqual([
      "delete:dailyExpensesTable",
      "insert:dailyExpensesTable",
    ]);
  });

  // -------------------------------------------------------------------------
  // Shortened trip (endDate moves earlier: 4 days → 3 days)
  // -------------------------------------------------------------------------

  it("shortening endDate: generates one per-diem row per participant", async () => {
    const originalTrip = makeBaseTrip();
    state.tripWithOwner = { trip: originalTrip, ownerName: "Trip Owner" };
    state.updatedTripRow = originalTrip;
    state.generatorTripRow = { ...originalTrip, endDate: SHORT_END };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ endDate: SHORT_END });

    expect(res.status).toBe(200);
    expect(state.insertedPerDiem).toHaveLength(2);
  });

  it("shortening endDate: employee per-diem = level rate × new inclusive days", async () => {
    const originalTrip = makeBaseTrip();
    state.tripWithOwner = { trip: originalTrip, ownerName: "Trip Owner" };
    state.updatedTripRow = originalTrip;
    state.generatorTripRow = { ...originalTrip, endDate: SHORT_END };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ endDate: SHORT_END });

    expect(res.status).toBe(200);

    const employeeRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === EMPLOYEE_PARTICIPANT.userId,
    );
    expect(employeeRow).toBeDefined();

    // 3 inclusive days (Jul 1–3). Must NOT be rate × 2 nights.
    expect(employeeRow!.amountPaid).toBe(EMPLOYEE_LEVEL_RATE * SHORT_INCLUSIVE_DAYS); // 450 000
    expect(employeeRow!.amountPaid).not.toBe(EMPLOYEE_LEVEL_RATE * SHORT_NIGHTS);     // ≠ 300 000
    expect(employeeRow!.amountLak).toBe(EMPLOYEE_LEVEL_RATE * SHORT_INCLUSIVE_DAYS);
    expect(employeeRow!.currency).toBe("LAK");
    expect(employeeRow!.exchangeRate).toBe(1);
    expect(employeeRow!.isAutoGenerated).toBe(true);

    // Amount must be less than the original 4-day total.
    expect(employeeRow!.amountPaid as number).toBeLessThan(
      EMPLOYEE_LEVEL_RATE * ORIGINAL_INCLUSIVE_DAYS,
    );
  });

  it("shortening endDate: guest per-diem = carried rate × new inclusive days", async () => {
    const originalTrip = makeBaseTrip();
    state.tripWithOwner = { trip: originalTrip, ownerName: "Trip Owner" };
    state.updatedTripRow = originalTrip;
    state.generatorTripRow = { ...originalTrip, endDate: SHORT_END };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ endDate: SHORT_END });

    expect(res.status).toBe(200);

    const guestRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === null,
    );
    expect(guestRow).toBeDefined();

    expect(guestRow!.amountPaid).toBe(GUEST_DAILY_RATE * SHORT_INCLUSIVE_DAYS); // 525 000
    expect(guestRow!.amountPaid).not.toBe(GUEST_DAILY_RATE * SHORT_NIGHTS);     // ≠ 350 000
    expect(guestRow!.amountLak).toBe(GUEST_DAILY_RATE * SHORT_INCLUSIVE_DAYS);
    expect(guestRow!.currency).toBe("LAK");
    expect(guestRow!.isAutoGenerated).toBe(true);

    expect(guestRow!.amountPaid as number).toBeLessThan(
      GUEST_DAILY_RATE * ORIGINAL_INCLUSIVE_DAYS,
    );
  });

  // -------------------------------------------------------------------------
  // Lengthened trip (endDate moves later: 4 days → 7 days)
  // -------------------------------------------------------------------------

  it("lengthening endDate: generates one per-diem row per participant", async () => {
    const originalTrip = makeBaseTrip();
    state.tripWithOwner = { trip: originalTrip, ownerName: "Trip Owner" };
    state.updatedTripRow = originalTrip;
    state.generatorTripRow = { ...originalTrip, endDate: LONG_END };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ endDate: LONG_END });

    expect(res.status).toBe(200);
    expect(state.insertedPerDiem).toHaveLength(2);
  });

  it("lengthening endDate: employee per-diem = level rate × new inclusive days", async () => {
    const originalTrip = makeBaseTrip();
    state.tripWithOwner = { trip: originalTrip, ownerName: "Trip Owner" };
    state.updatedTripRow = originalTrip;
    state.generatorTripRow = { ...originalTrip, endDate: LONG_END };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ endDate: LONG_END });

    expect(res.status).toBe(200);

    const employeeRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === EMPLOYEE_PARTICIPANT.userId,
    );
    expect(employeeRow).toBeDefined();

    // 7 inclusive days (Jul 1–7). Must NOT be rate × 6 nights.
    expect(employeeRow!.amountPaid).toBe(EMPLOYEE_LEVEL_RATE * LONG_INCLUSIVE_DAYS); // 1 050 000
    expect(employeeRow!.amountPaid).not.toBe(EMPLOYEE_LEVEL_RATE * LONG_NIGHTS);     // ≠ 900 000
    expect(employeeRow!.amountLak).toBe(EMPLOYEE_LEVEL_RATE * LONG_INCLUSIVE_DAYS);
    expect(employeeRow!.currency).toBe("LAK");
    expect(employeeRow!.exchangeRate).toBe(1);
    expect(employeeRow!.isAutoGenerated).toBe(true);

    // Amount must be greater than the original 4-day total.
    expect(employeeRow!.amountPaid as number).toBeGreaterThan(
      EMPLOYEE_LEVEL_RATE * ORIGINAL_INCLUSIVE_DAYS,
    );
  });

  it("lengthening endDate: guest per-diem = carried rate × new inclusive days", async () => {
    const originalTrip = makeBaseTrip();
    state.tripWithOwner = { trip: originalTrip, ownerName: "Trip Owner" };
    state.updatedTripRow = originalTrip;
    state.generatorTripRow = { ...originalTrip, endDate: LONG_END };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ endDate: LONG_END });

    expect(res.status).toBe(200);

    const guestRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === null,
    );
    expect(guestRow).toBeDefined();

    expect(guestRow!.amountPaid).toBe(GUEST_DAILY_RATE * LONG_INCLUSIVE_DAYS); // 1 225 000
    expect(guestRow!.amountPaid).not.toBe(GUEST_DAILY_RATE * LONG_NIGHTS);     // ≠ 1 050 000
    expect(guestRow!.amountLak).toBe(GUEST_DAILY_RATE * LONG_INCLUSIVE_DAYS);
    expect(guestRow!.currency).toBe("LAK");
    expect(guestRow!.isAutoGenerated).toBe(true);

    expect(guestRow!.amountPaid as number).toBeGreaterThan(
      GUEST_DAILY_RATE * ORIGINAL_INCLUSIVE_DAYS,
    );
  });

  // -------------------------------------------------------------------------
  // startDate-only change (shortening from the front: Jul 1–4 → Jul 2–4 = 3 days)
  // -------------------------------------------------------------------------

  it("changing startDate alone triggers regeneration with correct new inclusive days", async () => {
    const originalTrip = makeBaseTrip();
    state.tripWithOwner = { trip: originalTrip, ownerName: "Trip Owner" };
    state.updatedTripRow = originalTrip;
    state.generatorTripRow = {
      ...originalTrip,
      startDate: LATE_START,
      endDate: ORIGINAL_END,
    };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ startDate: LATE_START });

    expect(res.status).toBe(200);

    // Regeneration must have fired.
    expect(state.callSequence).toEqual([
      "delete:dailyExpensesTable",
      "insert:dailyExpensesTable",
    ]);

    const employeeRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === EMPLOYEE_PARTICIPANT.userId,
    );
    expect(employeeRow).toBeDefined();

    // Jul 2–4 = 3 inclusive days.
    expect(employeeRow!.amountPaid).toBe(
      EMPLOYEE_LEVEL_RATE * LATE_START_INCLUSIVE_DAYS,
    ); // 450 000
    expect(employeeRow!.amountPaid as number).toBeLessThan(
      EMPLOYEE_LEVEL_RATE * ORIGINAL_INCLUSIVE_DAYS,
    );
  });

  it("changing startDate alone: guest also scaled to new inclusive days", async () => {
    const originalTrip = makeBaseTrip();
    state.tripWithOwner = { trip: originalTrip, ownerName: "Trip Owner" };
    state.updatedTripRow = originalTrip;
    state.generatorTripRow = {
      ...originalTrip,
      startDate: LATE_START,
      endDate: ORIGINAL_END,
    };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ startDate: LATE_START });

    expect(res.status).toBe(200);

    const guestRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === null,
    );
    expect(guestRow).toBeDefined();
    expect(guestRow!.amountPaid).toBe(
      GUEST_DAILY_RATE * LATE_START_INCLUSIVE_DAYS,
    ); // 525 000
    expect(guestRow!.amountPaid as number).toBeLessThan(
      GUEST_DAILY_RATE * ORIGINAL_INCLUSIVE_DAYS,
    );
  });

  // -------------------------------------------------------------------------
  // Both dates change simultaneously (start moves later, end moves later)
  // ---------------------------------------------------------------------------

  it("changing both startDate and endDate: per-diem reflects new span", async () => {
    // New window: Jul 3–8 = 6 inclusive days.
    const newStart = "2025-07-03";
    const newEnd = "2025-07-08";
    const newDays = 6;

    const originalTrip = makeBaseTrip();
    state.tripWithOwner = { trip: originalTrip, ownerName: "Trip Owner" };
    state.updatedTripRow = originalTrip;
    state.generatorTripRow = {
      ...originalTrip,
      startDate: newStart,
      endDate: newEnd,
    };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ startDate: newStart, endDate: newEnd });

    expect(res.status).toBe(200);
    expect(state.insertedPerDiem).toHaveLength(2);

    const employeeRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === EMPLOYEE_PARTICIPANT.userId,
    );
    const guestRow = state.insertedPerDiem!.find(
      (r) => r.participantUserId === null,
    );

    expect(employeeRow!.amountPaid).toBe(EMPLOYEE_LEVEL_RATE * newDays); // 900 000
    expect(guestRow!.amountPaid).toBe(GUEST_DAILY_RATE * newDays);       // 1 050 000
  });
});
