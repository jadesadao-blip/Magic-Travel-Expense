/**
 * Integration tests for the settlement-preview and settlement-GET endpoints.
 *
 * Covers:
 *   GET /api/trips/:tripId/settlement-preview
 *     - Returns a settlement breakdown with a non-zero advance_usd when
 *       advance cash records exist for the trip
 *     - All calculator fields are forwarded as-is (advance_usd, net_expense_usd …)
 *     - 403 for a non-owner EMPLOYEE who has no trip role
 *     - 404 for an unknown tripId
 *
 *   GET /api/trips/:tripId/settlement
 *     - Returns the stored settlement record including advanceAmountLak and
 *       settlementAmount that were persisted when the trip was CLEARED
 *     - The arithmetic (settlementAmount = actualTotalLak − advanceAmountLak)
 *       is preserved as stored
 *     - 404 when no settlement record exists (trip not yet cleared)
 *     - 403 for a non-owner EMPLOYEE
 *
 * DB call routing for GET /settlement-preview:
 *   innerJoin → loadTripWithOwner
 *   calculateTripSettlement and buildTripLedger are module-mocked so their
 *   individual DB calls are not re-tested here; the route tests confirm that
 *   the endpoint surfaces whatever the calculator returns.
 *
 * DB call routing for GET /settlement:
 *   innerJoin  → loadTripWithOwner
 *   select #1  → tripSettlementsTable .where().limit(1)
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
    role: "FINANCE" as string,
    clerkUserId: "test_clerk_user",
    fullName: "Finance User",
    email: null as string | null,
  },

  // Returned from loadTripWithOwner (null → 404)
  tripWithOwner: null as null | {
    trip: Record<string, unknown>;
    ownerName: string;
  },

  // Returned from db.select().from(tripSettlementsTable).where().limit(1)
  settlementRow: null as null | Record<string, unknown>,

  // Returned from calculateTripSettlement mock
  calculatorResult: {
    advance_usd: 0,
    exchanged_usd: 0,
    remaining_usd: 0,
    advance_fcy: 0,
    spent_fcy: 0,
    remaining_fcy: 0,
    returned_fcy_as_usd: 0,
    returned_fcy_amount: 0,
    total_returned_usd: 0,
    net_expense_usd: 0,
    fcy_code: null as string | null,
  } as Record<string, unknown>,

  // Returned from buildTripLedger mock
  ledgerRows: [] as Record<string, unknown>[],

  // Trip role returned by getTripRole (null means no role)
  tripRole: null as string | null,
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
    ["FINANCE", "ADMIN", "SUPER_ADMIN", "PRESIDENT"].includes(user.role),
  isSuperAdmin: (user: any) => user.role === "SUPER_ADMIN",
  canManageAllTrips: (user: any) =>
    ["ADMIN", "SUPER_ADMIN", "PRESIDENT"].includes(user.role),
}));

vi.mock("../lib/tripPermissions", () => ({
  getTripRole: async (_tripId: number, userId: number) => {
    if (
      state.tripWithOwner &&
      state.tripWithOwner.trip.ownerId === userId
    ) {
      return "OWNER";
    }
    return state.tripRole;
  },
  canEditExpenses: () => true,
  canSubmitTrip: () => false,
  canDeleteTrip: () => false,
  canInviteCollaborator: () => false,
  getCollaboratorList: async () => [],
}));

vi.mock("../lib/tripData", () => ({
  budgetByTrips: async () => new Map(),
  spentByTrips: async () => new Map(),
  spentByCategories: async () => new Map(),
  serializeTrip: vi.fn(),
  serializeCategory: vi.fn(),
  serializeExpense: vi.fn(),
  attachmentsByExpenses: async () => new Map(),
  lakRate: () => 1,
}));

// Mock the settlement calculator so its internal DB queries are not re-tested
// here. The route tests focus on the endpoint's response plumbing, not the
// arithmetic inside the calculator (which has its own service tests).
vi.mock("../services/settlementCalculator", () => ({
  calculateTripSettlement: async () => ({ ...state.calculatorResult }),
}));

// Mock the ledger builder for the same reason.
vi.mock("../services/ledgerBuilder", () => ({
  buildTripLedger: async () => [...state.ledgerRows],
}));

// ---------------------------------------------------------------------------
// DB mock
//
// SELECT call routing:
//   - Any select that chains .innerJoin() → loadTripWithOwner
//   - Any select that chains .from().where().limit(1) → settlement row lookup
//   - Remaining .from().where() (other lookups) → []
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            // loadTripWithOwner uses innerJoin
            innerJoin: function (_other: unknown, _on: unknown) {
              return {
                where: function () {
                  return Promise.resolve(
                    state.tripWithOwner ? [state.tripWithOwner] : [],
                  );
                },
              };
            },
            // Direct where() — used by tripSettlementsTable lookup (GET /settlement)
            where: function () {
              return {
                limit: function () {
                  return Promise.resolve(
                    state.settlementRow ? [state.settlementRow] : [],
                  );
                },
                orderBy: function () {
                  return Promise.resolve([]);
                },
                then(
                  onFulfilled: (v: unknown[]) => unknown,
                  onRejected?: (e: unknown) => unknown,
                ) {
                  return Promise.resolve([]).then(onFulfilled, onRejected);
                },
                catch(onRejected: (e: unknown) => unknown) {
                  return Promise.resolve([]).catch(onRejected);
                },
                finally(onFinally: () => void) {
                  return Promise.resolve([]).finally(onFinally);
                },
              };
            },
          };
        },
      };
    },

    insert: function (_table: unknown) {
      return {
        values: function (_values: unknown) {
          return Promise.resolve([]);
        },
      };
    },

    update: function (_table: unknown) {
      return {
        set: function (_values: unknown) {
          return {
            where: function () {
              return { returning: () => Promise.resolve([]) };
            },
          };
        },
      };
    },

    delete: function (_table: unknown) {
      return {
        where: function () {
          return Promise.resolve([]);
        },
      };
    },
  },

  tripsTable: {},
  usersTable: {},
  budgetCategoriesTable: {},
  activitiesTable: {},
  dailyExpensesTable: {},
  attachmentsTable: {},
  exchangeLogsTable: {},
  tripStatusHistoryTable: {},
  tripSettlementsTable: { __table: "tripSettlements" },
  tripCollaboratorsTable: { __table: "tripCollaborators", role: "role", tripId: "tripId", userId: "userId" },
  advanceCashRecordsTable: { amountLak: "amountLak", tripId: "tripId", givenById: "givenById", givenAt: "givenAt" },
  perDiemRecordsTable: { __name: "perDiemRecordsTable" },
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  tripTemplatesTable: { __name: "tripTemplatesTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
  exportLogsTable: { __name: "exportLogsTable" },
  notificationsTable: { __table: "notifications" },
  aiJobsTable: { __name: "aiJobsTable" },
  companySettingsTable: { __name: "companySettingsTable" },
  externalExchangesTable: {},
} satisfies DbMockModule));

// ---------------------------------------------------------------------------
// Import the Express app AFTER all mocks are in place
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeTripRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    ownerId: 1,
    tripName: "Overseas Trip",
    destination: "Bangkok",
    startDate: "2025-09-01",
    endDate: "2025-09-07",
    baseCurrency: "USD",
    status: "APPROVED",
    exchangeRates: [],
    rejectionNote: null,
    createdAt: "2025-08-01T00:00:00Z",
    planEdited: false,
    participants: null,
    noBillLimitLak: null,
    perDiemEnabled: false,
    ...overrides,
  };
}

function makeSettlementRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 5,
    tripId: 10,
    actualTotalLak: 12000000,
    advanceAmountLak: 14000000,
    settlementAmount: -2000000,
    settlementFormula: "actualTotalLak(12000000) - advanceAmountLak(14000000)",
    paymentMethod: "BANK_TRANSFER",
    bankReference: "TXN-001",
    paymentNote: null,
    settledById: 2,
    settledAt: "2025-09-10T10:00:00Z",
    createdAt: "2025-09-10T10:00:00Z",
    advanceUsd: "700.00",
    exchangedUsd: "650.00",
    remainingUsd: "50.00",
    advanceFcy: "23000.00",
    spentFcy: "22000.00",
    remainingFcy: "1000.00",
    returnedFcyAsUsd: "46.50",
    returnedUsd: "50.00",
    returnedFcy: "1000.00",
    fcyCode: "THB",
    closingRate: "21500.00",
    netExpenseUsd: "603.50",
    ...overrides,
  };
}

function resetState() {
  vi.clearAllMocks();
  state.requestingUser = {
    id: 1,
    role: "FINANCE",
    clerkUserId: "test_clerk_user",
    fullName: "Finance User",
    email: null,
  };
  state.tripWithOwner = null;
  state.settlementRow = null;
  state.tripRole = null;
  state.calculatorResult = {
    advance_usd: 0,
    exchanged_usd: 0,
    remaining_usd: 0,
    advance_fcy: 0,
    spent_fcy: 0,
    remaining_fcy: 0,
    returned_fcy_as_usd: 0,
    returned_fcy_amount: 0,
    total_returned_usd: 0,
    net_expense_usd: 0,
    fcy_code: null,
  };
  state.ledgerRows = [];
}

const PREVIEW_ROUTE = "/api/trips/10/settlement-preview";
const SETTLEMENT_ROUTE = "/api/trips/10/settlement";

// ---------------------------------------------------------------------------
// GET /api/trips/:tripId/settlement-preview
// ---------------------------------------------------------------------------

describe("GET /api/trips/:tripId/settlement-preview", () => {
  beforeEach(() => {
    resetState();
    state.tripWithOwner = { trip: makeTripRow(), ownerName: "Alice" };
  });

  it("returns 200 with settlement and ledger when the trip exists and user has access", async () => {
    state.calculatorResult = {
      advance_usd: 700,
      exchanged_usd: 650,
      remaining_usd: 50,
      advance_fcy: 23000,
      spent_fcy: 22000,
      remaining_fcy: 1000,
      returned_fcy_as_usd: 46.5,
      returned_fcy_amount: 1000,
      total_returned_usd: 96.5,
      net_expense_usd: 603.5,
      fcy_code: "THB",
    };
    state.ledgerRows = [
      {
        type: "ADVANCE",
        date: "",
        description: "ຮັບເງິນຈາກຫ້ອງການ",
        usd_received: 700,
        usd_running: 700,
        fcy_running: 0,
      },
    ];

    const res = await request(app).get(PREVIEW_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("settlement");
    expect(res.body).toHaveProperty("ledger");
  });

  it("surfaces a non-zero advance_usd from the settlement calculator when advance cash records exist", async () => {
    // Simulate a 700 USD advance disbursement recorded against this trip.
    // The calculator (mocked here) would have summed advanceCashRecordsTable
    // rows — this test ensures the route forwards that total to the caller.
    state.calculatorResult = {
      advance_usd: 700,
      exchanged_usd: 0,
      remaining_usd: 700,
      advance_fcy: 0,
      spent_fcy: 0,
      remaining_fcy: 0,
      returned_fcy_as_usd: 0,
      returned_fcy_amount: 0,
      total_returned_usd: 0,
      net_expense_usd: 0,
      fcy_code: null,
    };

    const res = await request(app).get(PREVIEW_ROUTE);

    expect(res.status).toBe(200);
    // advance_usd is the USD advance total — directly sourced from
    // the advance_cash_records aggregation inside calculateTripSettlement.
    expect(res.body.settlement.advance_usd).toBe(700);
    // With no exchanges or spend, remaining_usd == advance_usd
    expect(res.body.settlement.remaining_usd).toBe(700);
  });

  it("returns net_expense_usd = advance_usd − total_returned_usd when money was exchanged and some returned", async () => {
    // advance=700, exchanged=650, returned(as USD)=46.5 → net_expense_usd=603.5
    state.calculatorResult = {
      advance_usd: 700,
      exchanged_usd: 650,
      remaining_usd: 50,
      advance_fcy: 23000,
      spent_fcy: 22000,
      remaining_fcy: 1000,
      returned_fcy_as_usd: 46.5,
      returned_fcy_amount: 1000,
      total_returned_usd: 96.5,
      net_expense_usd: 603.5,
      fcy_code: "THB",
    };

    const res = await request(app).get(PREVIEW_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body.settlement.advance_usd).toBe(700);
    expect(res.body.settlement.net_expense_usd).toBe(603.5);
    expect(res.body.settlement.fcy_code).toBe("THB");
  });

  it("returns 404 when the trip does not exist", async () => {
    state.tripWithOwner = null;

    const res = await request(app).get(PREVIEW_ROUTE);

    expect(res.status).toBe(404);
  });

  it("returns 403 for a non-owner EMPLOYEE with no trip role", async () => {
    state.tripWithOwner = { trip: makeTripRow({ ownerId: 99 }), ownerName: "Bob" };
    state.requestingUser = { ...state.requestingUser, id: 2, role: "EMPLOYEE" };

    const res = await request(app).get(PREVIEW_ROUTE);

    expect(res.status).toBe(403);
  });

  it("returns 200 for a FINANCE user who is not the trip owner", async () => {
    state.tripWithOwner = { trip: makeTripRow({ ownerId: 99 }), ownerName: "Bob" };
    state.requestingUser = { ...state.requestingUser, id: 2, role: "FINANCE" };

    const res = await request(app).get(PREVIEW_ROUTE);

    expect(res.status).toBe(200);
  });

  it("returns 400 when tripId is not numeric", async () => {
    const res = await request(app).get("/api/trips/not-a-number/settlement-preview");

    expect(res.status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// GET /api/trips/:tripId/settlement
// ---------------------------------------------------------------------------

describe("GET /api/trips/:tripId/settlement", () => {
  beforeEach(() => {
    resetState();
    state.tripWithOwner = { trip: makeTripRow({ status: "CLEARED" }), ownerName: "Alice" };
  });

  it("returns 200 with the stored settlement record when the trip has been cleared", async () => {
    state.settlementRow = makeSettlementRow();

    const res = await request(app).get(SETTLEMENT_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("id", 5);
    expect(res.body).toHaveProperty("tripId", 10);
  });

  it("returns advanceAmountLak that matches the advance cash total used when clearing the trip", async () => {
    // The settlement record was written during CLEARED status transition.
    // advanceAmountLak was computed as the SUM of advance_cash_records.amount_lak
    // for this trip. The GET endpoint must return it unchanged.
    state.settlementRow = makeSettlementRow({
      advanceAmountLak: 14000000,
      actualTotalLak: 12000000,
      settlementAmount: -2000000,
    });

    const res = await request(app).get(SETTLEMENT_ROUTE);

    expect(res.status).toBe(200);
    // advanceAmountLak mirrors the advance cash total recorded at clearing time
    expect(res.body).toHaveProperty("advanceAmountLak", 14000000);
  });

  it("returns settlementAmount = actualTotalLak − advanceAmountLak as stored", async () => {
    // actualTotalLak=12 000 000, advanceAmountLak=14 000 000 → settlementAmount=-2 000 000
    // Negative means the trip owner must RETURN funds to the company.
    state.settlementRow = makeSettlementRow({
      actualTotalLak: 12000000,
      advanceAmountLak: 14000000,
      settlementAmount: -2000000,
    });

    const res = await request(app).get(SETTLEMENT_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("settlementAmount", -2000000);
  });

  it("returns a positive settlementAmount when the trip owner spent more than they received in advance", async () => {
    // actualTotalLak=15 000 000, advanceAmountLak=10 000 000 → settlementAmount=5 000 000
    // Positive means the company must REIMBURSE the trip owner.
    state.settlementRow = makeSettlementRow({
      actualTotalLak: 15000000,
      advanceAmountLak: 10000000,
      settlementAmount: 5000000,
    });

    const res = await request(app).get(SETTLEMENT_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("advanceAmountLak", 10000000);
    expect(res.body).toHaveProperty("settlementAmount", 5000000);
  });

  it("returns 404 when no settlement record exists (trip not yet cleared)", async () => {
    state.settlementRow = null;

    const res = await request(app).get(SETTLEMENT_ROUTE);

    expect(res.status).toBe(404);
  });

  it("returns 403 for a non-owner EMPLOYEE", async () => {
    state.tripWithOwner = { trip: makeTripRow({ ownerId: 99, status: "CLEARED" }), ownerName: "Bob" };
    state.requestingUser = { ...state.requestingUser, id: 2, role: "EMPLOYEE" };

    const res = await request(app).get(SETTLEMENT_ROUTE);

    expect(res.status).toBe(403);
  });

  it("returns 404 when the trip does not exist", async () => {
    state.tripWithOwner = null;

    const res = await request(app).get(SETTLEMENT_ROUTE);

    expect(res.status).toBe(404);
  });

  it("returns 400 when tripId is not numeric", async () => {
    const res = await request(app).get("/api/trips/not-a-number/settlement");

    expect(res.status).toBe(400);
  });
});
