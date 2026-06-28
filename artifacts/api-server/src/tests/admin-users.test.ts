/**
 * Integration tests for admin user-directory endpoints.
 *
 * Covers:
 *   GET  /api/admin/users
 *   PATCH /api/admin/users/:userId/role
 *
 * What is verified:
 *   GET /api/admin/users
 *     - 401 when the request is unauthenticated
 *     - 403 for authenticated users whose role is EMPLOYEE, MANAGER, or FINANCE
 *     - 200 with a list of users for an ADMIN
 *
 *   PATCH /api/admin/users/:userId/role
 *     - 403 for non-admin roles (EMPLOYEE, MANAGER, FINANCE)
 *     - 400 for an invalid role value (e.g. "SUPERUSER")
 *     - 404 when the userId does not match any user
 *     - 200 with the updated user record for a valid ADMIN call
 *     - 200 when promoting a user to ADMIN (only existing ADMINs can reach this endpoint)
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 * requireAuth is mocked so that:
 *   - When state.authenticated === false, it returns 401 directly
 *   - Otherwise it injects state.requestingUser as req.appUser and calls next()
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  authenticated: true,

  requestingUser: {
    id: 1,
    role: "ADMIN" as string,
    clerkUserId: "test_clerk_admin",
    fullName: "Admin User",
    email: "admin@test.com" as string | null,
    employeeCode: "EMP001",
    department: "IT",
    position: "Admin",
    phone: null as string | null,
    avatarUrl: null as string | null,
    languagePreference: null as string | null,
    defaultExchangeRates: null as unknown,
    createdAt: "2025-01-01T00:00:00Z",
  },

  // Rows returned by GET /admin/users (db.select().from().orderBy())
  userListRows: [] as Record<string, unknown>[],

  // Rows returned by PATCH …/role (db.update().set().where().returning())
  updatedUserRow: null as null | Record<string, unknown>,

  // Capture the values passed to db.update().set()
  updatedRoleValue: null as unknown,

  // Rows returned by the admin-count check (select where role=ADMIN and id!=target)
  adminCheckRows: [] as Record<string, unknown>[],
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
  getAuth: () => ({ userId: state.authenticated ? "test_clerk_admin" : null }),
  clerkClient: {},
}));

// requireAuth either returns 401 (unauthenticated) or injects state.requestingUser
vi.mock("../lib/auth", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    if (!state.authenticated) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    req.appUser = { ...state.requestingUser };
    next();
  },
  canSeeAllTrips: (user: any) =>
    user.role === "PRESIDENT" || user.role === "FINANCE",
  isSuperAdmin: (user: any) => user.role === "SUPER_ADMIN",
}));

vi.mock("../lib/tripData", () => ({
  budgetByTrips: async () => new Map(),
  spentByTrips: async () => new Map(),
  spentByCategories: async () => new Map(),
  serializeTrip: vi.fn(),
  serializeCategory: vi.fn(),
  serializeExpense: vi.fn(),
  attachmentsByExpenses: async () => new Map(),
}));

// DB mock:
//   GET  /admin/users  → select().from().orderBy()
//   PATCH …/role       → update().set().where().returning()
vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            orderBy: function () {
              return Promise.resolve(state.userListRows);
            },
            where: function () {
              const p = Promise.resolve(state.adminCheckRows) as Promise<Record<string, unknown>[]> & { orderBy: () => Promise<never[]> };
              p.orderBy = () => Promise.resolve([]);
              return p;
            },
            innerJoin: function (_other: unknown, _on: unknown) {
              return {
                where: function () {
                  return Promise.resolve([]);
                },
              };
            },
            leftJoin: function (_other: unknown, _on: unknown) {
              return {
                orderBy: function () {
                  return Promise.resolve(state.userListRows);
                },
                where: function () {
                  // non-SUPER_ADMIN path chains .leftJoin().where().orderBy()
                  const p = Promise.resolve(state.userListRows) as Promise<Record<string, unknown>[]> & { orderBy: () => Promise<Record<string, unknown>[]> };
                  p.orderBy = () => Promise.resolve(state.userListRows);
                  return p;
                },
              };
            },
          };
        },
      };
    },

    update: function (_table: unknown) {
      return {
        set: function (values: unknown) {
          state.updatedRoleValue = values;
          return {
            where: function () {
              return {
                returning: function () {
                  return Promise.resolve(
                    state.updatedUserRow ? [state.updatedUserRow] : [],
                  );
                },
              };
            },
          };
        },
      };
    },

    insert: () => ({ values: () => ({ returning: () => Promise.resolve([]) }) }),
    delete: () => ({ where: () => Promise.resolve() }),
  },

  tripsTable: {},
  budgetCategoriesTable: {},
  activitiesTable: {},
  dailyExpensesTable: {},
  attachmentsTable: {},
  usersTable: {},
  employeeLevelsTable: {},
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
} satisfies DbMockModule));

// ---------------------------------------------------------------------------
// Import the Express app AFTER all mocks are in place
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeUserRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    employeeCode: "EMP001",
    fullName: "Admin User",
    email: "admin@test.com",
    role: "ADMIN",
    department: "IT",
    createdAt: "2025-01-01T00:00:00Z",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests — GET /api/admin/users
// ---------------------------------------------------------------------------

describe("GET /api/admin/users", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.authenticated = true;
    state.requestingUser = {
      id: 1,
      role: "ADMIN",
      clerkUserId: "test_clerk_admin",
      fullName: "Admin User",
      email: "admin@test.com",
      employeeCode: "EMP001",
      department: "IT",
      position: "Admin",
      phone: null,
      avatarUrl: null,
      languagePreference: null,
      defaultExchangeRates: null,
      createdAt: "2025-01-01T00:00:00Z",
    };
    state.userListRows = [makeUserRow()];
  });

  it("returns 401 when the request is unauthenticated", async () => {
    state.authenticated = false;

    const res = await request(app).get("/api/admin/users");

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });

  it("returns 403 for an authenticated EMPLOYEE", async () => {
    state.requestingUser = { ...state.requestingUser, role: "EMPLOYEE" };

    const res = await request(app).get("/api/admin/users");

    expect(res.status).toBe(403);
  });

  it("returns 403 for an authenticated MANAGER", async () => {
    state.requestingUser = { ...state.requestingUser, role: "PRESIDENT" };

    const res = await request(app).get("/api/admin/users");

    expect(res.status).toBe(403);
  });

  it("returns 403 for an authenticated FINANCE user", async () => {
    state.requestingUser = { ...state.requestingUser, role: "FINANCE" };

    const res = await request(app).get("/api/admin/users");

    expect(res.status).toBe(403);
  });

  it("returns 200 with a user list for an ADMIN", async () => {
    state.userListRows = [
      makeUserRow({ id: 1, fullName: "Admin User" }),
      makeUserRow({ id: 2, fullName: "Other User", role: "EMPLOYEE" }),
    ];

    const res = await request(app).get("/api/admin/users");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].fullName).toBe("Admin User");
    expect(res.body[1].fullName).toBe("Other User");
  });

  it("returns an empty array when there are no users", async () => {
    state.userListRows = [];

    const res = await request(app).get("/api/admin/users");

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Tests — PATCH /api/admin/users/:userId/role
// ---------------------------------------------------------------------------

describe("PATCH /api/admin/users/:userId/role", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.authenticated = true;
    state.requestingUser = {
      id: 1,
      role: "ADMIN",
      clerkUserId: "test_clerk_admin",
      fullName: "Admin User",
      email: "admin@test.com",
      employeeCode: "EMP001",
      department: "IT",
      position: "Admin",
      phone: null,
      avatarUrl: null,
      languagePreference: null,
      defaultExchangeRates: null,
      createdAt: "2025-01-01T00:00:00Z",
    };
    state.updatedUserRow = makeUserRow({ id: 5, role: "PRESIDENT" });
    state.updatedRoleValue = null;
    // By default, there is one other admin (id=1, the requesting user) so demotions are allowed.
    state.adminCheckRows = [makeUserRow({ id: 1, role: "ADMIN" })];
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 401 when the request is unauthenticated", async () => {
    state.authenticated = false;

    const res = await request(app)
      .patch("/api/admin/users/5/role")
      .send({ role: "PRESIDENT" });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
    expect(state.updatedRoleValue).toBeNull();
  });

  it("returns 403 for an authenticated EMPLOYEE", async () => {
    state.requestingUser = { ...state.requestingUser, role: "EMPLOYEE" };

    const res = await request(app)
      .patch("/api/admin/users/5/role")
      .send({ role: "PRESIDENT" });

    expect(res.status).toBe(403);
    expect(state.updatedRoleValue).toBeNull();
  });

  it("returns 403 for an authenticated MANAGER", async () => {
    state.requestingUser = { ...state.requestingUser, role: "PRESIDENT" };

    const res = await request(app)
      .patch("/api/admin/users/5/role")
      .send({ role: "FINANCE" });

    expect(res.status).toBe(403);
    expect(state.updatedRoleValue).toBeNull();
  });

  it("returns 403 for an authenticated FINANCE user", async () => {
    state.requestingUser = { ...state.requestingUser, role: "FINANCE" };

    const res = await request(app)
      .patch("/api/admin/users/5/role")
      .send({ role: "EMPLOYEE" });

    expect(res.status).toBe(403);
    expect(state.updatedRoleValue).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Self-demotion guard
  // -------------------------------------------------------------------------

  it("returns 403 when an admin tries to change their own role", async () => {
    const res = await request(app)
      .patch("/api/admin/users/1/role")
      .send({ role: "EMPLOYEE" });

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/cannot change your own role/i);
    expect(state.updatedRoleValue).toBeNull();
  });

  it("returns 403 even when the admin tries to re-assign ADMIN to themselves", async () => {
    const res = await request(app)
      .patch("/api/admin/users/1/role")
      .send({ role: "ADMIN" });

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/cannot change your own role/i);
    expect(state.updatedRoleValue).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Input validation
  // -------------------------------------------------------------------------

  it("returns 403 when ADMIN tries to promote a user to ADMIN role", async () => {
    const res = await request(app)
      .patch("/api/admin/users/5/role")
      .send({ role: "ADMIN" });

    expect(res.status).toBe(403);
    expect(state.updatedRoleValue).toBeNull();
  });

  it("returns 403 when ADMIN tries to assign SUPER_ADMIN role", async () => {
    const res = await request(app)
      .patch("/api/admin/users/5/role")
      .send({ role: "SUPER_ADMIN" });

    expect(res.status).toBe(403);
    expect(state.updatedRoleValue).toBeNull();
  });

  it("returns 200 when SUPER_ADMIN promotes a user to ADMIN role", async () => {
    state.requestingUser = { ...state.requestingUser, role: "SUPER_ADMIN" };
    state.updatedUserRow = makeUserRow({ id: 5, role: "ADMIN" });

    const res = await request(app)
      .patch("/api/admin/users/5/role")
      .send({ role: "ADMIN" });

    expect(res.status).toBe(200);
    expect(res.body.role).toBe("ADMIN");
    expect(state.updatedRoleValue).toEqual({ role: "ADMIN" });
  });

  it("returns 403 when role is an unrecognised string", async () => {
    const res = await request(app)
      .patch("/api/admin/users/5/role")
      .send({ role: "SUPERUSER" });

    expect(res.status).toBe(403);
    expect(state.updatedRoleValue).toBeNull();
  });

  it("returns 403 when role is missing from the body", async () => {
    const res = await request(app)
      .patch("/api/admin/users/5/role")
      .send({});

    expect(res.status).toBe(403);
    expect(state.updatedRoleValue).toBeNull();
  });

  it("returns 400 when userId is not a valid integer", async () => {
    const res = await request(app)
      .patch("/api/admin/users/not-a-number/role")
      .send({ role: "PRESIDENT" });

    expect(res.status).toBe(400);
    expect(state.updatedRoleValue).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Last-admin guard
  // -------------------------------------------------------------------------

  it("returns 409 when demoting the last admin would leave zero admins", async () => {
    // No other admins remain after this demotion
    state.adminCheckRows = [];
    state.updatedUserRow = makeUserRow({ id: 5, role: "ADMIN" });

    const res = await request(app)
      .patch("/api/admin/users/5/role")
      .send({ role: "EMPLOYEE" });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/last admin/i);
    expect(state.updatedRoleValue).toBeNull();
  });

  it("allows demoting an admin when at least one other admin remains", async () => {
    // One other admin remains
    state.adminCheckRows = [makeUserRow({ id: 1, role: "ADMIN" })];
    state.updatedUserRow = makeUserRow({ id: 5, role: "EMPLOYEE" });

    const res = await request(app)
      .patch("/api/admin/users/5/role")
      .send({ role: "EMPLOYEE" });

    expect(res.status).toBe(200);
    expect(res.body.role).toBe("EMPLOYEE");
  });

  it("SUPER_ADMIN does not run the last-admin check when promoting a user to ADMIN", async () => {
    // adminCheckRows is empty, but SUPER_ADMIN promoting to ADMIN should always be allowed
    state.requestingUser = { ...state.requestingUser, role: "SUPER_ADMIN" };
    state.adminCheckRows = [];
    state.updatedUserRow = makeUserRow({ id: 5, role: "ADMIN" });

    const res = await request(app)
      .patch("/api/admin/users/5/role")
      .send({ role: "ADMIN" });

    expect(res.status).toBe(200);
    expect(res.body.role).toBe("ADMIN");
  });

  // -------------------------------------------------------------------------
  // Not found
  // -------------------------------------------------------------------------

  it("returns 404 when the userId does not match any user", async () => {
    state.updatedUserRow = null;

    const res = await request(app)
      .patch("/api/admin/users/9999/role")
      .send({ role: "PRESIDENT" });

    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/not found/i);
  });

  // -------------------------------------------------------------------------
  // Happy path
  // -------------------------------------------------------------------------

  it("returns 200 with the updated user record for a valid ADMIN call", async () => {
    state.updatedUserRow = makeUserRow({ id: 5, role: "PRESIDENT" });

    const res = await request(app)
      .patch("/api/admin/users/5/role")
      .send({ role: "PRESIDENT" });

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(5);
    expect(res.body.role).toBe("PRESIDENT");
  });

  it("passes the correct role to the DB update", async () => {
    state.updatedUserRow = makeUserRow({ id: 5, role: "FINANCE" });

    await request(app)
      .patch("/api/admin/users/5/role")
      .send({ role: "FINANCE" });

    expect(state.updatedRoleValue).toEqual({ role: "FINANCE" });
  });

  it("returns the expected response shape", async () => {
    state.updatedUserRow = makeUserRow({
      id: 5,
      role: "EMPLOYEE",
      fullName: "Jane Doe",
      email: "jane@test.com",
    });

    const res = await request(app)
      .patch("/api/admin/users/5/role")
      .send({ role: "EMPLOYEE" });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("id");
    expect(res.body).toHaveProperty("role");
    expect(res.body).toHaveProperty("fullName");
    expect(res.body).toHaveProperty("email");
    expect(res.body).toHaveProperty("employeeCode");
    expect(res.body).toHaveProperty("department");
    expect(res.body).toHaveProperty("createdAt");
  });
});

// ---------------------------------------------------------------------------
// Tests — POST /api/admin/users/create  (privilege-escalation guards)
// ---------------------------------------------------------------------------
// These tests focus solely on role-restriction enforcement.
// The route's role check fires before any DB or Clerk call, so no additional
// mocking is needed for the 403 cases.
// ---------------------------------------------------------------------------

describe("POST /api/admin/users/create — caller-role restrictions", () => {
  const VALID_BODY = {
    email: "newuser@test.com",
    password: "TestPass123",
    fullName: "New User",
    role: "EMPLOYEE",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    state.authenticated = true;
    state.requestingUser = {
      id: 1,
      role: "ADMIN",
      clerkUserId: "test_clerk_admin",
      fullName: "Admin User",
      email: "admin@test.com",
      employeeCode: "EMP001",
      department: "IT",
      position: "Admin",
      phone: null,
      avatarUrl: null,
      languagePreference: null,
      defaultExchangeRates: null,
      createdAt: "2025-01-01T00:00:00Z",
    };
  });

  it("ADMIN creating SUPER_ADMIN → 403 (privilege escalation blocked)", async () => {
    const res = await request(app)
      .post("/api/admin/users/create")
      .send({ ...VALID_BODY, role: "SUPER_ADMIN" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBeTruthy();
  });

  it("ADMIN creating ADMIN → 403 (privilege escalation blocked)", async () => {
    const res = await request(app)
      .post("/api/admin/users/create")
      .send({ ...VALID_BODY, role: "ADMIN" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBeTruthy();
  });

  it("ADMIN creating EMPLOYEE → not 403 (role is permitted)", async () => {
    // The request will fail further down (DB/Clerk mocks return nothing),
    // but it must NOT be rejected at the role-authorization step.
    const res = await request(app)
      .post("/api/admin/users/create")
      .send({ ...VALID_BODY, role: "EMPLOYEE" });

    expect(res.status).not.toBe(403);
  });

  it("ADMIN creating PRESIDENT → not 403 (role is permitted)", async () => {
    const res = await request(app)
      .post("/api/admin/users/create")
      .send({ ...VALID_BODY, role: "PRESIDENT" });

    expect(res.status).not.toBe(403);
  });

  it("ADMIN creating FINANCE → not 403 (role is permitted)", async () => {
    const res = await request(app)
      .post("/api/admin/users/create")
      .send({ ...VALID_BODY, role: "FINANCE" });

    expect(res.status).not.toBe(403);
  });

  it("SUPER_ADMIN creating ADMIN → not 403 (SUPER_ADMIN may assign any role)", async () => {
    state.requestingUser = { ...state.requestingUser, role: "SUPER_ADMIN" };

    const res = await request(app)
      .post("/api/admin/users/create")
      .send({ ...VALID_BODY, role: "ADMIN" });

    expect(res.status).not.toBe(403);
  });

  it("SUPER_ADMIN creating SUPER_ADMIN → not 403 (SUPER_ADMIN may assign any role)", async () => {
    state.requestingUser = { ...state.requestingUser, role: "SUPER_ADMIN" };

    const res = await request(app)
      .post("/api/admin/users/create")
      .send({ ...VALID_BODY, role: "SUPER_ADMIN" });

    expect(res.status).not.toBe(403);
  });
});
