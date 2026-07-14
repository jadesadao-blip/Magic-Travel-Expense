/**
 * Integration tests for the current-user (self) profile endpoints.
 *
 * Covers:
 *   GET   /api/me
 *   PATCH /api/me
 *   POST  /api/me/avatar
 *   GET   /api/me/avatar
 *
 * What is verified:
 *   GET /api/me
 *     - 401 when the request is unauthenticated
 *     - 200 with the serialized user for an authenticated request
 *
 *   PATCH /api/me
 *     - 401 when the request is unauthenticated
 *     - 200 with valid body (no avatarUrl)
 *     - 200 with a valid owner-scoped avatarUrl
 *     - 403 when avatarUrl is scoped to a different user
 *     - 403 when avatarUrl does not match the owner-scoped upload pattern
 *     - 400 when the body fails schema validation
 *
 *   POST /api/me/avatar
 *     - 401 when the request is unauthenticated
 *     - 400 when objectPath is missing from the body
 *     - 403 when objectPath is scoped to a different user
 *     - 403 when objectPath does not match the owner-scoped upload pattern
 *     - 200 with a valid owner-scoped objectPath
 *
 *   GET /api/me/avatar
 *     - 401 when the request is unauthenticated
 *     - 404 when the user has no avatarUrl set
 *     - 404 when avatarUrl does not start with /objects/ (non-upload path)
 *     - 404 when the object is not found in storage (ObjectNotFoundError)
 *     - 200 streaming the avatar when the object is found
 *
 * All DB and object-storage interactions are stubbed — no real calls are made.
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
    role: "EMPLOYEE" as string,
    clerkUserId: "test_clerk_user",
    fullName: "Test User",
    email: "user@test.com" as string | null,
    employeeCode: "EMP001",
    department: "Finance",
    position: "Analyst",
    phone: null as string | null,
    avatarUrl: null as string | null,
    languagePreference: null as string | null,
    defaultExchangeRates: null as unknown,
    createdAt: "2025-01-01T00:00:00Z",
    status: "ACTIVE" as string,
  },

  // Row returned by PATCH /me and POST /me/avatar db.update().set().where().returning()
  updatedUserRow: null as null | Record<string, unknown>,

  // Captures the values object passed to db.update().set(...) so tests can
  // assert exactly which columns the route persists to the users table.
  capturedUpdateValues: null as null | Record<string, unknown>,

  // Control object-storage behaviour for GET /me/avatar
  getObjectEntityFileThrows: null as null | Error,
  downloadObjectResponse: null as null | Response,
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
  getAuth: () => ({ userId: state.authenticated ? "test_clerk_user" : null }),
  clerkClient: {},
}));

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

// DB mock: only update().set().where().returning() is exercised by these routes
vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          return {
            orderBy: function () {
              return Promise.resolve([]);
            },
            where: function () {
              return { orderBy: () => Promise.resolve([]) };
            },
            innerJoin: function (_other: unknown, _on: unknown) {
              return {
                where: function () {
                  return Promise.resolve([]);
                },
              };
            },
          };
        },
      };
    },

    update: function (_table: unknown) {
      return {
        set: function (_values: unknown) {
          state.capturedUpdateValues = _values as Record<string, unknown>;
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

// Object-storage mock
// parseUploadOwnerId uses the real regex logic; ObjectStorageService methods
// delegate to state-controlled outcomes.
vi.mock("../lib/objectStorage", () => {
  class ObjectNotFoundError extends Error {
    constructor() {
      super("Object not found");
      this.name = "ObjectNotFoundError";
      Object.setPrototypeOf(this, ObjectNotFoundError.prototype);
    }
  }

  function parseUploadOwnerId(objectPath: string): number | null {
    const match = objectPath.match(/^\/objects\/uploads\/(\d+)\//);
    if (!match) return null;
    const id = Number(match[1]);
    return Number.isInteger(id) ? id : null;
  }

  class ObjectStorageService {
    async getObjectEntityFile(_objectPath: string) {
      if (state.getObjectEntityFileThrows) {
        throw state.getObjectEntityFileThrows;
      }
      return {}; // mock File object
    }

    async downloadObject(_file: unknown, _cacheTtlSec: number) {
      return state.downloadObjectResponse!;
    }
  }

  return { ObjectNotFoundError, parseUploadOwnerId, ObjectStorageService };
});

// ---------------------------------------------------------------------------
// Import the Express app and mocked helpers AFTER all mocks are in place
// ---------------------------------------------------------------------------

import app from "../app";
import { ObjectNotFoundError } from "../lib/objectStorage";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeUserRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    clerkUserId: "test_clerk_user",
    employeeCode: "EMP001",
    fullName: "Test User",
    email: "user@test.com",
    role: "EMPLOYEE",
    department: "Finance",
    position: "Analyst",
    phone: null,
    avatarUrl: null,
    languagePreference: null,
    defaultExchangeRates: null,
    createdAt: "2025-01-01T00:00:00Z",
    status: "ACTIVE",
    ...overrides,
  };
}

/** A valid upload objectPath owned by user 1 */
const VALID_OWNER_PATH = "/objects/uploads/1/aaaabbbb-cccc-dddd-eeee-ffff00001111";

/** An upload objectPath owned by a different user (id=99) */
const FOREIGN_OWNER_PATH = "/objects/uploads/99/aaaabbbb-cccc-dddd-eeee-ffff00001111";

/** A path that does not match the owner-scoped upload pattern */
const NON_UPLOAD_PATH = "/objects/receipts/some-receipt.png";

// ---------------------------------------------------------------------------
// Tests — GET /api/me
// ---------------------------------------------------------------------------

describe("GET /api/me", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.authenticated = true;
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: "user@test.com",
      employeeCode: "EMP001",
      department: "Finance",
      position: "Analyst",
      phone: null,
      avatarUrl: null,
      languagePreference: null,
      defaultExchangeRates: null,
      createdAt: "2025-01-01T00:00:00Z",
      status: "ACTIVE",
    };
  });

  it("returns 401 when the request is unauthenticated", async () => {
    state.authenticated = false;

    const res = await request(app).get("/api/me");

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });

  it("returns 200 with the current user's profile", async () => {
    const res = await request(app).get("/api/me");

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(1);
    expect(res.body.fullName).toBe("Test User");
    expect(res.body.email).toBe("user@test.com");
    expect(res.body.role).toBe("EMPLOYEE");
  });

  it("returns the expected response shape", async () => {
    const res = await request(app).get("/api/me");

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("id");
    expect(res.body).toHaveProperty("clerkUserId");
    expect(res.body).toHaveProperty("employeeCode");
    expect(res.body).toHaveProperty("fullName");
    expect(res.body).toHaveProperty("email");
    expect(res.body).toHaveProperty("role");
    expect(res.body).toHaveProperty("department");
    expect(res.body).toHaveProperty("phone");
    expect(res.body).toHaveProperty("avatarUrl");
    expect(res.body).toHaveProperty("languagePreference");
  });
});

// ---------------------------------------------------------------------------
// Tests — PATCH /api/me
// ---------------------------------------------------------------------------

describe("PATCH /api/me", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.authenticated = true;
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: "user@test.com",
      employeeCode: "EMP001",
      department: "Finance",
      position: "Analyst",
      phone: null,
      avatarUrl: null,
      languagePreference: null,
      defaultExchangeRates: null,
      createdAt: "2025-01-01T00:00:00Z",
      status: "ACTIVE",
    };
    state.updatedUserRow = makeUserRow();
    state.capturedUpdateValues = null;
  });

  it("returns 401 when the request is unauthenticated", async () => {
    state.authenticated = false;

    const res = await request(app).patch("/api/me").send({ phone: "+1234567890" });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });

  it("returns 200 with an empty valid body (no fields to update)", async () => {
    const res = await request(app).patch("/api/me").send({});

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(1);
  });

  it("returns 422 when department is not in the shared DEPARTMENTS list", async () => {
    const res = await request(app)
      .patch("/api/me")
      .send({ department: "Made Up Department" });

    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/department/i);
    expect(state.capturedUpdateValues).toBeNull();
  });

  it("returns 200 when re-sending an unchanged legacy department while editing an unrelated field (full payload)", async () => {
    // The user's stored department was later renamed/removed from DEPARTMENTS.
    state.requestingUser = {
      ...state.requestingUser,
      department: "Old Renamed Department",
    };
    state.updatedUserRow = makeUserRow({
      department: "Old Renamed Department",
      phone: "+8562055551234",
    });

    // Clients re-send the full profile payload, including the current department.
    const res = await request(app).patch("/api/me").send({
      fullName: "Test User",
      department: "Old Renamed Department",
      position: "Analyst",
      phone: "+8562055551234",
    });

    expect(res.status).toBe(200);
    expect(state.capturedUpdateValues).toMatchObject({
      department: "Old Renamed Department",
      phone: "+8562055551234",
    });
  });

  it("returns 422 when switching TO a legacy department the user does not currently have", async () => {
    state.requestingUser = { ...state.requestingUser, department: "Finance" };

    const res = await request(app)
      .patch("/api/me")
      .send({ department: "Old Renamed Department" });

    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/department/i);
    expect(state.capturedUpdateValues).toBeNull();
  });

  it("returns 200 when department is a known department from the shared list", async () => {
    state.updatedUserRow = makeUserRow({ department: "Finance" });

    const res = await request(app)
      .patch("/api/me")
      .send({ department: "Finance" });

    expect(res.status).toBe(200);
    expect(res.body.department).toBe("Finance");
  });

  it("returns 200 when department is the EXTERNAL_DEPT marker", async () => {
    state.updatedUserRow = makeUserRow({ department: "ບຸກຄົນພາຍນອກ" });

    const res = await request(app)
      .patch("/api/me")
      .send({ department: "ບຸກຄົນພາຍນອກ" });

    expect(res.status).toBe(200);
    expect(res.body.department).toBe("ບຸກຄົນພາຍນອກ");
  });

  it("returns 200 when department is an empty string (clears department)", async () => {
    state.updatedUserRow = makeUserRow({ department: null });

    const res = await request(app).patch("/api/me").send({ department: "" });

    expect(res.status).toBe(200);
    expect(state.capturedUpdateValues).toMatchObject({ department: null });
  });

  it("persists the canonical trimmed value when department has surrounding whitespace", async () => {
    state.updatedUserRow = makeUserRow({ department: "Finance" });

    const res = await request(app)
      .patch("/api/me")
      .send({ department: "  Finance  " });

    expect(res.status).toBe(200);
    expect(state.capturedUpdateValues).toMatchObject({ department: "Finance" });
  });

  it("returns 200 when updating a non-avatar field", async () => {
    state.updatedUserRow = makeUserRow({ phone: "+8562099887766" });

    const res = await request(app)
      .patch("/api/me")
      .send({ phone: "+8562099887766" });

    expect(res.status).toBe(200);
    expect(res.body.phone).toBe("+8562099887766");
  });

  it("returns 200 when avatarUrl is a valid owner-scoped upload path", async () => {
    state.updatedUserRow = makeUserRow({ avatarUrl: VALID_OWNER_PATH });

    const res = await request(app)
      .patch("/api/me")
      .send({ avatarUrl: VALID_OWNER_PATH });

    expect(res.status).toBe(200);
    expect(res.body.avatarUrl).toBe(VALID_OWNER_PATH);
  });

  it("returns 403 when avatarUrl is scoped to a different user", async () => {
    const res = await request(app)
      .patch("/api/me")
      .send({ avatarUrl: FOREIGN_OWNER_PATH });

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/owner-scoped/i);
  });

  it("returns 403 when avatarUrl does not match the owner-scoped upload pattern", async () => {
    const res = await request(app)
      .patch("/api/me")
      .send({ avatarUrl: NON_UPLOAD_PATH });

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/owner-scoped/i);
  });

  it("returns 400 when the body fails schema validation", async () => {
    // role is stripped by the route; an entirely invalid value type triggers 400
    const res = await request(app)
      .patch("/api/me")
      .send({ phone: 12345 }); // phone must be a string

    expect(res.status).toBe(400);
  });

  it("persists firstName, lastName, nickName, and gender to the users table", async () => {
    state.updatedUserRow = makeUserRow({
      firstName: "Som",
      lastName: "Phong",
      nickName: "Noy",
      gender: "FEMALE",
    });

    const res = await request(app).patch("/api/me").send({
      firstName: "Som",
      lastName: "Phong",
      nickName: "Noy",
      gender: "FEMALE",
    });

    expect(res.status).toBe(200);

    // The route must write every name/gender field through to db.update().set().
    expect(state.capturedUpdateValues).toMatchObject({
      firstName: "Som",
      lastName: "Phong",
      nickName: "Noy",
      gender: "FEMALE",
    });

    // And the serialized response reflects the persisted values.
    expect(res.body.firstName).toBe("Som");
    expect(res.body.lastName).toBe("Phong");
    expect(res.body.nickName).toBe("Noy");
    expect(res.body.gender).toBe("FEMALE");
  });

  it("persists the full client profile payload, preserving fullName/phone/department on the same update", async () => {
    state.updatedUserRow = makeUserRow({
      fullName: "Som Phong",
      firstName: "Som",
      lastName: "Phong",
      nickName: "Noy",
      gender: "FEMALE",
      phone: "+8562055443322",
      department: "Accounting",
    });

    // Mirrors the exact payload the mobile settings screen sends to updateUser.
    const res = await request(app).patch("/api/me").send({
      gender: "FEMALE",
      firstName: "Som",
      lastName: "Phong",
      nickName: "Noy",
      fullName: "Som Phong",
      phone: "+8562055443322",
      department: "Accounting",
    });

    expect(res.status).toBe(200);

    // Name + gender fields are written...
    expect(state.capturedUpdateValues).toMatchObject({
      firstName: "Som",
      lastName: "Phong",
      nickName: "Noy",
      gender: "FEMALE",
    });
    // ...and the unrelated fields sent in the same request are persisted too,
    // not dropped or clobbered.
    expect(state.capturedUpdateValues).toMatchObject({
      fullName: "Som Phong",
      phone: "+8562055443322",
      department: "Accounting",
    });

    expect(res.body.fullName).toBe("Som Phong");
    expect(res.body.phone).toBe("+8562055443322");
    expect(res.body.department).toBe("Accounting");
    expect(res.body.gender).toBe("FEMALE");
  });

  it("persists explicit null name fields when the client clears them", async () => {
    state.updatedUserRow = makeUserRow({
      firstName: null,
      lastName: null,
      nickName: null,
    });

    const res = await request(app).patch("/api/me").send({
      firstName: null,
      lastName: null,
      nickName: null,
    });

    expect(res.status).toBe(200);
    expect(state.capturedUpdateValues).toMatchObject({
      firstName: null,
      lastName: null,
      nickName: null,
    });
  });

  it("omits name/gender columns from the update when they are not in the body", async () => {
    state.updatedUserRow = makeUserRow({ phone: "+8562012345678" });

    const res = await request(app)
      .patch("/api/me")
      .send({ phone: "+8562012345678" });

    expect(res.status).toBe(200);
    // Only the field that was sent should be written; name/gender keys absent.
    expect(state.capturedUpdateValues).not.toHaveProperty("firstName");
    expect(state.capturedUpdateValues).not.toHaveProperty("lastName");
    expect(state.capturedUpdateValues).not.toHaveProperty("nickName");
    expect(state.capturedUpdateValues).not.toHaveProperty("gender");
  });

  it("persists defaultExchangeRates to the DB and returns them in the response", async () => {
    const rates = [
      { currency: "USD", rate: 20500 },
      { currency: "THB", rate: 580 },
    ];
    state.updatedUserRow = makeUserRow({ defaultExchangeRates: rates });

    const res = await request(app)
      .patch("/api/me")
      .send({ defaultExchangeRates: rates });

    expect(res.status).toBe(200);

    // The route must write the rates array through to db.update().set().
    expect(state.capturedUpdateValues).toMatchObject({
      defaultExchangeRates: rates,
    });

    // The serialized response includes the persisted rates.
    expect(res.body.defaultExchangeRates).toEqual(rates);
  });

  it("returns 400 when a rate entry is missing the currency field", async () => {
    const res = await request(app)
      .patch("/api/me")
      .send({ defaultExchangeRates: [{ rate: 20500 }] }); // currency is required (min(1))

    expect(res.status).toBe(400);
  });

  it("returns 400 when a rate entry has an empty currency string", async () => {
    const res = await request(app)
      .patch("/api/me")
      .send({ defaultExchangeRates: [{ currency: "", rate: 20500 }] }); // min(1) rejects ""

    expect(res.status).toBe(400);
  });

  it("returns 400 when a rate entry is missing the rate field", async () => {
    const res = await request(app)
      .patch("/api/me")
      .send({ defaultExchangeRates: [{ currency: "USD" }] }); // rate is required

    expect(res.status).toBe(400);
  });

  it("persists an explicit null defaultExchangeRates (clearing saved rates)", async () => {
    state.updatedUserRow = makeUserRow({ defaultExchangeRates: null });

    const res = await request(app)
      .patch("/api/me")
      .send({ defaultExchangeRates: null });

    expect(res.status).toBe(200);
    expect(state.capturedUpdateValues).toMatchObject({ defaultExchangeRates: null });
    expect(res.body.defaultExchangeRates).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Self-signup accounts stay PENDING after profile completion.
  //
  // Every self-signup (employee, President, or external/personal) must remain
  // PENDING until an admin explicitly approves them from the admin users page.
  // PATCH /me must therefore never write status — completing onboarding is not
  // an approval. Admin-created accounts are inserted as ACTIVE directly.
  // -------------------------------------------------------------------------

  it("keeps a PENDING EMPLOYEE PENDING even when they submit fullName AND department", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      role: "EMPLOYEE",
      status: "PENDING",
    };
    state.updatedUserRow = makeUserRow({
      role: "EMPLOYEE",
      status: "PENDING",
      fullName: "Somchai",
      department: "Finance",
    });

    const res = await request(app)
      .patch("/api/me")
      .send({ fullName: "Somchai", department: "Finance" });

    expect(res.status).toBe(200);
    // Completing the profile must NOT auto-activate — admin approval required.
    expect(state.capturedUpdateValues).not.toHaveProperty("status");
    expect(res.body.status).toBe("PENDING");
  });

  it("keeps a PENDING PRESIDENT PENDING when they submit only a fullName", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      role: "PRESIDENT",
      status: "PENDING",
    };
    state.updatedUserRow = makeUserRow({
      role: "PRESIDENT",
      status: "PENDING",
      fullName: "Bounnhong",
      department: null,
    });

    const res = await request(app)
      .patch("/api/me")
      .send({ fullName: "Bounnhong" });

    expect(res.status).toBe(200);
    expect(state.capturedUpdateValues).not.toHaveProperty("status");
    expect(res.body.status).toBe("PENDING");
  });

  it("keeps a PENDING external self-signup PENDING and persists the external department marker", async () => {
    const EXTERNAL_DEPT = "ບຸກຄົນພາຍນອກ";
    state.requestingUser = {
      ...state.requestingUser,
      role: "EMPLOYEE",
      status: "PENDING",
      department: null as unknown as string,
    };
    state.updatedUserRow = makeUserRow({
      role: "EMPLOYEE",
      status: "PENDING",
      fullName: "Khamla",
      department: EXTERNAL_DEPT,
    });

    const res = await request(app)
      .patch("/api/me")
      .send({ fullName: "Khamla", department: EXTERNAL_DEPT });

    expect(res.status).toBe(200);
    // The external department marker is written through...
    expect(state.capturedUpdateValues).toMatchObject({
      fullName: "Khamla",
      department: EXTERNAL_DEPT,
    });
    // ...but status is untouched: the account awaits admin approval.
    expect(state.capturedUpdateValues).not.toHaveProperty("status");
    expect(res.body.status).toBe("PENDING");
    expect(res.body.department).toBe(EXTERNAL_DEPT);
    // Serialized user is flagged external so post-approval routing works.
    expect(res.body.isExternal).toBe(true);
  });

  // -------------------------------------------------------------------------
  // needsProfileUpdate name-entry gate.
  //
  // Auto-provisioned accounts carry a placeholder name and are held behind the
  // ProfileSetupGate via the needsProfileUpdate flag. PATCH /me must clear that
  // flag ONLY when a real (non-empty) name is submitted, and must NOT clear it
  // for a whitespace-only name — otherwise a user could slip past the gate with
  // a blank name, or a real user could be trapped forever.
  // -------------------------------------------------------------------------

  it("clears needsProfileUpdate when a non-empty fullName is submitted", async () => {
    state.updatedUserRow = makeUserRow({
      fullName: "Somchai Vong",
      needsProfileUpdate: false,
    });

    const res = await request(app)
      .patch("/api/me")
      .send({ fullName: "Somchai Vong" });

    expect(res.status).toBe(200);
    // The route must flip the gate flag off on a real name.
    expect(state.capturedUpdateValues).toMatchObject({
      fullName: "Somchai Vong",
      needsProfileUpdate: false,
    });
    expect(res.body.needsProfileUpdate).toBe(false);
  });

  it("does NOT clear needsProfileUpdate when the fullName is only whitespace", async () => {
    // A whitespace-only name passes schema validation (min length 1) but must
    // not satisfy the gate — the flag stays untouched so the user is kept in.
    state.updatedUserRow = makeUserRow({ needsProfileUpdate: true });

    const res = await request(app)
      .patch("/api/me")
      .send({ fullName: "   " });

    expect(res.status).toBe(200);
    // The route must NOT write needsProfileUpdate at all for a blank name.
    expect(state.capturedUpdateValues).not.toHaveProperty("needsProfileUpdate");
  });

  it("does NOT touch needsProfileUpdate when fullName is absent from the body", async () => {
    state.updatedUserRow = makeUserRow({ phone: "+8562011112222" });

    const res = await request(app)
      .patch("/api/me")
      .send({ phone: "+8562011112222" });

    expect(res.status).toBe(200);
    // With no name in the payload the gate flag must be left as-is.
    expect(state.capturedUpdateValues).not.toHaveProperty("needsProfileUpdate");
  });

});

// ---------------------------------------------------------------------------
// Tests — POST /api/me/avatar
// ---------------------------------------------------------------------------

describe("POST /api/me/avatar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.authenticated = true;
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: "user@test.com",
      employeeCode: "EMP001",
      department: "Finance",
      position: "Analyst",
      phone: null,
      avatarUrl: null,
      languagePreference: null,
      defaultExchangeRates: null,
      createdAt: "2025-01-01T00:00:00Z",
      status: "ACTIVE",
    };
    state.updatedUserRow = makeUserRow({ avatarUrl: VALID_OWNER_PATH });
  });

  it("returns 401 when the request is unauthenticated", async () => {
    state.authenticated = false;

    const res = await request(app)
      .post("/api/me/avatar")
      .send({ objectPath: VALID_OWNER_PATH });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });

  it("returns 400 when objectPath is missing from the body", async () => {
    const res = await request(app).post("/api/me/avatar").send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/objectPath/i);
  });

  it("returns 400 when objectPath is an empty string", async () => {
    const res = await request(app)
      .post("/api/me/avatar")
      .send({ objectPath: "" });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/objectPath/i);
  });

  it("returns 403 when objectPath is scoped to a different user", async () => {
    const res = await request(app)
      .post("/api/me/avatar")
      .send({ objectPath: FOREIGN_OWNER_PATH });

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/owner-scoped/i);
  });

  it("returns 403 when objectPath does not match the owner-scoped upload pattern", async () => {
    const res = await request(app)
      .post("/api/me/avatar")
      .send({ objectPath: NON_UPLOAD_PATH });

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/owner-scoped/i);
  });

  it("returns 200 with the updated user when objectPath is valid", async () => {
    const res = await request(app)
      .post("/api/me/avatar")
      .send({ objectPath: VALID_OWNER_PATH });

    expect(res.status).toBe(200);
    expect(res.body.avatarUrl).toBe(VALID_OWNER_PATH);
    expect(res.body.id).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Tests — GET /api/me/avatar
// ---------------------------------------------------------------------------

describe("GET /api/me/avatar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.authenticated = true;
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: "user@test.com",
      employeeCode: "EMP001",
      department: "Finance",
      position: "Analyst",
      phone: null,
      avatarUrl: null,
      languagePreference: null,
      defaultExchangeRates: null,
      createdAt: "2025-01-01T00:00:00Z",
      status: "ACTIVE",
    };
    state.getObjectEntityFileThrows = null;
    state.downloadObjectResponse = null;
  });

  it("returns 401 when the request is unauthenticated", async () => {
    state.authenticated = false;

    const res = await request(app).get("/api/me/avatar");

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });

  it("returns 404 when the user has no avatarUrl set", async () => {
    state.requestingUser = { ...state.requestingUser, avatarUrl: null };

    const res = await request(app).get("/api/me/avatar");

    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/no avatar/i);
  });

  it("returns 404 when avatarUrl does not start with /objects/", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      avatarUrl: "https://example.com/avatar.png",
    };

    const res = await request(app).get("/api/me/avatar");

    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/no avatar/i);
  });

  it("returns 404 when the object is not found in storage", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      avatarUrl: VALID_OWNER_PATH,
    };
    state.getObjectEntityFileThrows = new ObjectNotFoundError();

    const res = await request(app).get("/api/me/avatar");

    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/avatar not found/i);
  });

  it("streams 200 with the avatar content when the object is found", async () => {
    state.requestingUser = {
      ...state.requestingUser,
      avatarUrl: VALID_OWNER_PATH,
    };
    // Provide a minimal mock Response with no body so the route calls res.end()
    state.downloadObjectResponse = new Response(null, {
      status: 200,
      headers: { "Content-Type": "image/png" },
    });

    const res = await request(app).get("/api/me/avatar");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/image\/png/);
  });
});
