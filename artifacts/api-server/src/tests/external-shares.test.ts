/**
 * Tests for external-plan sharing (routes/external.ts share endpoints).
 *
 *   GET    /api/external/trips/:tripId/shares          list collaborators
 *   POST   /api/external/trips/:tripId/shares          add / re-permission
 *   PATCH  /api/external/trips/:tripId/shares/:userId   change permission
 *   DELETE /api/external/trips/:tripId/shares/:userId   remove collaborator
 *
 * What is verified:
 *  - Listing is allowed for ANY accessor (owner OR collaborator), 404 for a
 *    stranger so existence is not leaked.
 *  - The owner is always represented in the list (synthesised when no OWNER
 *    collaborator row exists).
 *  - Add/change/remove are OWNER-only (403 for an EDITOR collaborator).
 *  - Permission <-> role mapping round-trips (EDIT->EDITOR, VIEW->VIEWER, and
 *    the OWNER label surfaces for the owner row).
 *  - Guard rails: adding the owner (400), adding a missing user (404),
 *    changing/removing a missing share (404), and the owner cannot be
 *    changed/removed (400).
 *  - Access control: a VIEW-only collaborator is rejected (403) from a mutation
 *    route (recording an expense), proving VIEW is read-only.
 *
 * Like external-flow.test.ts this drives the real router against an in-memory
 * store with `@workspace/db` and `drizzle-orm` mocked. The select builder here
 * additionally understands `.innerJoin(...)` so the share-list join resolves.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import { EXTERNAL_DEPT } from "../constants/external";

type Row = Record<string, any>;

const state = vi.hoisted(() => ({
  appUser: {
    id: 1,
    role: "EMPLOYEE" as string,
    clerkUserId: "test_clerk_user",
    fullName: "Owner",
    email: null as string | null,
    department: "" as string,
  },
  store: {
    tripsTable: [] as Row[],
    tripCollaboratorsTable: [] as Row[],
    activitiesTable: [] as Row[],
    dailyExpensesTable: [] as Row[],
    usersTable: [] as Row[],
  } as Record<string, Row[]>,
  seq: {} as Record<string, number>,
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
  getAuth: () => ({ userId: "test_clerk_user" }),
  clerkClient: {},
}));

vi.mock("../lib/auth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.appUser = { ...state.appUser };
    next();
  },
  canSeeAllTrips: (user: any) =>
    user.role === "PRESIDENT" || user.role === "FINANCE",
}));

vi.mock("../lib/tripCode", () => ({
  generateTripCode: async () => "PRJ-001",
}));

vi.mock("../lib/perDiemExpenseGenerator", () => ({
  generatePerDiemExpenses: vi.fn(async () => 0),
  deletePerDiemExpenses: vi.fn(async () => 0),
}));

vi.mock("../lib/objectStorage", () => {
  class ObjectNotFoundError extends Error {
    constructor() {
      super("Object not found");
      this.name = "ObjectNotFoundError";
    }
  }
  return {
    ObjectNotFoundError,
    parseUploadOwnerId: (objectPath: string): number | null => {
      const match = objectPath.match(/^\/objects\/uploads\/(\d+)\//);
      if (!match) return null;
      const id = Number(match[1]);
      return Number.isInteger(id) ? id : null;
    },
    ObjectStorageService: class {
      async getObjectEntityFile(): Promise<unknown> {
        return {};
      }
      async deleteObjectEntity(): Promise<void> {}
    },
  };
});

vi.mock("drizzle-orm", () => {
  const sqlFn: any = (strings: TemplateStringsArray, ...exprs: unknown[]) => ({
    __t: "sql",
    strings,
    exprs,
  });
  sqlFn.raw = (s: string) => ({ __t: "sql", raw: s });
  sqlFn.join = (parts: unknown[]) => ({ __t: "sql", parts });
  sqlFn.empty = () => ({ __t: "sql" });
  const marker =
    (t: string) =>
    (...args: unknown[]) => ({ __t: t, args });
  return {
    and: (...conds: unknown[]) => ({ __t: "and", conds: conds.filter(Boolean) }),
    or: (...conds: unknown[]) => ({ __t: "or", conds: conds.filter(Boolean) }),
    not: (c: unknown) => ({ __t: "not", c }),
    eq: (col: any, val: unknown) => ({ __t: "eq", col, val }),
    ne: (col: any, val: unknown) => ({ __t: "ne", col, val }),
    gt: marker("gt"),
    gte: marker("gte"),
    lt: marker("lt"),
    lte: marker("lte"),
    isNull: (col: any) => ({ __t: "isNull", col }),
    isNotNull: (col: any) => ({ __t: "isNotNull", col }),
    inArray: (col: any, vals: unknown[]) => ({ __t: "inArray", col, vals }),
    notInArray: marker("notInArray"),
    ilike: marker("ilike"),
    like: marker("like"),
    between: marker("between"),
    asc: (col: any) => ({ __t: "asc", col }),
    desc: (col: any) => ({ __t: "desc", col }),
    count: marker("count"),
    sum: marker("sum"),
    avg: marker("avg"),
    min: marker("min"),
    max: marker("max"),
    is: () => false,
    getTableColumns: () => ({}),
    getTableName: (t: any) => t?.__name ?? "",
    sql: sqlFn,
  };
});

vi.mock("@workspace/db", () => {
  function nextId(table: string): number {
    state.seq[table] = (state.seq[table] ?? 0) + 1;
    return state.seq[table];
  }

  // ctx maps tableName -> row, so multi-table (joined) selects resolve columns
  // by their owning table.
  function resolveCol(ctx: Record<string, Row>, col: any): unknown {
    return ctx[col.__table]?.[col.__col];
  }

  function matchRow(ctx: Record<string, Row>, cond: any): boolean {
    if (!cond) return true;
    switch (cond.__t) {
      case "and":
        return cond.conds.every((c: any) => matchRow(ctx, c));
      case "or":
        return cond.conds.some((c: any) => matchRow(ctx, c));
      case "eq": {
        const right =
          cond.val && cond.val.__col ? resolveCol(ctx, cond.val) : cond.val;
        return resolveCol(ctx, cond.col) === right;
      }
      case "ne":
        return resolveCol(ctx, cond.col) !== cond.val;
      case "isNull":
        return resolveCol(ctx, cond.col) == null;
      case "isNotNull":
        return resolveCol(ctx, cond.col) != null;
      case "inArray":
        return cond.vals.includes(resolveCol(ctx, cond.col));
      default:
        return true;
    }
  }

  function projectRow(
    ctx: Record<string, Row>,
    proj: Record<string, any>,
  ): Row {
    const out: Row = {};
    for (const [field, val] of Object.entries(proj)) {
      out[field] = val && val.__col ? resolveCol(ctx, val) : undefined;
    }
    return out;
  }

  function makeSelectBuilder(projection?: Record<string, any>) {
    const builder: any = {
      _table: null as any,
      _joins: [] as { table: any; cond: any }[],
      _where: null as any,
      _order: [] as any[],
      from(t: any) {
        builder._table = t;
        return builder;
      },
      innerJoin(t: any, cond: any) {
        builder._joins.push({ table: t, cond });
        return builder;
      },
      leftJoin(t: any, cond: any) {
        builder._joins.push({ table: t, cond });
        return builder;
      },
      where(c: any) {
        builder._where = c;
        return builder;
      },
      orderBy(...o: any[]) {
        builder._order = o;
        return builder;
      },
      _run() {
        const primaryName: string = builder._table.__name;
        let contexts: Record<string, Row>[] = (
          state.store[primaryName] ?? []
        ).map((r) => ({ [primaryName]: r }));
        for (const j of builder._joins) {
          const joinName: string = j.table.__name;
          const next: Record<string, Row>[] = [];
          for (const ctx of contexts) {
            for (const jr of state.store[joinName] ?? []) {
              const merged = { ...ctx, [joinName]: jr };
              if (matchRow(merged, j.cond)) next.push(merged);
            }
          }
          contexts = next;
        }
        contexts = contexts.filter((ctx) => matchRow(ctx, builder._where));
        if (builder._order.length > 0) {
          contexts.sort((a, b) => {
            for (const o of builder._order) {
              if (!o || !o.col) continue;
              const dir = o.__t === "desc" ? -1 : 1;
              const av = resolveCol(a, o.col) as any;
              const bv = resolveCol(b, o.col) as any;
              if (av < bv) return -1 * dir;
              if (av > bv) return 1 * dir;
            }
            return 0;
          });
        }
        if (projection)
          return contexts.map((ctx) => projectRow(ctx, projection));
        return contexts.map((ctx) => ({ ...ctx[primaryName] }));
      },
      then(resolve: (v: unknown) => void, reject?: (e: unknown) => void) {
        try {
          resolve(builder._run());
        } catch (e) {
          reject?.(e);
        }
      },
    };
    return builder;
  }

  function makeInsertResult(name: string, vals: unknown) {
    const rows = (Array.isArray(vals) ? vals : [vals]) as Row[];
    const inserted = rows.map((r) => {
      const row: Row = { ...r };
      if (row.id == null && name !== "tripCollaboratorsTable")
        row.id = nextId(name);
      if (row.joinedAt == null && name === "tripCollaboratorsTable")
        row.joinedAt = new Date("2026-03-01T00:00:00Z");
      state.store[name].push(row);
      return row;
    });
    const result: any = Promise.resolve(inserted);
    result.returning = async () => inserted;
    result.onConflictDoNothing = () => Promise.resolve(inserted);
    return result;
  }

  const db = {
    select(projection?: Record<string, any>) {
      return makeSelectBuilder(projection);
    },
    insert(table: any) {
      const name = table.__name;
      return {
        values(vals: unknown) {
          return makeInsertResult(name, vals);
        },
      };
    },
    update(table: any) {
      const name = table.__name;
      return {
        set(values: Row) {
          return {
            where(cond: any) {
              const affected = (state.store[name] ?? []).filter((r) =>
                matchRow({ [name]: r }, cond),
              );
              for (const r of affected) Object.assign(r, values);
              return Promise.resolve(affected);
            },
          };
        },
      };
    },
    delete(table: any) {
      const name = table.__name;
      return {
        where(cond: any) {
          state.store[name] = (state.store[name] ?? []).filter(
            (r) => !matchRow({ [name]: r }, cond),
          );
          return Promise.resolve();
        },
      };
    },
  };

  function makeTable(name: string, cols: string[]): Row {
    const t: Row = { __name: name };
    for (const c of cols) t[c] = { __table: name, __col: c };
    return t;
  }

  return {
    db,
    tripsTable: makeTable("tripsTable", [
      "id",
      "ownerId",
      "deletedAt",
      "createdAt",
      "startDate",
    ]),
    tripCollaboratorsTable: makeTable("tripCollaboratorsTable", [
      "tripId",
      "userId",
      "role",
      "invitedBy",
      "joinedAt",
    ]),
    usersTable: makeTable("usersTable", [
      "id",
      "fullName",
      "email",
      "avatarUrl",
      "department",
    ]),
    activitiesTable: makeTable("activitiesTable", ["id", "tripId"]),
    dailyExpensesTable: makeTable("dailyExpensesTable", [
      "id",
      "tripId",
      "activityId",
      "expenseDate",
      "deletedAt",
    ]),
    externalExchangesTable: makeTable("externalExchangesTable", [
      "id",
      "tripId",
      "fromCurrency",
      "amountGiven",
      "toCurrency",
      "amountReceived",
      "createdAt",
    ]),

    budgetCategoriesTable: {},
    tripTemplatesTable: {},
    employeeLevelsTable: {},
    masterCategoriesTable: {},
    advanceCashRecordsTable: {},
    advanceCashSubCategoriesTable: {},
    overseasAllowancesTable: {},
    perDiemRecordsTable: {},
    tripStatusHistoryTable: {},
    tripSettlementsTable: {},
    tripCodeSequencesTable: {},
    exchangeLogsTable: {},
    exchangeRateCacheTable: {},
    exportLogsTable: {},
    notificationsTable: {},
    aiJobsTable: {},
    companySettingsTable: {},
    attachmentsTable: {},
  } satisfies DbMockModule;
});

import app from "../app";

// ---------------------------------------------------------------------------
// Fixtures + helpers
// ---------------------------------------------------------------------------

const OWNER_ID = 1;
const EDITOR_ID = 2;
const VIEWER_ID = 3;
const STRANGER_ID = 4;
const TRIP_ID = 1;

function actAs(id: number, department = EXTERNAL_DEPT) {
  state.appUser = {
    id,
    role: "EMPLOYEE",
    clerkUserId: "test_clerk_user",
    fullName: `User ${id}`,
    email: null,
    department,
  };
}

/** Seed a trip owned by OWNER_ID plus the four user rows. */
function seedTrip() {
  state.store.tripsTable.push({
    id: TRIP_ID,
    ownerId: OWNER_ID,
    deletedAt: null,
    createdAt: new Date("2026-02-01T00:00:00Z"),
    startDate: "2026-03-01",
    tripName: "Shared Plan",
    destination: "Pakse",
    baseCurrency: "LAK",
    exchangeRates: [{ currency: "USD", rate: 20000 }],
  });
  state.store.usersTable.push(
    {
      id: OWNER_ID,
      fullName: "Owner",
      email: "owner@x.la",
      avatarUrl: null,
      department: EXTERNAL_DEPT,
    },
    {
      id: EDITOR_ID,
      fullName: "Editor Emp",
      email: "editor@x.la",
      avatarUrl: null,
      department: "ການເງິນ",
    },
    {
      id: VIEWER_ID,
      fullName: "Viewer Ext",
      email: null,
      avatarUrl: null,
      department: EXTERNAL_DEPT,
    },
    {
      id: STRANGER_ID,
      fullName: "Stranger",
      email: null,
      avatarUrl: null,
      department: EXTERNAL_DEPT,
    },
  );
}

function addCollaborator(userId: number, role: string) {
  state.store.tripCollaboratorsTable.push({
    tripId: TRIP_ID,
    userId,
    role,
    invitedBy: OWNER_ID,
    joinedAt: new Date("2026-02-02T00:00:00Z"),
  });
}

function findCollaborator(userId: number): Row | undefined {
  return state.store.tripCollaboratorsTable.find(
    (r) => r.tripId === TRIP_ID && r.userId === userId,
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("external plan sharing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.store.tripsTable = [];
    state.store.tripCollaboratorsTable = [];
    state.store.activitiesTable = [];
    state.store.dailyExpensesTable = [];
    state.store.usersTable = [];
    state.seq = {};
    seedTrip();
    addCollaborator(OWNER_ID, "OWNER");
    actAs(OWNER_ID);
  });

  // ----- GET /shares (list) -------------------------------------------------

  describe("GET /external/trips/:tripId/shares", () => {
    it("lists the owner plus collaborators with mapped permissions", async () => {
      addCollaborator(EDITOR_ID, "EDITOR");
      addCollaborator(VIEWER_ID, "VIEWER");

      const res = await request(app).get(
        `/api/external/trips/${TRIP_ID}/shares`,
      );
      expect(res.status).toBe(200);
      const byId = Object.fromEntries(
        res.body.map((s: any) => [s.userId, s]),
      );
      expect(byId[OWNER_ID]).toMatchObject({
        permission: "OWNER",
        isOwner: true,
      });
      expect(byId[EDITOR_ID]).toMatchObject({
        permission: "EDIT",
        isOwner: false,
      });
      expect(byId[VIEWER_ID]).toMatchObject({
        permission: "VIEW",
        isOwner: false,
      });
    });

    it("synthesises the owner row for a legacy trip with no OWNER collaborator", async () => {
      state.store.tripCollaboratorsTable = []; // legacy: no owner row seeded

      const res = await request(app).get(
        `/api/external/trips/${TRIP_ID}/shares`,
      );
      expect(res.status).toBe(200);
      const owner = res.body.find((s: any) => s.userId === OWNER_ID);
      expect(owner).toMatchObject({ permission: "OWNER", isOwner: true });
    });

    it("allows a non-owner collaborator to view the share list", async () => {
      addCollaborator(EDITOR_ID, "EDITOR");
      actAs(EDITOR_ID, "ການເງິນ");

      const res = await request(app).get(
        `/api/external/trips/${TRIP_ID}/shares`,
      );
      expect(res.status).toBe(200);
    });

    it("returns 404 for a stranger (no access leak)", async () => {
      actAs(STRANGER_ID);
      const res = await request(app).get(
        `/api/external/trips/${TRIP_ID}/shares`,
      );
      expect(res.status).toBe(404);
    });
  });

  // ----- POST /shares (add) -------------------------------------------------

  describe("POST /external/trips/:tripId/shares", () => {
    it("lets the owner add an employee as VIEW", async () => {
      const res = await request(app)
        .post(`/api/external/trips/${TRIP_ID}/shares`)
        .send({ userId: EDITOR_ID, permission: "VIEW" });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true });
      expect(findCollaborator(EDITOR_ID)?.role).toBe("VIEWER");
    });

    it("maps EDIT to the EDITOR role", async () => {
      await request(app)
        .post(`/api/external/trips/${TRIP_ID}/shares`)
        .send({ userId: VIEWER_ID, permission: "EDIT" });
      expect(findCollaborator(VIEWER_ID)?.role).toBe("EDITOR");
    });

    it("re-permissions an existing collaborator instead of duplicating", async () => {
      addCollaborator(VIEWER_ID, "VIEWER");
      await request(app)
        .post(`/api/external/trips/${TRIP_ID}/shares`)
        .send({ userId: VIEWER_ID, permission: "EDIT" });

      const rows = state.store.tripCollaboratorsTable.filter(
        (r) => r.userId === VIEWER_ID,
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].role).toBe("EDITOR");
    });

    it("rejects a non-owner collaborator (403)", async () => {
      addCollaborator(EDITOR_ID, "EDITOR");
      actAs(EDITOR_ID, "ການເງິນ");
      const res = await request(app)
        .post(`/api/external/trips/${TRIP_ID}/shares`)
        .send({ userId: VIEWER_ID, permission: "VIEW" });
      expect(res.status).toBe(403);
    });

    it("rejects adding the owner themselves (400)", async () => {
      const res = await request(app)
        .post(`/api/external/trips/${TRIP_ID}/shares`)
        .send({ userId: OWNER_ID, permission: "EDIT" });
      expect(res.status).toBe(400);
    });

    it("returns 404 when the target user does not exist", async () => {
      const res = await request(app)
        .post(`/api/external/trips/${TRIP_ID}/shares`)
        .send({ userId: 999, permission: "VIEW" });
      expect(res.status).toBe(404);
    });

    it("returns 400 on an invalid permission", async () => {
      const res = await request(app)
        .post(`/api/external/trips/${TRIP_ID}/shares`)
        .send({ userId: VIEWER_ID, permission: "OWNER" });
      expect(res.status).toBe(400);
    });
  });

  // ----- PATCH /shares/:userId (change) -------------------------------------

  describe("PATCH /external/trips/:tripId/shares/:userId", () => {
    it("changes a collaborator's permission VIEW -> EDIT", async () => {
      addCollaborator(VIEWER_ID, "VIEWER");
      const res = await request(app)
        .patch(`/api/external/trips/${TRIP_ID}/shares/${VIEWER_ID}`)
        .send({ permission: "EDIT" });
      expect(res.status).toBe(200);
      expect(findCollaborator(VIEWER_ID)?.role).toBe("EDITOR");
    });

    it("rejects a non-owner (403)", async () => {
      addCollaborator(EDITOR_ID, "EDITOR");
      addCollaborator(VIEWER_ID, "VIEWER");
      actAs(EDITOR_ID, "ການເງິນ");
      const res = await request(app)
        .patch(`/api/external/trips/${TRIP_ID}/shares/${VIEWER_ID}`)
        .send({ permission: "EDIT" });
      expect(res.status).toBe(403);
    });

    it("returns 404 for a non-existent share", async () => {
      const res = await request(app)
        .patch(`/api/external/trips/${TRIP_ID}/shares/${VIEWER_ID}`)
        .send({ permission: "EDIT" });
      expect(res.status).toBe(404);
    });

    it("refuses to change the owner's access (400)", async () => {
      const res = await request(app)
        .patch(`/api/external/trips/${TRIP_ID}/shares/${OWNER_ID}`)
        .send({ permission: "VIEW" });
      expect(res.status).toBe(400);
    });
  });

  // ----- DELETE /shares/:userId (remove) ------------------------------------

  describe("DELETE /external/trips/:tripId/shares/:userId", () => {
    it("removes a collaborator", async () => {
      addCollaborator(VIEWER_ID, "VIEWER");
      const res = await request(app).delete(
        `/api/external/trips/${TRIP_ID}/shares/${VIEWER_ID}`,
      );
      expect(res.status).toBe(200);
      expect(findCollaborator(VIEWER_ID)).toBeUndefined();
    });

    it("rejects a non-owner (403)", async () => {
      addCollaborator(EDITOR_ID, "EDITOR");
      addCollaborator(VIEWER_ID, "VIEWER");
      actAs(EDITOR_ID, "ການເງິນ");
      const res = await request(app).delete(
        `/api/external/trips/${TRIP_ID}/shares/${VIEWER_ID}`,
      );
      expect(res.status).toBe(403);
      expect(findCollaborator(VIEWER_ID)).toBeDefined();
    });

    it("returns 404 for a non-existent share", async () => {
      const res = await request(app).delete(
        `/api/external/trips/${TRIP_ID}/shares/${VIEWER_ID}`,
      );
      expect(res.status).toBe(404);
    });

    it("refuses to remove the owner (400)", async () => {
      const res = await request(app).delete(
        `/api/external/trips/${TRIP_ID}/shares/${OWNER_ID}`,
      );
      expect(res.status).toBe(400);
      expect(findCollaborator(OWNER_ID)).toBeDefined();
    });
  });

  // ----- Access control: VIEW is read-only ----------------------------------

  describe("VIEW collaborators cannot mutate", () => {
    it("rejects a VIEW collaborator from recording an expense (403)", async () => {
      addCollaborator(VIEWER_ID, "VIEWER");
      actAs(VIEWER_ID);
      const res = await request(app)
        .post(`/api/external/trips/${TRIP_ID}/expenses`)
        .send({
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "LAK",
        });
      expect(res.status).toBe(403);
      expect(state.store.dailyExpensesTable).toHaveLength(0);
    });

    it("allows an EDIT collaborator to record an expense (200)", async () => {
      addCollaborator(EDITOR_ID, "EDITOR");
      actAs(EDITOR_ID, "ການເງິນ");
      const res = await request(app)
        .post(`/api/external/trips/${TRIP_ID}/expenses`)
        .send({
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "LAK",
        });
      expect(res.status).toBe(200);
      expect(state.store.dailyExpensesTable).toHaveLength(1);
    });
  });
});
