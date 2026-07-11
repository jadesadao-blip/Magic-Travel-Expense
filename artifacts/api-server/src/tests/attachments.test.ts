/**
 * Integration tests for the attachment management endpoints.
 *
 * Covers:
 *   POST   /api/expenses/:expenseId/attachments
 *   DELETE /api/expenses/:expenseId/attachments/:attachmentId
 *
 * What is verified:
 *  POST
 *  - Returns 201 when the trip owner adds an attachment
 *  - Returns 403 when a non-owner tries to upload an attachment
 *  - Returns 404 when the expense does not exist
 *  - Returns 400 when the expenseId or required body fields are invalid
 *
 *  DELETE
 *  - Returns 204 when the trip owner removes an attachment
 *  - Returns 403 when a non-owner tries to delete an attachment
 *  - Returns 404 when the expense does not exist
 *  - Returns 404 when the attachment does not exist on the specified expense
 *  - Returns 404 when the attachment belongs to a different expense
 *    (cross-expense IDOR: attachment id is valid but expenseId in URL doesn't match)
 *  - Returns 400 when expenseId or attachmentId are not valid integers
 *
 * Mutation is restricted to the trip owner only — privileged roles (MANAGER,
 * FINANCE) are intentionally not granted write access, matching canMutateTrip.
 *
 * All DB interactions are stubbed using vi.hoisted / vi.mock — no real
 * Postgres calls are made. The mock pattern mirrors delete-expense.test.ts.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — must be created BEFORE any vi.mock() factory runs
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: { id: 1, role: "EMPLOYEE" as string },

  // Controls the expense SELECT (null → 404)
  expenseRow: null as null | { tripId: number },

  // Controls the trip SELECT (null → expense owner unresolvable → 404)
  tripRow: null as null | { ownerId: number },

  // Controls the attachment lookup SELECT (null → 404 on DELETE)
  // Set to null to simulate cross-expense mismatch or missing attachment.
  attachmentRow: null as null | { id: number },

  // Call counters reset in beforeEach
  selectCallCount: 0,
  insertCallCount: 0,
  deleteCallCount: 0,

  // Captures insert values for assertions
  insertedValues: null as unknown,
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
  // canSeeAllTrips is NOT imported by attachments.ts; exported here to avoid
  // any undefined-import errors from other mocked modules.
  canSeeAllTrips: (user: any) =>
    user.role === "PRESIDENT" || user.role === "FINANCE",
}));

// Drizzle mock — handles the DB call sequences for both endpoints.
//
// POST /expenses/:expenseId/attachments:
//   select #1  → expense lookup  → { tripId }
//   select #2  → trip lookup     → { ownerId }
//   insert #1  → attachmentsTable INSERT … RETURNING
//
// DELETE /expenses/:expenseId/attachments/:attachmentId:
//   select #1  → expense lookup  → { tripId }
//   select #2  → trip lookup     → { ownerId }
//   select #3  → attachment lookup scoped to (id, expenseId) → { id }
//               Returns [] when attachment doesn't belong to this expense.
//   delete #1  → attachmentsTable DELETE WHERE id = ? AND expenseId = ?
//
vi.mock("@workspace/db", () => ({
  db: {
    select: function () {
      return {
        from: function () {
          return {
            where: function () {
              state.selectCallCount++;
              if (state.selectCallCount === 1) {
                return Promise.resolve(
                  state.expenseRow ? [state.expenseRow] : [],
                );
              }
              if (state.selectCallCount === 2) {
                return Promise.resolve(
                  state.tripRow ? [state.tripRow] : [],
                );
              }
              if (state.selectCallCount === 3) {
                // Attachment lookup (DELETE path): scoped by both id AND expenseId.
                // state.attachmentRow = null simulates no match (missing or mismatched).
                return Promise.resolve(
                  state.attachmentRow ? [state.attachmentRow] : [],
                );
              }
              return Promise.resolve([]);
            },
          };
        },
      };
    },

    insert: function () {
      return {
        values: function (values: unknown) {
          state.insertCallCount++;
          state.insertedValues = values;
          const p = Promise.resolve(undefined) as any;
          p.returning = () =>
            Promise.resolve([
              {
                id: 99,
                expenseId: 42,
                fileUrl: "/objects/uploads/1/uuid",
                fileType: "image/jpeg",
              },
            ]);
          return p;
        },
      };
    },

    delete: function () {
      return {
        where: function () {
          state.deleteCallCount++;
          return Promise.resolve();
        },
      };
    },
  },

  dailyExpensesTable: {},
  tripsTable: {},
  attachmentsTable: {},
  usersTable: { __name: "usersTable" },
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  budgetCategoriesTable: { __name: "budgetCategoriesTable" },
  activitiesTable: {},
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
// Fixture helpers
// ---------------------------------------------------------------------------

const OBJECT_PATH = "/objects/uploads/1/some-receipt-uuid";
const VALID_ATTACHMENT_BODY = {
  fileUrl: OBJECT_PATH,
  fileType: "image/jpeg",
};

// ---------------------------------------------------------------------------
// Tests — POST
// ---------------------------------------------------------------------------

describe("POST /api/expenses/:expenseId/attachments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectCallCount = 0;
    state.insertCallCount = 0;
    state.deleteCallCount = 0;
    state.insertedValues = null;
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.expenseRow = { tripId: 10 };
    state.tripRow = { ownerId: 1 };
    state.attachmentRow = { id: 55 };
  });

  // -------------------------------------------------------------------------
  // Happy path
  // -------------------------------------------------------------------------

  it("returns 201 when the trip owner uploads an attachment", async () => {
    const res = await request(app)
      .post("/api/expenses/42/attachments")
      .send(VALID_ATTACHMENT_BODY);

    expect(res.status).toBe(201);
    expect(state.insertCallCount).toBe(1);
    expect(state.insertedValues).toEqual({
      expenseId: 42,
      fileUrl: OBJECT_PATH,
      fileType: "image/jpeg",
    });
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 403 when a non-owner employee tries to upload an attachment", async () => {
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    // trip.ownerId = 1, requester id = 2 → forbidden

    const res = await request(app)
      .post("/api/expenses/42/attachments")
      .send(VALID_ATTACHMENT_BODY);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 403 when a MANAGER tries to upload (mutation is owner-only)", async () => {
    state.requestingUser = { id: 99, role: "PRESIDENT" };
    // trip.ownerId = 1, MANAGER id = 99 → not the owner → forbidden

    const res = await request(app)
      .post("/api/expenses/42/attachments")
      .send(VALID_ATTACHMENT_BODY);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 403 when fileUrl is scoped to a different user's upload path", async () => {
    // Requester owns expense 42, but the object lives under another user's
    // upload prefix (/objects/uploads/2/...). Linking it would leak read access
    // to that other user's orphaned upload, so it must be rejected.
    const res = await request(app)
      .post("/api/expenses/42/attachments")
      .send({
        fileUrl: "/objects/uploads/2/some-receipt-uuid",
        fileType: "image/jpeg",
      });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 403 when fileUrl is not an owner-scoped upload path", async () => {
    // A crafted/legacy path that doesn't match /objects/uploads/{userId}/ has
    // no attributable owner and must be rejected.
    const res = await request(app)
      .post("/api/expenses/42/attachments")
      .send({
        fileUrl: "/objects/some-unscoped-path",
        fileType: "image/jpeg",
      });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.insertCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Not found
  // -------------------------------------------------------------------------

  it("returns 404 when the expense does not exist", async () => {
    state.expenseRow = null;

    const res = await request(app)
      .post("/api/expenses/42/attachments")
      .send(VALID_ATTACHMENT_BODY);

    expect(res.status).toBe(404);
    expect(state.insertCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when expenseId is not a number", async () => {
    const res = await request(app)
      .post("/api/expenses/not-a-number/attachments")
      .send(VALID_ATTACHMENT_BODY);

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when fileUrl is missing from the body", async () => {
    const res = await request(app)
      .post("/api/expenses/42/attachments")
      .send({ fileType: "image/jpeg" });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });

  it("returns 400 when fileType is missing from the body", async () => {
    const res = await request(app)
      .post("/api/expenses/42/attachments")
      .send({ fileUrl: OBJECT_PATH });

    expect(res.status).toBe(400);
    expect(state.insertCallCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Tests — DELETE
// ---------------------------------------------------------------------------

describe("DELETE /api/expenses/:expenseId/attachments/:attachmentId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.selectCallCount = 0;
    state.insertCallCount = 0;
    state.deleteCallCount = 0;
    state.insertedValues = null;
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.expenseRow = { tripId: 10 };
    state.tripRow = { ownerId: 1 };
    state.attachmentRow = { id: 55 };
  });

  // -------------------------------------------------------------------------
  // Happy path
  // -------------------------------------------------------------------------

  it("returns 204 when the trip owner deletes an attachment", async () => {
    const res = await request(app).delete(
      "/api/expenses/42/attachments/55",
    );

    expect(res.status).toBe(204);
    expect(state.deleteCallCount).toBe(1);
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 403 when a non-owner employee tries to delete an attachment", async () => {
    state.requestingUser = { id: 2, role: "EMPLOYEE" };
    // trip.ownerId = 1, requester id = 2 → forbidden

    const res = await request(app).delete(
      "/api/expenses/42/attachments/55",
    );

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.deleteCallCount).toBe(0);
  });

  it("returns 403 when a MANAGER tries to delete (mutation is owner-only)", async () => {
    state.requestingUser = { id: 99, role: "PRESIDENT" };
    // trip.ownerId = 1, MANAGER id = 99 → not the owner → forbidden

    const res = await request(app).delete(
      "/api/expenses/42/attachments/55",
    );

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(state.deleteCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Not found
  // -------------------------------------------------------------------------

  it("returns 404 when the expense does not exist", async () => {
    state.expenseRow = null;

    const res = await request(app).delete(
      "/api/expenses/42/attachments/55",
    );

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Expense not found");
    expect(state.deleteCallCount).toBe(0);
  });

  it("returns 404 when the attachment does not exist", async () => {
    state.attachmentRow = null;

    const res = await request(app).delete(
      "/api/expenses/42/attachments/55",
    );

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Attachment not found");
    expect(state.deleteCallCount).toBe(0);
  });

  it("returns 404 when the attachment belongs to a different expense (cross-expense mismatch)", async () => {
    // The owner is legitimate (owns expense 42), but attachment 55 belongs to
    // a different expense. The scoped query (WHERE id=55 AND expenseId=42)
    // returns empty — so nothing is deleted and the caller gets 404.
    state.attachmentRow = null;

    const res = await request(app).delete(
      "/api/expenses/42/attachments/55",
    );

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Attachment not found");
    // No DELETE should have executed
    expect(state.deleteCallCount).toBe(0);
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 400 when expenseId is not a number", async () => {
    const res = await request(app).delete(
      "/api/expenses/not-a-number/attachments/55",
    );

    expect(res.status).toBe(400);
    expect(state.deleteCallCount).toBe(0);
  });

  it("returns 400 when attachmentId is not a number", async () => {
    const res = await request(app).delete(
      "/api/expenses/42/attachments/not-a-number",
    );

    expect(res.status).toBe(400);
    expect(state.deleteCallCount).toBe(0);
  });
});
