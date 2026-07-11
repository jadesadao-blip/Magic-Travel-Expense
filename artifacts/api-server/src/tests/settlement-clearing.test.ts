/**
 * Dedicated integration tests for the APPROVED→CLEARED status-update block.
 *
 * Covers:
 *   POST /api/trips/:tripId/status  { status: "CLEARED" }
 *
 *   Multi-currency write path
 *     - All multi-currency columns (advanceUsd, fcyCode, closingRate, …) are
 *       written correctly from calculateTripSettlement output
 *     - closingRate is derived as returned_fcy_as_usd / returned_fcy_amount
 *     - closingRate is null when no FCY was returned (returned_fcy_amount === 0)
 *     - LAK single-currency columns (actualTotalLak, advanceAmountLak,
 *       settlementAmount, paymentMethod) are always written alongside the
 *       multi-currency breakdown
 *
 *   Error path
 *     - A rejection from calculateTripSettlement returns 500
 *     - After the 500 the settlement row is NOT written to the DB
 *
 *   Access-control guards (focused subset)
 *     - FINANCE role may clear an APPROVED trip
 *     - ADMIN role may clear an APPROVED trip
 *     - EMPLOYEE (non-finance) receives 403
 *     - Attempting to clear a non-APPROVED trip (e.g. SUBMITTED) receives 403
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: {
    id: 7,
    role: "FINANCE" as string,
    clerkUserId: "finance_clerk_user",
    fullName: "Finance User",
    email: null as string | null,
  },

  // Returned by loadTripWithOwner — null forces a 404
  tripWithOwner: null as null | { trip: Record<string, unknown>; ownerName: string },

  // Returned by the trips UPDATE … RETURNING
  updatedTripRow: null as null | Record<string, unknown>,

  // Captures the values passed to db.insert(tripSettlementsTable).values(…)
  insertedSettlementValues: null as Record<string, unknown> | null,

  // Captures the values passed to db.insert(tripStatusHistoryTable).values(…)
  insertedHistoryValues: null as Record<string, unknown> | null,

  // Spent total (LAK) used by spentByTrips
  tripSpentLak: 0,

  // Advance cash total (LAK) from advance_cash_records aggregate
  advanceTotalLak: 0,
  // Reserve (ເງິນແຮ / "V."-prefixed) budget categories returned by the
  // budgetCategoriesTable select the CLEARED path uses to derive advanceAmountLak.
  reserveCategories: [] as Array<{
    categoryName: string;
    allocatedAmount: number;
    rateSnapshot: number | null;
  }>,

  // Return value of calculateTripSettlement — override per-test for multi-currency scenarios
  settlementResult: {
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

  // When true, calculateTripSettlement will throw instead of resolving
  settlementShouldThrow: false,

  // Call counters reset in beforeEach
  insertCallCount: 0,
  updateCallCount: 0,
  transactionCallCount: 0,

  // When true the history insert inside the transaction will throw.
  historyInsertShouldThrow: false,

  // Ordered log of settlement-table operations: "delete" | "insert"
  // Used to assert delete always precedes insert in the clearing sequence.
  settlementOps: [] as string[],

  // In-memory settlement row store: simulates what the DB would hold.
  // delete clears it; insert appends to it. Allows asserting exactly 1 row
  // remains after consecutive clears.
  settlementRows: [] as Record<string, unknown>[],

  // When true, the SECOND call to db.insert(tripSettlementsTable).values()
  // throws a PostgreSQL-style 23505 unique_violation error, simulating two
  // concurrent CLEARED requests racing on the DB unique constraint.
  secondSettlementInsertThrows23505: false,

  // Tracks how many times db.insert(tripSettlementsTable).values() was called.
  settlementInsertCallCount: 0,

  // When true, db.update(tripsTable).set(…).where(…).returning() throws
  // inside the transaction, simulating a failed trip-status UPDATE.
  updateShouldThrow: false,

  // When true, generatePerDiemExpenses throws inside the DRAFT→ACTIVE transaction.
  perDiemShouldThrow: false,

  // When true, the FIRST db.insert(tripSettlementsTable).values() throws a
  // non-23505 error, simulating a generic DB failure during the settlement write.
  settlementInsertShouldThrow: false,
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
  getAuth: () => ({ userId: "finance_clerk_user" }),
  clerkClient: {},
}));

vi.mock("../lib/auth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.appUser = { ...state.requestingUser };
    next();
  },
  canSeeAllTrips: (user: any) =>
    ["MANAGER", "PRESIDENT", "FINANCE", "ADMIN", "SUPER_ADMIN"].includes(user.role),
  isSuperAdmin: (user: any) => user.role === "SUPER_ADMIN",
}));

vi.mock("../lib/tripPermissions", () => ({
  getTripRole: async (_tripId: number, userId: number) => {
    if (state.tripWithOwner && state.tripWithOwner.trip.ownerId === userId) return "OWNER";
    return null;
  },
  canEditExpenses: () => true,
  canSubmitTrip: () => false,
}));

vi.mock("../lib/tripData", () => ({
  budgetByTrips: async (tripIds: number[]) => {
    const m = new Map<number, number>();
    for (const id of tripIds) m.set(id, 0);
    return m;
  },
  spentByTrips: async (tripIds: number[]) => {
    const m = new Map<number, number>();
    for (const id of tripIds) m.set(id, state.tripSpentLak);
    return m;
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
  serializeCategory: vi.fn(),
  serializeExpense: vi.fn(),
  attachmentsByExpenses: async () => new Map(),
  lakRate: () => 1,
}));

// The CLEARED path calls calculateTripSettlement to build the multi-currency
// breakdown. Allow per-test control over both the resolved value and throw.
vi.mock("../services/settlementCalculator", () => ({
  calculateTripSettlement: async () => {
    if (state.settlementShouldThrow) {
      throw new Error("DB connection lost");
    }
    return state.settlementResult;
  },
}));

// The DRAFT→ACTIVE path calls generatePerDiemExpenses inside the transaction.
// Allow per-test control over whether it throws.
vi.mock("../lib/perDiemExpenseGenerator", () => ({
  generatePerDiemExpenses: async () => {
    if (state.perDiemShouldThrow) {
      throw new Error("per-diem generation failed");
    }
  },
}));

// ---------------------------------------------------------------------------
// DB mock
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => {
  const db: any = {
    transaction: async function (callback: (tx: any) => Promise<unknown>) {
      state.transactionCallCount++;
      // Snapshot mutable counters before the callback so we can restore them
      // on error, simulating Drizzle's transactional rollback semantics.
      const snapshotInsertCallCount = state.insertCallCount;
      const snapshotInsertedHistoryValues = state.insertedHistoryValues;
      const snapshotUpdateCallCount = state.updateCallCount;
      try {
        return await callback(db);
      } catch (err) {
        state.insertCallCount = snapshotInsertCallCount;
        state.insertedHistoryValues = snapshotInsertedHistoryValues;
        state.updateCallCount = snapshotUpdateCallCount;
        throw err;
      }
    },

    select: function (_fields?: unknown) {
      return {
        from: function (table: any) {
          // The CLEARED path derives advanceAmountLak from the reserve BUDGET
          // categories (ເງິນແຮ / "V."-prefixed) via a plain
          // select().from(budgetCategoriesTable).where(...) — branch on the
          // table so only that query receives reserve rows; every other direct
          // -await select keeps its prior empty/ignored shape.
          const directRows =
            table && table.__table === "budgetCategories"
              ? state.reserveCategories
              : [{ total: state.advanceTotalLak }];
          return {
            // Used by loadTripWithOwner
            innerJoin: function (_other: unknown, _on: unknown) {
              return {
                where: function () {
                  return Promise.resolve(
                    state.tripWithOwner ? [state.tripWithOwner] : [],
                  );
                },
              };
            },
            // Used by the reserve budget-category select and other selects
            where: function () {
              return {
                then(
                  onFulfilled: (v: unknown[]) => unknown,
                  onRejected?: (e: unknown) => unknown,
                ) {
                  return Promise.resolve(directRows).then(
                    onFulfilled,
                    onRejected,
                  );
                },
                catch(onRejected: (e: unknown) => unknown) {
                  return Promise.resolve(directRows).catch(onRejected);
                },
                finally(onFinally: () => void) {
                  return Promise.resolve(directRows).finally(onFinally);
                },
                orderBy: function () {
                  return Promise.resolve([]);
                },
                limit: function () {
                  return Promise.resolve([]);
                },
              };
            },
          };
        },
      };
    },

    update: function (_table: unknown) {
      state.updateCallCount++;
      return {
        set: function (_values: unknown) {
          return {
            where: function () {
              return {
                returning: function () {
                  if (state.updateShouldThrow) {
                    return Promise.reject(new Error("trip update failed"));
                  }
                  return Promise.resolve(
                    state.updatedTripRow ? [state.updatedTripRow] : [],
                  );
                },
              };
            },
          };
        },
      };
    },

    insert: function (table: any) {
      return {
        values: function (values: unknown) {
          if (table.__table === "tripSettlements") {
            state.settlementInsertCallCount++;
            if (state.settlementInsertShouldThrow) {
              return Promise.reject(new Error("settlement insert failed"));
            }
            if (
              state.secondSettlementInsertThrows23505 &&
              state.settlementInsertCallCount >= 2
            ) {
              const err = new Error("duplicate key value violates unique constraint");
              (err as any).code = "23505";
              return Promise.reject(err);
            }
            state.insertedSettlementValues = values as Record<string, unknown>;
            state.settlementRows.push(values as Record<string, unknown>);
            state.settlementOps.push("insert");
            return Promise.resolve([]);
          } else if (table.__table === "notifications") {
            return Promise.resolve([]);
          } else {
            // history insert
            if (state.historyInsertShouldThrow) {
              return Promise.reject(new Error("history insert failed"));
            }
            state.insertCallCount++;
            state.insertedHistoryValues = values as Record<string, unknown>;
            return Promise.resolve([]);
          }
        },
      };
    },

    delete: function (table: any) {
      return {
        where: function () {
          if (table.__table === "tripSettlements") {
            // Simulate DELETE WHERE tripId = ... by clearing all rows in the
            // in-memory store (tests only use a single trip, trip 42).
            state.settlementRows.length = 0;
            state.settlementOps.push("delete");
          }
          return Promise.resolve([]);
        },
      };
    },
  };

  return {
    db,
    tripsTable: {},
    usersTable: {},
    budgetCategoriesTable: { __table: "budgetCategories" },
    activitiesTable: {},
    dailyExpensesTable: {},
    attachmentsTable: {},
    exchangeLogsTable: {},
    tripStatusHistoryTable: {},
    tripSettlementsTable: { __table: "tripSettlements" },
    tripCollaboratorsTable: { __table: "tripCollaborators", role: "role", tripId: "tripId", userId: "userId" },
    advanceCashRecordsTable: { amountLak: "amountLak", tripId: "tripId", givenById: "givenById", givenAt: "givenAt" },
    employeeLevelsTable: { __name: "employeeLevelsTable" },
    masterCategoriesTable: { __name: "masterCategoriesTable" },
    advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
    overseasAllowancesTable: { __name: "overseasAllowancesTable" },
    perDiemRecordsTable: { __name: "perDiemRecordsTable" },
    tripTemplatesTable: { __name: "tripTemplatesTable" },
    tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
    exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
    exportLogsTable: { __name: "exportLogsTable" },
    notificationsTable: { __table: "notifications" },
    aiJobsTable: { __name: "aiJobsTable" },
    companySettingsTable: { __name: "companySettingsTable" },
    externalExchangesTable: {},
  } satisfies DbMockModule;
});

// ---------------------------------------------------------------------------
// Import the Express app AFTER all mocks are in place
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeTripRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    ownerId: 99,
    tripName: "Settlement Test Trip",
    destination: "Bangkok",
    startDate: "2025-11-01",
    endDate: "2025-11-07",
    baseCurrency: "LAK",
    status: "APPROVED",
    exchangeRates: [],
    rejectionNote: null,
    createdAt: "2025-10-01T00:00:00Z",
    planEdited: false,
    participants: null,
    approverId: null,
    ...overrides,
  };
}

const ROUTE = "/api/trips/42/status";

// ---------------------------------------------------------------------------
// Shared reset
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks();
  state.requestingUser = {
    id: 7,
    role: "FINANCE",
    clerkUserId: "finance_clerk_user",
    fullName: "Finance User",
    email: null,
  };
  state.tripWithOwner = {
    trip: makeTripRow({ status: "APPROVED", ownerId: 99 }),
    ownerName: "Trip Owner",
  };
  state.updatedTripRow = makeTripRow({ status: "CLEARED" });
  state.insertedSettlementValues = null;
  state.insertedHistoryValues = null;
  state.tripSpentLak = 0;
  state.advanceTotalLak = 0;
  state.reserveCategories = [];
  state.settlementShouldThrow = false;
  state.settlementResult = {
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
  state.insertCallCount = 0;
  state.updateCallCount = 0;
  state.transactionCallCount = 0;
  state.historyInsertShouldThrow = false;
  state.settlementOps = [];
  state.settlementRows = [];
  state.secondSettlementInsertThrows23505 = false;
  state.settlementInsertCallCount = 0;
  state.updateShouldThrow = false;
  state.perDiemShouldThrow = false;
  state.settlementInsertShouldThrow = false;
});

// ---------------------------------------------------------------------------
// Access control
// ---------------------------------------------------------------------------

describe("APPROVED→CLEARED — access control", () => {
  it("allows a FINANCE user to clear an APPROVED trip", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
  });

  it("allows an ADMIN user to clear an APPROVED trip", async () => {
    state.requestingUser = { ...state.requestingUser, id: 8, role: "ADMIN" };

    const res = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
  });

  it("returns 403 when a plain EMPLOYEE (non-owner) attempts to clear", async () => {
    state.requestingUser = { ...state.requestingUser, id: 55, role: "EMPLOYEE" };

    const res = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(403);
  });

  it("returns 403 when FINANCE attempts to clear a trip that is not APPROVED", async () => {
    state.tripWithOwner = {
      trip: makeTripRow({ status: "SUBMITTED", ownerId: 99 }),
      ownerName: "Trip Owner",
    };

    const res = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// Multi-currency write path
// ---------------------------------------------------------------------------

describe("APPROVED→CLEARED — multi-currency settlement write", () => {
  it("writes all multi-currency columns with correct fixed-precision strings", async () => {
    state.settlementResult = {
      advance_usd: 1000,
      exchanged_usd: 800,
      remaining_usd: 200,
      advance_fcy: 28000,
      spent_fcy: 20000,
      remaining_fcy: 3000,
      returned_fcy_as_usd: 140,
      returned_fcy_amount: 5000,
      total_returned_usd: 340,
      net_expense_usd: 660,
      fcy_code: "THB",
    };

    const res = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
    expect(state.insertedSettlementValues).toMatchObject({
      tripId: 42,
      advanceUsd: "1000.00",
      exchangedUsd: "800.00",
      remainingUsd: "200.00",
      advanceFcy: "28000.00",
      spentFcy: "20000.00",
      remainingFcy: "3000.00",
      returnedFcyAsUsd: "140.00",
      returnedFcy: "5000.00",
      returnedUsd: "340.00",
      netExpenseUsd: "660.00",
      fcyCode: "THB",
    });
  });

  it("computes closingRate as returned_fcy_as_usd / returned_fcy_amount (4 decimal places)", async () => {
    state.settlementResult = {
      advance_usd: 1000,
      exchanged_usd: 800,
      remaining_usd: 200,
      advance_fcy: 28000,
      spent_fcy: 20000,
      remaining_fcy: 3000,
      returned_fcy_as_usd: 140,
      returned_fcy_amount: 5000,
      total_returned_usd: 340,
      net_expense_usd: 660,
      fcy_code: "THB",
    };

    const res = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
    // 140 / 5000 = 0.028 → stored as "0.0280"
    expect(state.insertedSettlementValues).toMatchObject({
      closingRate: "0.0280",
    });
  });

  it("stores closingRate as null when no foreign currency was returned", async () => {
    state.settlementResult = {
      advance_usd: 500,
      exchanged_usd: 0,
      remaining_usd: 500,
      advance_fcy: 0,
      spent_fcy: 0,
      remaining_fcy: 0,
      returned_fcy_as_usd: 0,
      returned_fcy_amount: 0,
      total_returned_usd: 500,
      net_expense_usd: 0,
      fcy_code: null,
    };

    const res = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
    expect(state.insertedSettlementValues).toMatchObject({
      fcyCode: null,
      closingRate: null,
    });
  });

  it("always writes the LAK single-currency columns alongside the multi-currency breakdown", async () => {
    state.tripSpentLak = 12_000_000;
    // Reserve budget (ເງິນແຮ) of 10,000,000 LAK is the "advance given".
    state.reserveCategories = [
      { categoryName: "ເງິນແຮ", allocatedAmount: 10_000_000, rateSnapshot: 1 },
    ];
    state.settlementResult = {
      advance_usd: 1000,
      exchanged_usd: 800,
      remaining_usd: 200,
      advance_fcy: 28000,
      spent_fcy: 20000,
      remaining_fcy: 3000,
      returned_fcy_as_usd: 140,
      returned_fcy_amount: 5000,
      total_returned_usd: 340,
      net_expense_usd: 660,
      fcy_code: "THB",
    };

    const res = await request(app)
      .post(ROUTE)
      .send({
        status: "CLEARED",
        paymentMethod: "BANK_TRANSFER",
        bankReference: "TXN-9988",
      });

    expect(res.status).toBe(200);
    expect(state.insertedSettlementValues).toMatchObject({
      actualTotalLak: 12_000_000,
      advanceAmountLak: 10_000_000,
      settlementAmount: 2_000_000,
      paymentMethod: "BANK_TRANSFER",
      bankReference: "TXN-9988",
    });
  });

  it("stores the resolvedPaymentMethod (SALARY_DEDUCTION) and paymentNote in the settlement row", async () => {
    state.tripSpentLak = 5_000_000;
    state.reserveCategories = [
      { categoryName: "ເງິນແຮ", allocatedAmount: 7_000_000, rateSnapshot: 1 },
    ];

    const res = await request(app)
      .post(ROUTE)
      .send({
        status: "CLEARED",
        paymentMethod: "SALARY_DEDUCTION",
        paymentNote: "ຫັກເງິນເດືອນເດືອນ 12",
      });

    expect(res.status).toBe(200);
    expect(state.insertedSettlementValues).toMatchObject({
      paymentMethod: "SALARY_DEDUCTION",
      paymentNote: "ຫັກເງິນເດືອນເດືອນ 12",
      bankReference: null,
    });
  });

  it("writes the settledById from the acting user's id", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
    expect(state.insertedSettlementValues).toMatchObject({
      settledById: 7,
    });
  });
});

// ---------------------------------------------------------------------------
// Error path — calculateTripSettlement throws
// ---------------------------------------------------------------------------

describe("APPROVED→CLEARED — calculateTripSettlement error path", () => {
  it("returns 500 when calculateTripSettlement rejects", async () => {
    state.settlementShouldThrow = true;

    const res = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(500);
  });

  it("does not write a settlement row to the DB when calculateTripSettlement rejects", async () => {
    state.settlementShouldThrow = true;

    await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(state.insertedSettlementValues).toBeNull();
  });

  it("does not update the trip status when calculateTripSettlement rejects", async () => {
    state.settlementShouldThrow = true;

    await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(state.updateCallCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Re-clear idempotency — delete-then-insert prevents duplicate rows
// ---------------------------------------------------------------------------

describe("APPROVED→CLEARED — re-clear idempotency", () => {
  it("calls db.delete on the settlements table before inserting, so a prior record is replaced", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
    // Exact operation order: delete must precede insert
    expect(state.settlementOps).toEqual(["delete", "insert"]);
    // Exactly one row in the in-memory store after a single clear
    expect(state.settlementRows).toHaveLength(1);
  });

  it("after two consecutive CLEARED transitions only one settlement row exists (delete precedes every insert)", async () => {
    // First clearing: APPROVED → CLEARED (FINANCE user, default mock state)
    const res1 = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });
    expect(res1.status).toBe(200);

    // Second clearing: CLEARED → CLEARED.
    // SUPER_ADMIN bypasses all transition guards, making re-clearing possible.
    state.requestingUser = { ...state.requestingUser, id: 9, role: "SUPER_ADMIN" };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "CLEARED", ownerId: 99 }),
      ownerName: "Trip Owner",
    };

    const res2 = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "BANK_TRANSFER", bankReference: "TXN-001" });
    expect(res2.status).toBe(200);

    // Each clear must follow the exact delete→insert pattern
    expect(state.settlementOps).toEqual(["delete", "insert", "delete", "insert"]);

    // Only one row must exist — the second delete wiped the first row before
    // the second insert, preventing any duplicate accumulation.
    expect(state.settlementRows).toHaveLength(1);
    expect(state.settlementRows[0]).toMatchObject({
      paymentMethod: "BANK_TRANSFER",
      bankReference: "TXN-001",
    });
  });
});

// ---------------------------------------------------------------------------
// Atomic write — db.transaction wraps all status-update DB operations
// ---------------------------------------------------------------------------

describe("status update — atomic transaction", () => {
  it("wraps the trip update and history insert in a single db.transaction call", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(200);
    // All DB writes for a status transition must go through one transaction.
    expect(state.transactionCallCount).toBe(1);
  });

  it("returns 500 and writes nothing when the history insert fails inside the transaction", async () => {
    state.historyInsertShouldThrow = true;

    const res = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    // The route must surface the failure as an error response.
    expect(res.status).toBe(500);
    // The transaction callback propagated the throw — the settlement-row write
    // that comes after the history insert must not have happened.
    expect(state.insertedSettlementValues).toBeNull();
    // The transaction itself must have been entered (one call), confirming the
    // route routes through db.transaction rather than bypassing it.
    expect(state.transactionCallCount).toBe(1);
  });

  it("uses a transaction for non-CLEARED transitions too (e.g. SUBMITTED→APPROVED)", async () => {
    state.requestingUser = { ...state.requestingUser, id: 8, role: "ADMIN" };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "SUBMITTED", ownerId: 99 }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeTripRow({ status: "APPROVED" });

    const res = await request(app)
      .post(ROUTE)
      .send({ status: "APPROVED" });

    expect(res.status).toBe(200);
    expect(state.transactionCallCount).toBe(1);
  });

  it("uses a transaction for ACTIVE→SUBMITTED transition", async () => {
    // User must be the owner to submit. Set user.id = trip ownerId (99).
    state.requestingUser = { ...state.requestingUser, id: 99, role: "EMPLOYEE" };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "ACTIVE", ownerId: 99 }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeTripRow({ status: "SUBMITTED" });

    const res = await request(app)
      .post(ROUTE)
      .send({ status: "SUBMITTED" });

    expect(res.status).toBe(200);
    expect(state.transactionCallCount).toBe(1);
  });

  it("uses a transaction for APPROVED→REJECTED transition", async () => {
    // ADMIN is isManager=true → isAssignedApprover when approverId is null.
    state.requestingUser = { ...state.requestingUser, id: 8, role: "ADMIN" };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 99, approverId: null }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeTripRow({ status: "REJECTED" });

    const res = await request(app)
      .post(ROUTE)
      .send({ status: "REJECTED", reason: "Missing receipts" });

    expect(res.status).toBe(200);
    expect(state.transactionCallCount).toBe(1);
  });

  it("returns 500 and writes no history row when db.update throws inside the transaction", async () => {
    state.updateShouldThrow = true;

    const res = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    // The thrown error propagates out of the transaction and should surface as 500.
    expect(res.status).toBe(500);
    // The history insert comes after db.update — it must never have been reached.
    expect(state.insertCallCount).toBe(0);
  });

  it("enters the transaction exactly once before rolling back when db.update throws", async () => {
    state.updateShouldThrow = true;

    await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    // The transaction must have been entered — the error originates inside it,
    // not before it.  A count of 0 would mean the route short-circuited before
    // calling db.transaction, which would leave no rollback protection at all.
    expect(state.transactionCallCount).toBe(1);
  });

  it("returns 500 and rolls back the history row when the settlement insert throws a non-23505 error", async () => {
    // The settlement table INSERT happens inside the transaction after the
    // history row has already been written.  A non-23505 failure (e.g. a
    // generic DB error) must propagate out of the transaction and trigger the
    // mock's rollback simulation, restoring insertCallCount to 0.
    state.settlementInsertShouldThrow = true;

    const res = await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    expect(res.status).toBe(500);
    // The transaction mock restores insertCallCount to its pre-transaction
    // snapshot (0), confirming the history insert is treated as rolled back.
    expect(state.insertCallCount).toBe(0);
  });

  it("enters the transaction exactly once when the settlement insert throws a non-23505 error", async () => {
    state.settlementInsertShouldThrow = true;

    await request(app)
      .post(ROUTE)
      .send({ status: "CLEARED", paymentMethod: "CASH" });

    // One transaction was entered; the error inside it caused the rollback.
    expect(state.transactionCallCount).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Race-condition guard — concurrent CLEARED requests
// ---------------------------------------------------------------------------
//
// The route wraps all settlement DB writes in db.transaction and catches
// PostgreSQL error code 23505 (unique_violation) outside it, returning 409.
// These tests simulate two concurrent CLEARED requests and verify that
// exactly one succeeds (200) while the racing duplicate is rejected (409).

describe("APPROVED→CLEARED — concurrent-request race-condition guard", () => {
  it("returns 200 for the first request and 409 for the concurrent duplicate that hits a 23505 error", async () => {
    // Make the second settlement insert throw a PostgreSQL 23505 error.
    // The mock increments settlementInsertCallCount on each call; once the
    // second call arrives the mock rejects with { code: "23505" }, mirroring
    // what Postgres does when a unique constraint is violated.
    state.secondSettlementInsertThrows23505 = true;

    const [res1, res2] = await Promise.all([
      request(app).post(ROUTE).send({ status: "CLEARED", paymentMethod: "CASH" }),
      request(app).post(ROUTE).send({ status: "CLEARED", paymentMethod: "CASH" }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);
  });

  it("the 409 response body contains an error field", async () => {
    state.secondSettlementInsertThrows23505 = true;

    const [res1, res2] = await Promise.all([
      request(app).post(ROUTE).send({ status: "CLEARED", paymentMethod: "CASH" }),
      request(app).post(ROUTE).send({ status: "CLEARED", paymentMethod: "CASH" }),
    ]);

    const conflict = res1.status === 409 ? res1 : res2;
    expect(conflict.status).toBe(409);
    expect(conflict.body).toHaveProperty("error");
  });

  it("the settlement insert is attempted exactly twice — first succeeds, second throws 23505", async () => {
    state.secondSettlementInsertThrows23505 = true;

    await Promise.all([
      request(app).post(ROUTE).send({ status: "CLEARED", paymentMethod: "CASH" }),
      request(app).post(ROUTE).send({ status: "CLEARED", paymentMethod: "CASH" }),
    ]);

    // Both requests entered the insert path; the counter proves neither
    // short-circuited before reaching the DB write.  The second call threw
    // a 23505 which the route translated into a 409 (asserted above).
    expect(state.settlementInsertCallCount).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// DRAFT→ACTIVE transaction rollback — generatePerDiemExpenses throws
// ---------------------------------------------------------------------------
//
// generatePerDiemExpenses is called inside the same db.transaction as the
// trip status UPDATE and the history INSERT.  If it throws, Drizzle rolls
// back the transaction and no writes should be committed.
// These tests verify that the route returns 500 and that no history row
// was written (insertCallCount === 0) when per-diem generation fails.

describe("DRAFT→ACTIVE — transaction rollback when generatePerDiemExpenses throws", () => {
  beforeEach(() => {
    // Use an ADMIN user so the blanket override (line 627 in trips.ts) applies
    // and the DRAFT→ACTIVE transition is always allowed without needing to
    // match ownerId to userId.
    state.requestingUser = {
      id: 7,
      role: "ADMIN",
      clerkUserId: "admin_clerk_user",
      fullName: "Admin User",
      email: null,
    };
    // Set the trip to DRAFT status so the DRAFT→ACTIVE branch is taken.
    state.tripWithOwner = {
      trip: makeTripRow({ status: "DRAFT", ownerId: 99 }),
      ownerName: "Trip Owner",
    };
    // The UPDATE … RETURNING should give back an ACTIVE trip row.
    state.updatedTripRow = makeTripRow({ status: "ACTIVE" });
    // Arm the per-diem failure.
    state.perDiemShouldThrow = true;
  });

  it("returns 500 when generatePerDiemExpenses throws inside the transaction", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ status: "ACTIVE" });

    expect(res.status).toBe(500);
  });

  it("does not write a trip-status-history row when the transaction rolls back", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "ACTIVE" });

    // The history INSERT is inside the same transaction as generatePerDiemExpenses.
    // A rollback must leave insertCallCount at zero.
    expect(state.insertCallCount).toBe(0);
  });

  it("enters the transaction exactly once before rolling back", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "ACTIVE" });

    expect(state.transactionCallCount).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Non-CLEARED transition rollbacks — trip UPDATE throws
// ---------------------------------------------------------------------------
//
// The same db.transaction wraps all status transitions.  If db.update throws
// inside the transaction for any non-CLEARED path the history insert must
// never be reached (insertCallCount === 0) and the transaction must have been
// entered exactly once (transactionCallCount === 1).

describe("SUBMITTED→APPROVED — transaction rollback when db.update throws", () => {
  beforeEach(() => {
    state.requestingUser = { ...state.requestingUser, id: 8, role: "ADMIN" };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "SUBMITTED", ownerId: 99 }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeTripRow({ status: "APPROVED" });
    state.updateShouldThrow = true;
  });

  it("returns 500 when db.update throws inside the transaction", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ status: "APPROVED" });

    expect(res.status).toBe(500);
  });

  it("does not write a history row when the trip UPDATE fails", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "APPROVED" });

    expect(state.insertCallCount).toBe(0);
  });

  it("enters the transaction exactly once before rolling back", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "APPROVED" });

    expect(state.transactionCallCount).toBe(1);
  });
});

describe("SUBMITTED→APPROVED — transaction rollback when history insert throws", () => {
  beforeEach(() => {
    state.requestingUser = { ...state.requestingUser, id: 8, role: "ADMIN" };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "SUBMITTED", ownerId: 99 }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeTripRow({ status: "APPROVED" });
    state.historyInsertShouldThrow = true;
  });

  it("returns 500 when the history insert throws inside the transaction", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ status: "APPROVED" });

    expect(res.status).toBe(500);
  });

  it("rolls back the history insert so insertCallCount stays at zero", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "APPROVED" });

    expect(state.insertCallCount).toBe(0);
  });

  it("rolls back the trip UPDATE so updateCallCount stays at zero", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "APPROVED" });

    // The transaction mock restores updateCallCount on error, confirming the
    // trip status update is treated as rolled back even though db.update ran.
    expect(state.updateCallCount).toBe(0);
  });

  it("enters the transaction exactly once before rolling back", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "APPROVED" });

    expect(state.transactionCallCount).toBe(1);
  });
});

describe("APPROVED→REJECTED — transaction rollback when db.update throws", () => {
  beforeEach(() => {
    state.requestingUser = { ...state.requestingUser, id: 8, role: "ADMIN" };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 99, approverId: null }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeTripRow({ status: "REJECTED" });
    state.updateShouldThrow = true;
  });

  it("returns 500 when db.update throws inside the transaction", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ status: "REJECTED", reason: "Missing receipts" });

    expect(res.status).toBe(500);
  });

  it("does not write a history row when the trip UPDATE fails", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "REJECTED", reason: "Missing receipts" });

    expect(state.insertCallCount).toBe(0);
  });

  it("enters the transaction exactly once before rolling back", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "REJECTED", reason: "Missing receipts" });

    expect(state.transactionCallCount).toBe(1);
  });
});

describe("APPROVED→REJECTED — transaction rollback when history insert throws", () => {
  beforeEach(() => {
    state.requestingUser = { ...state.requestingUser, id: 8, role: "ADMIN" };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "APPROVED", ownerId: 99, approverId: null }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeTripRow({ status: "REJECTED" });
    state.historyInsertShouldThrow = true;
  });

  it("returns 500 when the history insert throws inside the transaction", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ status: "REJECTED", reason: "Missing receipts" });

    expect(res.status).toBe(500);
  });

  it("rolls back the history insert so insertCallCount stays at zero", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "REJECTED", reason: "Missing receipts" });

    expect(state.insertCallCount).toBe(0);
  });

  it("rolls back the trip UPDATE so updateCallCount stays at zero", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "REJECTED", reason: "Missing receipts" });

    expect(state.updateCallCount).toBe(0);
  });

  it("enters the transaction exactly once before rolling back", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "REJECTED", reason: "Missing receipts" });

    expect(state.transactionCallCount).toBe(1);
  });
});

describe("ACTIVE→SUBMITTED — transaction rollback when db.update throws", () => {
  beforeEach(() => {
    // Must be the trip owner to submit
    state.requestingUser = { ...state.requestingUser, id: 99, role: "EMPLOYEE" };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "ACTIVE", ownerId: 99 }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeTripRow({ status: "SUBMITTED" });
    state.updateShouldThrow = true;
  });

  it("returns 500 when db.update throws inside the transaction", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ status: "SUBMITTED" });

    expect(res.status).toBe(500);
  });

  it("does not write a history row when the trip UPDATE fails", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "SUBMITTED" });

    expect(state.insertCallCount).toBe(0);
  });

  it("enters the transaction exactly once before rolling back", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "SUBMITTED" });

    expect(state.transactionCallCount).toBe(1);
  });
});

describe("ACTIVE→SUBMITTED — transaction rollback when history insert throws", () => {
  beforeEach(() => {
    // Must be the trip owner to submit
    state.requestingUser = { ...state.requestingUser, id: 99, role: "EMPLOYEE" };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "ACTIVE", ownerId: 99 }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeTripRow({ status: "SUBMITTED" });
    state.historyInsertShouldThrow = true;
  });

  it("returns 500 when the history insert throws inside the transaction", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ status: "SUBMITTED" });

    expect(res.status).toBe(500);
  });

  it("rolls back the history insert so insertCallCount stays at zero", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "SUBMITTED" });

    expect(state.insertCallCount).toBe(0);
  });

  it("rolls back the trip UPDATE so updateCallCount stays at zero", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "SUBMITTED" });

    expect(state.updateCallCount).toBe(0);
  });

  it("enters the transaction exactly once before rolling back", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "SUBMITTED" });

    expect(state.transactionCallCount).toBe(1);
  });
});

describe("REJECTED→ACTIVE — transaction rollback when db.update throws", () => {
  beforeEach(() => {
    // Only the trip owner may resubmit after rejection
    state.requestingUser = { ...state.requestingUser, id: 99, role: "EMPLOYEE" };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "REJECTED", ownerId: 99 }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeTripRow({ status: "ACTIVE" });
    state.updateShouldThrow = true;
  });

  it("returns 500 when db.update throws inside the transaction", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ status: "ACTIVE" });

    expect(res.status).toBe(500);
  });

  it("does not write a history row when the trip UPDATE fails", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "ACTIVE" });

    expect(state.insertCallCount).toBe(0);
  });

  it("enters the transaction exactly once before rolling back", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "ACTIVE" });

    expect(state.transactionCallCount).toBe(1);
  });
});

describe("REJECTED→ACTIVE — transaction rollback when history insert throws", () => {
  beforeEach(() => {
    // Only the trip owner may resubmit after rejection
    state.requestingUser = { ...state.requestingUser, id: 99, role: "EMPLOYEE" };
    state.tripWithOwner = {
      trip: makeTripRow({ status: "REJECTED", ownerId: 99 }),
      ownerName: "Trip Owner",
    };
    state.updatedTripRow = makeTripRow({ status: "ACTIVE" });
    state.historyInsertShouldThrow = true;
  });

  it("returns 500 when the history insert throws inside the transaction", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ status: "ACTIVE" });

    expect(res.status).toBe(500);
  });

  it("rolls back the history insert so insertCallCount stays at zero", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "ACTIVE" });

    expect(state.insertCallCount).toBe(0);
  });

  it("enters the transaction exactly once before rolling back", async () => {
    await request(app)
      .post(ROUTE)
      .send({ status: "ACTIVE" });

    expect(state.transactionCallCount).toBe(1);
  });
});
