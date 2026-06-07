/**
 * End-to-end tests for the attachment management endpoints.
 *
 *   POST   /api/expenses/:expenseId/attachments
 *   DELETE /api/expenses/:expenseId/attachments/:attachmentId
 *
 * Unlike attachments.test.ts (which stubs the whole DB and the auth layer),
 * this suite exercises the FULL stack against the REAL Postgres database:
 *
 *   - Real Drizzle queries via @workspace/db (not mocked)
 *   - Real requireAuth middleware → real getOrCreateAppUser provisioning,
 *     which resolves the requesting app user from the database by clerkUserId
 *   - Real route ownership checks running against real rows
 *
 * Only the Clerk SDK (@clerk/express) is mocked, because issuing genuine Clerk
 * session tokens in a headless test is not feasible. The mock lets each request
 * impersonate a chosen clerkUserId; everything downstream — user lookup,
 * ownership resolution, inserts and deletes — hits the real database.
 *
 * What is verified (mirrors the "Done looks like" of the task):
 *  - User A (the trip owner) can upload an attachment to their expense (201)
 *    and the row is actually persisted in the database.
 *  - User B (a different real user) CANNOT add an attachment to A's expense (403),
 *    and no row is created.
 *  - User B CANNOT delete A's attachment (403), and the row survives.
 *  - Deleting an attachment that does not exist returns 404.
 *  - User A (the owner) CAN delete their own attachment (204), removing the row.
 *
 * Every row created here is created with unique, test-scoped clerkUserIds and is
 * cleaned up in afterAll, so the suite is safe to run repeatedly.
 */

import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { eq, inArray } from "drizzle-orm";

// ---------------------------------------------------------------------------
// Hoisted shared state — controls which Clerk user the mocked SDK reports.
// Mutated per-request by the tests to switch between user A and user B.
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  currentClerkUserId: null as string | null,
}));

// ---------------------------------------------------------------------------
// Module mocks — only logging + the Clerk SDK. The DB and auth layer are REAL.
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

// Clerk SDK mock:
//   - clerkMiddleware is a passthrough
//   - getAuth returns whichever clerkUserId the current test selected
//   - clerkClient.users.getUser rejects, so getOrCreateAppUser falls back to
//     its default profile values (provisioning still succeeds for new users)
vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: () => ({ userId: state.currentClerkUserId }),
  clerkClient: {
    users: {
      getUser: vi.fn().mockRejectedValue(new Error("no clerk in e2e test")),
    },
  },
}));

// ---------------------------------------------------------------------------
// Import the real app + real DB AFTER the mocks above are registered.
// ---------------------------------------------------------------------------

import app from "../app";
import {
  db,
  usersTable,
  tripsTable,
  dailyExpensesTable,
  attachmentsTable,
} from "@workspace/db";

// ---------------------------------------------------------------------------
// Test-scoped fixtures created in the real database.
// ---------------------------------------------------------------------------

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
const CLERK_USER_A = `e2e-attach-owner-${RUN_ID}`;
const CLERK_USER_B = `e2e-attach-other-${RUN_ID}`;

let ownerUserId: number;
let otherUserId: number;
let tripId: number;
let expenseId: number;

// fileUrl must be scoped to the uploading user's own object path
// (/objects/uploads/{appUserId}/...) — the POST endpoint enforces
// parseUploadOwnerId(fileUrl) === req.appUser.id. Built in beforeAll once the
// owner's real app user id is known.
let ownerFileUrl: string;
let ownerAttachmentBody: { fileUrl: string; fileType: string };

// Track every attachment row we create so afterAll can guarantee cleanup even
// if an assertion fails mid-test.
const createdAttachmentIds: number[] = [];

beforeAll(async () => {
  const [owner] = await db
    .insert(usersTable)
    .values({
      clerkUserId: CLERK_USER_A,
      fullName: "E2E Owner",
      role: "EMPLOYEE",
    })
    .returning();
  ownerUserId = owner.id;

  const [other] = await db
    .insert(usersTable)
    .values({
      clerkUserId: CLERK_USER_B,
      fullName: "E2E Other",
      role: "EMPLOYEE",
    })
    .returning();
  otherUserId = other.id;

  const [trip] = await db
    .insert(tripsTable)
    .values({
      ownerId: ownerUserId,
      tripName: `E2E Trip ${RUN_ID}`,
      startDate: "2026-01-01",
      endDate: "2026-01-05",
    })
    .returning();
  tripId = trip.id;

  const [expense] = await db
    .insert(dailyExpensesTable)
    .values({
      tripId,
      expenseDate: "2026-01-02",
      description: "E2E expense",
    })
    .returning();
  expenseId = expense.id;

  ownerFileUrl = `/objects/uploads/${ownerUserId}/receipt-${RUN_ID}.jpg`;
  ownerAttachmentBody = { fileUrl: ownerFileUrl, fileType: "image/jpeg" };
});

afterAll(async () => {
  // Order matters: children before parents (no FK cascade is assumed).
  await db
    .delete(attachmentsTable)
    .where(eq(attachmentsTable.expenseId, expenseId));
  await db.delete(dailyExpensesTable).where(eq(dailyExpensesTable.id, expenseId));
  await db.delete(tripsTable).where(eq(tripsTable.id, tripId));
  await db
    .delete(usersTable)
    .where(inArray(usersTable.id, [ownerUserId, otherUserId]));
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("attachments e2e (real DB, real auth resolution)", () => {
  it("lets the trip owner upload an attachment and persists it (201)", async () => {
    state.currentClerkUserId = CLERK_USER_A;

    const res = await request(app)
      .post(`/api/expenses/${expenseId}/attachments`)
      .send(ownerAttachmentBody);

    expect(res.status).toBe(201);
    expect(res.body.expenseId).toBe(expenseId);
    expect(res.body.fileUrl).toBe(ownerFileUrl);
    expect(typeof res.body.id).toBe("number");
    createdAttachmentIds.push(res.body.id);

    // Confirm the row really exists in the database.
    const rows = await db
      .select()
      .from(attachmentsTable)
      .where(eq(attachmentsTable.id, res.body.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].expenseId).toBe(expenseId);
  });

  it("blocks a different user from adding an attachment to A's expense (403)", async () => {
    state.currentClerkUserId = CLERK_USER_B;

    const before = await db
      .select()
      .from(attachmentsTable)
      .where(eq(attachmentsTable.expenseId, expenseId));

    const res = await request(app)
      .post(`/api/expenses/${expenseId}/attachments`)
      .send({
        fileUrl: `/objects/uploads/${otherUserId}/sneaky.jpg`,
        fileType: "image/jpeg",
      });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");

    // No row should have been created.
    const after = await db
      .select()
      .from(attachmentsTable)
      .where(eq(attachmentsTable.expenseId, expenseId));
    expect(after.length).toBe(before.length);
  });

  it("blocks the owner from linking an object that isn't in their upload path (403)", async () => {
    // The owner legitimately owns the expense, but the fileUrl points at
    // another user's upload path (/objects/uploads/{otherUserId}/...). This
    // would otherwise let them grant themselves read access to someone else's
    // freshly-uploaded object via the owner-chain ACL on GET /storage/objects.
    state.currentClerkUserId = CLERK_USER_A;

    const before = await db
      .select()
      .from(attachmentsTable)
      .where(eq(attachmentsTable.expenseId, expenseId));

    const res = await request(app)
      .post(`/api/expenses/${expenseId}/attachments`)
      .send({
        fileUrl: `/objects/uploads/${otherUserId}/not-mine.jpg`,
        fileType: "image/jpeg",
      });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");

    const after = await db
      .select()
      .from(attachmentsTable)
      .where(eq(attachmentsTable.expenseId, expenseId));
    expect(after.length).toBe(before.length);
  });

  it("blocks a different user from deleting A's attachment (403) and keeps the row", async () => {
    const attachmentId = createdAttachmentIds[0];
    expect(attachmentId).toBeDefined();

    state.currentClerkUserId = CLERK_USER_B;

    const res = await request(app).delete(
      `/api/expenses/${expenseId}/attachments/${attachmentId}`,
    );

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");

    const rows = await db
      .select()
      .from(attachmentsTable)
      .where(eq(attachmentsTable.id, attachmentId));
    expect(rows).toHaveLength(1);
  });

  it("returns 404 when the owner deletes an attachment that does not exist", async () => {
    state.currentClerkUserId = CLERK_USER_A;

    // An id that cannot exist for this expense.
    const missingId = 2_000_000_000;

    const res = await request(app).delete(
      `/api/expenses/${expenseId}/attachments/${missingId}`,
    );

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Attachment not found");
  });

  it("lets the trip owner delete their own attachment (204) and removes the row", async () => {
    const attachmentId = createdAttachmentIds[0];
    expect(attachmentId).toBeDefined();

    state.currentClerkUserId = CLERK_USER_A;

    const res = await request(app).delete(
      `/api/expenses/${expenseId}/attachments/${attachmentId}`,
    );

    expect(res.status).toBe(204);

    const rows = await db
      .select()
      .from(attachmentsTable)
      .where(eq(attachmentsTable.id, attachmentId));
    expect(rows).toHaveLength(0);
  });
});
