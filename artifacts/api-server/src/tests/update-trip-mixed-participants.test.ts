/**
 * Integration test for the trip-update participants-replacement path with a
 * MIXED participant array (a regular employee + an external guest).
 *
 * Covers PATCH /api/trips/:tripId specifically for the case a trip's
 * participants contain BOTH:
 *   • a regular employee linked to a user account (userId set, levelNumber and
 *     accommodationRate carried for per-diem / lodging calculations), and
 *   • an external guest (isExternalGuest, perDiemRate, levelNumber).
 *
 * Task #1170 added coverage proving the external/consultant guest fields
 * survive a trip edit (see update-trip-external-guest.test.ts). This test
 * guards the OTHER half: a regular employee participant's accommodationRate and
 * the role/level used for per-diem and lodging must NOT be dropped or nulled
 * when the PATCH handler REPLACES the participants column — even when the
 * employee sits in the same array as a guest.
 *
 * What is verified:
 *  - PATCHing a trip that already has participants REPLACES them with the new
 *    mixed array (replacement, not append).
 *  - The exact array written to the DB (captured from .set()) keeps every field
 *    for BOTH the employee (userId, role, accommodationRate, levelNumber) and
 *    the external guest (isExternalGuest, perDiemRate, levelNumber).
 *  - The serialized response echoes those same fields back to the client.
 *
 * All DB and helper-module interactions are stubbed — no real Postgres calls
 * are made. The DB mock's UPDATE … RETURNING echoes the persisted values back
 * onto the returned row so the response reflects exactly what was written.
 *
 * DB call sequence for PATCH /api/trips/:tripId:
 *   select #1  → loadTripWithOwner (tripsTable innerJoin usersTable)
 *   update #1  → tripsTable UPDATE … RETURNING
 *   select #2  → budgetCategoriesTable SELECT (categories for the trip)
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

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

  // Returned from loadTripWithOwner (null → 404)
  tripWithOwner: null as null | {
    trip: Record<string, unknown>;
    ownerName: string;
  },

  // Base row returned from the tripsTable UPDATE … RETURNING. The mock merges
  // the captured .set() values on top so the returned row reflects the write.
  updatedTripRow: null as null | Record<string, unknown>,

  // Returned from the categories SELECT
  categoryRows: [] as Record<string, unknown>[],

  // Spy capture: the exact values object passed to .set()
  updatedTripValues: null as Record<string, unknown> | null,

  updateCallCount: 0,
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

// Mock tripData helpers. serializeTrip must surface participants so the
// response can be asserted; the rest mirror the update-trip.test.ts stubs.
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
    allocatedAmount: cat.allocatedAmount,
    allocatedAmountLak: cat.allocatedAmount,
    spentAmount: spent,
    remaining: cat.allocatedAmount - spent,
  }),
  serializeExpense: vi.fn(),
  attachmentsByExpenses: async () => new Map(),
}));

// Drizzle mock:
//   loadTripWithOwner → .from().innerJoin().where()
//   tripsTable UPDATE → .update().set().where().returning()
//     RETURNING echoes the captured .set() values on top of updatedTripRow so
//     the returned row reflects exactly what was persisted.
//   categories SELECT → .from().where().orderBy()
vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            innerJoin: function (_other: unknown, _on: unknown) {
              return {
                where: function () {
                  return Promise.resolve(
                    state.tripWithOwner ? [state.tripWithOwner] : [],
                  );
                },
              };
            },
            where: function () {
              return {
                orderBy: function () {
                  return Promise.resolve(state.categoryRows);
                },
              };
            },
          };
        },
      };
    },

    update: function (_table: unknown) {
      return {
        set: function (values: Record<string, unknown>) {
          state.updatedTripValues = values;
          return {
            where: function () {
              return {
                returning: function () {
                  state.updateCallCount++;
                  const base = state.updatedTripRow ?? {};
                  return Promise.resolve([{ ...base, ...values }]);
                },
              };
            },
          };
        },
      };
    },

    // addParticipantViewers grants participants VIEWER access via
    // db.insert(tripCollaborators).values(...).onConflictDoNothing().
    insert: function (_table: unknown) {
      return {
        values: function (_vals: Record<string, unknown>[]) {
          return {
            onConflictDoNothing: function () {
              return Promise.resolve();
            },
          };
        },
      };
    },

    transaction: async function (callback: (tx: unknown) => Promise<unknown>) {
      const self = this as any;
      const tx = {
        execute: function (_query: unknown) {
          return Promise.resolve({ rows: [{ acquired: true }] });
        },
        update: function (t: unknown) {
          return self.update(t);
        },
        select: function (f?: unknown) {
          return self.select(f);
        },
        delete: function (_t: unknown) {
          return { where: () => Promise.resolve() };
        },
        insert: function (_t: unknown) {
          return { values: () => Promise.resolve() };
        },
      };
      return callback(tx);
    },
  },

  tripsTable: {},
  budgetCategoriesTable: {},
  activitiesTable: {},
  dailyExpensesTable: {},
  attachmentsTable: {},
  usersTable: {},
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashRecordsTable: { __name: "advanceCashRecordsTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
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

// The participants ALREADY on the trip — a single regular employee. The PATCH
// must REPLACE this array entirely, not append to it.
const EXISTING_PARTICIPANTS = [
  {
    userId: 1,
    userName: "Old Employee",
    role: "TRAVELER",
    accommodationRate: 100000,
    levelNumber: 2,
    perDiemRate: null,
    isExternalGuest: false,
  },
];

// A regular employee linked to a user account: userId + accommodationRate +
// levelNumber carried for per-diem / lodging calculations, no manual rate.
const EMPLOYEE = {
  userId: 7,
  userName: "Regular Employee",
  role: "TRAVELER",
  accommodationRate: 250000,
  levelNumber: 3,
  perDiemRate: null,
  isExternalGuest: false,
};

// An external guest: isExternalGuest true, manual perDiemRate, levelNumber
// null, no user account.
const GUEST = {
  userId: null,
  userName: "Consultant",
  role: "GUEST",
  accommodationRate: 300000,
  levelNumber: null,
  perDiemRate: 175000,
  isExternalGuest: true,
};

function makeTripRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    ownerId: 1,
    tripName: "Original Trip",
    destination: "Vientiane",
    startDate: "2025-07-01",
    endDate: "2025-07-07",
    baseCurrency: "LAK",
    status: "DRAFT",
    exchangeRates: [],
    participants: EXISTING_PARTICIPANTS,
    createdAt: "2025-06-01T00:00:00Z",
    ...overrides,
  };
}

const PATCH_ROUTE = "/api/trips/10";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("PATCH /api/trips/:tripId — mixed employee + guest participants replacement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.updateCallCount = 0;
    state.updatedTripValues = null;
    state.tripWithOwner = { trip: makeTripRow(), ownerName: "Test User" };
    state.updatedTripRow = makeTripRow();
    state.categoryRows = [];
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: null,
    };
  });

  it("persists every field for BOTH the employee and the guest to the DB write", async () => {
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ participants: [EMPLOYEE, GUEST] });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);

    // The exact array written to the participants column.
    const written = state.updatedTripValues?.participants as Array<
      Record<string, unknown>
    >;
    expect(Array.isArray(written)).toBe(true);
    expect(written).toHaveLength(2);

    // The regular employee keeps the user link, role, accommodationRate and
    // levelNumber used for per-diem / lodging.
    expect(written[0]).toEqual({
      userId: 7,
      userName: "Regular Employee",
      role: "TRAVELER",
      accommodationRate: 250000,
      levelNumber: 3,
      perDiemRate: null,
      isExternalGuest: false,
    });

    // The external guest keeps its guest fields.
    expect(written[1]).toEqual({
      userId: null,
      userName: "Consultant",
      role: "GUEST",
      accommodationRate: 300000,
      levelNumber: null,
      perDiemRate: 175000,
      isExternalGuest: true,
    });
  });

  it("REPLACES the existing participants rather than appending to them", async () => {
    // Trip starts with one (different) employee participant.
    expect(state.tripWithOwner?.trip.participants).toEqual(EXISTING_PARTICIPANTS);

    await request(app)
      .patch(PATCH_ROUTE)
      .send({ participants: [EMPLOYEE, GUEST] });

    const written = state.updatedTripValues?.participants as Array<
      Record<string, unknown>
    >;
    // The original employee participant is gone — array fully replaced.
    expect(written).toHaveLength(2);
    expect(written.some((p) => p.userId === 1)).toBe(false);
    expect(written.map((p) => p.userName)).toEqual([
      "Regular Employee",
      "Consultant",
    ]);
  });

  it("returns the persisted mixed participants in the response", async () => {
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ participants: [EMPLOYEE, GUEST] });

    expect(res.status).toBe(200);
    expect(res.body.participants).toHaveLength(2);

    expect(res.body.participants[0]).toMatchObject({
      userId: 7,
      userName: "Regular Employee",
      role: "TRAVELER",
      accommodationRate: 250000,
      levelNumber: 3,
      isExternalGuest: false,
    });
    expect(res.body.participants[0].perDiemRate ?? null).toBeNull();

    expect(res.body.participants[1]).toMatchObject({
      userId: null,
      userName: "Consultant",
      role: "GUEST",
      accommodationRate: 300000,
      perDiemRate: 175000,
      isExternalGuest: true,
    });
    expect(res.body.participants[1].levelNumber ?? null).toBeNull();
  });
});
