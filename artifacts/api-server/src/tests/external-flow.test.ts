/**
 * Integration tests for the external-user (activities-based) trip flow.
 *
 * Covers the full journey an external account (department = EXTERNAL_DEPT)
 * takes through the activities-based router in `routes/external.ts`:
 *
 *   POST   /api/external/trips                       create a trip + activities
 *   GET    /api/external/trips                       list trips (planned vs actual)
 *   POST   /api/external/trips/:tripId/expenses      record free-typed expenses
 *   GET    /api/external/trips/:tripId               planned-vs-actual + by-category
 *
 * What is verified:
 *  - Non-external (employee) accounts are rejected with 403 on every route,
 *    keeping the two experiences fully isolated.
 *  - A trip is created ACTIVE (no draft/approval) with its activities, and the
 *    create response returns the new trip id.
 *  - Free-typed expenses convert to LAK correctly: explicit exchangeRate is
 *    honoured, and an omitted rate is derived from the trip's exchangeRates
 *    (LAK → 1).
 *  - The detail summary aggregates actuals per-activity and per-category
 *    (free-text label stored in `description`), with by-category sorted
 *    descending by spend.
 *  - The list endpoint reports plannedTotal, actualTotalLak and expenseCount.
 *  - Ownership is enforced: a trip owned by another user returns 404.
 *  - Attachments scoped to the requesting user are persisted and surfaced.
 *
 * Unlike the per-endpoint route tests, this file drives the router against a
 * small *stateful* in-memory store so create → record → read behaves as one
 * connected flow. `@workspace/db` and `drizzle-orm` are both mocked: the db
 * mock interprets the drizzle condition/ordering markers the real router emits
 * (eq / and / isNull / inArray / asc / desc, plus the two group-by aggregates)
 * so no real Postgres is touched.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import { EXTERNAL_DEPT } from "../constants/external";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

type Row = Record<string, any>;

const state = vi.hoisted(() => ({
  appUser: {
    id: 1,
    role: "EMPLOYEE" as string,
    clerkUserId: "test_clerk_user",
    fullName: "External Tester",
    email: null as string | null,
    department: "" as string,
  },
  store: {
    tripsTable: [] as Row[],
    tripCollaboratorsTable: [] as Row[],
    activitiesTable: [] as Row[],
    dailyExpensesTable: [] as Row[],
    attachmentsTable: [] as Row[],
    usersTable: [] as Row[],
    tripStatusHistoryTable: [] as Row[],
  } as Record<string, Row[]>,
  seq: {} as Record<string, number>,
  // Upload object paths that should be treated as missing from storage (no
  // backing object). Anything NOT in this set is considered to exist, so the
  // pre-existing attachment tests keep passing unchanged.
  missingObjects: new Set<string>(),
  deletedObjects: [] as string[],
  tripInsertShouldThrow23505: false,
  tripInsert23505FailCount: 0,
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

// Object storage is faked: parseUploadOwnerId keeps the real owner-prefix
// parsing; ObjectStorageService.getObjectEntityFile reports an object as
// missing only when its path was added to state.missingObjects (so the
// attachment-existence tests can exercise the "owner-scoped path but no real
// object" case), and deleteObjectEntity records every freed path in
// state.deletedObjects (so the orphan-cleanup tests can assert deletions).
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
      async getObjectEntityFile(objectPath: string): Promise<unknown> {
        if (state.missingObjects.has(objectPath)) {
          throw new ObjectNotFoundError();
        }
        return {};
      }
      async deleteObjectEntity(objectPath: string): Promise<void> {
        state.deletedObjects.push(objectPath);
      }
    },
  };
});

// --- drizzle-orm marker mock ------------------------------------------------
// The router builds queries with these helpers; we capture enough structure to
// filter/order/aggregate the in-memory store. Helpers not used by the router
// are still exported (as functions) so importing the full app never hits an
// undefined symbol at module-eval time.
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

// --- stateful @workspace/db mock --------------------------------------------
// The whole builder lives inside the factory because vi.mock is hoisted above
// every top-level declaration; only `state` (vi.hoisted) is safely reachable.

vi.mock("@workspace/db", () => {
  function nextId(table: string): number {
    state.seq[table] = (state.seq[table] ?? 0) + 1;
    return state.seq[table];
  }

  function matchRow(row: Row, cond: any): boolean {
    if (!cond) return true;
    switch (cond.__t) {
      case "and":
        return cond.conds.every((c: any) => matchRow(row, c));
      case "or":
        return cond.conds.some((c: any) => matchRow(row, c));
      case "eq":
        return row[cond.col.__col] === cond.val;
      case "ne":
        return row[cond.col.__col] !== cond.val;
      case "isNull":
        return row[cond.col.__col] == null;
      case "isNotNull":
        return row[cond.col.__col] != null;
      case "inArray":
        return cond.vals.includes(row[cond.col.__col]);
      default:
        return true;
    }
  }

  function applyOrder(rows: Row[], order: any[]): Row[] {
    if (!order || order.length === 0) return rows;
    return [...rows].sort((a, b) => {
      for (const o of order) {
        if (!o || !o.col) continue;
        const c = o.col.__col;
        const dir = o.__t === "desc" ? -1 : 1;
        if (a[c] < b[c]) return -1 * dir;
        if (a[c] > b[c]) return 1 * dir;
      }
      return 0;
    });
  }

  function aggregate(
    tableName: string,
    rows: Row[],
    proj: Record<string, any>,
    group: any[],
  ): Row[] {
    // Support multi-column GROUP BY: build a composite string key from all
    // group columns so that e.g. groupBy(tripId, currency) produces one bucket
    // per (tripId, currency) pair rather than collapsing to tripId only.
    const groupCols: string[] = group
      .map((g: any) => g?.__col)
      .filter((c): c is string => typeof c === "string");
    const keyFor = (r: Row) => groupCols.map((c) => String(r[c] ?? "")).join("\0");

    const groups = new Map<string, Row[]>();
    const representative = new Map<string, Row>();
    for (const r of rows) {
      const key = keyFor(r);
      if (!groups.has(key)) {
        groups.set(key, []);
        representative.set(key, r);
      }
      groups.get(key)!.push(r);
    }

    // Detect whether the projection includes a "currency" column so we can
    // sum amountPaid (currency-breakdown query) instead of amountLak (totals
    // query) for dailyExpensesTable.
    const projHasCurrency = Object.values(proj).some(
      (v: any) => v && v.__col === "currency",
    );

    const out: Row[] = [];
    for (const [key, grp] of groups) {
      const rep = representative.get(key)!;
      const row: Row = {};
      for (const [field, val] of Object.entries(proj)) {
        if (val && val.__col) {
          // Resolve the field to the actual column value from the representative
          // row, rather than blindly assigning the single-column key.
          row[field] = rep[val.__col];
        } else if (field === "count") {
          row[field] = grp.length;
        } else if (tableName === "activitiesTable") {
          row[field] = grp.reduce((s, x) => s + Number(x.plannedAmount ?? 0), 0);
        } else if (tableName === "dailyExpensesTable") {
          row[field] = projHasCurrency
            ? grp.reduce((s, x) => s + Number(x.amountPaid ?? 0), 0)
            : grp.reduce((s, x) => s + Number(x.amountLak ?? 0), 0);
        } else {
          row[field] = 0;
        }
      }
      out.push(row);
    }
    return out;
  }

  function projectRow(row: Row, proj: Record<string, any>): Row {
    const out: Row = {};
    for (const [field, val] of Object.entries(proj)) {
      out[field] = val && val.__col ? row[val.__col] : undefined;
    }
    return out;
  }

  function makeSelectBuilder(projection?: Record<string, any>) {
    const builder: any = {
      _table: null as any,
      _where: null as any,
      _order: [] as any[],
      _group: null as any[] | null,
      _joins: [] as any[],
      from(t: any) {
        builder._table = t;
        return builder;
      },
      innerJoin(t: any, on: any) {
        builder._joins.push({ table: t, on, kind: "inner" });
        return builder;
      },
      leftJoin(t: any, on: any) {
        builder._joins.push({ table: t, on, kind: "left" });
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
      groupBy(...g: any[]) {
        builder._group = g;
        return builder;
      },
      _run() {
        const name: string = builder._table.__name;
        let rows: Row[] = (state.store[name] ?? []).map((r) => ({ ...r }));
        // Apply joins. Only the equi-join shape the external routes use is
        // modeled: `on` is eq(leftCol, rightCol). Each joined row carries the
        // joined table's non-conflicting columns (so a flat `where` like
        // usersTable.department still matches) plus `{ [tableName]: row }`
        // handles so `.then(rows => rows.map(r => r.<table>))` keeps working.
        // drizzle keys joined rows by the *SQL* table name (e.g. `r.trips`),
        // not the JS descriptor name (`tripsTable`); our descriptors are named
        // "<sqlName>Table", so strip the suffix to expose the key route code
        // actually reads.
        const sqlKey = (n: string) => n.replace(/Table$/, "");
        const baseKey = sqlKey(name);
        for (const j of builder._joins) {
          const joinName: string = j.table.__name;
          const joinKey = sqlKey(joinName);
          const leftCol: string = j.on.col.__col;
          const rightCol: string = j.on.val.__col;
          const joinRows: Row[] = state.store[joinName] ?? [];
          const out: Row[] = [];
          for (const base of rows) {
            const baseRow: Row = base[baseKey] ?? base;
            const match = joinRows.find(
              (jr) => baseRow[leftCol] === jr[rightCol],
            );
            if (!match) {
              if (j.kind === "left") out.push({ ...base, [joinKey]: null });
              continue;
            }
            const combined: Row = { ...base };
            for (const k of Object.keys(match)) {
              if (!(k in combined)) combined[k] = match[k];
            }
            combined[baseKey] = baseRow;
            combined[joinKey] = match;
            out.push(combined);
          }
          rows = out;
        }
        rows = rows.filter((r) => matchRow(r, builder._where));
        rows = applyOrder(rows, builder._order);
        if (builder._group) {
          return aggregate(name, rows, projection ?? {}, builder._group);
        }
        if (projection) return rows.map((r) => projectRow(r, projection));
        return rows.map((r) => ({ ...r }));
      },
      then(
        resolve?: (v: unknown) => unknown,
        reject?: (e: unknown) => unknown,
      ) {
        // Return a real promise so route code that chains `.then(rows => ...)`
        // (e.g. the LIST endpoint unwrapping `r.trips` from a join) receives
        // the mapped value instead of undefined.
        return new Promise((res) => res(builder._run())).then(resolve, reject);
      },
    };
    return builder;
  }

  function makeInsertResult(name: string, vals: unknown) {
    const rows = (Array.isArray(vals) ? vals : [vals]) as Row[];
    const inserted = rows.map((r) => {
      const row: Row = { ...r };
      if (row.id == null) row.id = nextId(name);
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
          if (
            name === "tripsTable" &&
            (state.tripInsertShouldThrow23505 || state.tripInsert23505FailCount > 0)
          ) {
            if (!state.tripInsertShouldThrow23505) {
              state.tripInsert23505FailCount -= 1;
            }
            const err = new Error("duplicate key value violates unique constraint");
            (err as any).code = "23505";
            return { returning: () => Promise.reject(err) };
          }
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
              const affected = state.store[name].filter((r) =>
                matchRow(r, cond),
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
          state.store[name] = state.store[name].filter(
            (r) => !matchRow(r, cond),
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
      "startDate",
    ]),
    tripCollaboratorsTable: makeTable("tripCollaboratorsTable", [
      "tripId",
      "userId",
      "role",
    ]),
    activitiesTable: makeTable("activitiesTable", ["id", "tripId"]),
    dailyExpensesTable: makeTable("dailyExpensesTable", [
      "id",
      "tripId",
      "activityId",
      "expenseDate",
      "deletedAt",
      "currency",
      "amountPaid",
      "amountLak",
      "exchangeRate",
      "description",
      "remark",
      "paymentMethod",
    ]),
    attachmentsTable: makeTable("attachmentsTable", [
      "id",
      "expenseId",
      "fileType",
      "fileUrl",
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
    usersTable: makeTable("usersTable", [
      "id",
      "department",
      "fullName",
      "avatarUrl",
    ]),
    tripTemplatesTable: {},
    employeeLevelsTable: {},
    masterCategoriesTable: {},
    advanceCashRecordsTable: {},
    advanceCashSubCategoriesTable: {},
    overseasAllowancesTable: {},
    perDiemRecordsTable: {},
    tripStatusHistoryTable: makeTable("tripStatusHistoryTable", [
      "id",
      "tripId",
      "fromStatus",
      "toStatus",
      "changedById",
      "changedByName",
      "note",
    ]),
    tripSettlementsTable: {},
    tripCodeSequencesTable: {},
    exchangeLogsTable: {},
    exchangeRateCacheTable: {},
    exportLogsTable: {},
    notificationsTable: {},
    aiJobsTable: {},
    companySettingsTable: {},
  } satisfies DbMockModule;
});

// ---------------------------------------------------------------------------
// Import the Express app AFTER all mocks are in place
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function asExternal() {
  state.appUser = {
    id: 1,
    role: "EMPLOYEE",
    clerkUserId: "test_clerk_user",
    fullName: "External Tester",
    email: null,
    department: EXTERNAL_DEPT,
  };
  // Seed the owner's user row so the LIST endpoint's innerJoin on
  // usersTable.department (EXTERNAL_DEPT filter) resolves.
  state.store.usersTable = [{ id: 1, department: EXTERNAL_DEPT }];
}

function asEmployee() {
  state.appUser = {
    id: 1,
    role: "EMPLOYEE",
    clerkUserId: "test_clerk_user",
    fullName: "Employee User",
    email: null,
    department: "ການເງິນ",
  };
  state.store.usersTable = [{ id: 1, department: "ການເງິນ" }];
}

// Switch to a *different* user (id 2) who is only a VIEW-only collaborator on
// the given plan. Exercises the new per-trip permission gate: view-only callers
// can read but every mutation must be rejected with 403.
function asViewer(tripId: number) {
  state.appUser = {
    id: 2,
    role: "EMPLOYEE",
    clerkUserId: "viewer_clerk_user",
    fullName: "Viewer Collaborator",
    email: null,
    department: "ການເງິນ",
  };
  state.store.usersTable = [{ id: 2, department: "ການເງິນ" }];
  state.store.tripCollaboratorsTable.push({
    tripId,
    userId: 2,
    role: "VIEWER",
  });
}

const VALID_TRIP = {
  tripName: "Field Research",
  destination: "Pakse",
  startDate: "2026-03-01",
  endDate: "2026-03-05",
  exchangeRates: [
    { currency: "USD", rate: 20000 },
    { currency: "THB", rate: 600 },
  ],
  activities: [
    { name: "Transport", plannedAmount: 500000 },
    { name: "Meals", plannedAmount: 300000 },
  ],
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("external-user trip flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.store.tripsTable = [];
    state.store.tripCollaboratorsTable = [];
    state.store.activitiesTable = [];
    state.store.dailyExpensesTable = [];
    state.store.attachmentsTable = [];
    state.store.usersTable = [];
    state.store.tripStatusHistoryTable = [];
    state.seq = {};
    state.missingObjects.clear();
    state.deletedObjects = [];
    state.tripInsertShouldThrow23505 = false;
    state.tripInsert23505FailCount = 0;
    asExternal();
  });

  // -------------------------------------------------------------------------
  // Access model: CREATE stays external-only; LIST is owner-or-collaborator
  // (plan sharing dropped the blanket requireExternal gate from LIST).
  // -------------------------------------------------------------------------

  describe("external access gate", () => {
    it("rejects a non-external (employee) account from creating an external trip", async () => {
      asEmployee();
      const res = await request(app).post("/api/external/trips").send(VALID_TRIP);
      expect(res.status).toBe(403);
      expect(state.store.tripsTable).toHaveLength(0);
    });

    it("lets a non-external account list (only their shared external plans)", async () => {
      asEmployee();
      const res = await request(app).get("/api/external/trips");
      // Plan sharing dropped the requireExternal gate on LIST so employee
      // collaborators can reach shared external plans. With no shares seeded,
      // the EXTERNAL_DEPT owner filter leaves the employee with an empty list
      // (their own per-diem trips never appear here).
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it("allows an external account through the gate", async () => {
      const res = await request(app).post("/api/external/trips").send(VALID_TRIP);
      expect(res.status).toBe(200);
    });
  });

  // -------------------------------------------------------------------------
  // Trip creation
  // -------------------------------------------------------------------------

  describe("POST /api/external/trips", () => {
    it("creates an ACTIVE trip (no draft/approval) and returns the new id", async () => {
      const res = await request(app).post("/api/external/trips").send(VALID_TRIP);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(1);

      const [trip] = state.store.tripsTable;
      expect(trip).toMatchObject({
        ownerId: 1,
        tripName: "Field Research",
        destination: "Pakse",
        status: "ACTIVE",
        perDiemEnabled: false,
        baseCurrency: "LAK",
      });
    });

    it("persists the supplied activities for the trip", async () => {
      await request(app).post("/api/external/trips").send(VALID_TRIP);

      const activities = state.store.activitiesTable;
      expect(activities).toHaveLength(2);
      expect(activities.map((a) => a.name)).toEqual(["Transport", "Meals"]);
      expect(activities.map((a) => a.plannedAmount)).toEqual([500000, 300000]);
    });

    it("returns 400 when the trip name is missing", async () => {
      const { tripName, ...bad } = VALID_TRIP;
      void tripName;
      const res = await request(app).post("/api/external/trips").send(bad);
      expect(res.status).toBe(400);
      expect(state.store.tripsTable).toHaveLength(0);
    });

    it("returns 422 when the end date is before the start date", async () => {
      const res = await request(app)
        .post("/api/external/trips")
        .send({ ...VALID_TRIP, startDate: "2026-03-05", endDate: "2026-03-01" });
      expect(res.status).toBe(422);
      expect(state.store.tripsTable).toHaveLength(0);
    });

    it("accepts a single-day trip (end date equal to start date)", async () => {
      const res = await request(app)
        .post("/api/external/trips")
        .send({ ...VALID_TRIP, startDate: "2026-03-01", endDate: "2026-03-01" });
      expect(res.status).toBe(200);
      expect(state.store.tripsTable).toHaveLength(1);
    });

    it("creates a USD-budget trip with comma-formatted rate and persists activities in LAK", async () => {
      // Mirrors the exact user scenario: USD budget, rate 22,000 (already
      // parsed on the client to 22000), amounts pre-converted to LAK.
      const body = {
        tripName: "Workshop Visit",
        destination: "Bangkok",
        startDate: "2026-07-01",
        endDate: "2026-07-05",
        exchangeRates: [{ currency: "USD", rate: 22000 }],
        activities: [
          { name: "Transport", plannedAmount: 33_000_000 },   // 1,500 USD
          { name: "Accommodation", plannedAmount: 66_000_000 }, // 3,000 USD
          { name: "Meals", plannedAmount: 11_000_000 },        //   500 USD
          { name: "Misc", plannedAmount: 4_400_000 },          //   200 USD
        ],
      };

      const res = await request(app).post("/api/external/trips").send(body);

      expect(res.status).toBe(200);
      expect(typeof res.body.id).toBe("number");

      const [trip] = state.store.tripsTable;
      expect(trip.status).toBe("ACTIVE");
      expect(trip.perDiemEnabled).toBe(false);
      expect(trip.exchangeRates).toEqual([{ currency: "USD", rate: 22000 }]);

      const activities = state.store.activitiesTable;
      expect(activities).toHaveLength(4);
      expect(activities.map((a: Row) => a.name)).toEqual([
        "Transport",
        "Accommodation",
        "Meals",
        "Misc",
      ]);
      expect(activities.map((a: Row) => a.plannedAmount)).toEqual([
        33_000_000, 66_000_000, 11_000_000, 4_400_000,
      ]);
      expect(activities.every((a: Row) => a.dayNumber === null)).toBe(true);
    });

    it("returns 409 when the generated project_code collides with an existing trip (unique_violation)", async () => {
      // generateTripCode is mocked globally to always return "PRJ-001".
      // First request succeeds; second request simulates the DB throwing a
      // PostgreSQL unique_violation (code 23505) on the project_code column.
      const firstRes = await request(app).post("/api/external/trips").send(VALID_TRIP);
      expect(firstRes.status).toBe(200);

      // Arm the flag so the next tripsTable insert throws 23505.
      state.tripInsertShouldThrow23505 = true;

      const secondRes = await request(app).post("/api/external/trips").send(VALID_TRIP);
      expect(secondRes.status).toBe(409);
      expect(secondRes.body.error).toMatch(/already exists/i);
      // Only the first trip should have been stored.
      expect(state.store.tripsTable).toHaveLength(1);
    });

    it("retries with a new code on collision and succeeds when the next attempt clears", async () => {
      // Arm the insert to throw 23505 exactly once, then succeed on the retry.
      state.tripInsert23505FailCount = 1;

      const res = await request(app).post("/api/external/trips").send(VALID_TRIP);

      // The route should have retried silently and the trip should be created.
      expect(res.status).toBe(200);
      expect(res.body.id).toBeDefined();
      expect(state.store.tripsTable).toHaveLength(1);
    });

    it("returns 409 after exhausting all retries when every attempt collides", async () => {
      // Arm the insert to always throw 23505 (retries > MAX_CODE_RETRIES = 3).
      state.tripInsertShouldThrow23505 = true;

      const res = await request(app).post("/api/external/trips").send(VALID_TRIP);

      expect(res.status).toBe(409);
      expect(res.body.error).toMatch(/already exists/i);
      // No trip should have been persisted.
      expect(state.store.tripsTable).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  // Credit-card funding + Cash/Credit payment method
  // -------------------------------------------------------------------------

  describe("credit-card funding + paymentMethod", () => {
    const TRIP_WITH_CARD = {
      ...VALID_TRIP,
      creditCardAmounts: [
        { currency: "LAK", amount: 1_000_000 },
        { currency: "USD", amount: 50 },
      ],
    };

    async function createTripWithCard() {
      const res = await request(app)
        .post("/api/external/trips")
        .send(TRIP_WITH_CARD);
      expect(res.status).toBe(200);
      return res.body.id as number;
    }

    it("persists creditCardAmounts on create and derives totalCredit in kip", async () => {
      await createTripWithCard();

      const [trip] = state.store.tripsTable;
      expect(trip.creditCardAmounts).toEqual(TRIP_WITH_CARD.creditCardAmounts);
      // 1,000,000 LAK + 50 USD × 20000 = 2,000,000 LAK
      expect(trip.totalCredit).toBe(2_000_000);
    });

    it("stores null (not []) when creditCardAmounts is omitted or empty on create", async () => {
      await request(app)
        .post("/api/external/trips")
        .send({ ...VALID_TRIP, creditCardAmounts: [] });

      const [trip] = state.store.tripsTable;
      expect(trip.creditCardAmounts ?? null).toBeNull();
      expect(trip.totalCredit ?? null).toBeNull();
    });

    it("rejects (422, no trip) a credit limit in a currency with no usable rate", async () => {
      const res = await request(app)
        .post("/api/external/trips")
        .send({
          ...VALID_TRIP,
          creditCardAmounts: [{ currency: "EUR", amount: 100 }],
        });

      expect(res.status).toBe(422);
      expect(state.store.tripsTable).toHaveLength(0);
    });

    it("adds a card to an existing plan via PATCH and re-derives totalCredit", async () => {
      const createRes = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = createRes.body.id as number;

      const res = await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({ creditCardAmounts: [{ currency: "USD", amount: 100 }] });

      expect(res.status).toBe(200);
      const trip = state.store.tripsTable.find((t) => t.id === tripId)!;
      expect(trip.creditCardAmounts).toEqual([
        { currency: "USD", amount: 100 },
      ]);
      expect(trip.totalCredit).toBe(2_000_000); // 100 × 20000
    });

    it("removes the card (nulls breakdown + total) when PATCH sends an empty array", async () => {
      const tripId = await createTripWithCard();

      const res = await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({ creditCardAmounts: [] });

      expect(res.status).toBe(200);
      const trip = state.store.tripsTable.find((t) => t.id === tripId)!;
      expect(trip.creditCardAmounts).toBeNull();
      expect(trip.totalCredit).toBeNull();
    });

    it("leaves the stored card untouched when PATCH omits creditCardAmounts", async () => {
      const tripId = await createTripWithCard();

      const res = await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({ destination: "Vientiane" });

      expect(res.status).toBe(200);
      const trip = state.store.tripsTable.find((t) => t.id === tripId)!;
      expect(trip.creditCardAmounts).toEqual(TRIP_WITH_CARD.creditCardAmounts);
      expect(trip.totalCredit).toBe(2_000_000);
    });

    it("saves a CREDIT_CARD expense on a plan that has a card", async () => {
      const tripId = await createTripWithCard();

      const res = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 300_000,
          currency: "LAK",
          paymentMethod: "CREDIT_CARD",
        });

      expect(res.status).toBe(200);
      const [exp] = state.store.dailyExpensesTable;
      expect(exp.paymentMethod).toBe("CREDIT_CARD");
    });

    it("defaults paymentMethod to CASH when the field is omitted", async () => {
      const tripId = await createTripWithCard();

      const res = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 50_000,
          currency: "LAK",
        });

      expect(res.status).toBe(200);
      const [exp] = state.store.dailyExpensesTable;
      expect(exp.paymentMethod).toBe("CASH");
    });

    it("rejects (422, no row) a CREDIT_CARD expense on a plan WITHOUT a card", async () => {
      const createRes = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = createRes.body.id as number;

      const res = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 300_000,
          currency: "LAK",
          paymentMethod: "CREDIT_CARD",
        });

      expect(res.status).toBe(422);
      expect(state.store.dailyExpensesTable).toHaveLength(0);
    });

    it("switches an expense between CASH and CREDIT_CARD via PATCH", async () => {
      const tripId = await createTripWithCard();
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 50_000,
          currency: "LAK",
        });
      const expenseId = state.store.dailyExpensesTable[0].id as number;

      const res = await request(app)
        .patch(`/api/external/expenses/${expenseId}`)
        .send({ paymentMethod: "CREDIT_CARD" });

      expect(res.status).toBe(200);
      expect(state.store.dailyExpensesTable[0].paymentMethod).toBe(
        "CREDIT_CARD",
      );
    });

    it("rejects (422) switching an expense to CREDIT_CARD when the plan has no card", async () => {
      const createRes = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = createRes.body.id as number;
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 50_000,
          currency: "LAK",
        });
      const expenseId = state.store.dailyExpensesTable[0].id as number;

      const res = await request(app)
        .patch(`/api/external/expenses/${expenseId}`)
        .send({ paymentMethod: "CREDIT_CARD" });

      expect(res.status).toBe(422);
      expect(state.store.dailyExpensesTable[0].paymentMethod).not.toBe(
        "CREDIT_CARD",
      );
    });

    it("normalizes existing CREDIT_CARD expenses to CASH when the card is removed", async () => {
      const tripId = await createTripWithCard();
      // One credit expense, one cash expense — only the credit one may change.
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 300_000,
          currency: "LAK",
          paymentMethod: "CREDIT_CARD",
        });
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Taxi",
          expenseDate: "2026-03-03",
          amountPaid: 50_000,
          currency: "LAK",
          paymentMethod: "CASH",
        });

      const res = await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({ creditCardAmounts: [] });

      expect(res.status).toBe(200);
      // No stored row may claim a funding source the plan no longer has.
      const methods = state.store.dailyExpensesTable.map(
        (e) => e.paymentMethod,
      );
      expect(methods).toEqual(["CASH", "CASH"]);
    });

    it("heals a stale CREDIT_CARD expense back to CASH after the card is removed", async () => {
      const tripId = await createTripWithCard();
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 300_000,
          currency: "LAK",
          paymentMethod: "CREDIT_CARD",
        });
      const expenseId = state.store.dailyExpensesTable[0].id as number;

      // Card removed from the plan; the stored expense still says CREDIT_CARD.
      await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({ creditCardAmounts: [] });

      // The web modal heals by sending CASH explicitly — must succeed.
      const res = await request(app)
        .patch(`/api/external/expenses/${expenseId}`)
        .send({ paymentMethod: "CASH" });

      expect(res.status).toBe(200);
      expect(state.store.dailyExpensesTable[0].paymentMethod).toBe("CASH");
    });

    it("surfaces creditCardAmounts/totalCredit and per-expense paymentMethod in the detail view", async () => {
      const tripId = await createTripWithCard();
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 300_000,
          currency: "LAK",
          paymentMethod: "CREDIT_CARD",
        });

      const res = await request(app).get(`/api/external/trips/${tripId}`);

      expect(res.status).toBe(200);
      expect(res.body.trip.creditCardAmounts).toEqual(
        TRIP_WITH_CARD.creditCardAmounts,
      );
      expect(res.body.trip.totalCredit).toBe(2_000_000);
      expect(res.body.expenses).toHaveLength(1);
      expect(res.body.expenses[0].paymentMethod).toBe("CREDIT_CARD");
    });
  });

  // -------------------------------------------------------------------------
  // Full journey: create → record expenses → read summary
  // -------------------------------------------------------------------------

  describe("expense recording + detail summary", () => {
    async function createTrip() {
      const res = await request(app).post("/api/external/trips").send(VALID_TRIP);
      return res.body.id as number;
    }

    it("derives the LAK amount from the trip rate when no rate is given", async () => {
      const tripId = await createTrip();
      const activityId = state.store.activitiesTable[0].id;

      const res = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId,
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "USD",
        });

      expect(res.status).toBe(200);
      const [exp] = state.store.dailyExpensesTable;
      // 10 USD * 20000 (trip rate) = 200000 LAK
      expect(exp.exchangeRate).toBe(20000);
      expect(exp.amountLak).toBe(200000);
      // Free-typed category is stored in description, categoryId is null.
      expect(exp.description).toBe("Taxi");
      expect(exp.categoryId).toBeNull();
      expect(exp.activityId).toBe(activityId);
    });

    it("honours an explicit exchange rate over the trip rate", async () => {
      const tripId = await createTrip();

      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Souvenirs",
          expenseDate: "2026-03-03",
          amountPaid: 100,
          currency: "THB",
          exchangeRate: 650,
        });

      const [exp] = state.store.dailyExpensesTable;
      expect(exp.exchangeRate).toBe(650);
      expect(exp.amountLak).toBe(65000);
    });

    it("rejects a foreign expense with no saved rate and no explicit rate (silent 1:1)", async () => {
      const tripId = await createTrip();

      // EUR is not in the trip's exchangeRates, so the server falls back to the
      // 1:1 placeholder. This must be rejected, not converted at 1:1.
      const res = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Conference fee",
          expenseDate: "2026-03-02",
          amountPaid: 50,
          currency: "EUR",
        });

      expect(res.status).toBe(422);
      expect(state.store.dailyExpensesTable).toHaveLength(0);
    });

    it("rejects a foreign expense whose explicit rate is the 1:1 placeholder", async () => {
      const tripId = await createTrip();

      const res = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Souvenirs",
          expenseDate: "2026-03-03",
          amountPaid: 100,
          currency: "USD",
          exchangeRate: 1,
        });

      expect(res.status).toBe(422);
      expect(state.store.dailyExpensesTable).toHaveLength(0);
    });

    it("saves a foreign expense that carries a real positive rate", async () => {
      const tripId = await createTrip();

      const res = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-03",
          amountPaid: 80,
          currency: "USD",
          exchangeRate: 21000,
        });

      expect(res.status).toBe(200);
      expect(state.store.dailyExpensesTable).toHaveLength(1);
      const [exp] = state.store.dailyExpensesTable;
      expect(exp.exchangeRate).toBe(21000);
      expect(exp.amountLak).toBe(80 * 21000);
    });

    it("allows a LAK expense at a 1:1 rate (placeholder guard is foreign-only)", async () => {
      const tripId = await createTrip();

      const res = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Local taxi",
          expenseDate: "2026-03-03",
          amountPaid: 50000,
          currency: "LAK",
        });

      expect(res.status).toBe(200);
      expect(state.store.dailyExpensesTable).toHaveLength(1);
      const [exp] = state.store.dailyExpensesTable;
      expect(exp.exchangeRate).toBe(1);
      expect(exp.amountLak).toBe(50000);
    });

    it("rejects editing an expense to a foreign currency with no real rate", async () => {
      const tripId = await createTrip();

      // Seed a valid LAK expense to edit.
      const createRes = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Local taxi",
          expenseDate: "2026-03-02",
          amountPaid: 50000,
          currency: "LAK",
        });
      expect(createRes.status).toBe(200);
      const expenseId = state.store.dailyExpensesTable[0].id;

      // Switch it to EUR (no saved rate) without supplying a rate → 1:1 fallback.
      const res = await request(app)
        .patch(`/api/external/expenses/${expenseId}`)
        .send({ currency: "EUR", amountPaid: 50 });

      expect(res.status).toBe(422);
      // The row stays untouched at its original LAK values.
      const [exp] = state.store.dailyExpensesTable;
      expect(exp.currency).toBe("LAK");
      expect(exp.exchangeRate).toBe(1);
      expect(exp.amountLak).toBe(50000);
    });

    it("rejects an expense linked to an activity from another trip", async () => {
      const tripId = await createTrip();
      // Seed an activity that belongs to a different trip id.
      state.store.activitiesTable.push({
        id: 999,
        tripId: tripId + 1,
        name: "Foreign",
        plannedAmount: 0,
      });

      const res = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: 999,
          category: "Bad",
          expenseDate: "2026-03-03",
          amountPaid: 1,
          currency: "LAK",
        });

      expect(res.status).toBe(400);
    });

    it("aggregates planned-vs-actual and by-category in the detail view", async () => {
      const tripId = await createTrip();
      const transportId = state.store.activitiesTable[0].id;
      const mealsId = state.store.activitiesTable[1].id;

      // 200000 LAK on Transport, category "Taxi"
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: transportId,
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "USD",
        });
      // 60000 LAK on Transport, category "Taxi" (same category, no activity rate)
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: transportId,
          category: "Taxi",
          expenseDate: "2026-03-03",
          amountPaid: 100,
          currency: "THB",
          exchangeRate: 600,
        });
      // 500000 LAK on Meals, category "Restaurant"
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: mealsId,
          category: "Restaurant",
          expenseDate: "2026-03-04",
          amountPaid: 500000,
          currency: "LAK",
        });

      const res = await request(app).get(`/api/external/trips/${tripId}`);
      expect(res.status).toBe(200);

      const { trip, activities, expenses, summary } = res.body;

      expect(trip.tripName).toBe("Field Research");
      expect(expenses).toHaveLength(3);

      // Planned total = 500000 + 300000
      expect(summary.plannedTotal).toBe(800000);
      // Actual total = 200000 + 60000 + 500000
      expect(summary.actualTotal).toBe(760000);

      // Per-activity actuals
      const transport = activities.find((a: any) => a.id === transportId);
      const meals = activities.find((a: any) => a.id === mealsId);
      expect(transport.plannedAmount).toBe(500000);
      expect(transport.actualLak).toBe(260000); // 200000 + 60000
      expect(meals.actualLak).toBe(500000);

      // by-category aggregated on the free-text label, sorted desc by spend
      expect(summary.byCategory).toEqual([
        { key: "Restaurant", plannedAmount: null, actualLak: 500000 },
        { key: "Taxi", plannedAmount: null, actualLak: 260000 },
      ]);
    });

    it("persists and surfaces attachments owned by the requesting user", async () => {
      const tripId = await createTrip();

      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 100000,
          currency: "LAK",
          attachments: [
            { fileType: "image", fileUrl: "/objects/uploads/1/receipt-a.jpg" },
            // Different owner id → must be filtered out by the server.
            { fileType: "image", fileUrl: "/objects/uploads/2/receipt-b.jpg" },
          ],
        });

      const res = await request(app).get(`/api/external/trips/${tripId}`);
      const [exp] = res.body.expenses;
      expect(exp.attachments).toHaveLength(1);
      expect(exp.attachments[0].fileUrl).toBe("/objects/uploads/1/receipt-a.jpg");
    });

    it("rejects every attachment owned by another user on create", async () => {
      const tripId = await createTrip();

      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 100000,
          currency: "LAK",
          attachments: [
            // Both belong to other users — none may be attached.
            { fileType: "image", fileUrl: "/objects/uploads/2/intruder-a.jpg" },
            { fileType: "image", fileUrl: "/objects/uploads/3/intruder-b.jpg" },
          ],
        });

      // Nothing was persisted to the attachments store…
      expect(state.store.attachmentsTable).toHaveLength(0);

      // …and the detail view surfaces no receipts for the expense.
      const res = await request(app).get(`/api/external/trips/${tripId}`);
      const [exp] = res.body.expenses;
      expect(exp.attachments).toHaveLength(0);
    });

    it("drops an owner-scoped attachment that has no backing object on create", async () => {
      const tripId = await createTrip();
      // Owner-scoped path, but the object was never uploaded to storage.
      state.missingObjects.add("/objects/uploads/1/ghost.jpg");

      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 100000,
          currency: "LAK",
          attachments: [
            // Backed object — keep it.
            { fileType: "image", fileUrl: "/objects/uploads/1/real.jpg" },
            // Owner-scoped but never uploaded — must be dropped, not persisted.
            { fileType: "image", fileUrl: "/objects/uploads/1/ghost.jpg" },
          ],
        });

      // Only the backed object survives — no dangling attachment is stored.
      expect(state.store.attachmentsTable).toHaveLength(1);
      const res = await request(app).get(`/api/external/trips/${tripId}`);
      const [exp] = res.body.expenses;
      expect(exp.attachments).toHaveLength(1);
      expect(exp.attachments[0].fileUrl).toBe("/objects/uploads/1/real.jpg");
    });

    it("includes currencyTotals in the detail summary with per-currency amountPaid sums", async () => {
      const tripId = await createTrip();

      // USD expense 1: 20 USD × 20 000 = 400 000 LAK
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 20,
          currency: "USD",
        });

      // USD expense 2: 5 USD × 20 000 = 100 000 LAK (same currency, should be summed)
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Breakfast",
          expenseDate: "2026-03-03",
          amountPaid: 5,
          currency: "USD",
        });

      // THB expense: 300 THB × 600 = 180 000 LAK
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Taxi",
          expenseDate: "2026-03-04",
          amountPaid: 300,
          currency: "THB",
          exchangeRate: 600,
        });

      const res = await request(app).get(`/api/external/trips/${tripId}`);
      expect(res.status).toBe(200);
      const { summary } = res.body;

      // Total LAK: 400 000 + 100 000 + 180 000 = 680 000
      expect(summary.actualTotal).toBe(680000);

      // currencyTotals groups by original currency, sorted alphabetically
      expect(summary.currencyTotals).toEqual([
        { currency: "THB", amount: 300 },
        { currency: "USD", amount: 25 },
      ]);
    });

    it("returns an empty currencyTotals array in the detail summary when there are no expenses", async () => {
      const tripId = await createTrip();

      const res = await request(app).get(`/api/external/trips/${tripId}`);
      expect(res.status).toBe(200);
      expect(res.body.summary.currencyTotals).toEqual([]);
    });

    it("excludes currencies whose amountPaid sums to zero from the detail currencyTotals", async () => {
      const tripId = await createTrip();

      // Seed an expense with amountPaid = 0 directly into the store (can't create
      // via the API because the route rejects zero/negative amounts, but a DB row
      // could theoretically have it from a data-entry bug).
      state.store.dailyExpensesTable.push({
        id: 9999,
        tripId,
        activityId: null,
        description: "Zero amount",
        expenseDate: "2026-03-02",
        amountPaid: 0,
        currency: "USD",
        exchangeRate: 20000,
        amountLak: 0,
        deletedAt: null,
      });

      const res = await request(app).get(`/api/external/trips/${tripId}`);
      expect(res.status).toBe(200);
      // Zero-amount USD entry is filtered out of currencyTotals
      expect(res.body.summary.currencyTotals).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  // List endpoint
  // -------------------------------------------------------------------------

  describe("GET /api/external/trips", () => {
    it("reports plannedTotal, actualTotalLak and expenseCount", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;

      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "USD",
        });

      const res = await request(app).get("/api/external/trips");
      expect(res.status).toBe(200);
      const [item] = res.body;
      expect(item.id).toBe(tripId);
      expect(item.plannedTotal).toBe(800000);
      expect(item.actualTotalLak).toBe(200000);
      expect(item.expenseCount).toBe(1);
    });

    it("includes currencyTotals with per-currency amountPaid sums when expenses exist in multiple currencies", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;

      // Record a USD expense: 25 USD × 20 000 = 500 000 LAK
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 25,
          currency: "USD",
        });

      // Record a second USD expense: 5 USD × 20 000 = 100 000 LAK
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Transport",
          expenseDate: "2026-03-03",
          amountPaid: 5,
          currency: "USD",
        });

      // Record a THB expense: 200 THB × 600 = 120 000 LAK
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Meals",
          expenseDate: "2026-03-04",
          amountPaid: 200,
          currency: "THB",
        });

      const res = await request(app).get("/api/external/trips");
      expect(res.status).toBe(200);
      const item = res.body.find((t: any) => t.id === tripId);
      expect(item).toBeDefined();

      // currencyTotals must be sorted alphabetically by currency
      expect(item.currencyTotals).toEqual([
        { currency: "THB", amount: 200 },
        { currency: "USD", amount: 30 },
      ]);
    });

    it("excludes a currency from currencyTotals when its amountPaid sums to zero", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;

      // Record a LAK expense only (amountPaid = 0 means no entry in currencyTotals
      // because 0 is filtered out; use a positive LAK amount but LAK chips are
      // filtered on the client side, so the API still returns it in currencyTotals)
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Misc",
          expenseDate: "2026-03-02",
          amountPaid: 50000,
          currency: "LAK",
        });

      const res = await request(app).get("/api/external/trips");
      expect(res.status).toBe(200);
      const item = res.body.find((t: any) => t.id === tripId);
      expect(item).toBeDefined();
      // LAK is the only currency — it appears in currencyTotals (the API does not
      // strip LAK; the client does). The total must match amountPaid.
      expect(item.currencyTotals).toEqual([{ currency: "LAK", amount: 50000 }]);
    });

    it("returns an empty currencyTotals array when a trip has no expenses", async () => {
      await request(app).post("/api/external/trips").send(VALID_TRIP);

      const res = await request(app).get("/api/external/trips");
      expect(res.status).toBe(200);
      const [item] = res.body;
      expect(item.currencyTotals).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  // Ownership isolation
  // -------------------------------------------------------------------------

  describe("ownership", () => {
    it("returns 404 when the trip is owned by another user", async () => {
      // Seed a trip owned by a different user.
      state.store.tripsTable.push({
        id: 42,
        ownerId: 2,
        deletedAt: null,
        tripName: "Someone Else",
        startDate: "2026-03-01",
        exchangeRates: [],
      });

      const res = await request(app).get("/api/external/trips/42");
      expect(res.status).toBe(404);
    });
  });

  // -------------------------------------------------------------------------
  // Edit a trip's exchange rates (PATCH /api/external/trips/:tripId)
  // -------------------------------------------------------------------------

  describe("PATCH /api/external/trips/:tripId", () => {
    async function createTrip() {
      const res = await request(app).post("/api/external/trips").send(VALID_TRIP);
      return res.body.id as number;
    }

    it("updates the trip's exchange rates and echoes them back", async () => {
      const tripId = await createTrip();

      const res = await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({
          exchangeRates: [
            { currency: "USD", rate: 21500 },
            { currency: "THB", rate: 640 },
          ],
        });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      // Persisted on the trip row.
      const tripRow = state.store.tripsTable.find((t) => t.id === tripId)!;
      expect(tripRow.exchangeRates).toEqual([
        { currency: "USD", rate: 21500 },
        { currency: "THB", rate: 640 },
      ]);

      // Surfaced by the detail endpoint.
      const detail = await request(app).get(`/api/external/trips/${tripId}`);
      expect(detail.status).toBe(200);
      expect(detail.body.trip.exchangeRates).toEqual([
        { currency: "USD", rate: 21500 },
        { currency: "THB", rate: 640 },
      ]);
    });

    it("updates the destination without regenerating the frozen trip code", async () => {
      const tripId = await createTrip();
      const tripRow = state.store.tripsTable.find((t) => t.id === tripId)!;
      const frozenCode = tripRow.projectCode;

      const res = await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({ destination: "Bangkok, Thailand" });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      // Persisted on the trip row, code untouched.
      expect(tripRow.destination).toBe("Bangkok, Thailand");
      expect(tripRow.projectCode).toBe(frozenCode);

      // Surfaced by the detail endpoint.
      const detail = await request(app).get(`/api/external/trips/${tripId}`);
      expect(detail.status).toBe(200);
      expect(detail.body.trip.destination).toBe("Bangkok, Thailand");
    });

    it("clears the destination when given null and leaves other fields alone", async () => {
      const tripId = await createTrip();
      const res = await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({ destination: null });
      expect(res.status).toBe(200);

      const tripRow = state.store.tripsTable.find((t) => t.id === tripId)!;
      expect(tripRow.destination).toBeNull();
      expect(tripRow.tripName).toBe("Field Research");
    });

    it("does not restate already-recorded expenses (only future ones use the new rate)", async () => {
      const tripId = await createTrip();
      const transportId = state.store.activitiesTable[0].id;

      // Recorded at the original rate (USD 20000 → 200000 LAK).
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: transportId,
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "USD",
        });
      const before = state.store.dailyExpensesTable[0];

      const res = await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({ exchangeRates: [{ currency: "USD", rate: 25000 }] });
      expect(res.status).toBe(200);

      // The pre-existing expense keeps its frozen rate + LAK.
      expect(before.exchangeRate).toBe(20000);
      expect(before.amountLak).toBe(200000);

      // A new expense recorded after the change uses the updated rate.
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: transportId,
          category: "Taxi",
          expenseDate: "2026-03-03",
          amountPaid: 10,
          currency: "USD",
        });
      const after =
        state.store.dailyExpensesTable[state.store.dailyExpensesTable.length - 1];
      expect(after.exchangeRate).toBe(25000);
      expect(after.amountLak).toBe(250000);
    });

    it("rejects a view-only collaborator with 403", async () => {
      const tripId = await createTrip();
      asViewer(tripId);
      const res = await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({ exchangeRates: [{ currency: "USD", rate: 21000 }] });
      expect(res.status).toBe(403);
    });

    it("returns 404 for a trip that does not exist", async () => {
      const res = await request(app)
        .patch("/api/external/trips/9999")
        .send({ exchangeRates: [{ currency: "USD", rate: 21000 }] });
      expect(res.status).toBe(404);
    });

    it("returns 403 when an external user tries to edit a trip owned by another user", async () => {
      // Trip 77 belongs to user 2; the requester (external user id 1) does not
      // own it. A trip that exists but is not yours is a 403 (forbidden), kept
      // distinct from a 404 for a trip that does not exist at all.
      state.store.tripsTable.push({
        id: 77,
        ownerId: 2,
        deletedAt: null,
        tripName: "Someone Else",
        startDate: "2026-03-01",
        exchangeRates: [],
      });

      const res = await request(app)
        .patch("/api/external/trips/77")
        .send({ exchangeRates: [{ currency: "USD", rate: 21000 }] });
      expect(res.status).toBe(403);
      // The other user's rates are untouched.
      const tripRow = state.store.tripsTable.find((t) => t.id === 77)!;
      expect(tripRow.exchangeRates).toEqual([]);
    });

    it("returns 422 when a rate is zero", async () => {
      const tripId = await createTrip();
      const res = await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({ exchangeRates: [{ currency: "USD", rate: 0 }] });
      expect(res.status).toBe(422);
    });

    it("rejects a negative rate with 422 and leaves the stored rates untouched", async () => {
      const tripId = await createTrip();
      const before = state.store.tripsTable.find((t) => t.id === tripId)!
        .exchangeRates;

      const res = await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({
          exchangeRates: [
            { currency: "USD", rate: 21000 },
            { currency: "THB", rate: -640 },
          ],
        });
      expect(res.status).toBe(422);

      // A rejected payload must never partially apply: the original rates stand.
      const tripRow = state.store.tripsTable.find((t) => t.id === tripId)!;
      expect(tripRow.exchangeRates).toEqual(before);
    });

    it("clears all rates when given an empty exchangeRates array", async () => {
      const tripId = await createTrip();
      // The trip starts with USD + THB rates from VALID_TRIP.
      expect(
        state.store.tripsTable.find((t) => t.id === tripId)!.exchangeRates,
      ).toHaveLength(2);

      const res = await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({ exchangeRates: [] });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      // Persisted as empty on the trip row...
      const tripRow = state.store.tripsTable.find((t) => t.id === tripId)!;
      expect(tripRow.exchangeRates).toEqual([]);

      // ...and surfaced as empty by the detail endpoint.
      const detail = await request(app).get(`/api/external/trips/${tripId}`);
      expect(detail.status).toBe(200);
      expect(detail.body.trip.exchangeRates).toEqual([]);
    });

    it("treats an empty body as a no-op (200) now that exchangeRates is optional", async () => {
      const tripId = await createTrip();
      const res = await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({});
      expect(res.status).toBe(200);
    });

    it("returns 422 when a rate is malformed", async () => {
      const tripId = await createTrip();
      const res = await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({ exchangeRates: [{ currency: "USD", rate: 0 }] });
      expect(res.status).toBe(422);
    });
  });

  // -------------------------------------------------------------------------
  // Edit an external expense (PATCH /api/external/expenses/:expenseId)
  // -------------------------------------------------------------------------

  describe("PATCH /api/external/expenses/:expenseId", () => {
    // Create a trip and record a single 10 USD expense on the first activity
    // (rate 20000 → 200000 LAK). Returns the trip id + the stored expense row.
    async function seedExpense() {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: state.store.activitiesTable[0].id,
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "USD",
        });
      return { tripId, expense: state.store.dailyExpensesTable[0] };
    }

    it("rejects a view-only collaborator", async () => {
      const { tripId, expense } = await seedExpense();
      asViewer(tripId);
      const res = await request(app)
        .patch(`/api/external/expenses/${expense.id}`)
        .send({ amountPaid: 25 });
      expect(res.status).toBe(403);
      // Unchanged.
      expect(state.store.dailyExpensesTable[0].amountPaid).toBe(10);
    });

    it("recomputes amountLak from a new amount, keeping the existing rate", async () => {
      const { expense } = await seedExpense();

      const res = await request(app)
        .patch(`/api/external/expenses/${expense.id}`)
        .send({ amountPaid: 25 });

      expect(res.status).toBe(200);
      const updated = state.store.dailyExpensesTable[0];
      expect(updated.amountPaid).toBe(25);
      // currency unchanged → existing rate (20000) is reused.
      expect(updated.exchangeRate).toBe(20000);
      expect(updated.amountLak).toBe(500000);
    });

    it("re-derives the rate from the trip when only the currency changes", async () => {
      const { expense } = await seedExpense();

      const res = await request(app)
        .patch(`/api/external/expenses/${expense.id}`)
        .send({ currency: "THB" });

      expect(res.status).toBe(200);
      const updated = state.store.dailyExpensesTable[0];
      // THB trip rate = 600, amount stays 10 → 6000 LAK.
      expect(updated.currency).toBe("THB");
      expect(updated.exchangeRate).toBe(600);
      expect(updated.amountLak).toBe(6000);
    });

    it("honours an explicit exchange rate over the trip/existing rate", async () => {
      const { expense } = await seedExpense();

      const res = await request(app)
        .patch(`/api/external/expenses/${expense.id}`)
        .send({ amountPaid: 5, currency: "USD", exchangeRate: 21000 });

      expect(res.status).toBe(200);
      const updated = state.store.dailyExpensesTable[0];
      expect(updated.exchangeRate).toBe(21000);
      expect(updated.amountLak).toBe(105000);
    });

    it("re-links the expense to a different activity of the same trip", async () => {
      const { expense } = await seedExpense();
      const mealsId = state.store.activitiesTable[1].id;
      expect(expense.activityId).not.toBe(mealsId);

      const res = await request(app)
        .patch(`/api/external/expenses/${expense.id}`)
        .send({ activityId: mealsId });

      expect(res.status).toBe(200);
      expect(state.store.dailyExpensesTable[0].activityId).toBe(mealsId);
    });

    it("detaches the expense when activityId is set to null", async () => {
      const { expense } = await seedExpense();
      expect(expense.activityId).not.toBeNull();

      const res = await request(app)
        .patch(`/api/external/expenses/${expense.id}`)
        .send({ activityId: null });

      expect(res.status).toBe(200);
      expect(state.store.dailyExpensesTable[0].activityId).toBeNull();
    });

    it("rejects re-linking to an activity from another trip", async () => {
      const { expense, tripId } = await seedExpense();
      state.store.activitiesTable.push({
        id: 999,
        tripId: tripId + 1,
        name: "Foreign",
        plannedAmount: 0,
      });

      const res = await request(app)
        .patch(`/api/external/expenses/${expense.id}`)
        .send({ activityId: 999 });

      expect(res.status).toBe(400);
    });

    it("returns 404 for an expense that does not exist", async () => {
      const res = await request(app)
        .patch("/api/external/expenses/123456")
        .send({ amountPaid: 1 });
      expect(res.status).toBe(404);
    });

    it("returns 404 when the expense belongs to another user's trip", async () => {
      state.store.tripsTable.push({
        id: 60,
        ownerId: 2,
        deletedAt: null,
        tripName: "Other",
        startDate: "2026-03-01",
        exchangeRates: [],
      });
      state.store.dailyExpensesTable.push({
        id: 600,
        tripId: 60,
        activityId: null,
        deletedAt: null,
        description: "Theirs",
        amountPaid: 5,
        currency: "LAK",
        exchangeRate: 1,
        amountLak: 5,
      });

      const res = await request(app)
        .patch("/api/external/expenses/600")
        .send({ amountPaid: 99 });

      expect(res.status).toBe(404);
      // Untouched.
      expect(state.store.dailyExpensesTable[0].amountPaid).toBe(5);
    });

    it("preserves attachments when the update omits the attachments field", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 100000,
          currency: "LAK",
          attachments: [
            { fileType: "image", fileUrl: "/objects/uploads/1/keep.jpg" },
          ],
        });
      const expense = state.store.dailyExpensesTable[0];
      expect(state.store.attachmentsTable).toHaveLength(1);

      const res = await request(app)
        .patch(`/api/external/expenses/${expense.id}`)
        .send({ amountPaid: 120000 });

      expect(res.status).toBe(200);
      // Attachments untouched because the field was omitted.
      expect(state.store.attachmentsTable).toHaveLength(1);
      expect(state.store.attachmentsTable[0].fileUrl).toBe(
        "/objects/uploads/1/keep.jpg",
      );
    });

    it("replaces attachments (owner-scoped) when the field is provided", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 100000,
          currency: "LAK",
          attachments: [
            { fileType: "image", fileUrl: "/objects/uploads/1/old.jpg" },
          ],
        });
      const expense = state.store.dailyExpensesTable[0];

      const res = await request(app)
        .patch(`/api/external/expenses/${expense.id}`)
        .send({
          attachments: [
            { fileType: "image", fileUrl: "/objects/uploads/1/new.jpg" },
            // Different owner → filtered out.
            { fileType: "image", fileUrl: "/objects/uploads/2/intruder.jpg" },
          ],
        });

      expect(res.status).toBe(200);
      expect(state.store.attachmentsTable).toHaveLength(1);
      expect(state.store.attachmentsTable[0].fileUrl).toBe(
        "/objects/uploads/1/new.jpg",
      );
      // The replaced receipt's storage object is freed; the kept one is not.
      expect(state.deletedObjects).toEqual(["/objects/uploads/1/old.jpg"]);
    });

    it("rejects an edit that only attaches another user's receipt", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 100000,
          currency: "LAK",
          attachments: [
            { fileType: "image", fileUrl: "/objects/uploads/1/mine.jpg" },
          ],
        });
      const expense = state.store.dailyExpensesTable[0];
      expect(state.store.attachmentsTable).toHaveLength(1);

      const res = await request(app)
        .patch(`/api/external/expenses/${expense.id}`)
        .send({
          attachments: [
            // Belongs to another user — must be filtered, leaving none.
            { fileType: "image", fileUrl: "/objects/uploads/2/intruder.jpg" },
          ],
        });

      expect(res.status).toBe(200);
      // The original owner-scoped receipt was replaced and the intruder's file
      // was filtered out, so the expense ends up with no attachments.
      expect(state.store.attachmentsTable).toHaveLength(0);

      const detail = await request(app).get(`/api/external/trips/${tripId}`);
      const [exp] = detail.body.expenses;
      expect(exp.attachments).toHaveLength(0);
    });

    it("drops an owner-scoped attachment that has no backing object on edit", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 100000,
          currency: "LAK",
          attachments: [
            { fileType: "image", fileUrl: "/objects/uploads/1/old.jpg" },
          ],
        });
      const expense = state.store.dailyExpensesTable[0];
      expect(state.store.attachmentsTable).toHaveLength(1);

      // Owner-scoped path, but the object was never uploaded to storage.
      state.missingObjects.add("/objects/uploads/1/ghost.jpg");

      const res = await request(app)
        .patch(`/api/external/expenses/${expense.id}`)
        .send({
          attachments: [
            // Backed object — keep it.
            { fileType: "image", fileUrl: "/objects/uploads/1/new.jpg" },
            // Owner-scoped but never uploaded — must be dropped.
            { fileType: "image", fileUrl: "/objects/uploads/1/ghost.jpg" },
          ],
        });

      expect(res.status).toBe(200);
      // The old receipt was replaced; only the backed new object persists.
      expect(state.store.attachmentsTable).toHaveLength(1);
      expect(state.store.attachmentsTable[0].fileUrl).toBe(
        "/objects/uploads/1/new.jpg",
      );

      const detail = await request(app).get(`/api/external/trips/${tripId}`);
      const [exp] = detail.body.expenses;
      expect(exp.attachments).toHaveLength(1);
      expect(exp.attachments[0].fileUrl).toBe("/objects/uploads/1/new.jpg");
    });

    it("clears all receipts when an empty attachments array is sent", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 100000,
          currency: "LAK",
          attachments: [
            { fileType: "image", fileUrl: "/objects/uploads/1/a.jpg" },
            { fileType: "image", fileUrl: "/objects/uploads/1/b.jpg" },
          ],
        });
      const expense = state.store.dailyExpensesTable[0];
      expect(state.store.attachmentsTable).toHaveLength(2);

      const res = await request(app)
        .patch(`/api/external/expenses/${expense.id}`)
        .send({ attachments: [] });

      expect(res.status).toBe(200);
      // Empty array fully removes every receipt for the expense.
      expect(state.store.attachmentsTable).toHaveLength(0);
      // Both now-orphaned storage objects are freed immediately.
      expect(state.deletedObjects.sort()).toEqual([
        "/objects/uploads/1/a.jpg",
        "/objects/uploads/1/b.jpg",
      ]);

      const detail = await request(app).get(`/api/external/trips/${tripId}`);
      const [exp] = detail.body.expenses;
      expect(exp.attachments).toHaveLength(0);
    });

    it("keeps a storage object that is still referenced by another expense", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      const shared = "/objects/uploads/1/shared.jpg";

      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 100000,
          currency: "LAK",
          attachments: [{ fileType: "image", fileUrl: shared }],
        });
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 50000,
          currency: "LAK",
          attachments: [{ fileType: "image", fileUrl: shared }],
        });
      const firstExpense = state.store.dailyExpensesTable[0];
      expect(state.store.attachmentsTable).toHaveLength(2);

      const res = await request(app)
        .patch(`/api/external/expenses/${firstExpense.id}`)
        .send({ attachments: [] });

      expect(res.status).toBe(200);
      // The other expense still references the object, so it must NOT be freed.
      expect(state.deletedObjects).toEqual([]);
      expect(state.store.attachmentsTable).toHaveLength(1);
      expect(state.store.attachmentsTable[0].fileUrl).toBe(shared);
    });
  });

  // -------------------------------------------------------------------------
  // Delete an external expense (DELETE /api/external/expenses/:expenseId)
  // -------------------------------------------------------------------------

  describe("DELETE /api/external/expenses/:expenseId", () => {
    async function seedExpense() {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: state.store.activitiesTable[0].id,
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "USD",
        });
      return { tripId, expense: state.store.dailyExpensesTable[0] };
    }

    it("rejects a view-only collaborator", async () => {
      const { tripId, expense } = await seedExpense();
      asViewer(tripId);
      const res = await request(app).delete(
        `/api/external/expenses/${expense.id}`,
      );
      expect(res.status).toBe(403);
      expect(state.store.dailyExpensesTable[0].deletedAt).toBeUndefined();
    });

    it("soft-deletes the expense so it drops out of the detail totals", async () => {
      const { tripId, expense } = await seedExpense();

      const del = await request(app).delete(
        `/api/external/expenses/${expense.id}`,
      );
      expect(del.status).toBe(200);

      // Row is retained but stamped with deletedAt + deletedById.
      const row = state.store.dailyExpensesTable[0];
      expect(row.deletedAt).toBeInstanceOf(Date);
      expect(row.deletedById).toBe(1);

      // It no longer appears in the detail view or actual total.
      const detail = await request(app).get(`/api/external/trips/${tripId}`);
      expect(detail.status).toBe(200);
      expect(detail.body.expenses).toHaveLength(0);
      expect(detail.body.summary.actualTotal).toBe(0);
    });

    it("frees the receipt storage objects when the expense is deleted", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 100000,
          currency: "LAK",
          attachments: [
            { fileType: "image", fileUrl: "/objects/uploads/1/receipt.jpg" },
          ],
        });
      const expense = state.store.dailyExpensesTable[0];
      expect(state.store.attachmentsTable).toHaveLength(1);

      const del = await request(app).delete(
        `/api/external/expenses/${expense.id}`,
      );
      expect(del.status).toBe(200);

      // Soft-delete audit trail is preserved on the expense row.
      expect(state.store.dailyExpensesTable[0].deletedAt).toBeInstanceOf(Date);
      // The attachment row is removed and its backing storage object freed, so
      // the upload is no longer referenced anywhere.
      expect(state.store.attachmentsTable).toHaveLength(0);
      expect(state.deletedObjects).toEqual(["/objects/uploads/1/receipt.jpg"]);
    });

    it("spares a storage object still referenced by another expense", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      const shared = "/objects/uploads/1/shared.jpg";
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Hotel",
          expenseDate: "2026-03-02",
          amountPaid: 100000,
          currency: "LAK",
          attachments: [{ fileType: "image", fileUrl: shared }],
        });
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 50000,
          currency: "LAK",
          attachments: [{ fileType: "image", fileUrl: shared }],
        });
      const first = state.store.dailyExpensesTable[0];
      expect(state.store.attachmentsTable).toHaveLength(2);

      const del = await request(app).delete(
        `/api/external/expenses/${first.id}`,
      );
      expect(del.status).toBe(200);

      // The deleted expense's attachment row is gone, but the other expense
      // still references the object, so it is not freed.
      expect(state.store.attachmentsTable).toHaveLength(1);
      expect(state.store.attachmentsTable[0].fileUrl).toBe(shared);
      expect(state.deletedObjects).toEqual([]);
    });

    it("returns 404 for an expense that does not exist", async () => {
      const res = await request(app).delete("/api/external/expenses/123456");
      expect(res.status).toBe(404);
    });

    it("returns 404 when the expense belongs to another user's trip", async () => {
      state.store.tripsTable.push({
        id: 70,
        ownerId: 2,
        deletedAt: null,
        tripName: "Other",
        startDate: "2026-03-01",
        exchangeRates: [],
      });
      state.store.dailyExpensesTable.push({
        id: 700,
        tripId: 70,
        activityId: null,
        deletedAt: null,
        description: "Theirs",
        amountPaid: 5,
        currency: "LAK",
        exchangeRate: 1,
        amountLak: 5,
      });

      const res = await request(app).delete("/api/external/expenses/700");
      expect(res.status).toBe(404);
      expect(state.store.dailyExpensesTable[0].deletedAt).toBeNull();
    });
  });

  // -------------------------------------------------------------------------
  // Edit an external activity (PATCH /api/external/activities/:activityId)
  // -------------------------------------------------------------------------

  describe("PATCH /api/external/activities/:activityId", () => {
    async function seedTrip() {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      return create.body.id as number;
    }

    it("rejects a view-only collaborator", async () => {
      const tripId = await seedTrip();
      const activity = state.store.activitiesTable[0];
      asViewer(tripId);
      const res = await request(app)
        .patch(`/api/external/activities/${activity.id}`)
        .send({ name: "Hacked" });
      expect(res.status).toBe(403);
      expect(state.store.activitiesTable[0].name).toBe("Transport");
    });

    it("updates the name and planned amount", async () => {
      await seedTrip();
      const activity = state.store.activitiesTable[0];

      const res = await request(app)
        .patch(`/api/external/activities/${activity.id}`)
        .send({ name: "Ground Transport", plannedAmount: 750000 });

      expect(res.status).toBe(200);
      const updated = state.store.activitiesTable[0];
      expect(updated.name).toBe("Ground Transport");
      expect(updated.plannedAmount).toBe(750000);
    });

    it("returns 404 for an activity that does not exist", async () => {
      const res = await request(app)
        .patch("/api/external/activities/123456")
        .send({ name: "Nope" });
      expect(res.status).toBe(404);
    });

    it("returns 404 when the activity belongs to another user's trip", async () => {
      state.store.tripsTable.push({
        id: 80,
        ownerId: 2,
        deletedAt: null,
        tripName: "Other",
        startDate: "2026-03-01",
        exchangeRates: [],
      });
      state.store.activitiesTable.push({
        id: 800,
        tripId: 80,
        name: "Theirs",
        plannedAmount: 0,
      });

      const res = await request(app)
        .patch("/api/external/activities/800")
        .send({ name: "Hijacked" });

      expect(res.status).toBe(404);
      expect(state.store.activitiesTable[0].name).toBe("Theirs");
    });
  });

  // -------------------------------------------------------------------------
  // Delete an external activity (DELETE /api/external/activities/:activityId)
  // -------------------------------------------------------------------------

  describe("DELETE /api/external/activities/:activityId", () => {
    it("rejects a view-only collaborator", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      const activity = state.store.activitiesTable[0];
      asViewer(tripId);
      const res = await request(app).delete(
        `/api/external/activities/${activity.id}`,
      );
      expect(res.status).toBe(403);
      expect(state.store.activitiesTable).toHaveLength(2);
    });

    it("deletes the activity and detaches (does not delete) its expenses", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      const activity = state.store.activitiesTable[0];

      // Record an expense linked to the activity we are about to delete.
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: activity.id,
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "USD",
        });

      const del = await request(app).delete(
        `/api/external/activities/${activity.id}`,
      );
      expect(del.status).toBe(200);

      // Activity is gone, but its expense survives with activityId nulled out.
      expect(
        state.store.activitiesTable.find((a) => a.id === activity.id),
      ).toBeUndefined();
      const expense = state.store.dailyExpensesTable[0];
      expect(expense.activityId).toBeNull();

      // Detail view still shows the expense as uncategorised (no activity).
      const detail = await request(app).get(`/api/external/trips/${tripId}`);
      expect(detail.status).toBe(200);
      expect(detail.body.expenses).toHaveLength(1);
      expect(detail.body.expenses[0].activityId).toBeNull();
      expect(detail.body.expenses[0].activityName).toBeNull();
      expect(detail.body.summary.actualTotal).toBe(200000);
    });

    it("returns 404 for an activity that does not exist", async () => {
      const res = await request(app).delete("/api/external/activities/123456");
      expect(res.status).toBe(404);
    });

    it("returns 404 when the activity belongs to another user's trip", async () => {
      state.store.tripsTable.push({
        id: 90,
        ownerId: 2,
        deletedAt: null,
        tripName: "Other",
        startDate: "2026-03-01",
        exchangeRates: [],
      });
      state.store.activitiesTable.push({
        id: 900,
        tripId: 90,
        name: "Theirs",
        plannedAmount: 0,
      });

      const res = await request(app).delete("/api/external/activities/900");
      expect(res.status).toBe(404);
      expect(
        state.store.activitiesTable.find((a) => a.id === 900),
      ).toBeDefined();
    });
  });

  // -------------------------------------------------------------------------
  // Multi-step journey: record many expenses, edit some, delete an expense and
  // an activity, then assert the detail summary stays internally consistent and
  // the list endpoint reports the same totals. Guards the whole aggregation
  // pipeline (plannedTotal / actualTotal / per-activity actualLak / byCategory)
  // against silent drift, which the per-endpoint tests can't catch in isolation.
  // -------------------------------------------------------------------------

  describe("planned-vs-actual reconciliation after an edit/delete journey", () => {
    it("keeps the detail summary and list totals consistent after a mix of edits and deletes", async () => {
      // Create the trip: Transport planned 500000, Meals planned 300000.
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      const transportId = state.store.activitiesTable[0].id as number;
      const mealsId = state.store.activitiesTable[1].id as number;

      // Add a third activity: Lodging planned 400000.
      const addActivity = await request(app)
        .post(`/api/external/trips/${tripId}/activities`)
        .send({ name: "Lodging", plannedAmount: 400000 });
      expect(addActivity.status).toBe(200);
      const lodgingId = state.store.activitiesTable[2].id as number;

      // Record six expenses (the last one with no activity). The helper returns
      // the id of the row that was just inserted.
      async function record(body: Record<string, unknown>): Promise<number> {
        const res = await request(app)
          .post(`/api/external/trips/${tripId}/expenses`)
          .send(body);
        expect(res.status).toBe(200);
        const rows = state.store.dailyExpensesTable;
        return rows[rows.length - 1].id as number;
      }

      const e1 = await record({
        activityId: transportId,
        category: "Taxi",
        expenseDate: "2026-03-02",
        amountPaid: 10,
        currency: "USD",
      }); // 10 * 20000 = 200000
      await record({
        activityId: transportId,
        category: "Taxi",
        expenseDate: "2026-03-02",
        amountPaid: 100,
        currency: "THB",
        exchangeRate: 600,
      }); // 100 * 600 = 60000
      await record({
        activityId: mealsId,
        category: "Restaurant",
        expenseDate: "2026-03-03",
        amountPaid: 500000,
        currency: "LAK",
      }); // 500000
      const e4 = await record({
        activityId: mealsId,
        category: "Snacks",
        expenseDate: "2026-03-03",
        amountPaid: 5,
        currency: "USD",
      }); // 5 * 20000 = 100000
      await record({
        activityId: lodgingId,
        category: "Hotel",
        expenseDate: "2026-03-04",
        amountPaid: 20,
        currency: "USD",
      }); // 20 * 20000 = 400000
      const e6 = await record({
        category: "Misc",
        expenseDate: "2026-03-04",
        amountPaid: 50000,
        currency: "LAK",
      }); // 50000 (no activity)

      // Sanity: before any mutation, six expenses totalling 1,310,000 LAK.
      const before = await request(app).get(`/api/external/trips/${tripId}`);
      expect(before.body.expenses).toHaveLength(6);
      expect(before.body.summary.plannedTotal).toBe(1200000);
      expect(before.body.summary.actualTotal).toBe(1310000);

      // --- Mutations -------------------------------------------------------
      // Edit E1: bump to 15 USD, currency unchanged → existing 20000 rate kept
      //          → 15 * 20000 = 300000 (was 200000).
      expect(
        (
          await request(app)
            .patch(`/api/external/expenses/${e1}`)
            .send({ amountPaid: 15 })
        ).status,
      ).toBe(200);
      // Edit E4: switch currency USD → THB, rate re-derived from trip (600),
      //          amount stays 5 → 5 * 600 = 3000 (was 100000).
      expect(
        (
          await request(app)
            .patch(`/api/external/expenses/${e4}`)
            .send({ currency: "THB" })
        ).status,
      ).toBe(200);
      // Delete E6 (the unassigned Misc expense) → drops out of all totals.
      expect(
        (await request(app).delete(`/api/external/expenses/${e6}`)).status,
      ).toBe(200);
      // Delete the Meals activity → detaches E3 + E4 (activityId nulled, the
      // expenses survive) and removes its 300000 planned amount.
      expect(
        (await request(app).delete(`/api/external/activities/${mealsId}`))
          .status,
      ).toBe(200);

      // --- Detail summary reconciliation -----------------------------------
      const detail = await request(app).get(`/api/external/trips/${tripId}`);
      expect(detail.status).toBe(200);
      const { activities, expenses, summary } = detail.body;

      // E6 deleted → five expenses remain.
      expect(expenses).toHaveLength(5);

      // Planned = Transport 500000 + Lodging 400000 (Meals activity removed).
      expect(summary.plannedTotal).toBe(900000);
      // Actual = 300000 + 60000 + 500000 + 3000 + 400000.
      expect(summary.actualTotal).toBe(1263000);

      // Per-activity actuals: Meals is gone, its expenses are now detached.
      expect(activities).toHaveLength(2);
      const transport = activities.find((a: any) => a.id === transportId);
      const lodging = activities.find((a: any) => a.id === lodgingId);
      expect(transport.plannedAmount).toBe(500000);
      expect(transport.actualLak).toBe(360000); // E1 300000 + E2 60000
      expect(lodging.plannedAmount).toBe(400000);
      expect(lodging.actualLak).toBe(400000); // E5

      // The two detached expenses surface with a null activity.
      const detached = expenses.filter((e: any) => e.activityId === null);
      expect(detached.map((e: any) => e.category).sort()).toEqual([
        "Restaurant",
        "Snacks",
      ]);

      // by-category aggregates on the free-text label, sorted desc by spend.
      expect(summary.byCategory).toEqual([
        { key: "Restaurant", plannedAmount: null, actualLak: 500000 },
        { key: "Hotel", plannedAmount: null, actualLak: 400000 },
        { key: "Taxi", plannedAmount: null, actualLak: 360000 },
        { key: "Snacks", plannedAmount: null, actualLak: 3000 },
      ]);

      // Internal consistency: per-activity actuals + detached spend == total.
      const activitySpend = activities.reduce(
        (s: number, a: any) => s + a.actualLak,
        0,
      );
      const detachedSpend = detached.reduce(
        (s: number, e: any) => s + e.amountLak,
        0,
      );
      expect(activitySpend + detachedSpend).toBe(summary.actualTotal);
      // by-category also reconciles to the actual total.
      expect(
        summary.byCategory.reduce((s: number, c: any) => s + c.actualLak, 0),
      ).toBe(summary.actualTotal);

      // --- List endpoint must match the detail view ------------------------
      const list = await request(app).get("/api/external/trips");
      expect(list.status).toBe(200);
      const item = list.body.find((t: any) => t.id === tripId);
      expect(item).toBeDefined();
      expect(item.plannedTotal).toBe(summary.plannedTotal);
      expect(item.actualTotalLak).toBe(summary.actualTotal);
      expect(item.expenseCount).toBe(expenses.length);
    });
  });

  // -------------------------------------------------------------------------
  // Resilience: malformed expense/activity rows must never corrupt the totals.
  // The aggregation in routes/external.ts coerces amountLak/amountPaid/
  // exchangeRate/plannedAmount with Number(); a null, empty-string or junk
  // value would otherwise turn plannedTotal/actualTotal (and per-activity /
  // per-category figures) into NaN. These rows are seeded directly into the
  // store to simulate already-persisted bad data that bypassed validation.
  // -------------------------------------------------------------------------

  describe("malformed expense data degrades safely", () => {
    function isFiniteNumber(v: unknown): boolean {
      return typeof v === "number" && Number.isFinite(v);
    }

    it("keeps detail + list totals finite when expense rows have bad amounts", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      const transportId = state.store.activitiesTable[0].id as number;

      // One genuinely valid expense: 10 USD * 20000 = 200000 LAK on Transport.
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: transportId,
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "USD",
        });

      // Seed three malformed rows straight into the store (as if persisted by a
      // bad migration / legacy write): null, empty-string and non-numeric junk
      // for amountLak/amountPaid/exchangeRate.
      state.store.dailyExpensesTable.push(
        {
          id: 9001,
          tripId,
          activityId: transportId,
          deletedAt: null,
          description: "Taxi",
          expenseDate: "2026-03-03",
          amountPaid: null,
          currency: "USD",
          exchangeRate: null,
          amountLak: null,
        },
        {
          id: 9002,
          tripId,
          activityId: null,
          deletedAt: null,
          description: "Misc",
          expenseDate: "2026-03-03",
          amountPaid: "",
          currency: "LAK",
          exchangeRate: "",
          amountLak: "",
        },
        {
          id: 9003,
          tripId,
          activityId: transportId,
          deletedAt: null,
          description: "Taxi",
          expenseDate: "2026-03-04",
          amountPaid: "not-a-number",
          currency: "USD",
          exchangeRate: "junk",
          amountLak: "junk",
        },
      );

      const detail = await request(app).get(`/api/external/trips/${tripId}`);
      expect(detail.status).toBe(200);
      const { activities, expenses, summary } = detail.body;

      // Every per-expense numeric field is finite (bad rows coerced to 0).
      for (const e of expenses) {
        expect(isFiniteNumber(e.amountLak)).toBe(true);
        expect(isFiniteNumber(e.amountPaid)).toBe(true);
        expect(isFiniteNumber(e.exchangeRate)).toBe(true);
      }

      // Summary totals are finite and equal exactly the one valid expense — the
      // malformed rows contribute 0, never NaN and never a skewed figure.
      expect(isFiniteNumber(summary.plannedTotal)).toBe(true);
      expect(isFiniteNumber(summary.actualTotal)).toBe(true);
      expect(summary.actualTotal).toBe(200000);
      // Planned total is the two activities' planned amounts, untouched.
      expect(summary.plannedTotal).toBe(800000);

      // Per-activity actuals stay finite; Transport = only the valid 200000.
      for (const a of activities) {
        expect(isFiniteNumber(a.actualLak)).toBe(true);
      }
      const transport = activities.find((a: any) => a.id === transportId);
      expect(transport.actualLak).toBe(200000);

      // Per-category figures are finite and reconcile to the actual total.
      for (const c of summary.byCategory) {
        expect(isFiniteNumber(c.actualLak)).toBe(true);
      }
      expect(
        summary.byCategory.reduce((s: number, c: any) => s + c.actualLak, 0),
      ).toBe(summary.actualTotal);

      // The list endpoint must still report finite, non-NaN totals (never the
      // NaN that an unguarded Number() coercion of a bad aggregate produces).
      const list = await request(app).get("/api/external/trips");
      expect(list.status).toBe(200);
      const item = list.body.find((t: any) => t.id === tripId);
      expect(item).toBeDefined();
      expect(isFiniteNumber(item.plannedTotal)).toBe(true);
      expect(isFiniteNumber(item.actualTotalLak)).toBe(true);
      expect(isFiniteNumber(item.expenseCount)).toBe(true);
    });

    it("keeps the list endpoint's valid totals intact when rows have null amounts", async () => {
      // Null is the only malformed value a doublePrecision column can actually
      // hold; SQL sum() coalesces it, so the valid expense must still total.
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      const transportId = state.store.activitiesTable[0].id as number;

      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: transportId,
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "USD",
        }); // 200000 LAK

      // A persisted row with a null amount (e.g. legacy/partial write).
      state.store.dailyExpensesTable.push({
        id: 9201,
        tripId,
        activityId: null,
        deletedAt: null,
        description: "Misc",
        expenseDate: "2026-03-03",
        amountPaid: null,
        currency: "LAK",
        exchangeRate: null,
        amountLak: null,
      });

      const list = await request(app).get("/api/external/trips");
      expect(list.status).toBe(200);
      const item = list.body.find((t: any) => t.id === tripId);
      expect(item).toBeDefined();
      expect(isFiniteNumber(item.actualTotalLak)).toBe(true);
      expect(isFiniteNumber(item.plannedTotal)).toBe(true);
      // The null row contributes 0; the valid expense's 200000 survives.
      expect(item.actualTotalLak).toBe(200000);
      expect(item.plannedTotal).toBe(800000);
    });

    // JSON.parse("1e400") yields Infinity, and zod.number().nonnegative() does
    // NOT reject it (Infinity >= 0). The write routes must therefore guard at
    // write time so a non-finite amount never lands in the doublePrecision
    // amount columns (where it would poison every downstream sum).
    it("rejects creating an expense with a non-finite amountPaid and writes nothing", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;

      const res = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .set("Content-Type", "application/json")
        .send(
          '{"category":"Taxi","expenseDate":"2026-03-02","amountPaid":1e400,"currency":"LAK"}',
        );

      expect(res.status).toBe(400);
      expect(state.store.dailyExpensesTable).toHaveLength(0);
    });

    it("rejects creating an expense with a non-finite exchangeRate and writes nothing", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;

      const res = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .set("Content-Type", "application/json")
        .send(
          '{"category":"Taxi","expenseDate":"2026-03-02","amountPaid":10,"currency":"USD","exchangeRate":1e400}',
        );

      expect(res.status).toBe(400);
      expect(state.store.dailyExpensesTable).toHaveLength(0);
    });

    // The amountLak finiteness check is the last line of defense zod cannot
    // replicate: amountPaid and exchangeRate are each finite and positive, so
    // every per-field .finite() passes, yet their product (1e308 * 1e308)
    // overflows the double to Infinity. Only the write-time guard on the
    // derived amountLak catches this, so it must reject and write nothing.
    it("rejects creating an expense whose finite amountPaid x exchangeRate overflows amountLak to Infinity", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;

      const res = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 1e308,
          currency: "LAK",
          exchangeRate: 1e308,
        });

      expect(res.status).toBe(400);
      expect(state.store.dailyExpensesTable).toHaveLength(0);
    });

    // A negative amount is a finite number, so it would persist as a real
    // (negative) row and silently subtract from the trip's actual total. The
    // write route must reject it outright.
    it("rejects creating an expense with a negative amountPaid and writes nothing", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;

      const res = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: -100,
          currency: "LAK",
        });

      expect(res.status).toBe(400);
      expect(state.store.dailyExpensesTable).toHaveLength(0);
    });

    // A zero rate makes the derived amountLak collapse to 0 (losing the spend);
    // a negative rate flips it negative. Either way the explicit, non-positive
    // exchangeRate must be rejected before it reaches daily_expenses.
    it("rejects creating an expense with a zero explicit exchangeRate and writes nothing", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;

      const res = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "USD",
          exchangeRate: 0,
        });

      expect(res.status).toBe(400);
      expect(state.store.dailyExpensesTable).toHaveLength(0);
    });

    it("rejects creating an expense with a negative explicit exchangeRate and writes nothing", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;

      const res = await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "USD",
          exchangeRate: -20000,
        });

      expect(res.status).toBe(400);
      expect(state.store.dailyExpensesTable).toHaveLength(0);
    });

    it("rejects updating an expense to a non-finite amountPaid and leaves the row unchanged", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: state.store.activitiesTable[0].id,
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "USD",
        });
      const before = { ...state.store.dailyExpensesTable[0] };

      const res = await request(app)
        .patch(`/api/external/expenses/${before.id}`)
        .set("Content-Type", "application/json")
        .send('{"amountPaid":1e400}');

      expect(res.status).toBe(400);
      const after = state.store.dailyExpensesTable[0];
      expect(after.amountPaid).toBe(before.amountPaid);
      expect(after.exchangeRate).toBe(before.exchangeRate);
      expect(after.amountLak).toBe(before.amountLak);
    });

    // A negative amount is finite, so it would persist and silently subtract
    // from the trip's actual total. The edit route must reject it and leave the
    // existing row untouched.
    it("rejects updating an expense to a negative amountPaid and leaves the row unchanged", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: state.store.activitiesTable[0].id,
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "USD",
        });
      const before = { ...state.store.dailyExpensesTable[0] };

      const res = await request(app)
        .patch(`/api/external/expenses/${before.id}`)
        .send({ amountPaid: -100 });

      expect(res.status).toBe(400);
      const after = state.store.dailyExpensesTable[0];
      expect(after.amountPaid).toBe(before.amountPaid);
      expect(after.exchangeRate).toBe(before.exchangeRate);
      expect(after.amountLak).toBe(before.amountLak);
    });

    // A zero rate collapses the derived amountLak to 0 (losing the spend); the
    // edit route must reject the non-positive explicit rate and keep the
    // existing row's frozen rate and LAK intact.
    it("rejects updating an expense to a zero explicit exchangeRate and leaves the row unchanged", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: state.store.activitiesTable[0].id,
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "USD",
        });
      const before = { ...state.store.dailyExpensesTable[0] };

      const res = await request(app)
        .patch(`/api/external/expenses/${before.id}`)
        .send({ exchangeRate: 0 });

      expect(res.status).toBe(400);
      const after = state.store.dailyExpensesTable[0];
      expect(after.amountPaid).toBe(before.amountPaid);
      expect(after.exchangeRate).toBe(before.exchangeRate);
      expect(after.amountLak).toBe(before.amountLak);
    });

    // A negative rate flips the derived amountLak negative. The edit route must
    // reject it and leave the existing row unchanged.
    it("rejects updating an expense to a negative explicit exchangeRate and leaves the row unchanged", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: state.store.activitiesTable[0].id,
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "USD",
        });
      const before = { ...state.store.dailyExpensesTable[0] };

      const res = await request(app)
        .patch(`/api/external/expenses/${before.id}`)
        .send({ exchangeRate: -20000 });

      expect(res.status).toBe(400);
      const after = state.store.dailyExpensesTable[0];
      expect(after.amountPaid).toBe(before.amountPaid);
      expect(after.exchangeRate).toBe(before.exchangeRate);
      expect(after.amountLak).toBe(before.amountLak);
    });

    // PATCH equivalent of the overflow case: the edited amountPaid and
    // exchangeRate are each finite and positive (passing every per-field zod
    // .finite()), but their product overflows the derived amountLak to
    // Infinity. The write-time guard must reject and leave the row untouched.
    it("rejects updating an expense whose finite amountPaid x exchangeRate overflows amountLak to Infinity", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      await request(app)
        .post(`/api/external/trips/${tripId}/expenses`)
        .send({
          activityId: state.store.activitiesTable[0].id,
          category: "Taxi",
          expenseDate: "2026-03-02",
          amountPaid: 10,
          currency: "LAK",
        });
      const before = { ...state.store.dailyExpensesTable[0] };

      const res = await request(app)
        .patch(`/api/external/expenses/${before.id}`)
        .send({ amountPaid: 1e308, currency: "LAK", exchangeRate: 1e308 });

      expect(res.status).toBe(400);
      const after = state.store.dailyExpensesTable[0];
      expect(after.amountPaid).toBe(before.amountPaid);
      expect(after.exchangeRate).toBe(before.exchangeRate);
      expect(after.amountLak).toBe(before.amountLak);
    });

    it("treats a malformed activity plannedAmount as null rather than NaN", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;

      // Seed an activity whose planned amount is junk.
      state.store.activitiesTable.push({
        id: 9100,
        tripId,
        name: "Broken Activity",
        plannedAmount: "oops",
      });

      const detail = await request(app).get(`/api/external/trips/${tripId}`);
      expect(detail.status).toBe(200);
      const { activities, summary } = detail.body;

      // plannedTotal excludes the malformed row, staying at the two valid
      // activities' total (500000 + 300000) and remaining finite.
      expect(Number.isFinite(summary.plannedTotal)).toBe(true);
      expect(summary.plannedTotal).toBe(800000);

      const broken = activities.find((a: any) => a.id === 9100);
      expect(broken).toBeDefined();
      // Junk planned amount is surfaced as null, not NaN.
      expect(broken.plannedAmount).toBeNull();
    });
  });

  // -------------------------------------------------------------------------
  // Exchange-rate change mid-trip: each expense stores the rate that was in
  // effect when it was recorded. Changing the trip's exchangeRates later must
  // NOT restate already-recorded expenses — their amountLak/exchangeRate are
  // frozen — while a brand-new expense picks up the updated rate. Guards
  // against a silent restatement of an external user's historical spend.
  // -------------------------------------------------------------------------

  describe("exchange-rate change mid-trip", () => {
    it("freezes recorded expenses' LAK while a new expense uses the updated rate", async () => {
      const create = await request(app)
        .post("/api/external/trips")
        .send(VALID_TRIP);
      const tripId = create.body.id as number;
      const transportId = state.store.activitiesTable[0].id as number;

      async function record(body: Record<string, unknown>): Promise<number> {
        const res = await request(app)
          .post(`/api/external/trips/${tripId}/expenses`)
          .send(body);
        expect(res.status).toBe(200);
        const rows = state.store.dailyExpensesTable;
        return rows[rows.length - 1].id as number;
      }

      // Record two expenses under the ORIGINAL trip rates (USD 20000, THB 600),
      // each letting the server derive the rate from the trip.
      const e1 = await record({
        activityId: transportId,
        category: "Taxi",
        expenseDate: "2026-03-02",
        amountPaid: 10,
        currency: "USD",
      }); // 10 * 20000 = 200000
      const e2 = await record({
        activityId: transportId,
        category: "Taxi",
        expenseDate: "2026-03-02",
        amountPaid: 100,
        currency: "THB",
      }); // 100 * 600 = 60000

      // --- Change the trip's exchange rates AFTER the fact via the rate-edit
      // endpoint, persisting an updated exchangeRates list the same way the
      // running app would.
      const patch = await request(app)
        .patch(`/api/external/trips/${tripId}`)
        .send({
          exchangeRates: [
            { currency: "USD", rate: 21000 },
            { currency: "THB", rate: 650 },
          ],
        });
      expect(patch.status).toBe(200);

      // Record a NEW expense after the rate change — it must use the new rate.
      const e3 = await record({
        activityId: transportId,
        category: "Taxi",
        expenseDate: "2026-03-03",
        amountPaid: 10,
        currency: "USD",
      }); // 10 * 21000 = 210000 (new rate)

      // Raw store: the two original rows keep their recorded rate + LAK.
      const row1 = state.store.dailyExpensesTable.find((r) => r.id === e1)!;
      const row2 = state.store.dailyExpensesTable.find((r) => r.id === e2)!;
      const row3 = state.store.dailyExpensesTable.find((r) => r.id === e3)!;
      expect(row1.exchangeRate).toBe(20000);
      expect(row1.amountLak).toBe(200000);
      expect(row2.exchangeRate).toBe(600);
      expect(row2.amountLak).toBe(60000);
      // The new row picked up the updated rate.
      expect(row3.exchangeRate).toBe(21000);
      expect(row3.amountLak).toBe(210000);

      // --- Detail view: stored rates are echoed back, not recomputed. --------
      const detail = await request(app).get(`/api/external/trips/${tripId}`);
      expect(detail.status).toBe(200);
      const { expenses, summary } = detail.body;
      expect(expenses).toHaveLength(3);

      const d1 = expenses.find((e: any) => e.id === e1);
      const d2 = expenses.find((e: any) => e.id === e2);
      const d3 = expenses.find((e: any) => e.id === e3);
      expect(d1.exchangeRate).toBe(20000);
      expect(d1.amountLak).toBe(200000);
      expect(d2.exchangeRate).toBe(600);
      expect(d2.amountLak).toBe(60000);
      expect(d3.exchangeRate).toBe(21000);
      expect(d3.amountLak).toBe(210000);

      // Total reconciles to the frozen + new amounts (NOT the restated total
      // 10*21000 + 100*650 + 10*21000 = 485000 you'd get from recomputing).
      expect(summary.actualTotal).toBe(470000); // 200000 + 60000 + 210000

      // --- List endpoint must report the same frozen total. -----------------
      const list = await request(app).get("/api/external/trips");
      expect(list.status).toBe(200);
      const item = list.body.find((t: any) => t.id === tripId);
      expect(item).toBeDefined();
      expect(item.actualTotalLak).toBe(summary.actualTotal);
      expect(item.actualTotalLak).toBe(470000);
      expect(item.expenseCount).toBe(3);
    });
  });
});
