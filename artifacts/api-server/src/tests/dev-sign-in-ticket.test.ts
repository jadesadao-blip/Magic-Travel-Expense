/**
 * Unit tests for the DEV-ONLY one-click login endpoint:
 *   POST /api/dev/sign-in-ticket   (routes/dev.ts)
 *
 * ## Why this exists
 * The mobile app's one-tap developer login (artifacts/expense-tracker-mobile)
 * depends entirely on this endpoint minting a Clerk sign-in ticket. The client
 * contract (app/index.tsx) is:
 *   - on `res.ok`   → body is `{ ticket }`, redeemed via
 *     `signIn.create({ strategy: "ticket", ticket })`.
 *   - on non-`ok`   → body is a JSON error object (read defensively).
 * If this route regresses (wrong ticket shape, missing seed user, Clerk misconfig)
 * every developer's local login breaks with no failing test to catch it. These
 * tests lock the contract in place.
 *
 * ## Environment gate
 * The route is mounted only when `devLoginEnabled()` is true (NODE_ENV ===
 * "development" && REPLIT_DEPLOYMENT !== "1"). That gate is evaluated at
 * import time in routes/index.ts, so the env must be set BEFORE `../app` is
 * imported — hence the dynamic import inside `beforeAll`.
 *
 * Only @clerk/express (Clerk backend) and @workspace/db are mocked; the real
 * route handler runs end to end.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import request from "supertest";
import type { Express } from "express";

// ---------------------------------------------------------------------------
// Clerk backend mock — controllable per test
// ---------------------------------------------------------------------------

const { getUserList, createSignInToken } = vi.hoisted(() => ({
  getUserList: vi.fn(),
  createSignInToken: vi.fn(),
}));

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
  getAuth: () => ({ userId: null }),
  clerkClient: {
    users: { getUserList },
    signInTokens: { createSignInToken },
  },
}));

// The dev route never touches the DB, but importing the full app pulls in
// every route (which import @workspace/db). Stub it so no real DB is reached.
vi.mock("@workspace/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => Promise.resolve([]),
        innerJoin: () => ({ where: () => Promise.resolve([]) }),
        orderBy: () => Promise.resolve([]),
      }),
    }),
    insert: () => ({ values: () => ({ returning: () => Promise.resolve([]) }) }),
    update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve([]) }) }) }),
    delete: () => ({ where: () => Promise.resolve() }),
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

vi.mock("../lib/tripData", () => ({
  budgetByTrips: async () => new Map(),
  spentByTrips: async () => new Map(),
  spentByCategories: async () => new Map(),
  serializeTrip: vi.fn(),
  serializeCategory: vi.fn(),
  serializeExpense: vi.fn(),
  attachmentsByExpenses: async () => new Map(),
}));

// ---------------------------------------------------------------------------
// App is imported AFTER the dev gate env is set (see beforeAll)
// ---------------------------------------------------------------------------

let app: Express;

beforeAll(async () => {
  // devLoginEnabled() is evaluated when routes/index.ts is imported, so the
  // environment must be development BEFORE the app module is loaded.
  process.env.NODE_ENV = "development";
  delete process.env.REPLIT_DEPLOYMENT;
  app = (await import("../app")).default;
});

beforeEach(() => {
  getUserList.mockReset();
  createSignInToken.mockReset();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("POST /api/dev/sign-in-ticket", () => {
  it("returns { ticket } for a valid role with a seeded user", async () => {
    getUserList.mockResolvedValue({ data: [{ id: "user_123" }] });
    createSignInToken.mockResolvedValue({ token: "tkt_abc" });

    const res = await request(app)
      .post("/api/dev/sign-in-ticket")
      .send({ role: "EMPLOYEE" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ticket: "tkt_abc" });

    // The known email for the role was looked up, and a short-lived token was
    // minted for the resolved Clerk user id.
    expect(getUserList).toHaveBeenCalledWith({
      emailAddress: ["magic.employee@example.com"],
    });
    expect(createSignInToken).toHaveBeenCalledWith({
      userId: "user_123",
      expiresInSeconds: 60,
    });
  });

  it("accepts a lowercase role (normalized to upper case)", async () => {
    getUserList.mockResolvedValue({ data: [{ id: "user_456" }] });
    createSignInToken.mockResolvedValue({ token: "tkt_xyz" });

    const res = await request(app)
      .post("/api/dev/sign-in-ticket")
      .send({ role: "admin" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ticket: "tkt_xyz" });
    expect(getUserList).toHaveBeenCalledWith({
      emailAddress: ["magic.admin@example.com"],
    });
  });

  it("returns 400 with a JSON error for an unknown role", async () => {
    const res = await request(app)
      .post("/api/dev/sign-in-ticket")
      .send({ role: "NOT_A_ROLE" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Unknown test role");
    expect(getUserList).not.toHaveBeenCalled();
    expect(createSignInToken).not.toHaveBeenCalled();
  });

  it("returns 400 with a JSON error for a missing role", async () => {
    const res = await request(app).post("/api/dev/sign-in-ticket").send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Unknown test role");
    expect(createSignInToken).not.toHaveBeenCalled();
  });

  it("returns 404 with a JSON error when the seed user does not exist", async () => {
    getUserList.mockResolvedValue({ data: [] });

    const res = await request(app)
      .post("/api/dev/sign-in-ticket")
      .send({ role: "FINANCE" });

    expect(res.status).toBe(404);
    expect(typeof res.body.error).toBe("string");
    expect(res.body.error).toContain("magic.finance@example.com");
    expect(createSignInToken).not.toHaveBeenCalled();
  });

  it("returns 500 with a JSON error when Clerk token minting fails", async () => {
    getUserList.mockResolvedValue({ data: [{ id: "user_789" }] });
    createSignInToken.mockRejectedValue(new Error("clerk down"));

    const res = await request(app)
      .post("/api/dev/sign-in-ticket")
      .send({ role: "MANAGER" });

    expect(res.status).toBe(500);
    expect(res.body.error).toBe("Failed to create sign-in ticket");
  });
});
