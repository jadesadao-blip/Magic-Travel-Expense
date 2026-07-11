/**
 * Unit tests for GET /api/exchange-rates/latest
 *
 * Covers:
 *   - Returns [] when no exchange log entries exist (empty log)
 *   - Returns the latest rate per foreign currency when logs exist
 *   - Skips rows with invalid amounts (zero or negative)
 *   - Returns 401 when not authenticated
 *
 * All DB interactions are stubbed. No real Postgres calls are made.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  authenticated: true,
  logRows: [] as Record<string, unknown>[],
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
  getAuth: () => ({ userId: state.authenticated ? "test_clerk_user" : null }),
  clerkClient: {},
}));

vi.mock("../lib/auth", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    if (!state.authenticated) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    req.appUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: null,
    };
    next();
  },
  canSeeAllTrips: () => false,
  isSuperAdmin: () => false,
  canManageAllTrips: () => false,
}));

vi.mock("@workspace/db", () => ({
  db: {
    select: function () {
      return {
        from: function () {
          return {
            where: function () {
              return {
                orderBy: function () {
                  return Promise.resolve(state.logRows);
                },
              };
            },
          };
        },
      };
    },
  },

  tripsTable: {},
  usersTable: {},
  exchangeLogsTable: {},
  budgetCategoriesTable: {},
  activitiesTable: {},
  dailyExpensesTable: {},
  attachmentsTable: {},
  tripSettlementsTable: {},
  advanceCashRecordsTable: {},
  tripStatusHistoryTable: {},
  tripTemplatesTable: {},
  perDiemRecordsTable: {},
  employeeLevelsTable: { __name: "employeeLevelsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
  exportLogsTable: { __name: "exportLogsTable" },
  notificationsTable: { __name: "notificationsTable" },
  aiJobsTable: { __name: "aiJobsTable" },
  companySettingsTable: { __name: "companySettingsTable" },
  externalExchangesTable: {},
} satisfies DbMockModule));

// ---------------------------------------------------------------------------
// Import app AFTER mocks
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeLogRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    tripId: 10,
    exchangeDate: "2026-06-01",
    fromCurrency: "LAK",
    fromAmount: 22000,
    toCurrency: "USD",
    toAmount: 1,
    exchangeRate: 22000,
    receiptUrl: null,
    notes: null,
    createdAt: "2026-06-01T09:00:00Z",
    ...overrides,
  };
}

const ROUTE = "/api/exchange-rates/latest";

// ---------------------------------------------------------------------------
// Test setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  state.authenticated = true;
  state.logRows = [];
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("GET /api/exchange-rates/latest", () => {
  it("returns 200 with an empty array when no exchange log entries exist", async () => {
    state.logRows = [];

    const res = await request(app).get(ROUTE).set("Authorization", "Bearer test");

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("returns 200 with one entry per foreign currency for populated logs", async () => {
    state.logRows = [
      makeLogRow({ id: 1, fromCurrency: "LAK", fromAmount: 22000, toCurrency: "USD", toAmount: 1, exchangeDate: "2026-06-05" }),
      makeLogRow({ id: 2, fromCurrency: "LAK", fromAmount: 3100, toCurrency: "CNY", toAmount: 1, exchangeDate: "2026-06-05" }),
    ];

    const res = await request(app).get(ROUTE).set("Authorization", "Bearer test");

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);

    const usd = res.body.find((r: any) => r.currency === "USD");
    expect(usd).toBeDefined();
    expect(usd.rate).toBeCloseTo(22000);

    const cny = res.body.find((r: any) => r.currency === "CNY");
    expect(cny).toBeDefined();
    expect(cny.rate).toBeCloseTo(3100);
  });

  it("deduplicates — only the most recent rate per currency is returned", async () => {
    // Two USD rows: newer one (id=1) comes first (DESC order already applied by the query).
    state.logRows = [
      makeLogRow({ id: 1, fromCurrency: "LAK", fromAmount: 23000, toCurrency: "USD", toAmount: 1, exchangeDate: "2026-06-10" }),
      makeLogRow({ id: 2, fromCurrency: "LAK", fromAmount: 22000, toCurrency: "USD", toAmount: 1, exchangeDate: "2026-06-01" }),
    ];

    const res = await request(app).get(ROUTE).set("Authorization", "Bearer test");

    expect(res.status).toBe(200);
    // Only one USD entry — the first (newest) one
    const usdRows = res.body.filter((r: any) => r.currency === "USD");
    expect(usdRows).toHaveLength(1);
    expect(usdRows[0].rate).toBeCloseTo(23000);
  });

  it("skips rows where fromAmount or toAmount is zero or negative", async () => {
    state.logRows = [
      makeLogRow({ id: 1, fromCurrency: "LAK", fromAmount: 0, toCurrency: "USD", toAmount: 1 }),
      makeLogRow({ id: 2, fromCurrency: "LAK", fromAmount: 22000, toCurrency: "USD", toAmount: 0 }),
    ];

    const res = await request(app).get(ROUTE).set("Authorization", "Bearer test");

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("correctly derives rate when toCurrency is LAK (not fromCurrency)", async () => {
    // fromCurrency=USD toAmount=LAK: rate should be toAmount/fromAmount = 22000/1 = 22000
    state.logRows = [
      makeLogRow({ id: 1, fromCurrency: "USD", fromAmount: 1, toCurrency: "LAK", toAmount: 22000, exchangeDate: "2026-06-05" }),
    ];

    const res = await request(app).get(ROUTE).set("Authorization", "Bearer test");

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].currency).toBe("USD");
    expect(res.body[0].rate).toBeCloseTo(22000);
  });

  it("returns 401 when not authenticated", async () => {
    state.authenticated = false;

    const res = await request(app).get(ROUTE);

    expect(res.status).toBe(401);
  });
});
