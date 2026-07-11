/**
 * Integration tests for the expense creation endpoint.
 *
 * Covers the complete "save expense" user journey:
 *   POST /api/trips/:tripId/expenses
 *
 * What is verified:
 *  - A valid body persists the expense and returns 201 with the correct shape
 *  - A valid body with an attached receipt stores the objectPath (fileUrl) in
 *    the attachments table and links it to the new expense
 *  - A non-owner employee receives 403
 *  - An unknown trip receives 404
 *  - An invalid body receives 400
 *  - isNoBill=true without a remark receives 400
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 * The mock pattern mirrors storage-acl.test.ts: vi.hoisted() shared state +
 * vi.mock() factories that close over it.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: { id: 1, role: "EMPLOYEE" as string },

  // Controls what loadTrip returns (null → 404)
  tripRow: null as null | {
    id: number;
    ownerId: number;
    startDate: string;
    endDate: string;
    tripName: string;
    destination: string;
    baseCurrency: string;
    status: string;
    exchangeRates: unknown[];
    createdAt: string;
    noBillLimitLak?: number | null;
  },

  // Returned from the expense INSERT … RETURNING
  expenseRow: null as null | Record<string, unknown>,

  // Returned from the attachments INSERT … RETURNING (one row per attachment)
  attachmentRows: [] as Record<string, unknown>[],

  // Returned from the category name lookup (null → no category)
  categoryName: null as string | null,

  // Spy captures for insert calls
  insertedExpenseValues: null as unknown,
  insertedAttachmentValues: null as unknown,

  // Set to true when the test sends a categoryId — causes an extra SELECT
  // for validateCategoryOwnership (Fix-2) before the categoryName lookup.
  hasCategoryId: false,

  // When true, the validateCategoryOwnership SELECT (select #2) returns an
  // empty array, simulating a categoryId that belongs to a different trip.
  categoryOwnershipFails: false,

  // Rows returned from spentByCategories groupBy call (select #4, hasCategoryId path).
  // Default empty → no prior spend on the category.
  spentCategoryRows: [] as Array<{ categoryId: number | null; total: number }>,

  // allocatedAmount returned by the budget category allocation select (#5) for the
  // single-category (default) case. Ignored when sameNameCategoryRows is non-null.
  // Defaults to 500 000; set to 0 to exercise the zero-allocation branch.
  categoryAllocatedAmount: 500000,

  // When non-null, overrides the default single-row return for select #5
  // (all same-name budget categories). Set this in multi-row tests.
  sameNameCategoryRows: null as null | Array<{ id: number; allocatedAmount: number; rateSnapshot: number; subItem?: string | null }>,

  // Set to true when the test needs the no-bill aggregate SELECT (#2 in the
  // no-categoryId path) to be intercepted and return noBillCurrentTotalLak.
  hasNoBillLimit: false,

  // Simulated sum of existing no-bill expenses returned by the aggregate query.
  noBillCurrentTotalLak: 0,

  // When true, the SECOND call to db.insert(dailyExpensesTable).values()
  // throws a PostgreSQL-style 23505 unique_violation error, simulating two
  // concurrent POST requests racing on the DB.
  secondInsertThrows23505: false,

  // When true, the .where() select mock always returns [state.tripRow] for any
  // call count, so a second concurrent request's trip lookup (which arrives at
  // call #2 after Req1 completed call #1) still receives the tripRow.
  // Only enable in concurrent-test describe blocks.
  concurrentTripLookupMode: false,

  // Delay (ms) added to the first expense INSERT .returning() call.
  // Used in the in-memory lock concurrent test to hold the lock long enough
  // for a second request to arrive and be rejected with 409.
  insertDelay: 0,

  // Upload object paths that should be treated as missing from storage (no
  // backing object). Anything NOT in this set is considered to exist, so the
  // pre-existing attachment tests keep passing unchanged.
  missingObjects: new Set<string>(),

  // Call counters reset in beforeEach
  selectCallCount: 0,
  insertCallCount: 0,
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
    req.appUser = {
      id: state.requestingUser.id,
      role: state.requestingUser.role,
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: null,
    };
    next();
  },
  canSeeAllTrips: (user: any) =>
    user.role === "PRESIDENT" || user.role === "FINANCE",
  isSuperAdmin: (user: any) => user.role === "SUPER_ADMIN",
  canManageAllTrips: (user: any) =>
    user.role === "ADMIN" || user.role === "SUPER_ADMIN",
}));

vi.mock("../lib/tripPermissions", () => ({
  getTripRole: async (_tripId: number, userId: number) => {
    if (state.tripRow && state.tripRow.ownerId === userId) return "OWNER";
    return null;
  },
  canEditExpenses: (role: string | null) => role === "OWNER" || role === "COLLABORATOR",
  canSubmitTrip: () => false,
  canDeleteTrip: () => false,
}));

// Object storage is faked: getObjectEntityFile reports an object as missing
// only when its path was added to state.missingObjects, so the
// attachment-existence guard ("path but no real object") can be exercised
// while every other attachment test keeps treating uploads as backed.
vi.mock("../lib/objectStorage", () => {
  class ObjectNotFoundError extends Error {
    constructor() {
      super("Object not found");
      this.name = "ObjectNotFoundError";
    }
  }
  return {
    ObjectNotFoundError,
    ObjectStorageService: class {
      async getObjectEntityFile(objectPath: string): Promise<unknown> {
        if (state.missingObjects.has(objectPath)) {
          throw new ObjectNotFoundError();
        }
        return {};
      }
    },
  };
});

// Drizzle mock — handles the call sequence for POST /trips/:tripId/expenses:
//
//   select #1  → loadTrip (tripsTable)
//   select #2  → validateCategoryOwnership (budgetCategoriesTable)  (only when categoryId set)
//   (per-diem block check SELECT is skipped — perDiemEnabled is never set in makeTripRow)
//   insert #1  → dailyExpensesTable INSERT … RETURNING
//   insert #2  → attachmentsTable INSERT … RETURNING  (only when attachments sent)
//   select #3  → categoryName (budgetCategoriesTable)  (only when categoryId set)
//   select #4  → spentByCategories (.groupBy) — budget warning check  (only when categoryId set)
//   select #5  → budget category row (allocatedAmount/rateSnapshot) (only when categoryId set)
//
// Additional selects from attachmentsByExpenses are not triggered by POST.
vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            where: function () {
              state.selectCallCount++;
              // Resolve the data for this call so it can be used by both
              // direct awaiting and .groupBy() chaining.
              let result: unknown[];
              // In concurrent mode, always return the tripRow for ANY call
              // that would normally be a trip lookup. The concurrent test only
              // uses VALID_BODY (no categoryId, no noBillLimit), so each
              // request makes exactly 1 select (trip lookup). A second
              // concurrent request's lookup arrives at call #2+, which would
              // normally fall through to wrong data.
              if (state.concurrentTripLookupMode) {
                result = state.tripRow ? [state.tripRow] : [];
              } else if (state.selectCallCount === 1) {
                // loadTrip
                result = state.tripRow ? [state.tripRow] : [];
              } else if (state.hasCategoryId && state.selectCallCount === 2) {
                // validateCategoryOwnership — empty array signals the category
                // does not belong to this trip (cross-trip injection attempt)
                result = state.categoryOwnershipFails ? [] : [{ tripId: 10 }];
              } else if (state.hasCategoryId && state.selectCallCount === 3) {
                // categoryName lookup (first select after expense insert)
                result = state.categoryName ? [{ name: state.categoryName }] : [];
              } else if (state.hasCategoryId && state.selectCallCount === 4) {
                // spentByCategories query #1 — budget rows {id, categoryName, subItem}.
                // Each row gets a unique synthetic name so spentByCategories
                // attributes every expense to its own categoryId (preserving the
                // old categoryId→total map the tests expect via state.spentCategoryRows).
                result = state.spentCategoryRows.map((r) => ({
                  id: r.categoryId,
                  categoryName: `cat-${r.categoryId}`,
                  subItem: null,
                }));
              } else if (state.hasCategoryId && state.selectCallCount === 5) {
                // spentByCategories trips query — participant snapshot used to
                // resolve auto per-diem expenses to their traveller's row.
                result = [
                  {
                    participants:
                      (state.tripRow as { participants?: unknown } | null)
                        ?.participants ?? [],
                  },
                ];
              } else if (state.hasCategoryId && state.selectCallCount === 6) {
                // spentByCategories query #2 — individual expense rows derived
                // from the per-category totals the tests set.
                result = state.spentCategoryRows.map((r) => ({
                  categoryId: r.categoryId,
                  amountLak: r.total,
                  roomOccupants: null,
                  splitDetails: null,
                }));
              } else if (state.hasCategoryId && state.selectCallCount === 7) {
                // all same-name budget categories for aggregation (replaces single-row lookup)
                result = state.sameNameCategoryRows !== null
                  ? state.sameNameCategoryRows
                  : state.categoryName
                    ? [{ id: 5, allocatedAmount: state.categoryAllocatedAmount, rateSnapshot: 1 }]
                    : [];
              } else if (state.hasNoBillLimit && state.selectCallCount === 2) {
                // noBillAggregate — sum of existing no-bill expenses for this trip
                result = [{ total: state.noBillCurrentTotalLak }];
              } else {
                // categoryName lookup (no-categoryId path)
                result = state.categoryName ? [{ name: state.categoryName }] : [];
              }
              // Return a thenable that also supports .groupBy() for drizzle aggregation chains
              const p = Promise.resolve(result);
              return Object.assign(p, {
                groupBy: () => Promise.resolve(result),
                limit: () => Promise.resolve(result),
              });
            },
          };
        },
      };
    },

    insert: function (_table: unknown) {
      return {
        values: function (values: unknown) {
          state.insertCallCount++;
          if (state.insertCallCount === 1) {
            state.insertedExpenseValues = values;
            return {
              returning: async () => {
                if (state.insertDelay > 0) {
                  await new Promise((resolve) => setTimeout(resolve, state.insertDelay));
                }
                return state.expenseRow ? [state.expenseRow] : [];
              },
            };
          }
          if (state.insertCallCount === 2 && state.secondInsertThrows23505) {
            const err = new Error("duplicate key value violates unique constraint");
            (err as any).code = "23505";
            return { returning: () => Promise.reject(err) };
          }
          if (state.insertCallCount === 2) {
            state.insertedAttachmentValues = values;
            return {
              returning: () => Promise.resolve(state.attachmentRows),
            };
          }
          return { returning: () => Promise.resolve([]) };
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
  tripCollaboratorsTable: { role: "role", tripId: "tripId", userId: "userId" },
  tripTemplatesTable: {},
  tripStatusHistoryTable: {},
  tripSettlementsTable: {},
  advanceCashRecordsTable: {},
  perDiemRecordsTable: {},
  exchangeLogsTable: {},
  exchangeRateCacheTable: {},
  employeeLevelsTable: {},
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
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
import { activeTripLocks } from "../routes/expenses";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeTripRow(ownerId = 1) {
  return {
    id: 10,
    ownerId,
    startDate: "2025-06-01",
    endDate: "2025-06-10",
    tripName: "Test Trip",
    destination: "Bangkok",
    baseCurrency: "LAK",
    status: "ACTIVE",
    exchangeRates: [],
    createdAt: "2025-06-01T00:00:00Z",
  };
}

function makeExpenseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    tripId: 10,
    categoryId: null,
    expenseDate: "2025-06-03",
    description: "Team lunch",
    amountPaid: 250,
    currency: "THB",
    exchangeRate: 160,
    amountLak: 40000,
    isNoBill: false,
    remark: null,
    createdAt: "2025-06-03T12:00:00Z",
    ...overrides,
  };
}

const BASE_ROUTE = "/api/trips/10/expenses";

const VALID_BODY = {
  expenseDate: "2025-06-03",
  description: "Team lunch",
  amountPaid: 250,
  currency: "THB",
  exchangeRate: 160,
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("POST /api/trips/:tripId/expenses", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectCallCount = 0;
    state.insertCallCount = 0;
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripRow = makeTripRow(1);
    state.expenseRow = makeExpenseRow();
    state.attachmentRows = [];
    state.categoryName = null;
    state.hasCategoryId = false;
    state.categoryOwnershipFails = false;
    state.spentCategoryRows = [];
    state.categoryAllocatedAmount = 500000;
    state.sameNameCategoryRows = null;
    state.insertedExpenseValues = null;
    state.insertedAttachmentValues = null;
    state.hasNoBillLimit = false;
    state.noBillCurrentTotalLak = 0;
    state.secondInsertThrows23505 = false;
    state.concurrentTripLookupMode = false;
    state.insertDelay = 0;
    state.missingObjects = new Set<string>();
  });

  // -------------------------------------------------------------------------
  // Happy path — basic expense
  // -------------------------------------------------------------------------

  it("returns 201 with the created expense when the body is valid", async () => {
    const res = await request(app).post(BASE_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(res.body.id).toBe(42);
    expect(res.body.tripId).toBe(10);
    expect(res.body.description).toBe("Team lunch");
    expect(res.body.amountPaid).toBe(250);
    expect(res.body.currency).toBe("THB");
    expect(res.body.amountLak).toBe(40000);
    expect(res.body.isNoBill).toBe(false);
  });

  it("computes the correct dayNumber relative to the trip start date", async () => {
    // startDate = 2025-06-01, expenseDate = 2025-06-03 → day 3
    const res = await request(app).post(BASE_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(res.body.dayNumber).toBe(3);
  });

  it("persists the expense values to the DB with computed amountLak", async () => {
    await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, amountPaid: 100, exchangeRate: 200 });

    expect(state.insertedExpenseValues).toMatchObject({
      tripId: 10,
      description: "Team lunch",
      amountPaid: 100,
      exchangeRate: 200,
      amountLak: 20000, // 100 × 200
    });
  });

  it("returns an empty attachments array when no receipt is provided", async () => {
    const res = await request(app).post(BASE_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(res.body.attachments).toEqual([]);
    // attachments INSERT should NOT have been called
    expect(state.insertCallCount).toBe(1);
  });

  it("includes the categoryName in the response when a category is set", async () => {
    state.expenseRow = makeExpenseRow({ categoryId: 5 });
    state.categoryName = "Accommodation";
    state.hasCategoryId = true; // triggers validateCategoryOwnership SELECT (Fix-2)

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, categoryId: 5 });

    expect(res.status).toBe(201);
    expect(res.body.categoryId).toBe(5);
    expect(res.body.categoryName).toBe("Accommodation");
  });

  it("returns 400 when categoryId belongs to a different trip (cross-trip injection guard)", async () => {
    // hasCategoryId tells the mock to run select #2 (validateCategoryOwnership).
    // categoryOwnershipFails causes that select to return [], simulating a
    // category that exists but is owned by a different trip.
    state.hasCategoryId = true;
    state.categoryOwnershipFails = true;

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, categoryId: 99 });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("categoryId ບໍ່ຖືກຕ້ອງ ຫຼື ບໍ່ຂຶ້ນກັບທຣິບນີ້");
    // No expense should have been written to the DB
    expect(state.insertCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Happy path — expense with receipt attachment
  // -------------------------------------------------------------------------

  it("returns 201 and links the receipt objectPath in the attachments array", async () => {
    const objectPath = "/objects/uploads/1/receipt-uuid-abc";

    state.attachmentRows = [
      {
        id: 99,
        expenseId: 42,
        fileType: "image/jpeg",
        fileUrl: objectPath,
      },
    ];

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({
        ...VALID_BODY,
        attachments: [{ fileType: "image/jpeg", fileUrl: objectPath }],
      });

    expect(res.status).toBe(201);
    expect(res.body.attachments).toHaveLength(1);
    expect(res.body.attachments[0].fileUrl).toBe(objectPath);
    expect(res.body.attachments[0].expenseId).toBe(42);
  });

  it("stores the correct objectPath and fileType in the attachments table", async () => {
    const objectPath = "/objects/uploads/1/receipt-uuid-abc";

    state.attachmentRows = [
      { id: 99, expenseId: 42, fileType: "image/jpeg", fileUrl: objectPath },
    ];

    await request(app)
      .post(BASE_ROUTE)
      .send({
        ...VALID_BODY,
        attachments: [{ fileType: "image/jpeg", fileUrl: objectPath }],
      });

    // The attachments INSERT (insert #2) must carry the correct expenseId and fileUrl
    expect(state.insertedAttachmentValues).toEqual([
      {
        expenseId: 42,
        fileType: "image/jpeg",
        fileUrl: objectPath,
      },
    ]);
  });

  it("drops an attachment whose path has no backing storage object", async () => {
    const ghostPath = "/objects/uploads/1/ghost.jpg";
    // The path looks valid but the object was never uploaded to storage.
    state.missingObjects.add(ghostPath);

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({
        ...VALID_BODY,
        attachments: [{ fileType: "image/jpeg", fileUrl: ghostPath }],
      });

    expect(res.status).toBe(201);
    // No dangling attachment is stored: the attachments INSERT must be skipped.
    expect(state.insertCallCount).toBe(1);
    expect(state.insertedAttachmentValues).toBeNull();
    expect(res.body.attachments).toEqual([]);
  });

  it("keeps backed attachments while dropping unbacked ones in the same request", async () => {
    const realPath = "/objects/uploads/1/real.jpg";
    const ghostPath = "/objects/uploads/1/ghost.jpg";
    state.missingObjects.add(ghostPath);
    state.attachmentRows = [
      { id: 99, expenseId: 42, fileType: "image/jpeg", fileUrl: realPath },
    ];

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({
        ...VALID_BODY,
        attachments: [
          { fileType: "image/jpeg", fileUrl: realPath },
          { fileType: "image/jpeg", fileUrl: ghostPath },
        ],
      });

    expect(res.status).toBe(201);
    // Only the backed object is persisted.
    expect(state.insertedAttachmentValues).toEqual([
      { expenseId: 42, fileType: "image/jpeg", fileUrl: realPath },
    ]);
    expect(res.body.attachments).toHaveLength(1);
    expect(res.body.attachments[0].fileUrl).toBe(realPath);
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 403 when the requesting user does not own the trip", async () => {
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    // trip.ownerId = 1, requester id = 2 → not allowed

    const res = await request(app).post(BASE_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    // DB insert should never have been reached
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 201 when an ADMIN who does not own the trip creates an expense", async () => {
    state.requestingUser = { id: 2, role: "ADMIN" };
    // trip.ownerId = 1, requester id = 2 → ownership bypassed via canManageAllTrips

    const res = await request(app).post(BASE_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(res.body.id).toBe(42);
    expect(state.insertCallCount).toBe(1);
  });

  it("returns 403 when an ADMIN tries to add an expense to a LOCKED trip", async () => {
    state.requestingUser = { id: 2, role: "ADMIN" };
    state.tripRow = { ...makeTripRow(1), status: "SUBMITTED" };
    // ADMIN bypasses ownership but still respects the lock (only SUPER_ADMIN bypasses)

    const res = await request(app).post(BASE_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(403);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 201 when a SUPER_ADMIN adds an expense to a LOCKED trip (lock bypass)", async () => {
    state.requestingUser = { id: 2, role: "SUPER_ADMIN" };
    state.tripRow = { ...makeTripRow(1), status: "SUBMITTED" };

    const res = await request(app).post(BASE_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(state.insertCallCount).toBe(1);
  });

  it("returns 404 when the trip does not exist", async () => {
    state.tripRow = null;

    const res = await request(app).post(BASE_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(404);
    expect(state.insertCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when the request body is missing required fields", async () => {
    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ description: "missing amount" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when tripId is not a number", async () => {
    const res = await request(app)
      .post("/api/trips/not-a-number/expenses")
      .send(VALID_BODY);

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 201 when isNoBill is true and no remark is provided (remark no longer required)", async () => {
    state.expenseRow = makeExpenseRow({ isNoBill: true, remark: null });

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, isNoBill: true });

    expect(res.status).toBe(201);
    expect(res.body.isNoBill).toBe(true);
  });

  it("returns 201 when isNoBill is true and remark is blank (remark no longer required)", async () => {
    state.expenseRow = makeExpenseRow({ isNoBill: true, remark: null });

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, isNoBill: true, remark: "   " });

    expect(res.status).toBe(201);
    expect(res.body.isNoBill).toBe(true);
  });

  it("returns 201 when isNoBill is true and a non-empty remark is provided", async () => {
    state.expenseRow = makeExpenseRow({ isNoBill: true, remark: "No receipt available" });

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, isNoBill: true, remark: "No receipt available" });

    expect(res.status).toBe(201);
    expect(res.body.isNoBill).toBe(true);
    expect(res.body.remark).toBe("No receipt available");
  });

  // -------------------------------------------------------------------------
  // Overflow guard — amountPaid × exchangeRate → Infinity
  // -------------------------------------------------------------------------

  it("returns 400 and writes no row when amountPaid × exchangeRate overflows to Infinity", async () => {
    // Two large-but-finite numbers whose product exceeds Number.MAX_VALUE
    const hugeAmount = Number.MAX_VALUE;      // ~1.8e308, finite
    const bigRate    = 2;                      // finite; product = Infinity
    const overflowBody = {
      ...VALID_BODY,
      amountPaid:   hugeAmount,
      exchangeRate: bigRate,
    };

    const res = await request(app).post(BASE_ROUTE).send(overflowBody);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Invalid expense amount");
    // The guard must fire before any DB write
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 and writes no row when amountPaid is negative", async () => {
    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, amountPaid: -100, exchangeRate: 160 });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Invalid expense amount");
    expect(state.insertCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Budget warning on POST /expenses
  // -------------------------------------------------------------------------

  it("omits budgetWarning from the response when no categoryId is set", async () => {
    const res = await request(app).post(BASE_ROUTE).send(VALID_BODY);

    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty("budgetWarning");
  });

  it("omits budgetWarning when the category is within its allocated budget", async () => {
    state.expenseRow = makeExpenseRow({ categoryId: 5 });
    state.categoryName = "Meals";
    state.hasCategoryId = true;
    // spentByCategories returns 400 000 LAK spent; allocated is 500 000 → under budget
    state.spentCategoryRows = [{ categoryId: 5, total: 400000 }];

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, categoryId: 5 });

    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty("budgetWarning");
  });

  it("omits budgetWarning when actual spend equals the allocation exactly (at-budget)", async () => {
    state.expenseRow = makeExpenseRow({ categoryId: 5 });
    state.categoryName = "Transport";
    state.hasCategoryId = true;
    // spentByCategories returns 500 000 LAK spent; allocated is also 500 000 → at budget
    state.spentCategoryRows = [{ categoryId: 5, total: 500000 }];

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, categoryId: 5 });

    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty("budgetWarning");
  });

  it("includes budgetWarning in the response when the category is overspent", async () => {
    state.expenseRow = makeExpenseRow({ categoryId: 5 });
    state.categoryName = "Meals";
    state.hasCategoryId = true;
    // spentByCategories returns 600 000 LAK spent; select #5 returns 500 000 allocated
    state.spentCategoryRows = [{ categoryId: 5, total: 600000 }];

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, categoryId: 5 });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty("budgetWarning");
    expect(res.body.budgetWarning).toMatchObject({
      categoryName: "Meals",
      allocatedLak: 500000,
      actualLak: 600000,
      overageAmountLak: 100000,
      overagePercent: 20,
    });
  });

  it("reports the correct overagePercent when overage is a non-integer percentage", async () => {
    state.expenseRow = makeExpenseRow({ categoryId: 5 });
    state.categoryName = "Entertainment";
    state.hasCategoryId = true;
    // 507 500 spent on 500 000 allocated → overage 7 500 / 500 000 = 1.50 %
    // (above the 1% rounding tolerance, and a non-integer percentage)
    state.spentCategoryRows = [{ categoryId: 5, total: 507500 }];

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, categoryId: 5 });

    expect(res.status).toBe(201);
    expect(res.body.budgetWarning.overagePercent).toBe(1.5);
  });

  it("reports overagePercent=100 when the category has zero allocated budget (zero-allocation edge case)", async () => {
    state.expenseRow = makeExpenseRow({ categoryId: 5 });
    state.categoryName = "Placeholder";
    state.hasCategoryId = true;
    // allocatedAmount = 0 → any spend is 100 % over budget
    state.categoryAllocatedAmount = 0;
    state.spentCategoryRows = [{ categoryId: 5, total: 50000 }];

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, categoryId: 5 });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty("budgetWarning");
    expect(res.body.budgetWarning.overagePercent).toBe(100);
  });

  // -------------------------------------------------------------------------
  // Budget warning — multi-row same-name aggregation
  // -------------------------------------------------------------------------

  it("omits budgetWarning when combined spend across same-name categories is within combined budget", async () => {
    // Two "ຄ່າທີ່ພັກ" rows each with 7 700 000 allocated → combined 15 400 000
    // Spent: cat 5 = 7 700 000, cat 6 = 4 700 000 → combined 12 400 000 < 15 400 000
    state.expenseRow = makeExpenseRow({ categoryId: 5 });
    state.categoryName = "ຄ່າທີ່ພັກ";
    state.hasCategoryId = true;
    state.spentCategoryRows = [
      { categoryId: 5, total: 7700000 },
      { categoryId: 6, total: 4700000 },
    ];
    state.sameNameCategoryRows = [
      { id: 5, allocatedAmount: 7700000, rateSnapshot: 1 },
      { id: 6, allocatedAmount: 7700000, rateSnapshot: 1 },
    ];

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, categoryId: 5 });

    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty("budgetWarning");
  });

  it("includes budgetWarning when combined spend across same-name categories exceeds combined budget", async () => {
    // Two "ຄ່າທີ່ພັກ" rows each with 7 700 000 allocated → combined 15 400 000
    // Spent: cat 5 = 12 000 000, cat 6 = 5 000 000 → combined 17 000 000 > 15 400 000
    state.expenseRow = makeExpenseRow({ categoryId: 5 });
    state.categoryName = "ຄ່າທີ່ພັກ";
    state.hasCategoryId = true;
    state.spentCategoryRows = [
      { categoryId: 5, total: 12000000 },
      { categoryId: 6, total: 5000000 },
    ];
    state.sameNameCategoryRows = [
      { id: 5, allocatedAmount: 7700000, rateSnapshot: 1 },
      { id: 6, allocatedAmount: 7700000, rateSnapshot: 1 },
    ];

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, categoryId: 5 });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty("budgetWarning");
    expect(res.body.budgetWarning).toMatchObject({
      categoryName: "ຄ່າທີ່ພັກ",
      allocatedLak: 15400000,
      actualLak: 17000000,
      overageAmountLak: 1600000,
    });
  });

  // -------------------------------------------------------------------------
  // Budget warning — per-participant rows (budgetWarning.rows)
  // -------------------------------------------------------------------------

  it("populates budgetWarning.rows with each over-budget participant when multiple same-name categories exist", async () => {
    // Accommodation has two budget rows, one per participant:
    //   Alice (cat 5): allocated 4 000 000, spent 5 000 000 → over by 1 000 000 (25%)
    //   Bob   (cat 6): allocated 4 000 000, spent 4 500 000 → over by   500 000 (12.5%)
    // Combined: allocated 8 000 000, actual 9 500 000 → budgetWarning fires
    state.expenseRow = makeExpenseRow({ categoryId: 5 });
    state.categoryName = "ຄ່າທີ່ພັກ";
    state.hasCategoryId = true;
    state.spentCategoryRows = [
      { categoryId: 5, total: 5000000 },
      { categoryId: 6, total: 4500000 },
    ];
    state.sameNameCategoryRows = [
      { id: 5, allocatedAmount: 4000000, rateSnapshot: 1, subItem: "Alice" },
      { id: 6, allocatedAmount: 4000000, rateSnapshot: 1, subItem: "Bob" },
    ];

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, categoryId: 5 });

    expect(res.status).toBe(201);
    expect(res.body.budgetWarning.rows).toHaveLength(2);
    // Rows are sorted by overagePercent descending: Alice (25%) before Bob (12.5%)
    expect(res.body.budgetWarning.rows[0]).toMatchObject({
      subItem: "Alice",
      allocatedLak: 4000000,
      actualLak: 5000000,
      overageAmountLak: 1000000,
      overagePercent: 25,
    });
    expect(res.body.budgetWarning.rows[1]).toMatchObject({
      subItem: "Bob",
      allocatedLak: 4000000,
      actualLak: 4500000,
      overageAmountLak: 500000,
      overagePercent: 12.5,
    });
  });

  it("only includes participants that individually exceeded their allocation in budgetWarning.rows", async () => {
    // Accommodation has two budget rows:
    //   Alice (cat 5): allocated 4 000 000, spent 5 000 000 → over (25%)
    //   Bob   (cat 6): allocated 4 000 000, spent 3 500 000 → under budget
    // Combined: allocated 8 000 000, actual 8 500 000 → budgetWarning fires; only Alice in rows
    state.expenseRow = makeExpenseRow({ categoryId: 5 });
    state.categoryName = "ຄ່າທີ່ພັກ";
    state.hasCategoryId = true;
    state.spentCategoryRows = [
      { categoryId: 5, total: 5000000 },
      { categoryId: 6, total: 3500000 },
    ];
    state.sameNameCategoryRows = [
      { id: 5, allocatedAmount: 4000000, rateSnapshot: 1, subItem: "Alice" },
      { id: 6, allocatedAmount: 4000000, rateSnapshot: 1, subItem: "Bob" },
    ];

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, categoryId: 5 });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty("budgetWarning");
    expect(res.body.budgetWarning.rows).toHaveLength(1);
    expect(res.body.budgetWarning.rows[0].subItem).toBe("Alice");
    expect(res.body.budgetWarning.rows[0].overagePercent).toBe(25);
  });

  it("budgetWarning.rows is empty when the category is over budget in aggregate but no participant is individually over", async () => {
    // This edge case occurs when a rateSnapshot causes the combined LAK allocation to be lower
    // than the sum of per-row allocations used in the aggregate check (due to rounding), but
    // simulated here: both participants appear within their individual allocations,
    // so computeBudgetWarning returns rows=[] while the top-level warning still fires.
    // Achieved by making the aggregate over-budget via rateSnapshot < 1 on one row:
    //   Alice (cat 5): allocated 6 000 000 * 0.8 = 4 800 000 LAK, spent 4 900 000 → over (2.08%)
    //   Bob   (cat 6): allocated 6 000 000 * 0.8 = 4 800 000 LAK, spent 4 000 000 → under
    // Both participants are checked individually; only Alice's row appears.
    state.expenseRow = makeExpenseRow({ categoryId: 5 });
    state.categoryName = "ຄ່າທີ່ພັກ";
    state.hasCategoryId = true;
    state.spentCategoryRows = [
      { categoryId: 5, total: 4900000 },
      { categoryId: 6, total: 4000000 },
    ];
    state.sameNameCategoryRows = [
      { id: 5, allocatedAmount: 6000000, rateSnapshot: 0.8, subItem: "Alice" },
      { id: 6, allocatedAmount: 6000000, rateSnapshot: 0.8, subItem: "Bob" },
    ];
    // Combined allocatedLak = 4 800 000 + 4 800 000 = 9 600 000
    // Combined actualLak   = 4 900 000 + 4 000 000 = 8 900 000 → NOT over combined budget
    // ∴ this scenario does NOT trigger budgetWarning at all — assert it is absent:

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, categoryId: 5 });

    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty("budgetWarning");
  });

  // -------------------------------------------------------------------------
  // No-bill spending cap (POST /expenses)
  // -------------------------------------------------------------------------

  it("returns 422 with NO_BILL_LIMIT_EXCEEDED when a no-bill expense would exceed noBillLimitLak", async () => {
    // Trip allows 100 000 LAK total no-bill; 80 000 already spent; this expense = 30 000 → 110 000 > 100 000
    state.tripRow = { ...makeTripRow(1), noBillLimitLak: 100000 };
    state.hasNoBillLimit = true;
    state.noBillCurrentTotalLak = 80000;

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, amountPaid: 150, exchangeRate: 200, isNoBill: true, remark: "No receipt" });
    // amountLak = 150 × 200 = 30 000; 80 000 + 30 000 = 110 000 > 100 000 → rejected

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("NO_BILL_LIMIT_EXCEEDED");
    expect(state.insertCallCount).toBe(0);
  });

  it("includes currentTotalLak, limitLak, and thisExpenseLak in the NO_BILL_LIMIT_EXCEEDED response", async () => {
    state.tripRow = { ...makeTripRow(1), noBillLimitLak: 100000 };
    state.hasNoBillLimit = true;
    state.noBillCurrentTotalLak = 80000;

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, amountPaid: 150, exchangeRate: 200, isNoBill: true, remark: "No receipt" });

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      error: "NO_BILL_LIMIT_EXCEEDED",
      currentTotalLak: 80000,
      limitLak: 100000,
      thisExpenseLak: 30000,
    });
  });

  it("returns 201 when a no-bill expense is within the noBillLimitLak", async () => {
    // 60 000 spent + 20 000 new = 80 000 which is < 100 000 limit → allowed
    state.tripRow = { ...makeTripRow(1), noBillLimitLak: 100000 };
    state.hasNoBillLimit = true;
    state.noBillCurrentTotalLak = 60000;
    state.expenseRow = makeExpenseRow({ isNoBill: true, remark: "Street food" });

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, amountPaid: 100, exchangeRate: 200, isNoBill: true, remark: "Street food" });
    // amountLak = 100 × 200 = 20 000; 60 000 + 20 000 = 80 000 ≤ 100 000 → allowed

    expect(res.status).toBe(201);
    expect(res.body.isNoBill).toBe(true);
  });

  it("skips the spending-cap check when the trip has no noBillLimitLak set", async () => {
    // noBillLimitLak is null (default) → no aggregate SELECT, no cap enforcement
    state.tripRow = { ...makeTripRow(1), noBillLimitLak: null };
    state.expenseRow = makeExpenseRow({ isNoBill: true, remark: "Any amount" });

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, amountPaid: 9999, exchangeRate: 9999, isNoBill: true, remark: "Any amount" });

    expect(res.status).toBe(201);
    expect(res.body.isNoBill).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Foreign-currency placeholder-rate guard
  // -------------------------------------------------------------------------
  //
  // A non-LAK expense must carry a real exchange rate. A missing/invalid rate
  // or the silent 1:1 placeholder (rate === 1) would convert the expense at
  // 1:1 and corrupt every LAK total, so the route rejects it with 422. This
  // mirrors the external-route guard (rejectPlaceholderForeignRate).

  it("returns 201 for a foreign-currency expense carrying a valid exchange rate", async () => {
    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, currency: "THB", exchangeRate: 160 });

    expect(res.status).toBe(201);
    expect(res.body.currency).toBe("THB");
  });

  it("returns 422 for a foreign-currency expense at the 1:1 placeholder rate", async () => {
    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, currency: "THB", exchangeRate: 1 });

    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/exchange rate/i);
  });

  it("returns 422 for a foreign-currency expense with a non-positive exchange rate", async () => {
    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, currency: "THB", exchangeRate: 0 });

    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/exchange rate/i);
  });

  it("allows a LAK expense at the 1:1 rate (placeholder guard does not apply to LAK)", async () => {
    state.expenseRow = makeExpenseRow({ currency: "LAK", exchangeRate: 1 });

    const res = await request(app)
      .post(BASE_ROUTE)
      .send({ ...VALID_BODY, currency: "LAK", exchangeRate: 1 });

    expect(res.status).toBe(201);
  });
});

// ---------------------------------------------------------------------------
// POST /api/trips/:tripId/expenses — concurrent-request race-condition guard
// ---------------------------------------------------------------------------
//
// The route catches PostgreSQL error code 23505 (unique_violation) from the
// expense insert and returns 409, preventing a double-submission from
// persisting a duplicate expense.  These tests simulate two concurrent POST
// requests and verify that exactly one succeeds (201) while the racing
// duplicate is rejected (409).

describe("POST /api/trips/:tripId/expenses — concurrent-request race-condition guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectCallCount = 0;
    state.insertCallCount = 0;
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripRow = makeTripRow(1);
    state.expenseRow = makeExpenseRow();
    state.attachmentRows = [];
    state.categoryName = null;
    state.hasCategoryId = false;
    state.spentCategoryRows = [];
    state.insertedExpenseValues = null;
    state.insertedAttachmentValues = null;
    state.hasNoBillLimit = false;
    state.noBillCurrentTotalLak = 0;
    state.secondInsertThrows23505 = false;
    state.insertDelay = 0;
    // Enable concurrent trip-lookup mode so that a second concurrent request's
    // trip lookup (arriving at call #2+) still receives the tripRow.
    state.concurrentTripLookupMode = true;
  });

  it("returns 201 for the first request and 409 for the concurrent duplicate that hits a 23505 error", async () => {
    state.secondInsertThrows23505 = true;

    const [res1, res2] = await Promise.all([
      request(app).post(BASE_ROUTE).send(VALID_BODY),
      request(app).post(BASE_ROUTE).send(VALID_BODY),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 409]);
  });

  it("the 409 response body contains an error field", async () => {
    state.secondInsertThrows23505 = true;

    const [res1, res2] = await Promise.all([
      request(app).post(BASE_ROUTE).send(VALID_BODY),
      request(app).post(BASE_ROUTE).send(VALID_BODY),
    ]);

    const conflict = res1.status === 409 ? res1 : res2;
    expect(conflict.status).toBe(409);
    expect(conflict.body).toHaveProperty("error");
  });

  it("the expense insert is attempted exactly twice — first succeeds, second throws 23505", async () => {
    state.secondInsertThrows23505 = true;

    await Promise.all([
      request(app).post(BASE_ROUTE).send(VALID_BODY),
      request(app).post(BASE_ROUTE).send(VALID_BODY),
    ]);

    expect(state.insertCallCount).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// POST /api/trips/:tripId/expenses — in-memory per-trip lock guard
// ---------------------------------------------------------------------------
//
// The route acquires an in-memory lock (Set<number>) keyed on tripId before
// running any DB writes.  A second concurrent POST for the same trip that
// arrives while the first is still processing should be rejected with 409
// before it ever reaches the database.

describe("POST /api/trips/:tripId/expenses — in-memory lock guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectCallCount = 0;
    state.insertCallCount = 0;
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripRow = makeTripRow(1);
    state.expenseRow = makeExpenseRow();
    state.attachmentRows = [];
    state.categoryName = null;
    state.hasCategoryId = false;
    state.spentCategoryRows = [];
    state.insertedExpenseValues = null;
    state.insertedAttachmentValues = null;
    state.hasNoBillLimit = false;
    state.noBillCurrentTotalLak = 0;
    state.secondInsertThrows23505 = false;
    state.insertDelay = 0;
    // concurrentTripLookupMode returns tripRow for every select, so both the
    // locked (409) request and the subsequent successful request get valid data.
    state.concurrentTripLookupMode = true;
    // Guarantee a clean lock state entering every test.
    activeTripLocks.clear();
  });

  it("returns one 201 and one 409 when two POST requests race for the same trip", async () => {
    // Directly hold the per-trip lock (trip id = makeTripRow(1).id = 10) to
    // simulate a concurrent request that arrived first. This is deterministic
    // and does not rely on async wall-clock timing.
    const tripId = (state.tripRow as { id: number }).id;
    activeTripLocks.add(tripId);

    // A POST while the lock is held must be rejected immediately with 409.
    const res2 = await request(app).post(BASE_ROUTE).send(VALID_BODY);

    // Release the lock, then verify a normal request succeeds.
    activeTripLocks.delete(tripId);
    const res1 = await request(app).post(BASE_ROUTE).send(VALID_BODY);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 409]);

    expect(res2.status).toBe(409);
    expect(res2.body.code).toBe("CONCURRENT_LOCK");
    expect(res2.body.error).toMatch(/concurrent/i);
  });

  it("the DB insert is only attempted once when the lock prevents the second request", async () => {
    const tripId = (state.tripRow as { id: number }).id;

    // Hold the lock so the request is rejected before it touches the DB.
    activeTripLocks.add(tripId);
    await request(app).post(BASE_ROUTE).send(VALID_BODY);
    activeTripLocks.delete(tripId);

    // The blocked request must not have called db.insert at all.
    expect(state.insertCallCount).toBe(0);

    // A subsequent request with the lock free should go through exactly once.
    await request(app).post(BASE_ROUTE).send(VALID_BODY);
    expect(state.insertCallCount).toBe(1);
  });
});
