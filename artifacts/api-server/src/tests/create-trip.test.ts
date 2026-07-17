/**
 * Integration tests for the trip creation endpoint.
 *
 * Covers POST /api/trips
 *
 * What is verified:
 *  - A valid body persists the trip and returns 201 with the correct shape
 *  - Budget categories are inserted when provided in the body
 *  - Invalid exchange rates (zero/negative rate) receive 400
 *  - An exchange rate entry with no currency receives 400
 *  - An invalid/missing required field returns 400
 *
 * All DB and helper-module interactions are stubbed — no real Postgres calls
 * are made. tripData helpers (budgetByTrips, serializeTrip, serializeCategory)
 * are mocked at the module level so the test only exercises the route logic.
 *
 * DB call sequence for POST /api/trips:
 *   insert #1  → tripsTable INSERT … RETURNING  → new trip row
 *   insert #2  → tripStatusHistoryTable INSERT   (initial "created as X" row)
 *   insert #3  → tripCollaboratorsTable INSERT   (OWNER seed)
 *   insert #4  → budgetCategoriesTable INSERT    (only when categories provided)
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

  // Returned from the tripsTable INSERT … RETURNING
  tripRow: null as null | Record<string, unknown>,

  // Spy captures
  insertedTripValues: null as unknown,
  insertedHistoryValues: null as unknown,
  insertedCategoryValues: null as unknown,

  // Call counters reset in beforeEach
  insertCallCount: 0,
  budgetByTripsArgs: null as number[] | null,

  // Ids handed back from the budgetCategoriesTable INSERT … RETURNING {id}.
  // Set per-test to prove the route lines returned ids up with input
  // categories by index when building the pre-trip attachment plan.
  categoryReturningIds: null as null | { id: number }[],

  // Captures the plan passed to linkPreTripAttachments (categoryId → files).
  linkPreTripPlanArg: null as unknown,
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
}));

// Mock tripData helpers so we don't need to simulate their internal DB calls
vi.mock("../lib/tripData", () => ({
  lakRate: (currency: string, rates: { currency: string; rate: number }[]) => {
    if (!currency || currency === "LAK") return 1;
    const r = rates.find((e) => e.currency === currency);
    return r && r.rate > 0 ? r.rate : 1;
  },
  budgetByTrips: async (tripIds: number[]) => {
    state.budgetByTripsArgs = tripIds;
    const map = new Map<number, number>();
    for (const id of tripIds) map.set(id, 5000);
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
  }),
  serializeCategory: (cat: any, spent: number) => ({
    id: cat.id,
    tripId: cat.tripId,
    categoryName: cat.categoryName,
    subItem: cat.subItem ?? null,
    currency: cat.currency ?? "LAK",
    allocatedAmount: cat.allocatedAmount,
    allocatedAmountLak: cat.allocatedAmount * (cat.rateSnapshot ?? 1),
    spentAmount: spent,
    remaining: cat.allocatedAmount * (cat.rateSnapshot ?? 1) - spent,
  }),
  serializeExpense: vi.fn(),
  attachmentsByExpenses: async () => new Map(),
  buildParticipantUserIdResolver: () => () => null,
}));

// Drizzle mock — handles insert calls for POST /api/trips:
//   insert #1  → tripsTable INSERT … RETURNING
//   insert #2  → budgetCategoriesTable INSERT (no returning needed)
vi.mock("../lib/tripCode", () => ({
  generateTripCode: async () => null,
}));

// Per-diem generator is exercised separately; here we only assert the create
// endpoint invokes it for ACTIVE-created trips and tolerates its failure.
vi.mock("../lib/perDiemExpenseGenerator", () => ({
  generatePerDiemExpenses: vi.fn(async () => 0),
  deletePerDiemExpenses: vi.fn(async () => 0),
}));

// Pre-trip generator/linker are exercised in isolation elsewhere; here we only
// assert the create endpoint builds the attachment plan (categoryId → files)
// from the INSERT … RETURNING ids and hands it to the linker.
vi.mock("../lib/preTripExpenseGenerator", () => ({
  generatePreTripExpenses: vi.fn(async () => 0),
  linkPreTripAttachments: vi.fn(async (_tripId: number, plan: unknown) => {
    state.linkPreTripPlanArg = plan;
    return 0;
  }),
}));

vi.mock("@workspace/db", () => ({
  db: {
    insert: function (_table: unknown) {
      return {
        values: function (values: unknown) {
          state.insertCallCount++;
          if (state.insertCallCount === 1) {
            state.insertedTripValues = values;
            return {
              returning: () =>
                Promise.resolve(state.tripRow ? [state.tripRow] : []),
              onConflictDoNothing: () => Promise.resolve(),
            };
          }
          if (state.insertCallCount === 2) {
            // initial status-history insert
            state.insertedHistoryValues = values;
            return {
              returning: () => Promise.resolve([]),
              onConflictDoNothing: () => Promise.resolve(),
            };
          }
          if (state.insertCallCount === 3) {
            // collaborator insert (onConflictDoNothing, no returning)
            return {
              returning: () => Promise.resolve([]),
              onConflictDoNothing: () => Promise.resolve(),
            };
          }
          if (state.insertCallCount === 4) {
            state.insertedCategoryValues = values;
            return {
              // INSERT … RETURNING {id} — hands back one id per input row, in
              // the same order the VALUES were supplied.
              returning: () =>
                Promise.resolve(
                  state.categoryReturningIds ??
                    (Array.isArray(values)
                      ? values.map((_c: unknown, i: number) => ({ id: 100 + i }))
                      : []),
                ),
              onConflictDoNothing: () => Promise.resolve(),
            };
          }
          return {
            returning: () => Promise.resolve([]),
            onConflictDoNothing: () => Promise.resolve(),
          };
        },
      };
    },
    select: function () {
      return {
        from: function () {
          return {
            where: function () {
              return {
                orderBy: function () {
                  // Return whatever categories were inserted, adding synthetic ids
                  const cats = state.insertedCategoryValues;
                  if (!Array.isArray(cats)) return Promise.resolve([]);
                  return Promise.resolve(
                    cats.map((c: Record<string, unknown>, i: number) => ({
                      id: 100 + i,
                      ...c,
                    })),
                  );
                },
              };
            },
          };
        },
      };
    },
  },

  tripsTable: {},
  budgetCategoriesTable: {},
  activitiesTable: {},
  dailyExpensesTable: {},
  attachmentsTable: {},
  usersTable: {},
  tripCollaboratorsTable: {},
  tripTemplatesTable: {},
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashRecordsTable: { __name: "advanceCashRecordsTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  perDiemRecordsTable: { __name: "perDiemRecordsTable" },
  tripStatusHistoryTable: { __name: "tripStatusHistoryTable" },
  tripSettlementsTable: { __name: "tripSettlementsTable" },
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
import { generatePerDiemExpenses } from "../lib/perDiemExpenseGenerator";
import { linkPreTripAttachments } from "../lib/preTripExpenseGenerator";

const generatePerDiemMock = generatePerDiemExpenses as ReturnType<typeof vi.fn>;
const linkPreTripMock = linkPreTripAttachments as ReturnType<typeof vi.fn>;

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeTripRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    ownerId: 1,
    tripName: "Bangkok Conference",
    destination: "Bangkok",
    startDate: "2025-09-01",
    endDate: "2025-09-05",
    baseCurrency: "LAK",
    status: "DRAFT",
    exchangeRates: [],
    createdAt: "2025-08-01T00:00:00Z",
    ...overrides,
  };
}

const POST_ROUTE = "/api/trips";

const VALID_BODY = {
  tripName: "Bangkok Conference",
  destination: "Bangkok",
  startDate: "2025-09-01",
  endDate: "2025-09-05",
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("POST /api/trips", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.insertCallCount = 0;
    state.tripRow = makeTripRow();
    state.insertedTripValues = null;
    state.insertedHistoryValues = null;
    state.insertedCategoryValues = null;
    state.budgetByTripsArgs = null;
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: null,
    };
  });

  // -------------------------------------------------------------------------
  // Happy path — minimal body
  // -------------------------------------------------------------------------

  it("returns 201 with the created trip when the body is valid", async () => {
    const res = await request(app).post(POST_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(res.body.id).toBe(7);
    expect(res.body.tripName).toBe("Bangkok Conference");
    expect(res.body.destination).toBe("Bangkok");
    expect(res.body.status).toBe("DRAFT");
    expect(res.body.ownerId).toBe(1);
  });

  it("returns an empty categories array when no categories are provided", async () => {
    const res = await request(app).post(POST_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(res.body.categories).toEqual([]);
  });

  it("persists the trip to the DB with the requesting user's id as ownerId", async () => {
    await request(app).post(POST_ROUTE).send(VALID_BODY);

    expect(state.insertCallCount).toBeGreaterThanOrEqual(1);
    expect(state.insertedTripValues).toMatchObject({
      ownerId: 1,
      tripName: "Bangkok Conference",
      destination: "Bangkok",
    });
  });

  it("records an initial status-history row (fromStatus === toStatus) with the creator", async () => {
    const res = await request(app).post(POST_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(state.insertedHistoryValues).toMatchObject({
      tripId: 7,
      fromStatus: "DRAFT",
      toStatus: "DRAFT",
      changedById: 1,
      changedByName: "Test User",
      note: null,
    });
  });

  it("records the initial status-history row as ACTIVE for ACTIVE-created trips", async () => {
    state.tripRow = makeTripRow({ status: "ACTIVE" });

    const res = await request(app)
      .post(POST_ROUTE)
      .send({ ...VALID_BODY, status: "ACTIVE" });

    expect(res.status).toBe(201);
    expect(state.insertedHistoryValues).toMatchObject({
      tripId: 7,
      fromStatus: "ACTIVE",
      toStatus: "ACTIVE",
      changedById: 1,
      changedByName: "Test User",
    });
  });

  it("calls budgetByTrips with the new trip's id", async () => {
    await request(app).post(POST_ROUTE).send(VALID_BODY);

    expect(state.budgetByTripsArgs).toEqual([7]);
  });

  it("reflects the totalBudget returned by budgetByTrips in the response", async () => {
    // The mock always returns 5000 per trip id
    const res = await request(app).post(POST_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(res.body.totalBudget).toBe(5000);
  });

  // -------------------------------------------------------------------------
  // Happy path — with budget categories
  // -------------------------------------------------------------------------

  it("inserts budget categories when provided in the body", async () => {
    const body = {
      ...VALID_BODY,
      categories: [
        { categoryName: "Accommodation", allocatedAmount: 3000000 },
        { categoryName: "Meals", allocatedAmount: 1000000 },
      ],
    };

    const res = await request(app).post(POST_ROUTE).send(body);

    expect(res.status).toBe(201);
    // insert #4 should have been called with the category rows
    // (insert #2 is the initial status-history row, #3 the collaborator row)
    expect(state.insertCallCount).toBe(4);
    expect(state.insertedCategoryValues).toMatchObject([
      { tripId: 7, categoryName: "Accommodation", subItem: null, allocatedAmount: 3000000, currency: "LAK" },
      { tripId: 7, categoryName: "Meals", subItem: null, allocatedAmount: 1000000, currency: "LAK" },
    ]);
  });

  it("does not call the categories insert when an empty categories array is provided", async () => {
    const res = await request(app)
      .post(POST_ROUTE)
      .send({ ...VALID_BODY, categories: [] });

    expect(res.status).toBe(201);
    // Trip insert (#1) + initial history insert (#2) + collaborator seed
    // insert (#3); no categories insert
    expect(state.insertCallCount).toBe(3);
  });

  // -------------------------------------------------------------------------
  // Exchange rate validation
  // -------------------------------------------------------------------------

  it("returns 400 when an exchange rate entry has a rate of zero", async () => {
    const res = await request(app)
      .post(POST_ROUTE)
      .send({
        ...VALID_BODY,
        exchangeRates: [{ currency: "THB", rate: 0 }],
      });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when an exchange rate entry has a negative rate", async () => {
    const res = await request(app)
      .post(POST_ROUTE)
      .send({
        ...VALID_BODY,
        exchangeRates: [{ currency: "USD", rate: -1 }],
      });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when an exchange rate entry is missing a currency", async () => {
    const res = await request(app)
      .post(POST_ROUTE)
      .send({
        ...VALID_BODY,
        exchangeRates: [{ currency: "", rate: 45 }],
      });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 201 when valid exchange rates are provided", async () => {
    const res = await request(app)
      .post(POST_ROUTE)
      .send({
        ...VALID_BODY,
        exchangeRates: [
          { currency: "THB", rate: 160 },
          { currency: "USD", rate: 21000 },
        ],
      });

    expect(res.status).toBe(201);
    expect(state.insertedTripValues).toMatchObject({
      exchangeRates: [
        { currency: "THB", rate: 160 },
        { currency: "USD", rate: 21000 },
      ],
    });
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when tripName is missing", async () => {
    const res = await request(app)
      .post(POST_ROUTE)
      .send({ startDate: "2025-09-01", endDate: "2025-09-05" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when startDate is missing", async () => {
    const res = await request(app)
      .post(POST_ROUTE)
      .send({ tripName: "Trip", endDate: "2025-09-05" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when endDate is missing", async () => {
    const res = await request(app)
      .post(POST_ROUTE)
      .send({ tripName: "Trip", startDate: "2025-09-01" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Per-diem auto-generation for ACTIVE-created trips
  // -------------------------------------------------------------------------

  it("auto-generates per-diem expenses when the trip is created directly in ACTIVE status", async () => {
    state.tripRow = makeTripRow({ status: "ACTIVE" });

    const res = await request(app)
      .post(POST_ROUTE)
      .send({ ...VALID_BODY, status: "ACTIVE" });

    expect(res.status).toBe(201);
    expect(generatePerDiemMock).toHaveBeenCalledWith(7);
  });

  it("does not auto-generate per-diem expenses for DRAFT-created trips", async () => {
    const res = await request(app).post(POST_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(generatePerDiemMock).not.toHaveBeenCalled();
  });

  it("still returns 201 when per-diem generation throws (non-fatal)", async () => {
    state.tripRow = makeTripRow({ status: "ACTIVE" });
    generatePerDiemMock.mockRejectedValueOnce(new Error("per-diem boom"));

    const res = await request(app)
      .post(POST_ROUTE)
      .send({ ...VALID_BODY, status: "ACTIVE" });

    expect(res.status).toBe(201);
    expect(res.body.id).toBe(7);
  });

  // -------------------------------------------------------------------------
  // Pre-trip attachment plan — RETURNING id ↔ input category ordering
  // -------------------------------------------------------------------------

  it("maps each category's attachments to its RETURNING id by index for the pre-trip linker", async () => {
    state.tripRow = makeTripRow({ status: "ACTIVE" });
    // Non-contiguous ids in VALUES order — a plain index bug would surface as a
    // mismatched categoryId.
    state.categoryReturningIds = [{ id: 501 }, { id: 777 }, { id: 640 }];

    const res = await request(app)
      .post(POST_ROUTE)
      .send({
        ...VALID_BODY,
        status: "ACTIVE",
        categories: [
          {
            categoryName: "ຄ່າປີ້ຍົນ",
            allocatedAmount: 1_000_000,
            attachments: [{ fileType: "pdf", fileUrl: "/objects/flight.pdf" }],
          },
          {
            categoryName: "ຄ່າທີ່ພັກ",
            allocatedAmount: 2_000_000,
            attachments: [{ fileType: "pdf", fileUrl: "/objects/accom.pdf" }],
          },
          {
            categoryName: "ຄ່າວີຊາ",
            allocatedAmount: 500_000,
            attachments: [{ fileType: "pdf", fileUrl: "/objects/visa.pdf" }],
          },
        ],
      });

    expect(res.status).toBe(201);
    expect(linkPreTripMock).toHaveBeenCalledTimes(1);

    const [tripIdArg, planArg] = linkPreTripMock.mock.calls[0];
    expect(tripIdArg).toBe(7);
    // The i-th category's attachments must ride on the i-th RETURNING id.
    expect(planArg).toEqual([
      { categoryId: 501, attachments: [{ fileType: "pdf", fileUrl: "/objects/flight.pdf" }] },
      { categoryId: 777, attachments: [{ fileType: "pdf", fileUrl: "/objects/accom.pdf" }] },
      { categoryId: 640, attachments: [{ fileType: "pdf", fileUrl: "/objects/visa.pdf" }] },
    ]);
  });

  it("only adds plan entries for categories that carry attachments", async () => {
    state.tripRow = makeTripRow({ status: "ACTIVE" });
    state.categoryReturningIds = [{ id: 501 }, { id: 777 }];

    const res = await request(app)
      .post(POST_ROUTE)
      .send({
        ...VALID_BODY,
        status: "ACTIVE",
        categories: [
          { categoryName: "ຄ່າປີ້ຍົນ", allocatedAmount: 1_000_000 },
          {
            categoryName: "ຄ່າທີ່ພັກ",
            allocatedAmount: 2_000_000,
            attachments: [{ fileType: "pdf", fileUrl: "/objects/accom.pdf" }],
          },
        ],
      });

    expect(res.status).toBe(201);
    expect(state.linkPreTripPlanArg).toEqual([
      { categoryId: 777, attachments: [{ fileType: "pdf", fileUrl: "/objects/accom.pdf" }] },
    ]);
  });

  it("does not attempt to link pre-trip attachments for DRAFT trips", async () => {
    // DRAFT trips never auto-generate pre-trip expenses, so the linker is skipped.
    const res = await request(app)
      .post(POST_ROUTE)
      .send({
        ...VALID_BODY,
        categories: [
          {
            categoryName: "ຄ່າປີ້ຍົນ",
            allocatedAmount: 1_000_000,
            attachments: [{ fileType: "pdf", fileUrl: "/objects/flight.pdf" }],
          },
        ],
      });

    expect(res.status).toBe(201);
    expect(linkPreTripMock).not.toHaveBeenCalled();
  });
});
