/**
 * Integration tests for the auth middleware across key routes.
 *
 * What is verified:
 *  - Unauthenticated requests (no Clerk session) return 401 on every protected
 *    route: POST /trips, PATCH /trips/:id, POST /trips/:id/expenses,
 *    PATCH /expenses/:id, DELETE /expenses/:id
 *  - The 401 response includes the expected JSON error body
 *
 * The real requireAuth middleware is exercised here (NOT mocked) so that the
 * Clerk userId check in auth.ts is tested end-to-end. Only @clerk/express and
 * @workspace/db are mocked — Clerk returns no userId, DB is never reached.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";
import request from "supertest";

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

// Clerk returns no userId — simulates an unauthenticated request
vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: () => ({ userId: null }),
  clerkClient: {},
}));

// DB should never be reached for unauthenticated requests; stub it defensively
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
// Import the Express app AFTER all mocks are in place
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("requireAuth middleware — unauthenticated requests get 401", () => {
  const VALID_TRIP_BODY = {
    tripName: "Test Trip",
    startDate: "2025-09-01",
    endDate: "2025-09-05",
  };

  const VALID_EXPENSE_BODY = {
    expenseDate: "2025-09-02",
    description: "Lunch",
    amountPaid: 100,
    currency: "THB",
    exchangeRate: 160,
  };

  it("returns 401 on POST /api/trips", async () => {
    const res = await request(app).post("/api/trips").send(VALID_TRIP_BODY);

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });

  it("returns 401 on PATCH /api/trips/:tripId", async () => {
    const res = await request(app)
      .patch("/api/trips/1")
      .send({ tripName: "Updated" });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });

  it("returns 401 on GET /api/trips", async () => {
    const res = await request(app).get("/api/trips");

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });

  it("returns 401 on GET /api/trips/:tripId", async () => {
    const res = await request(app).get("/api/trips/1");

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });

  it("returns 401 on DELETE /api/trips/:tripId", async () => {
    const res = await request(app).delete("/api/trips/1");

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });

  it("returns 401 on GET /api/trips/:tripId/expenses", async () => {
    const res = await request(app).get("/api/trips/1/expenses");

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });

  it("returns 401 on POST /api/trips/:tripId/expenses", async () => {
    const res = await request(app)
      .post("/api/trips/1/expenses")
      .send(VALID_EXPENSE_BODY);

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });

  it("returns 401 on PATCH /api/expenses/:expenseId", async () => {
    const res = await request(app)
      .patch("/api/expenses/1")
      .send({ description: "Updated" });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });

  it("returns 401 on DELETE /api/expenses/:expenseId", async () => {
    const res = await request(app).delete("/api/expenses/1");

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });
});
