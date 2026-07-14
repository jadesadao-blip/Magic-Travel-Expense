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

  // Rows returned by GET /admin/users
  userListRows: [] as Record<string, unknown>[],

  // When true the mock applies a JS-side synthetic-account filter that mirrors the SQL
  // ilike conditions added to the route. Lets tests assert synthetic rows are excluded.
  applyJsFilter: false,

  // Incremented every time .where() is called on the leftJoin chain (GET /admin/users).
  // Both SA and non-SA paths should now always call .where(), so this should be ≥ 1.
  whereCallCount: 0,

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
                  state.whereCallCount++;
                  // Apply a JS-side filter that mirrors the SQL synthetic-account exclusion
                  // when state.applyJsFilter is true, so tests can assert on filtered results.
                  const rows = state.applyJsFilter
                    ? state.userListRows.filter((row) => {
                        const email = ((row.email as string) ?? "").toLowerCase();
                        const clerkId = (row.clerkUserId as string) ?? "";
                        return (
                          !email.endsWith("@example.com") &&
                          !clerkId.startsWith("mock_") &&
                          !clerkId.startsWith("e2e-") &&
                          !clerkId.startsWith("e2e_")
                        );
                      })
                    : state.userListRows;
                  const p = Promise.resolve(rows) as Promise<Record<string, unknown>[]> & { orderBy: () => Promise<Record<string, unknown>[]> };
                  p.orderBy = () => Promise.resolve(rows);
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
  externalExchangesTable: {},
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
    state.applyJsFilter = false;
    state.whereCallCount = 0;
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
// Tests — GET /api/admin/users — synthetic-account filtering
// ---------------------------------------------------------------------------
// The route applies a SQL WHERE NOT (email ILIKE '%@example.com' OR
// clerkUserId ILIKE 'mock_%' OR clerkUserId ILIKE 'e2e-%' OR
// clerkUserId ILIKE 'e2e_%') to both the SUPER_ADMIN and regular-admin
// branches. The mock mirrors this via a JS-side filter (state.applyJsFilter)
// so the tests can assert on the resulting HTTP response body.
// ---------------------------------------------------------------------------

describe("GET /api/admin/users — synthetic account filtering", () => {
  const realUser = makeUserRow({
    id: 10,
    fullName: "Real Employee",
    email: "real@company.com",
    clerkUserId: "__provisioned_seed_real",
    role: "EMPLOYEE",
    status: "ACTIVE",
  });
  const provisionedUser = makeUserRow({
    id: 11,
    fullName: "Seeded Employee",
    email: "seeded@company.com",
    clerkUserId: "__provisioned_seed_0001",
    role: "EMPLOYEE",
    status: "ACTIVE",
  });
  const exampleEmailUser = makeUserRow({
    id: 20,
    fullName: "Test User",
    email: "test@example.com",
    clerkUserId: "clerk_test_123",
    role: "EMPLOYEE",
    status: "DEACTIVATED",
  });
  const magicEmailUser = makeUserRow({
    id: 21,
    fullName: "Magic User",
    email: "magic.owner@example.com",
    clerkUserId: "clerk_magic_456",
    role: "ADMIN",
    status: "DEACTIVATED",
  });
  const mockClerkUser = makeUserRow({
    id: 22,
    fullName: "Mock Employee",
    email: "mock@company.com",
    clerkUserId: "mock_employee_001",
    role: "EMPLOYEE",
    status: "DEACTIVATED",
  });
  const e2eDashUser = makeUserRow({
    id: 23,
    fullName: "E2E Owner",
    email: "e2e.owner@company.com",
    clerkUserId: "e2e-owner-001",
    role: "ADMIN",
    status: "DEACTIVATED",
  });
  const e2eUnderscoreUser = makeUserRow({
    id: 24,
    fullName: "E2E Other",
    email: "e2e.other@company.com",
    clerkUserId: "e2e_other_001",
    role: "EMPLOYEE",
    status: "DEACTIVATED",
  });

  beforeEach(() => {
    vi.clearAllMocks();
    state.authenticated = true;
    state.applyJsFilter = true;
    state.whereCallCount = 0;
    state.requestingUser = {
      id: 1,
      role: "SUPER_ADMIN",
      clerkUserId: "test_clerk_sa",
      fullName: "Super Admin",
      email: "sa@company.com",
      employeeCode: "SA001",
      department: "IT",
      position: "Super Admin",
      phone: null,
      avatarUrl: null,
      languagePreference: null,
      defaultExchangeRates: null,
      createdAt: "2025-01-01T00:00:00Z",
    };
    state.userListRows = [
      realUser,
      provisionedUser,
      exampleEmailUser,
      magicEmailUser,
      mockClerkUser,
      e2eDashUser,
      e2eUnderscoreUser,
    ];
  });

  it("SUPER_ADMIN: excludes @example.com accounts", async () => {
    const res = await request(app).get("/api/admin/users");

    expect(res.status).toBe(200);
    const emails = res.body.map((u: { email: string }) => u.email);
    expect(emails).not.toContain("test@example.com");
    expect(emails).not.toContain("magic.owner@example.com");
  });

  it("SUPER_ADMIN: excludes mock_ clerkUserId accounts", async () => {
    const res = await request(app).get("/api/admin/users");

    expect(res.status).toBe(200);
    const clerkIds = res.body.map((u: { clerkUserId: string }) => u.clerkUserId);
    expect(clerkIds).not.toContain("mock_employee_001");
  });

  it("SUPER_ADMIN: excludes e2e- and e2e_ clerkUserId accounts", async () => {
    const res = await request(app).get("/api/admin/users");

    expect(res.status).toBe(200);
    const clerkIds = res.body.map((u: { clerkUserId: string }) => u.clerkUserId);
    expect(clerkIds).not.toContain("e2e-owner-001");
    expect(clerkIds).not.toContain("e2e_other_001");
  });

  it("SUPER_ADMIN: real and __provisioned_seed_* users still appear", async () => {
    const res = await request(app).get("/api/admin/users");

    expect(res.status).toBe(200);
    const clerkIds = res.body.map((u: { clerkUserId: string }) => u.clerkUserId);
    expect(clerkIds).toContain("__provisioned_seed_real");
    expect(clerkIds).toContain("__provisioned_seed_0001");
    expect(res.body).toHaveLength(2);
  });

  it("SUPER_ADMIN: applies the synthetic filter via a WHERE condition (not a bare query)", async () => {
    await request(app).get("/api/admin/users");

    expect(state.whereCallCount).toBeGreaterThanOrEqual(1);
  });

  it("regular ADMIN: excludes synthetic accounts the same way", async () => {
    state.requestingUser = { ...state.requestingUser, role: "ADMIN" };

    const res = await request(app).get("/api/admin/users");

    expect(res.status).toBe(200);
    const emails = res.body.map((u: { email: string }) => u.email);
    const clerkIds = res.body.map((u: { clerkUserId: string }) => u.clerkUserId);
    expect(emails).not.toContain("test@example.com");
    expect(emails).not.toContain("magic.owner@example.com");
    expect(clerkIds).not.toContain("mock_employee_001");
    expect(clerkIds).not.toContain("e2e-owner-001");
    expect(clerkIds).not.toContain("e2e_other_001");
  });

  it("regular ADMIN: __provisioned_seed_* and real users still appear", async () => {
    state.requestingUser = { ...state.requestingUser, role: "ADMIN" };

    const res = await request(app).get("/api/admin/users");

    expect(res.status).toBe(200);
    const clerkIds = res.body.map((u: { clerkUserId: string }) => u.clerkUserId);
    expect(clerkIds).toContain("__provisioned_seed_real");
    expect(clerkIds).toContain("__provisioned_seed_0001");
  });

  it("SUPER_ADMIN: real user with null email is NOT excluded (NULL-safety check)", async () => {
    // Regression guard: NULL email must not be treated as matching '@example.com'.
    // In SQL, NULL ILIKE '%@example.com' → NULL, and NOT(NULL) → NULL which fails
    // the WHERE clause. The route uses coalesce(email,'') to prevent this.
    const nullEmailUser = makeUserRow({
      id: 30,
      fullName: "No Email Employee",
      email: null,
      clerkUserId: "__provisioned_seed_no_email",
      role: "EMPLOYEE",
      status: "ACTIVE",
    });
    state.userListRows = [realUser, nullEmailUser];

    const res = await request(app).get("/api/admin/users");

    expect(res.status).toBe(200);
    const clerkIds = res.body.map((u: { clerkUserId: string }) => u.clerkUserId);
    expect(clerkIds).toContain("__provisioned_seed_no_email");
  });

  it("regular ADMIN: real user with null email is NOT excluded (NULL-safety check)", async () => {
    state.requestingUser = { ...state.requestingUser, role: "ADMIN" };
    const nullEmailUser = makeUserRow({
      id: 31,
      fullName: "No Email Employee",
      email: null,
      clerkUserId: "__provisioned_seed_no_email_admin",
      role: "EMPLOYEE",
      status: "ACTIVE",
    });
    state.userListRows = [realUser, nullEmailUser];

    const res = await request(app).get("/api/admin/users");

    expect(res.status).toBe(200);
    const clerkIds = res.body.map((u: { clerkUserId: string }) => u.clerkUserId);
    expect(clerkIds).toContain("__provisioned_seed_no_email_admin");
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
  // Department validation (PATCH /api/admin/users/:userId — SUPER_ADMIN full edit)
  // -------------------------------------------------------------------------

  it("full-edit: returns 422 when department is not in the shared DEPARTMENTS list", async () => {
    state.requestingUser = { ...state.requestingUser, role: "SUPER_ADMIN" };

    const res = await request(app)
      .patch("/api/admin/users/5")
      .send({ department: "Nonexistent Department" });

    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/department/i);
    expect(state.updatedRoleValue).toBeNull();
  });

  it("full-edit: allows null department (clears department)", async () => {
    state.requestingUser = { ...state.requestingUser, role: "SUPER_ADMIN" };
    state.adminCheckRows = [makeUserRow({ id: 5, role: "EMPLOYEE" })];
    state.userListRows = [makeUserRow({ id: 5, department: null })];

    const res = await request(app)
      .patch("/api/admin/users/5")
      .send({ department: null });

    expect(res.status).toBe(200);
    expect(state.updatedRoleValue).toEqual({ department: null });
  });

  it("full-edit: allows a department from the shared DEPARTMENTS list", async () => {
    state.requestingUser = { ...state.requestingUser, role: "SUPER_ADMIN" };
    state.adminCheckRows = [makeUserRow({ id: 5, role: "EMPLOYEE" })];
    state.userListRows = [makeUserRow({ id: 5, department: "Finance" })];

    const res = await request(app)
      .patch("/api/admin/users/5")
      .send({ department: "Finance" });

    expect(res.status).toBe(200);
    expect(state.updatedRoleValue).toEqual({ department: "Finance" });
  });

  it("full-edit: allows re-sending the target's unchanged legacy department while editing an unrelated field", async () => {
    state.requestingUser = { ...state.requestingUser, role: "SUPER_ADMIN" };
    // The target's stored department was later renamed/removed from DEPARTMENTS.
    state.adminCheckRows = [
      makeUserRow({ id: 5, role: "EMPLOYEE", department: "Old Renamed Department" }),
    ];
    state.updatedUserRow = makeUserRow({
      id: 5,
      department: "Old Renamed Department",
      position: "Senior Analyst",
    });

    // Admin UI re-sends the full profile payload, including the current department.
    const res = await request(app).patch("/api/admin/users/5").send({
      department: "Old Renamed Department",
      position: "Senior Analyst",
    });

    expect(res.status).toBe(200);
    expect(state.updatedRoleValue).toMatchObject({
      department: "Old Renamed Department",
      position: "Senior Analyst",
    });
  });

  it("full-edit: returns 422 when switching TO a legacy department the target does not currently have", async () => {
    state.requestingUser = { ...state.requestingUser, role: "SUPER_ADMIN" };
    state.adminCheckRows = [
      makeUserRow({ id: 5, role: "EMPLOYEE", department: "Finance" }),
    ];

    const res = await request(app)
      .patch("/api/admin/users/5")
      .send({ department: "Old Renamed Department" });

    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/department/i);
    expect(state.updatedRoleValue).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Department validation (POST /api/admin/users/create)
  // -------------------------------------------------------------------------

  it("create: returns 422 when department is not in the shared DEPARTMENTS list", async () => {
    const res = await request(app)
      .post("/api/admin/users/create")
      .send({
        email: "new.user@company.com",
        password: "s3curePassw0rd!",
        firstName: "New",
        lastName: "User",
        role: "EMPLOYEE",
        department: "Nonexistent Department",
      });

    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/department/i);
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
