/**
 * Integration tests for the expense update endpoint.
 *
 * Covers the PATCH /api/expenses/:expenseId handler:
 *
 * What is verified:
 *  - A valid body updates the expense fields and returns 200 with the correct shape
 *  - Providing a new attachments array replaces the old one (DELETE + re-INSERT path)
 *  - Omitting attachments from the PATCH body leaves existing attachments untouched
 *  - A non-owner employee receives 403
 *  - An unknown expense receives 404
 *  - An invalid expenseId param receives 400
 *  - isNoBill=true without a remark (and existing remark is null) receives 400
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 * The mock pattern mirrors create-expense.test.ts: vi.hoisted() shared state +
 * vi.mock() factories that close over it.
 *
 * DB call sequence for PATCH /api/expenses/:expenseId:
 *   select #1  → fetch existing expense (dailyExpensesTable)
 *   select #2  → loadTrip (tripsTable)
 *   update #1  → update expense … RETURNING
 *   delete #1  → delete old attachments          (only when body.attachments provided)
 *   insert #1  → insert new attachments          (only when body.attachments non-empty)
 *   select #3  → attachmentsByExpenses (attachmentsTable)
 *   select #4  → categoryName (budgetCategoriesTable) (only when categoryId non-null)
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: { id: 1, role: "EMPLOYEE" as string },

  // When set, getTripRole returns this role instead of deriving from ownerId.
  // Use this to simulate EDITOR / VIEWER / null collaborator roles.
  overrideRole: null as string | null,

  // What the first SELECT (existing expense) returns
  existingExpenseRow: null as null | Record<string, unknown>,

  // What loadTrip returns (null → 404 after expense is found)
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

  // Returned from the expense UPDATE … RETURNING
  updatedExpenseRow: null as null | Record<string, unknown>,

  // Returned from attachmentsByExpenses (select #3)
  attachmentRowsAfterUpdate: [] as Record<string, unknown>[],

  // Returned from the categoryName lookup (null → no category)
  categoryName: null as string | null,

  // Spy captures
  insertedAttachmentValues: null as unknown,

  // Set to true when the test needs the no-bill aggregate SELECT (#3 in the
  // PATCH call sequence) to be intercepted and return noBillCurrentTotalLak.
  hasNoBillLimit: false,

  // Simulated sum of existing no-bill expenses (excluding the current one)
  // returned by the aggregate query during a PATCH limit check.
  noBillCurrentTotalLak: 0,

  // Delay (ms) added to the expense UPDATE .returning() call.
  // Used in the in-memory lock concurrent test to hold the lock long enough
  // for a second request to arrive and be rejected with 409.
  updateDelay: 0,

  // When set, the expense UPDATE .returning() call awaits this promise before
  // resolving. The lock-guard tests use it to deterministically hold the
  // per-trip lock open (instead of relying on wall-clock timers) until the
  // second concurrent request has been dispatched and rejected.
  updateGate: null as Promise<void> | null,

  // When true, SELECT calls cycle: odd → existingExpenseRow, even → tripRow.
  // Enables a second concurrent request's pre-lock SELECTs to return valid data.
  concurrentMode: false,

  // When true, the updated expense has categoryId set → triggers the budget
  // warning selects (spentByCategories + budget category allocation).
  hasCategoryId: false,

  // Rows returned from spentByCategories groupBy call (select #5 normally,
  // #6 when hasNoBillLimit shifts the count).
  spentCategoryRows: [] as Array<{ categoryId: number | null; total: number }>,

  // allocatedAmount returned by the budget category allocation select for the
  // single-category (default) case. Ignored when sameNameCategoryRows is non-null.
  // Defaults to 500 000; set to 0 to exercise the zero-allocation branch.
  categoryAllocatedAmount: 500000,

  // When non-null, overrides the default single-row return for select #6
  // (all same-name budget categories). Set this in multi-row tests.
  sameNameCategoryRows: null as null | Array<{ id: number; allocatedAmount: number; rateSnapshot: number; subItem?: string | null }>,

  // When non-null, the budget-rows query inside spentByCategories returns these
  // exact rows (with real categoryName + subItem) instead of synthetic names.
  // Set this together with spentExpenseRows to exercise the real per-person /
  // per-room split distribution that spentByCategories performs.
  spentBudgetRows: null as null | Array<{ id: number; categoryName: string; subItem: string | null }>,

  // When non-null, the expenses query inside spentByCategories returns these
  // exact rows (with real roomOccupants / splitDetails) so the distribution
  // logic runs against a genuine multi-traveller expense.
  spentExpenseRows: null as null | Array<{
    categoryId: number | null;
    amountLak: number;
    roomOccupants: unknown;
    splitDetails: unknown;
  }>,

  // Captures the values passed to the expense UPDATE .set(...) call so tests can
  // assert what the PATCH route actually persists (roomOccupants/splitMethod/
  // splitDetails).
  updatedSetValues: null as unknown,

  // Upload object paths that should be treated as missing from storage (no
  // backing object). Anything NOT in this set is considered to exist, so the
  // pre-existing attachment tests keep passing unchanged.
  missingObjects: new Set<string>(),

  // Rows returned by the PATCH route's "old attachments" SELECT (the snapshot
  // taken before the DELETE so detached receipts can be freed). Default [] keeps
  // every pre-existing attachment test unchanged (no old rows → nothing freed).
  oldAttachmentRows: [] as Record<string, unknown>[],

  // Rows returned by freeDetachedReceipts' "still referenced" SELECT. A
  // non-empty result means another attachment row still points at the path, so
  // its storage object must NOT be deleted.
  stillReferencedRows: [] as Record<string, unknown>[],

  // Per-request counter for the fielded attachmentsTable SELECTs issued by the
  // detached-receipt cleanup (oldAttachments then stillReferenced). Kept
  // separate from selectCallCount so it never disturbs positional numbering.
  attHelperSelectCount: 0,

  // Object paths passed to objectStorage.deleteObjectEntity during a request.
  deletedObjectPaths: [] as string[],

  // When set, deleteObjectEntity throws this error (used to prove a storage
  // hiccup is swallowed and never fails the user's edit).
  deleteError: null as Error | null,

  // Call counters reset in beforeEach
  selectCallCount: 0,
  updateCallCount: 0,
  deleteCallCount: 0,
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
    // Allow tests to pin a specific role via overrideRole.
    if (state.overrideRole !== null) return state.overrideRole;
    if (state.tripRow && state.tripRow.ownerId === userId) return "OWNER";
    return null;
  },
  canEditExpenses: (role: string | null) => role === "OWNER" || role === "EDITOR",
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
      // Records every freed path so tests can assert which detached receipts
      // were reclaimed. Throws state.deleteError when set (a missing object or
      // a generic storage hiccup) to prove the route swallows the failure.
      async deleteObjectEntity(objectPath: string): Promise<void> {
        state.deletedObjectPaths.push(objectPath);
        if (state.deleteError) throw state.deleteError;
      }
    },
  };
});

// Drizzle mock — handles the call sequence for PATCH /api/expenses/:expenseId:
//
//   select #1  → fetch existing expense (dailyExpensesTable)
//   select #2  → loadTrip (tripsTable)
//   update #1  → update expense … RETURNING
//   delete #1  → delete old attachments (if body.attachments provided)
//   insert #1  → insert new attachments (if body.attachments non-empty)
//   select #3  → attachmentsByExpenses (attachmentsTable)
//   select #4  → categoryName (budgetCategoriesTable, only when categoryId non-null)
//   select #5  → spentByCategories groupBy  (only when hasCategoryId)
//   select #6  → budget category allocation  (only when hasCategoryId)
//
// All counts shift by +1 when hasNoBillLimit is true (extra aggregate select #3).
vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      // The detached-receipt cleanup issues two fielded attachmentsTable SELECTs
      // — oldAttachments (snapshot before DELETE) and freeDetachedReceipts'
      // stillReferenced lookup — both shaped `{ fileUrl }`. No other query in
      // this route selects a `fileUrl` field, so we route them through a
      // dedicated counter that never touches selectCallCount, leaving the
      // positional numbering of every other SELECT untouched.
      const isReceiptCleanupSelect =
        !!_fields &&
        typeof _fields === "object" &&
        "fileUrl" in (_fields as Record<string, unknown>);
      return {
        from: function (_table: unknown) {
          return {
            where: function () {
              if (isReceiptCleanupSelect) {
                state.attHelperSelectCount++;
                const r =
                  state.attHelperSelectCount === 1
                    ? state.oldAttachmentRows
                    : state.stillReferencedRows;
                const p = Promise.resolve(r) as any;
                p.groupBy = () => Promise.resolve(r);
                p.limit = () => Promise.resolve(r);
                return p;
              }
              state.selectCallCount++;
              // In concurrent mode cycle: odd calls → existingExpenseRow, even → tripRow.
              if (state.concurrentMode) {
                if (state.selectCallCount % 2 === 1) {
                  const r = state.existingExpenseRow ? [state.existingExpenseRow] : [];
                  const p = Promise.resolve(r) as any;
                  p.groupBy = () => Promise.resolve(r);
                  p.limit = () => Promise.resolve(r);
                  return p;
                }
                const r = state.tripRow ? [state.tripRow] : [];
                const p = Promise.resolve(r) as any;
                p.groupBy = () => Promise.resolve(r);
                p.limit = () => Promise.resolve(r);
                return p;
              }

              let result: unknown[];
              if (state.selectCallCount === 1) {
                // Fetch existing expense
                result = state.existingExpenseRow ? [state.existingExpenseRow] : [];
              } else if (state.selectCallCount === 2) {
                // loadTrip
                result = state.tripRow ? [state.tripRow] : [];
              } else if (state.hasNoBillLimit && state.selectCallCount === 3) {
                // noBillAggregate — sum of existing no-bill expenses excluding the one being edited
                result = [{ total: state.noBillCurrentTotalLak }];
              } else {
                // Remaining calls shift by +1 when hasNoBillLimit consumed an extra slot
                const offset = state.hasNoBillLimit ? 1 : 0;
                const attachmentsCallNum = 3 + offset;
                const categoryCallNum = 4 + offset;
                // spentByCategories now issues THREE direct-await queries (budget
                // rows, the trip's participant snapshot for auto per-diem
                // attribution, then individual expense rows); the same-name
                // allocation lookup therefore shifts two slots later.
                const spentBudgetCallNum = 5 + offset;
                const spentTripsCallNum = 6 + offset;
                const spentExpenseCallNum = 7 + offset;
                const budgetAllocCallNum = 8 + offset;

                if (state.selectCallCount === attachmentsCallNum) {
                  result = state.attachmentRowsAfterUpdate;
                } else if (state.selectCallCount === categoryCallNum) {
                  result = state.categoryName ? [{ name: state.categoryName }] : [];
                } else if (state.hasCategoryId && state.selectCallCount === spentTripsCallNum) {
                  // spentByCategories trips query — participant snapshot used to
                  // resolve auto per-diem expenses to their traveller's row.
                  result = [
                    {
                      participants:
                        (state.tripRow as { participants?: unknown } | null)
                          ?.participants ?? [],
                    },
                  ];
                } else if (state.hasCategoryId && state.selectCallCount === spentBudgetCallNum) {
                  // spentByCategories query #1 — budget rows {id, categoryName, subItem}.
                  // When spentBudgetRows is set, return real rows (shared name +
                  // per-traveller subItem) so the split-distribution logic runs.
                  // Otherwise fall back to unique synthetic names that keep each
                  // expense attributed to its own categoryId.
                  result = state.spentBudgetRows !== null
                    ? state.spentBudgetRows
                    : state.spentCategoryRows.map((r) => ({
                        id: r.categoryId,
                        categoryName: `cat-${r.categoryId}`,
                        subItem: null,
                      }));
                } else if (state.hasCategoryId && state.selectCallCount === spentExpenseCallNum) {
                  // spentByCategories query #2 — individual expense rows. When
                  // spentExpenseRows is set, return a genuine multi-traveller
                  // expense (with roomOccupants / splitDetails) so the distribution
                  // splits the actual across each traveller's own budget row.
                  result = state.spentExpenseRows !== null
                    ? state.spentExpenseRows
                    : state.spentCategoryRows.map((r) => ({
                        categoryId: r.categoryId,
                        amountLak: r.total,
                        roomOccupants: null,
                        splitDetails: null,
                      }));
                } else if (state.hasCategoryId && state.selectCallCount === budgetAllocCallNum) {
                  // all same-name budget categories for aggregation (replaces single-row lookup)
                  result = state.sameNameCategoryRows !== null
                    ? state.sameNameCategoryRows
                    : state.categoryName
                      ? [{ id: 5, allocatedAmount: state.categoryAllocatedAmount, rateSnapshot: 1 }]
                      : [];
                } else {
                  result = [];
                }
              }

              const p = Promise.resolve(result) as any;
              p.groupBy = () => Promise.resolve(result);
              p.limit = () => Promise.resolve(result);
              return p;
            },
          };
        },
      };
    },

    update: function (_table: unknown) {
      return {
        set: function (_values: unknown) {
          state.updatedSetValues = _values;
          return {
            where: function () {
              return {
                returning: async function () {
                  state.updateCallCount++;
                  if (state.updateGate) {
                    await state.updateGate;
                  }
                  if (state.updateDelay > 0) {
                    await new Promise((resolve) => setTimeout(resolve, state.updateDelay));
                  }
                  return state.updatedExpenseRow ? [state.updatedExpenseRow] : [];
                },
              };
            },
          };
        },
      };
    },

    delete: function (_table: unknown) {
      return {
        where: function () {
          state.deleteCallCount++;
          return Promise.resolve();
        },
      };
    },

    insert: function (_table: unknown) {
      return {
        // values() must be both awaitable (PATCH uses `await db.insert().values()`)
        // and expose .returning() (for other routes). We satisfy both by attaching
        // .returning() on the returned Promise.
        values: function (values: unknown) {
          state.insertCallCount++;
          state.insertedAttachmentValues = values;
          const p = Promise.resolve(undefined) as any;
          p.returning = () => Promise.resolve([]);
          return p;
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

const PATCH_ROUTE = "/api/expenses/42";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("PATCH /api/expenses/:expenseId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectCallCount = 0;
    state.updateCallCount = 0;
    state.deleteCallCount = 0;
    state.insertCallCount = 0;
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.overrideRole = null;
    state.existingExpenseRow = makeExpenseRow();
    state.tripRow = makeTripRow(1);
    state.updatedExpenseRow = makeExpenseRow();
    state.attachmentRowsAfterUpdate = [];
    state.categoryName = null;
    state.insertedAttachmentValues = null;
    state.hasNoBillLimit = false;
    state.noBillCurrentTotalLak = 0;
    state.updateDelay = 0;
    state.updateGate = null;
    state.concurrentMode = false;
    state.hasCategoryId = false;
    state.spentCategoryRows = [];
    state.categoryAllocatedAmount = 500000;
    state.sameNameCategoryRows = null;
    state.spentBudgetRows = null;
    state.spentExpenseRows = null;
    state.updatedSetValues = null;
    state.missingObjects = new Set<string>();
    state.oldAttachmentRows = [];
    state.stillReferencedRows = [];
    state.attHelperSelectCount = 0;
    state.deletedObjectPaths = [];
    state.deleteError = null;
  });

  // -------------------------------------------------------------------------
  // Happy path — field updates
  // -------------------------------------------------------------------------

  it("returns 200 with the updated expense when the body is valid", async () => {
    state.updatedExpenseRow = makeExpenseRow({ description: "Updated lunch", amountPaid: 300, amountLak: 48000 });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Updated lunch", amountPaid: 300 });

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(42);
    expect(res.body.tripId).toBe(10);
    expect(res.body.description).toBe("Updated lunch");
    expect(res.body.amountPaid).toBe(300);
  });

  it("returns the correct response shape including dayNumber and attachments", async () => {
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Team dinner" });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("id");
    expect(res.body).toHaveProperty("tripId");
    expect(res.body).toHaveProperty("dayNumber");
    expect(res.body).toHaveProperty("attachments");
    expect(Array.isArray(res.body.attachments)).toBe(true);
  });

  it("persists the update to the DB exactly once", async () => {
    await request(app)
      .patch(PATCH_ROUTE)
      .send({ amountPaid: 500 });

    expect(state.updateCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // Attachment replacement — DELETE + re-INSERT path
  // -------------------------------------------------------------------------

  it("replaces existing attachments when a new attachments array is provided", async () => {
    const objectPath = "/objects/uploads/1/new-receipt-uuid";

    state.attachmentRowsAfterUpdate = [
      { id: 77, expenseId: 42, fileType: "image/png", fileUrl: objectPath },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({
        attachments: [{ fileType: "image/png", fileUrl: objectPath }],
      });

    expect(res.status).toBe(200);
    // Old attachments were deleted
    expect(state.deleteCallCount).toBe(1);
    // New attachments were inserted
    expect(state.insertCallCount).toBe(1);
    expect(state.insertedAttachmentValues).toEqual([
      { expenseId: 42, fileType: "image/png", fileUrl: objectPath },
    ]);
    // Response reflects the new attachment
    expect(res.body.attachments).toHaveLength(1);
    expect(res.body.attachments[0].fileUrl).toBe(objectPath);
  });

  it("deletes old attachments but skips the INSERT when an empty attachments array is provided", async () => {
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ attachments: [] });

    expect(res.status).toBe(200);
    // DELETE runs to clear the old ones
    expect(state.deleteCallCount).toBe(1);
    // INSERT should NOT run — nothing to insert
    expect(state.insertCallCount).toBe(0);
    expect(res.body.attachments).toEqual([]);
  });

  it("drops an attachment whose path has no backing storage object on edit", async () => {
    const ghostPath = "/objects/uploads/1/ghost.jpg";
    // The path looks valid but the object was never uploaded to storage.
    state.missingObjects.add(ghostPath);

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ attachments: [{ fileType: "image/jpeg", fileUrl: ghostPath }] });

    expect(res.status).toBe(200);
    // Old attachments are still cleared, but no dangling row is re-inserted.
    expect(state.deleteCallCount).toBe(1);
    expect(state.insertCallCount).toBe(0);
    expect(state.insertedAttachmentValues).toBeNull();
    expect(res.body.attachments).toEqual([]);
  });

  it("keeps backed attachments while dropping unbacked ones on edit", async () => {
    const realPath = "/objects/uploads/1/real.jpg";
    const ghostPath = "/objects/uploads/1/ghost.jpg";
    state.missingObjects.add(ghostPath);
    state.attachmentRowsAfterUpdate = [
      { id: 77, expenseId: 42, fileType: "image/png", fileUrl: realPath },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({
        attachments: [
          { fileType: "image/png", fileUrl: realPath },
          { fileType: "image/jpeg", fileUrl: ghostPath },
        ],
      });

    expect(res.status).toBe(200);
    expect(state.deleteCallCount).toBe(1);
    expect(state.insertCallCount).toBe(1);
    // Only the backed object survives the re-insert.
    expect(state.insertedAttachmentValues).toEqual([
      { expenseId: 42, fileType: "image/png", fileUrl: realPath },
    ]);
    expect(res.body.attachments).toHaveLength(1);
    expect(res.body.attachments[0].fileUrl).toBe(realPath);
  });

  // -------------------------------------------------------------------------
  // Detached-receipt storage cleanup — frees the old upload immediately
  // -------------------------------------------------------------------------

  it("frees the previous receipt's storage object when the photo is replaced", async () => {
    const oldPath = "/objects/uploads/1/old-receipt.jpg";
    const newPath = "/objects/uploads/1/new-receipt.jpg";
    // The expense currently has oldPath attached; the edit swaps in newPath.
    state.oldAttachmentRows = [{ fileUrl: oldPath }];
    // freeDetachedReceipts looks up whether oldPath is still referenced — it is
    // not (no other attachment row points at it), so it is eligible for deletion.
    state.stillReferencedRows = [];
    state.attachmentRowsAfterUpdate = [
      { id: 88, expenseId: 42, fileType: "image/jpeg", fileUrl: newPath },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ attachments: [{ fileType: "image/jpeg", fileUrl: newPath }] });

    expect(res.status).toBe(200);
    // The detached (old) object is freed; the freshly attached one is kept.
    expect(state.deletedObjectPaths).toEqual([oldPath]);
    expect(res.body.attachments[0].fileUrl).toBe(newPath);
  });

  it("frees the previous receipt's storage object when the photo is removed", async () => {
    const oldPath = "/objects/uploads/1/old-receipt.jpg";
    state.oldAttachmentRows = [{ fileUrl: oldPath }];
    state.stillReferencedRows = [];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ attachments: [] });

    expect(res.status).toBe(200);
    expect(state.insertCallCount).toBe(0);
    // Clearing the receipt frees its backing object right away.
    expect(state.deletedObjectPaths).toEqual([oldPath]);
    expect(res.body.attachments).toEqual([]);
  });

  it("does not free a detached path that another attachment row still references", async () => {
    const sharedPath = "/objects/uploads/1/shared-receipt.jpg";
    const newPath = "/objects/uploads/1/new-receipt.jpg";
    state.oldAttachmentRows = [{ fileUrl: sharedPath }];
    // Another expense still points at sharedPath, so it must be preserved.
    state.stillReferencedRows = [{ fileUrl: sharedPath }];
    state.attachmentRowsAfterUpdate = [
      { id: 99, expenseId: 42, fileType: "image/jpeg", fileUrl: newPath },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ attachments: [{ fileType: "image/jpeg", fileUrl: newPath }] });

    expect(res.status).toBe(200);
    // The still-referenced object is left intact.
    expect(state.deletedObjectPaths).toEqual([]);
  });

  it("does not delete anything when the same receipt is kept on edit", async () => {
    const keptPath = "/objects/uploads/1/kept-receipt.jpg";
    state.oldAttachmentRows = [{ fileUrl: keptPath }];
    state.attachmentRowsAfterUpdate = [
      { id: 70, expenseId: 42, fileType: "image/jpeg", fileUrl: keptPath },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ attachments: [{ fileType: "image/jpeg", fileUrl: keptPath }] });

    expect(res.status).toBe(200);
    // The path survives the edit, so nothing is detached or freed.
    expect(state.deletedObjectPaths).toEqual([]);
    expect(res.body.attachments[0].fileUrl).toBe(keptPath);
  });

  it("swallows a storage failure while freeing a detached receipt", async () => {
    const oldPath = "/objects/uploads/1/old-receipt.jpg";
    const newPath = "/objects/uploads/1/new-receipt.jpg";
    state.oldAttachmentRows = [{ fileUrl: oldPath }];
    state.stillReferencedRows = [];
    // The storage delete blows up — the user's edit must still succeed.
    state.deleteError = new Error("storage unavailable");
    state.attachmentRowsAfterUpdate = [
      { id: 91, expenseId: 42, fileType: "image/jpeg", fileUrl: newPath },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ attachments: [{ fileType: "image/jpeg", fileUrl: newPath }] });

    // The hiccup is logged and swallowed; the edit returns 200.
    expect(res.status).toBe(200);
    expect(state.deletedObjectPaths).toEqual([oldPath]);
    expect(res.body.attachments[0].fileUrl).toBe(newPath);
  });

  // -------------------------------------------------------------------------
  // Omitting attachments — untouched path
  // -------------------------------------------------------------------------

  it("leaves existing attachments untouched when attachments is absent from the body", async () => {
    const existingPath = "/objects/uploads/1/original-receipt";

    state.attachmentRowsAfterUpdate = [
      { id: 55, expenseId: 42, fileType: "image/jpeg", fileUrl: existingPath },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Renamed" });

    expect(res.status).toBe(200);
    // No DELETE or INSERT should have been triggered
    expect(state.deleteCallCount).toBe(0);
    expect(state.insertCallCount).toBe(0);
    // The existing attachment is still reflected in the response
    expect(res.body.attachments).toHaveLength(1);
    expect(res.body.attachments[0].fileUrl).toBe(existingPath);
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 403 when the requesting user does not own the trip", async () => {
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    // trip.ownerId = 1, requester id = 2 → not allowed

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Attempted update" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    // DB update should never have been reached
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 403 when a MANAGER who is not the trip owner attempts an update", async () => {
    // MANAGER role grants canSeeAllTrips but canMutateTrip only checks ownerId
    state.requestingUser = { id: 99, role: "PRESIDENT" };
    // trip.ownerId = 1, requester id = 99 → canMutateTrip returns false

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Manager sneaky edit" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    // DB update should never have been reached
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 403 when the trip record is missing after the expense is found", async () => {
    // Expense exists but the trip it references is absent.
    // The handler's `!trip` branch collapses with the canMutateTrip check → 403.
    state.tripRow = null;

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Orphan update" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    // DB update should never have been reached
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 403 when a non-owner EMPLOYEE (EDITOR) tries to update someone else's expense", async () => {
    // User 2 has EDITOR access to the trip but did NOT record expense 42
    // (which was recorded by user 1). Editing another member's record is forbidden.
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    state.existingExpenseRow = makeExpenseRow({ recordedByUserId: 1 });
    state.overrideRole = "EDITOR";

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Sneaky edit" });

    expect(res.status).toBe(403);
    // DB update should never have been reached
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 200 when the trip MANAGER (OWNER role, non-recorder) updates any expense", async () => {
    // User 2 is the trip OWNER but did NOT record the expense.
    // Trip owners can edit any expense in their trip regardless of recorder.
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    state.existingExpenseRow = makeExpenseRow({ recordedByUserId: 1 });
    state.tripRow = makeTripRow(2); // user 2 owns the trip
    state.overrideRole = "OWNER";
    state.updatedExpenseRow = makeExpenseRow({ description: "Manager edit", recordedByUserId: 1 });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Manager edit" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  it("returns 200 when the expense recorder (non-trip-owner EDITOR) updates their own expense", async () => {
    // User 2 is an EDITOR on the trip but NOT the trip owner.
    // They recorded the expense — patchIsRecorder is true — so they may update it.
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    state.existingExpenseRow = makeExpenseRow({ recordedByUserId: 2 });
    state.overrideRole = "EDITOR";
    state.updatedExpenseRow = makeExpenseRow({ description: "Own edit", recordedByUserId: 2 });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Own edit" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  it("returns 200 when an ADMIN who does not own the trip updates any expense", async () => {
    // ADMIN bypasses the ownership check via canManageAllTrips
    state.requestingUser = { id: 2, role: "ADMIN" };
    // trip.ownerId = 1, requester id = 2 → normally forbidden, but ADMIN bypasses
    state.updatedExpenseRow = makeExpenseRow({ description: "Admin override" });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Admin override" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  it.each(["SUBMITTED", "APPROVED", "CLEARED"] as const)(
    "returns 403 when the trip owner tries to update an expense on a %s trip",
    async (lockedStatus) => {
      // Trip owner has full mutation rights on an ACTIVE trip, but the status
      // lock (LOCKED_STATUSES) blocks all non-SUPER_ADMIN mutations.
      state.requestingUser = { id: 1, role: "EMPLOYEE" };
      state.tripRow = { ...makeTripRow(1), status: lockedStatus };

      const res = await request(app)
        .patch(PATCH_ROUTE)
        .send({ description: "Locked trip update attempt" });

      expect(res.status).toBe(403);
      expect(state.updateCallCount).toBe(0);
    },
  );

  it("returns 403 when an ADMIN tries to update an expense on a LOCKED trip", async () => {
    // ADMIN bypasses ownership but still respects the status lock
    state.requestingUser = { id: 2, role: "ADMIN" };
    state.tripRow = { ...makeTripRow(1), status: "SUBMITTED" };

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Admin locked attempt" });

    expect(res.status).toBe(403);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 200 when a SUPER_ADMIN updates an expense on a LOCKED trip (lock bypass)", async () => {
    // SUPER_ADMIN bypasses both ownership and the status lock
    state.requestingUser = { id: 2, role: "SUPER_ADMIN" };
    state.tripRow = { ...makeTripRow(1), status: "SUBMITTED" };
    state.updatedExpenseRow = makeExpenseRow({ description: "Super admin override" });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Super admin override" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // Not found
  // -------------------------------------------------------------------------

  it("returns 404 when the expense does not exist", async () => {
    state.existingExpenseRow = null;

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Ghost update" });

    expect(res.status).toBe(404);
    expect(state.updateCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Overflow guard — amountPaid × exchangeRate → Infinity
  // -------------------------------------------------------------------------

  it("returns 400 and leaves the row unchanged when amountPaid × exchangeRate overflows to Infinity", async () => {
    // Two large-but-finite numbers whose product exceeds Number.MAX_VALUE.
    // The existing row has a sane amountPaid=250; we send a new amountPaid that
    // will make the product overflow when multiplied by the existing exchangeRate.
    const hugeAmount = Number.MAX_VALUE;  // ~1.8e308, finite
    const bigRate    = 2;                  // finite; product = Infinity

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ amountPaid: hugeAmount, exchangeRate: bigRate });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Invalid expense amount");
    // The guard must fire before the DB UPDATE is reached
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 400 and leaves the row unchanged when the patched amountPaid is negative", async () => {
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ amountPaid: -100 });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Invalid expense amount");
    expect(state.updateCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when the expenseId param is not a number", async () => {
    const res = await request(app)
      .patch("/api/expenses/not-a-number")
      .send({ description: "Bad param" });

    expect(res.status).toBe(400);
    expect(state.selectCallCount).toBe(0);
    expect(state.updateCallCount).toBe(0);
  });

  it("returns 200 when isNoBill is set to true with no remark and existing remark is null (remark no longer required)", async () => {
    // existing expense has remark: null
    state.existingExpenseRow = makeExpenseRow({ isNoBill: false, remark: null });
    state.updatedExpenseRow = makeExpenseRow({ isNoBill: true, remark: null });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ isNoBill: true });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  it("returns 200 when isNoBill is set to true and the provided remark is blank (remark no longer required)", async () => {
    state.updatedExpenseRow = makeExpenseRow({ isNoBill: true, remark: null });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ isNoBill: true, remark: "   " });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  it("returns 200 when isNoBill is true and a valid remark is provided", async () => {
    state.updatedExpenseRow = makeExpenseRow({ isNoBill: true, remark: "Lost the receipt" });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ isNoBill: true, remark: "Lost the receipt" });

    expect(res.status).toBe(200);
    expect(res.body.isNoBill).toBe(true);
    expect(res.body.remark).toBe("Lost the receipt");
  });

  // -------------------------------------------------------------------------
  // No-bill spending cap (PATCH /expenses/:expenseId)
  // -------------------------------------------------------------------------

  it("returns 422 with NO_BILL_LIMIT_EXCEEDED when an edit would push total no-bill spend over noBillLimitLak", async () => {
    // Trip allows 100 000 LAK; 90 000 already in other no-bill expenses; this edit → 20 000 LAK = 110 000 total > 100 000
    state.tripRow = { ...makeTripRow(1), noBillLimitLak: 100000 };
    state.hasNoBillLimit = true;
    state.noBillCurrentTotalLak = 90000;
    state.existingExpenseRow = makeExpenseRow({ isNoBill: true, remark: "Old remark" });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ amountPaid: 100, exchangeRate: 200, isNoBill: true, remark: "Updated" });
    // amountLak = 100 × 200 = 20 000; 90 000 + 20 000 = 110 000 > 100 000 → rejected

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("NO_BILL_LIMIT_EXCEEDED");
    expect(state.updateCallCount).toBe(0);
  });

  it("includes currentTotalLak, limitLak, and thisExpenseLak in the PATCH NO_BILL_LIMIT_EXCEEDED response", async () => {
    state.tripRow = { ...makeTripRow(1), noBillLimitLak: 100000 };
    state.hasNoBillLimit = true;
    state.noBillCurrentTotalLak = 90000;
    state.existingExpenseRow = makeExpenseRow({ isNoBill: true, remark: "Old remark" });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ amountPaid: 100, exchangeRate: 200, isNoBill: true, remark: "Updated" });

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      error: "NO_BILL_LIMIT_EXCEEDED",
      currentTotalLak: 90000,
      limitLak: 100000,
      thisExpenseLak: 20000,
    });
  });

  it("returns 200 when an edited no-bill expense stays within noBillLimitLak", async () => {
    // 50 000 in other expenses + 30 000 this edit = 80 000 ≤ 100 000 → allowed
    state.tripRow = { ...makeTripRow(1), noBillLimitLak: 100000 };
    state.hasNoBillLimit = true;
    state.noBillCurrentTotalLak = 50000;
    state.existingExpenseRow = makeExpenseRow({ isNoBill: true, remark: "Old remark" });
    state.updatedExpenseRow = makeExpenseRow({ isNoBill: true, remark: "Updated remark", amountPaid: 150, exchangeRate: 200, amountLak: 30000 });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ amountPaid: 150, exchangeRate: 200, isNoBill: true, remark: "Updated remark" });
    // amountLak = 150 × 200 = 30 000; 50 000 + 30 000 = 80 000 ≤ 100 000 → allowed

    expect(res.status).toBe(200);
    expect(res.body.isNoBill).toBe(true);
  });

  it("skips the spending-cap check when the trip has no noBillLimitLak", async () => {
    state.tripRow = { ...makeTripRow(1), noBillLimitLak: null };
    state.existingExpenseRow = makeExpenseRow({ isNoBill: true, remark: "Old remark" });
    state.updatedExpenseRow = makeExpenseRow({ isNoBill: true, remark: "No limit enforced" });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ amountPaid: 9999, exchangeRate: 9999, isNoBill: true, remark: "No limit enforced" });

    expect(res.status).toBe(200);
    expect(state.updateCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // Budget warning on PATCH /expenses/:expenseId
  // -------------------------------------------------------------------------

  it("omits budgetWarning from the response when the expense has no categoryId", async () => {
    // Default fixture — existing expense has no categoryId
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Updated description" });

    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("budgetWarning");
  });

  it("omits budgetWarning when the category is within its allocated budget after the edit", async () => {
    state.existingExpenseRow = makeExpenseRow({ categoryId: 5 });
    state.updatedExpenseRow = makeExpenseRow({ categoryId: 5, description: "Updated lunch" });
    state.hasCategoryId = true;
    state.categoryName = "Meals";
    // 400 000 LAK spent; allocated is 500 000 → under budget
    state.spentCategoryRows = [{ categoryId: 5, total: 400000 }];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Updated lunch" });

    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("budgetWarning");
  });

  it("omits budgetWarning when actual spend equals the allocation exactly (at-budget)", async () => {
    state.existingExpenseRow = makeExpenseRow({ categoryId: 5 });
    state.updatedExpenseRow = makeExpenseRow({ categoryId: 5, description: "Updated lunch" });
    state.hasCategoryId = true;
    state.categoryName = "Transport";
    // 500 000 LAK spent; allocated is 500 000 → at budget (not over)
    state.spentCategoryRows = [{ categoryId: 5, total: 500000 }];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Updated lunch" });

    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("budgetWarning");
  });

  it("includes budgetWarning in the response when the category is overspent after the edit", async () => {
    state.existingExpenseRow = makeExpenseRow({ categoryId: 5 });
    state.updatedExpenseRow = makeExpenseRow({ categoryId: 5, description: "Updated lunch" });
    state.hasCategoryId = true;
    state.categoryName = "Meals";
    // 600 000 LAK spent; allocated is 500 000 → over by 100 000 (20%)
    state.spentCategoryRows = [{ categoryId: 5, total: 600000 }];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Updated lunch" });

    expect(res.status).toBe(200);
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
    state.existingExpenseRow = makeExpenseRow({ categoryId: 5 });
    state.updatedExpenseRow = makeExpenseRow({ categoryId: 5, description: "Updated lunch" });
    state.hasCategoryId = true;
    state.categoryName = "Entertainment";
    // 507 500 spent on 500 000 allocated → overage 7 500 / 500 000 = 1.50 %
    // (above the 1% rounding tolerance, and a non-integer percentage)
    state.spentCategoryRows = [{ categoryId: 5, total: 507500 }];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Updated lunch" });

    expect(res.status).toBe(200);
    expect(res.body.budgetWarning.overagePercent).toBe(1.5);
  });

  it("reports overagePercent=100 when the category has zero allocation and any spend exists", async () => {
    // Edge case: allocatedAmount = 0 → the normal formula (overage / allocated * 100)
    // would divide by zero; the handler's special branch must return 100 instead.
    state.existingExpenseRow = makeExpenseRow({ categoryId: 5 });
    state.updatedExpenseRow = makeExpenseRow({ categoryId: 5, description: "Zero-budget item" });
    state.hasCategoryId = true;
    state.categoryName = "Miscellaneous";
    state.categoryAllocatedAmount = 0;
    // Any non-zero spend against a zero allocation is 100 % over
    state.spentCategoryRows = [{ categoryId: 5, total: 50000 }];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Zero-budget item" });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("budgetWarning");
    expect(res.body.budgetWarning).toMatchObject({
      categoryName: "Miscellaneous",
      allocatedLak: 0,
      actualLak: 50000,
      overageAmountLak: 50000,
      overagePercent: 100,
    });
  });

  // -------------------------------------------------------------------------
  // Budget warning — multi-row same-name aggregation
  // -------------------------------------------------------------------------

  it("omits budgetWarning when combined spend across same-name categories is within combined budget (PATCH)", async () => {
    // Two "ຄ່າທີ່ພັກ" rows each with 7 700 000 allocated → combined 15 400 000
    // Spent: cat 5 = 7 700 000, cat 6 = 4 700 000 → combined 12 400 000 < 15 400 000
    state.existingExpenseRow = makeExpenseRow({ categoryId: 5 });
    state.updatedExpenseRow = makeExpenseRow({ categoryId: 5, description: "Stay" });
    state.hasCategoryId = true;
    state.categoryName = "ຄ່າທີ່ພັກ";
    state.spentCategoryRows = [
      { categoryId: 5, total: 7700000 },
      { categoryId: 6, total: 4700000 },
    ];
    state.sameNameCategoryRows = [
      { id: 5, allocatedAmount: 7700000, rateSnapshot: 1 },
      { id: 6, allocatedAmount: 7700000, rateSnapshot: 1 },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Stay" });

    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("budgetWarning");
  });

  it("includes budgetWarning when combined spend across same-name categories exceeds combined budget (PATCH)", async () => {
    // Two "ຄ່າທີ່ພັກ" rows each with 7 700 000 allocated → combined 15 400 000
    // Spent: cat 5 = 12 000 000, cat 6 = 5 000 000 → combined 17 000 000 > 15 400 000
    state.existingExpenseRow = makeExpenseRow({ categoryId: 5 });
    state.updatedExpenseRow = makeExpenseRow({ categoryId: 5, description: "Stay" });
    state.hasCategoryId = true;
    state.categoryName = "ຄ່າທີ່ພັກ";
    state.spentCategoryRows = [
      { categoryId: 5, total: 12000000 },
      { categoryId: 6, total: 5000000 },
    ];
    state.sameNameCategoryRows = [
      { id: 5, allocatedAmount: 7700000, rateSnapshot: 1 },
      { id: 6, allocatedAmount: 7700000, rateSnapshot: 1 },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Stay" });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("budgetWarning");
    expect(res.body.budgetWarning).toMatchObject({
      categoryName: "ຄ່າທີ່ພັກ",
      allocatedLak: 15400000,
      actualLak: 17000000,
      overageAmountLak: 1600000,
    });
  });

  // -------------------------------------------------------------------------
  // Budget warning — per-participant rows (budgetWarning.rows) on PATCH
  // -------------------------------------------------------------------------

  it("populates budgetWarning.rows with each over-budget participant after a PATCH update", async () => {
    // Accommodation has two budget rows, one per participant:
    //   Alice (cat 5): allocated 4 000 000, spent 5 000 000 → over by 1 000 000 (25%)
    //   Bob   (cat 6): allocated 4 000 000, spent 4 500 000 → over by   500 000 (12.5%)
    // Combined: allocated 8 000 000, actual 9 500 000 → budgetWarning fires
    state.existingExpenseRow = makeExpenseRow({ categoryId: 5 });
    state.updatedExpenseRow = makeExpenseRow({ categoryId: 5, description: "Stay updated" });
    state.hasCategoryId = true;
    state.categoryName = "ຄ່າທີ່ພັກ";
    state.spentCategoryRows = [
      { categoryId: 5, total: 5000000 },
      { categoryId: 6, total: 4500000 },
    ];
    state.sameNameCategoryRows = [
      { id: 5, allocatedAmount: 4000000, rateSnapshot: 1, subItem: "Alice" },
      { id: 6, allocatedAmount: 4000000, rateSnapshot: 1, subItem: "Bob" },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Stay updated" });

    expect(res.status).toBe(200);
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

  it("only includes participants that individually exceeded their allocation in budgetWarning.rows (PATCH)", async () => {
    // Accommodation has two budget rows:
    //   Alice (cat 5): allocated 4 000 000, spent 5 000 000 → over (25%)
    //   Bob   (cat 6): allocated 4 000 000, spent 3 500 000 → under budget
    // Combined: allocated 8 000 000, actual 8 500 000 → budgetWarning fires; only Alice in rows
    state.existingExpenseRow = makeExpenseRow({ categoryId: 5 });
    state.updatedExpenseRow = makeExpenseRow({ categoryId: 5, description: "Stay updated" });
    state.hasCategoryId = true;
    state.categoryName = "ຄ່າທີ່ພັກ";
    state.spentCategoryRows = [
      { categoryId: 5, total: 5000000 },
      { categoryId: 6, total: 3500000 },
    ];
    state.sameNameCategoryRows = [
      { id: 5, allocatedAmount: 4000000, rateSnapshot: 1, subItem: "Alice" },
      { id: 6, allocatedAmount: 4000000, rateSnapshot: 1, subItem: "Bob" },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Stay updated" });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("budgetWarning");
    expect(res.body.budgetWarning.rows).toHaveLength(1);
    expect(res.body.budgetWarning.rows[0].subItem).toBe("Alice");
    expect(res.body.budgetWarning.rows[0].overagePercent).toBe(25);
  });

  // -------------------------------------------------------------------------
  // Multi-traveller split re-distribution after edit
  // -------------------------------------------------------------------------
  //
  // These tests drive the real spentByCategories distribution (not the
  // pre-split shortcut used above): the budget-rows query returns one row per
  // traveller sharing a categoryName, and the expenses query returns a single
  // genuine multi-traveller expense carrying roomOccupants / splitDetails. The
  // PATCH route then re-runs the split and the per-person actuals must follow.

  it("re-distributes a flight expense's actual across each traveller's own budget row after edit", async () => {
    // Flight category with one budget row per traveller (allocated 1 000 000 each).
    state.existingExpenseRow = makeExpenseRow({ categoryId: 5 });
    state.updatedExpenseRow = makeExpenseRow({ categoryId: 5, amountPaid: 4500000, amountLak: 4500000 });
    state.hasCategoryId = true;
    state.categoryName = "ຄ່າຍົນ"; // flight (NOT accommodation)
    state.spentBudgetRows = [
      { id: 5, categoryName: "ຄ່າຍົນ", subItem: "Alice" },
      { id: 6, categoryName: "ຄ່າຍົນ", subItem: "Bob" },
      { id: 7, categoryName: "ຄ່າຍົນ", subItem: "Carol" },
    ];
    // One real multi-traveller flight expense split evenly three ways.
    state.spentExpenseRows = [
      {
        categoryId: 5,
        amountLak: 4500000,
        roomOccupants: null,
        splitDetails: [
          { userId: 1, userName: "Alice", allocatedRate: 1 / 3, allocatedAmountLak: 1500000 },
          { userId: 2, userName: "Bob", allocatedRate: 1 / 3, allocatedAmountLak: 1500000 },
          { userId: 3, userName: "Carol", allocatedRate: 1 / 3, allocatedAmountLak: 1500000 },
        ],
      },
    ];
    state.sameNameCategoryRows = [
      { id: 5, allocatedAmount: 1000000, rateSnapshot: 1, subItem: "Alice" },
      { id: 6, allocatedAmount: 1000000, rateSnapshot: 1, subItem: "Bob" },
      { id: 7, allocatedAmount: 1000000, rateSnapshot: 1, subItem: "Carol" },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Flight for the team" });

    expect(res.status).toBe(200);
    // Each traveller carries their own 1 500 000 share — the whole 4 500 000 was
    // NOT dumped on a single row.
    expect(res.body.budgetWarning.rows).toHaveLength(3);
    const byName = Object.fromEntries(
      res.body.budgetWarning.rows.map((r: { subItem: string; actualLak: number }) => [r.subItem, r.actualLak]),
    );
    expect(byName).toEqual({ Alice: 1500000, Bob: 1500000, Carol: 1500000 });
    // Every row is individually over its 1 000 000 allocation by 500 000 (50%).
    for (const row of res.body.budgetWarning.rows) {
      expect(row.allocatedLak).toBe(1000000);
      expect(row.overageAmountLak).toBe(500000);
      expect(row.overagePercent).toBe(50);
    }
  });

  it("removes a traveller's share from their budget row when they are dropped from the split on edit", async () => {
    // Same flight category, but Carol has been removed: only Alice + Bob remain
    // and each goes over their 1 000 000 allocation (1 600 000 each, total 3.2M).
    state.existingExpenseRow = makeExpenseRow({ categoryId: 5 });
    state.updatedExpenseRow = makeExpenseRow({ categoryId: 5, amountPaid: 3200000, amountLak: 3200000 });
    state.hasCategoryId = true;
    state.categoryName = "ຄ່າຍົນ";
    state.spentBudgetRows = [
      { id: 5, categoryName: "ຄ່າຍົນ", subItem: "Alice" },
      { id: 6, categoryName: "ຄ່າຍົນ", subItem: "Bob" },
      { id: 7, categoryName: "ຄ່າຍົນ", subItem: "Carol" },
    ];
    state.spentExpenseRows = [
      {
        categoryId: 5,
        amountLak: 3200000,
        roomOccupants: null,
        splitDetails: [
          { userId: 1, userName: "Alice", allocatedRate: 1 / 2, allocatedAmountLak: 1600000 },
          { userId: 2, userName: "Bob", allocatedRate: 1 / 2, allocatedAmountLak: 1600000 },
        ],
      },
    ];
    state.sameNameCategoryRows = [
      { id: 5, allocatedAmount: 1000000, rateSnapshot: 1, subItem: "Alice" },
      { id: 6, allocatedAmount: 1000000, rateSnapshot: 1, subItem: "Bob" },
      { id: 7, allocatedAmount: 1000000, rateSnapshot: 1, subItem: "Carol" },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Flight without Carol" });

    expect(res.status).toBe(200);
    // Only Alice and Bob are over budget; Carol's row received nothing and is
    // therefore absent from the over-budget rows.
    expect(res.body.budgetWarning.rows).toHaveLength(2);
    const names = res.body.budgetWarning.rows.map((r: { subItem: string }) => r.subItem).sort();
    expect(names).toEqual(["Alice", "Bob"]);
    expect(names).not.toContain("Carol");
  });

  it("attributes an accommodation expense to the matching room when occupants change on edit", async () => {
    // Accommodation with one budget row per ROOM (sub-item = comma-joined names).
    // Room A = Alice+Bob (allocated 2 000 000); Room B = Carol (allocated 1 000 000).
    // The edited stay now belongs to Room A and costs 3 500 000 → only Room A
    // goes over budget.
    state.existingExpenseRow = makeExpenseRow({ categoryId: 5 });
    state.updatedExpenseRow = makeExpenseRow({ categoryId: 5, amountPaid: 3500000, amountLak: 3500000 });
    state.hasCategoryId = true;
    state.categoryName = "ຄ່າທີ່ພັກ"; // accommodation
    state.spentBudgetRows = [
      { id: 5, categoryName: "ຄ່າທີ່ພັກ", subItem: "Alice,Bob" },
      { id: 6, categoryName: "ຄ່າທີ່ພັກ", subItem: "Carol" },
    ];
    state.spentExpenseRows = [
      {
        categoryId: 5,
        amountLak: 3500000,
        roomOccupants: [
          { userId: 1, userName: "Alice" },
          { userId: 2, userName: "Bob" },
        ],
        splitDetails: null,
      },
    ];
    state.sameNameCategoryRows = [
      { id: 5, allocatedAmount: 2000000, rateSnapshot: 1, subItem: "Alice,Bob" },
      { id: 6, allocatedAmount: 1000000, rateSnapshot: 1, subItem: "Carol" },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Updated stay" });

    expect(res.status).toBe(200);
    // The whole 3 500 000 lands on Room A (Alice,Bob); Carol's room is untouched.
    expect(res.body.budgetWarning.rows).toHaveLength(1);
    expect(res.body.budgetWarning.rows[0].subItem).toBe("Alice,Bob");
    expect(res.body.budgetWarning.rows[0].actualLak).toBe(3500000);
    expect(res.body.budgetWarning.rows[0].overageAmountLak).toBe(1500000);
  });

  // -------------------------------------------------------------------------
  // EditExpenseModal payload — roomOccupants + splitMethod persistence
  // -------------------------------------------------------------------------

  it("recalculates and persists splitDetails when roomOccupants + splitMethod are sent on edit", async () => {
    // Mirrors the EditExpenseModal payload: a multi-traveller edit sends
    // roomOccupants, splitMethod and amountPaid together. The route must
    // re-run calculateSplit and persist roomOccupants/splitMethod/splitDetails.
    state.tripRow = {
      ...makeTripRow(1),
      participants: [
        { userId: 1, userName: "Alice", role: "MEMBER", accommodationRate: 0 },
        { userId: 2, userName: "Bob", role: "MEMBER", accommodationRate: 0 },
        { userId: 3, userName: "Carol", role: "MEMBER", accommodationRate: 0 },
      ],
    } as typeof state.tripRow;
    // LAK expense so the 1:1 rate used to keep the split math simple is valid
    // (the foreign-currency placeholder guard only rejects non-LAK at rate 1).
    state.existingExpenseRow = makeExpenseRow({ currency: "LAK", exchangeRate: 1 });
    state.updatedExpenseRow = makeExpenseRow({ currency: "LAK", exchangeRate: 1, amountPaid: 4500000, amountLak: 4500000 });

    const roomOccupants = [
      { userId: 1, userName: "Alice" },
      { userId: 2, userName: "Bob" },
      { userId: 3, userName: "Carol" },
    ];

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ roomOccupants, splitMethod: "EQUAL", amountPaid: 4500000, exchangeRate: 1 });

    expect(res.status).toBe(200);
    const setValues = state.updatedSetValues as {
      roomOccupants: unknown;
      splitMethod: string;
      splitDetails: { userName: string; allocatedAmountLak: number }[];
    };
    // roomOccupants persisted verbatim
    expect(setValues.roomOccupants).toEqual(roomOccupants);
    // splitMethod persisted
    expect(setValues.splitMethod).toBe("EQUAL");
    // splitDetails recalculated for all three travellers, summing to the total
    expect(setValues.splitDetails).toHaveLength(3);
    const total = setValues.splitDetails.reduce((s, d) => s + d.allocatedAmountLak, 0);
    expect(total).toBe(4500000);
    expect(setValues.splitDetails.map((d) => d.userName).sort()).toEqual(["Alice", "Bob", "Carol"]);
  });

  it("preserves existing splitDetails when an edit touches only non-split fields", async () => {
    // A description-only PATCH must NOT recalculate or wipe the split — the
    // stored splitDetails should be carried through unchanged.
    const existingSplit = [
      { userId: 1, userName: "Alice", allocatedRate: 0.5, allocatedAmountLak: 2000000 },
      { userId: 2, userName: "Bob", allocatedRate: 0.5, allocatedAmountLak: 2000000 },
    ];
    state.existingExpenseRow = makeExpenseRow({
      roomOccupants: [
        { userId: 1, userName: "Alice" },
        { userId: 2, userName: "Bob" },
      ],
      splitMethod: "EQUAL",
      splitDetails: existingSplit,
    });
    state.updatedExpenseRow = makeExpenseRow({ description: "Renamed only" });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Renamed only" });

    expect(res.status).toBe(200);
    const setValues = state.updatedSetValues as {
      splitMethod: string;
      splitDetails: unknown;
    };
    // Split is preserved untouched (no recalculation triggered)
    expect(setValues.splitDetails).toEqual(existingSplit);
    expect(setValues.splitMethod).toBe("EQUAL");
  });

  // -------------------------------------------------------------------------
  // Foreign-currency placeholder-rate guard
  // -------------------------------------------------------------------------
  //
  // A non-LAK expense must carry a real exchange rate. A PATCH that resolves
  // the expense to a foreign currency at a missing/invalid rate or the silent
  // 1:1 placeholder (rate === 1) is rejected with 422, mirroring the
  // external-route guard (rejectPlaceholderForeignRate).

  it("returns 200 when a foreign-currency expense is updated with a valid exchange rate", async () => {
    state.updatedExpenseRow = makeExpenseRow({ currency: "THB", exchangeRate: 170, amountLak: 42500 });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ currency: "THB", exchangeRate: 170 });

    expect(res.status).toBe(200);
  });

  it("returns 422 when a foreign-currency expense is updated to the 1:1 placeholder rate", async () => {
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ currency: "THB", exchangeRate: 1 });

    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/exchange rate/i);
  });

  it("returns 422 when a foreign-currency expense is updated to a non-positive rate", async () => {
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ currency: "THB", exchangeRate: 0 });

    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/exchange rate/i);
  });

  it("returns 422 when only the currency is switched to foreign and the existing rate is the 1:1 placeholder", async () => {
    // Existing LAK expense at rate 1; switching currency alone leaves the rate
    // at the 1:1 placeholder, which must be rejected.
    state.existingExpenseRow = makeExpenseRow({ currency: "LAK", exchangeRate: 1 });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ currency: "THB" });

    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/exchange rate/i);
  });

  it("returns 200 when switching to LAK at the 1:1 rate (guard does not apply to LAK)", async () => {
    state.existingExpenseRow = makeExpenseRow({ currency: "THB", exchangeRate: 160 });
    state.updatedExpenseRow = makeExpenseRow({ currency: "LAK", exchangeRate: 1 });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ currency: "LAK", exchangeRate: 1 });

    expect(res.status).toBe(200);
  });

  // -------------------------------------------------------------------------
  // Pre-existing corrupt row (legacy non-LAK expense stored at rate 1)
  // -------------------------------------------------------------------------
  //
  // Before the guard existed, a non-LAK expense could be saved at the 1:1
  // placeholder. The guard must NOT permanently lock out edits to these rows.
  // Specifically:
  //   - Supplying a valid rate in the PATCH must succeed (200) — this is the
  //     primary repair path.
  //   - Switching the currency to LAK in the PATCH must succeed (200) — the
  //     user can also repair by converting the expense to a domestic LAK entry.
  //   - A no-op PATCH that leaves the expense at foreign + rate 1 is the ONLY
  //     edit that stays rejected (422), because it would still persist corrupt
  //     data.

  it("returns 200 when a corrupt legacy row (foreign at rate 1) is corrected by supplying a valid rate", async () => {
    // Simulate a row that was saved before the guard existed: THB at rate 1.
    state.existingExpenseRow = makeExpenseRow({ currency: "THB", exchangeRate: 1, amountLak: 250 });
    state.updatedExpenseRow = makeExpenseRow({ currency: "THB", exchangeRate: 170, amountLak: 42500 });

    // The PATCH explicitly provides a real rate — this is the repair path.
    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ exchangeRate: 170 });

    expect(res.status).toBe(200);
    expect(res.body.exchangeRate).toBe(170);
  });

  it("returns 200 when a corrupt legacy row (foreign at rate 1) is repaired by switching to LAK", async () => {
    // Same legacy corrupt row; the user chooses to convert it to a LAK expense
    // instead of hunting down the correct THB rate.
    state.existingExpenseRow = makeExpenseRow({ currency: "THB", exchangeRate: 1, amountLak: 250 });
    state.updatedExpenseRow = makeExpenseRow({ currency: "LAK", exchangeRate: 1, amountLak: 250 });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ currency: "LAK" });

    expect(res.status).toBe(200);
  });

  it("returns 422 when a corrupt legacy row (foreign at rate 1) is edited without fixing the rate", async () => {
    // A no-op on the rate/currency fields: the resolved expense is still
    // foreign at rate 1 → rejected. The user is not permanently locked out
    // (the two tests above confirm repair is possible), but the corrupt state
    // must not be re-persisted unchanged.
    state.existingExpenseRow = makeExpenseRow({ currency: "THB", exchangeRate: 1, amountLak: 250 });

    const res = await request(app)
      .patch(PATCH_ROUTE)
      .send({ description: "Updated description only" });

    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/exchange rate/i);
    expect(state.updateCallCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// PATCH /api/expenses/:expenseId — in-memory per-trip lock guard
// ---------------------------------------------------------------------------
//
// The route acquires an in-memory lock (Set<number>) keyed on tripId before
// running any DB writes.  A second concurrent PATCH for the same trip that
// arrives while the first is still processing should be rejected with 409
// before it ever reaches the database.

describe("PATCH /api/expenses/:expenseId — in-memory lock guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectCallCount = 0;
    state.updateCallCount = 0;
    state.deleteCallCount = 0;
    state.insertCallCount = 0;
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.overrideRole = null;
    state.existingExpenseRow = makeExpenseRow();
    state.tripRow = makeTripRow(1);
    state.updatedExpenseRow = makeExpenseRow();
    state.attachmentRowsAfterUpdate = [];
    state.categoryName = null;
    state.insertedAttachmentValues = null;
    state.hasNoBillLimit = false;
    state.noBillCurrentTotalLak = 0;
    state.updateDelay = 0;
    state.updateGate = null;
    // Parity-based cycling so every pair of SELECTs (expense then trip) works
    // correctly regardless of how many sequential requests the test makes.
    state.concurrentMode = true;
    // Guarantee a clean lock state entering every test.
    activeTripLocks.clear();
  });

  it("returns one 200 and one 409 when two PATCH requests race for the same expense", async () => {
    // Directly hold the per-trip lock (trip id = makeTripRow(1).id = 1) to
    // simulate a concurrent request that arrived first. This is deterministic
    // and does not rely on async wall-clock timing.
    const tripId = (state.tripRow as { id: number }).id;
    activeTripLocks.add(tripId);

    // A PATCH while the lock is held must be rejected immediately with 409.
    const res2 = await request(app).patch(PATCH_ROUTE).send({ description: "Concurrent B" });

    // Release the lock, then verify a normal request succeeds.
    activeTripLocks.delete(tripId);
    const res1 = await request(app).patch(PATCH_ROUTE).send({ description: "Concurrent A" });

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);

    expect(res2.status).toBe(409);
    expect(res2.body.code).toBe("CONCURRENT_LOCK");
    expect(res2.body.error).toMatch(/concurrent/i);
  });

  it("the DB update is only attempted once when the lock prevents the second request", async () => {
    const tripId = (state.tripRow as { id: number }).id;

    // Hold the lock so the request is rejected before it touches the DB.
    activeTripLocks.add(tripId);
    await request(app).patch(PATCH_ROUTE).send({ description: "Concurrent B" });
    activeTripLocks.delete(tripId);

    // The blocked request must not have called db.update at all.
    expect(state.updateCallCount).toBe(0);

    // A subsequent request with the lock free should go through exactly once.
    await request(app).patch(PATCH_ROUTE).send({ description: "Concurrent A" });
    expect(state.updateCallCount).toBe(1);
  });
});
