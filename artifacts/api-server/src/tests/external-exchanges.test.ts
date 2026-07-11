/**
 * Tests for external-plan cash exchanges (routes/external.ts exchange
 * endpoints) and the derived-rate / cash-balance surfaces they feed:
 *
 *   POST   /api/external/trips/:tripId/exchanges   record an exchange
 *   PATCH  /api/external/exchanges/:exchangeId     edit (typo fixes)
 *   DELETE /api/external/exchanges/:exchangeId     remove
 *   GET    /api/external/trips/:tripId             exchanges + effectiveRates
 *                                                  + summary.cashBalances
 *
 * What is verified:
 *  - The rate is always DERIVED (amountReceived / amountGiven) — never stored
 *    or typed — and surfaces on each serialized exchange row.
 *  - Create validation: same-currency pairs are rejected (400); a from-currency
 *    with no usable LAK rate is rejected (422); LAK as from-currency is always
 *    usable; currencies are trimmed + uppercased.
 *  - Chained exchanges work: USD→THB gives THB a derived rate, so THB→VND is
 *    then accepted even though THB was never configured.
 *  - Derived rates REPLACE configured rates in trip.effectiveRates (weighted
 *    average across multiple exchanges into the same currency).
 *  - summary.cashBalances = cash brought − given + received − cash spend;
 *    CREDIT_CARD spend does not reduce cash.
 *  - Edit cannot let an exchange justify its own from-currency rate (422).
 *  - Deleting or re-pointing an exchange that is the ONLY rate source for a
 *    currency with existing (non-deleted) expenses is blocked (422 with
 *    code EXCHANGE_RATE_IN_USE), including chained losses; soft-deleted
 *    expenses and configured-rate currencies don't block.
 *  - Access control mirrors expenses: stranger 404 (no existence leak),
 *    VIEW-only collaborator 403, EDIT collaborator allowed; PATCH/DELETE 404
 *    on a missing exchange id.
 *
 * Like external-shares.test.ts this drives the real router against an
 * in-memory store with `@workspace/db` and `drizzle-orm` mocked.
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
    attachmentsTable: [] as Row[],
    externalExchangesTable: [] as Row[],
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
      if (row.createdAt == null && name === "externalExchangesTable")
        row.createdAt = new Date("2026-03-05T00:00:00Z");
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
      "currency",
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

/**
 * Seed a USD-base trip: brought $1,000 cash, configured 1 USD = 20,000 LAK.
 */
function seedTrip(overrides: Row = {}) {
  state.store.tripsTable.push({
    id: TRIP_ID,
    ownerId: OWNER_ID,
    deletedAt: null,
    createdAt: new Date("2026-02-01T00:00:00Z"),
    startDate: "2026-03-01",
    endDate: "2026-03-05",
    tripName: "Bangkok Run",
    destination: "ໄທ (Thailand)",
    baseCurrency: "USD",
    exchangeRates: [{ currency: "USD", rate: 20000 }],
    totalCash: 20000000,
    cashAmounts: [{ currency: "USD", amount: 1000 }],
    creditCardAmounts: null,
    totalCredit: null,
    ...overrides,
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
      fullName: "Editor",
      email: null,
      avatarUrl: null,
      department: EXTERNAL_DEPT,
    },
    {
      id: VIEWER_ID,
      fullName: "Viewer",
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
  state.store.tripCollaboratorsTable.push({
    tripId: TRIP_ID,
    userId: OWNER_ID,
    role: "OWNER",
    invitedBy: OWNER_ID,
    joinedAt: new Date("2026-02-01T00:00:00Z"),
  });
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

function seedExchange(row: Row): Row {
  const id = (state.seq.externalExchangesTable =
    (state.seq.externalExchangesTable ?? 0) + 1);
  const full = {
    id,
    tripId: TRIP_ID,
    createdAt: new Date("2026-03-02T00:00:00Z"),
    ...row,
  };
  state.store.externalExchangesTable.push(full);
  return full;
}

async function postExchange(body: Row) {
  return request(app)
    .post(`/api/external/trips/${TRIP_ID}/exchanges`)
    .send(body);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("external cash exchanges", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(state.store)) state.store[key] = [];
    state.seq = {};
    seedTrip();
    actAs(OWNER_ID);
  });

  // ----- POST /exchanges (create) -------------------------------------------

  describe("POST /external/trips/:tripId/exchanges", () => {
    it("records an exchange and returns its id", async () => {
      const res = await postExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      expect(res.status).toBe(200);
      expect(res.body.id).toBeGreaterThan(0);
      const row = state.store.externalExchangesTable[0];
      expect(row).toMatchObject({
        tripId: TRIP_ID,
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
    });

    it("trims and uppercases currency codes", async () => {
      const res = await postExchange({
        fromCurrency: " usd ",
        amountGiven: 50,
        toCurrency: " thb ",
        amountReceived: 1750,
      });
      expect(res.status).toBe(200);
      const row = state.store.externalExchangesTable[0];
      expect(row.fromCurrency).toBe("USD");
      expect(row.toCurrency).toBe("THB");
    });

    it("rejects a same-currency pair (400)", async () => {
      const res = await postExchange({
        fromCurrency: "usd",
        amountGiven: 100,
        toCurrency: "USD",
        amountReceived: 100,
      });
      expect(res.status).toBe(400);
      expect(state.store.externalExchangesTable).toHaveLength(0);
    });

    it("rejects a from-currency with no usable rate (422)", async () => {
      const res = await postExchange({
        fromCurrency: "THB",
        amountGiven: 1000,
        toCurrency: "VND",
        amountReceived: 750000,
      });
      expect(res.status).toBe(422);
      expect(state.store.externalExchangesTable).toHaveLength(0);
    });

    it("always accepts LAK as the from-currency", async () => {
      const res = await postExchange({
        fromCurrency: "LAK",
        amountGiven: 700000,
        toCurrency: "THB",
        amountReceived: 1000,
      });
      expect(res.status).toBe(200);
    });

    it("accepts a from-currency justified by an earlier exchange (chain)", async () => {
      // USD→THB establishes a derived THB rate…
      seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      // …so THB→VND is now valid even though THB was never configured.
      const res = await postExchange({
        fromCurrency: "THB",
        amountGiven: 1000,
        toCurrency: "VND",
        amountReceived: 750000,
      });
      expect(res.status).toBe(200);
    });

    it("rejects non-positive amounts (400)", async () => {
      const res = await postExchange({
        fromCurrency: "USD",
        amountGiven: 0,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      expect(res.status).toBe(400);
    });

    it("allows an EDIT collaborator (200)", async () => {
      addCollaborator(EDITOR_ID, "EDITOR");
      actAs(EDITOR_ID);
      const res = await postExchange({
        fromCurrency: "USD",
        amountGiven: 10,
        toCurrency: "THB",
        amountReceived: 350,
      });
      expect(res.status).toBe(200);
    });

    it("rejects a VIEW collaborator (403)", async () => {
      addCollaborator(VIEWER_ID, "VIEWER");
      actAs(VIEWER_ID);
      const res = await postExchange({
        fromCurrency: "USD",
        amountGiven: 10,
        toCurrency: "THB",
        amountReceived: 350,
      });
      expect(res.status).toBe(403);
    });

    it("returns 404 for a stranger (no access leak)", async () => {
      actAs(STRANGER_ID);
      const res = await postExchange({
        fromCurrency: "USD",
        amountGiven: 10,
        toCurrency: "THB",
        amountReceived: 350,
      });
      expect(res.status).toBe(404);
    });
  });

  // ----- PATCH /exchanges/:exchangeId (edit) ---------------------------------

  describe("PATCH /external/exchanges/:exchangeId", () => {
    it("updates the amounts (typo fix)", async () => {
      const x = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      const res = await request(app)
        .patch(`/api/external/exchanges/${x.id}`)
        .send({ amountGiven: 110, amountReceived: 3850 });
      expect(res.status).toBe(200);
      expect(state.store.externalExchangesTable[0]).toMatchObject({
        amountGiven: 110,
        amountReceived: 3850,
      });
    });

    it("returns 404 for a missing exchange", async () => {
      const res = await request(app)
        .patch(`/api/external/exchanges/999`)
        .send({ amountGiven: 1 });
      expect(res.status).toBe(404);
    });

    it("returns 404 for a stranger", async () => {
      const x = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      actAs(STRANGER_ID);
      const res = await request(app)
        .patch(`/api/external/exchanges/${x.id}`)
        .send({ amountGiven: 1 });
      expect(res.status).toBe(404);
    });

    it("rejects a VIEW collaborator (403)", async () => {
      const x = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      addCollaborator(VIEWER_ID, "VIEWER");
      actAs(VIEWER_ID);
      const res = await request(app)
        .patch(`/api/external/exchanges/${x.id}`)
        .send({ amountGiven: 1 });
      expect(res.status).toBe(403);
    });

    it("rejects making from == to (400)", async () => {
      const x = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      const res = await request(app)
        .patch(`/api/external/exchanges/${x.id}`)
        .send({ toCurrency: "usd" });
      expect(res.status).toBe(400);
    });

    it("refuses an exchange justifying its own from-currency (422)", async () => {
      // Only THIS exchange gives THB a rate; flipping it to spend FROM THB
      // would make it self-justifying.
      const x = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      const res = await request(app)
        .patch(`/api/external/exchanges/${x.id}`)
        .send({ fromCurrency: "THB", toCurrency: "VND" });
      expect(res.status).toBe(422);
      expect(state.store.externalExchangesTable[0].fromCurrency).toBe("USD");
    });
  });

  // ----- DELETE /exchanges/:exchangeId ---------------------------------------

  describe("DELETE /external/exchanges/:exchangeId", () => {
    it("removes the exchange", async () => {
      const x = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      const res = await request(app).delete(`/api/external/exchanges/${x.id}`);
      expect(res.status).toBe(200);
      expect(state.store.externalExchangesTable).toHaveLength(0);
    });

    it("returns 404 for a missing exchange", async () => {
      const res = await request(app).delete(`/api/external/exchanges/999`);
      expect(res.status).toBe(404);
    });

    it("returns 404 for a stranger and keeps the row", async () => {
      const x = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      actAs(STRANGER_ID);
      const res = await request(app).delete(`/api/external/exchanges/${x.id}`);
      expect(res.status).toBe(404);
      expect(state.store.externalExchangesTable).toHaveLength(1);
    });

    it("rejects a VIEW collaborator (403)", async () => {
      const x = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      addCollaborator(VIEWER_ID, "VIEWER");
      actAs(VIEWER_ID);
      const res = await request(app).delete(`/api/external/exchanges/${x.id}`);
      expect(res.status).toBe(403);
      expect(state.store.externalExchangesTable).toHaveLength(1);
    });
  });

  // ----- Stranded-currency guard (EXCHANGE_RATE_IN_USE) -----------------------

  describe("stranding guard: mutations can't remove a currency's only rate source", () => {
    function seedExpense(row: Row) {
      state.store.dailyExpensesTable.push({
        id: (state.seq.dailyExpensesTable =
          (state.seq.dailyExpensesTable ?? 0) + 1),
        tripId: TRIP_ID,
        activityId: null,
        expenseDate: "2026-03-02",
        deletedAt: null,
        category: "Food",
        description: "Lunch",
        amountPaid: 100,
        exchangeRate: 588,
        amountLak: 58800,
        paymentMethod: "CASH",
        recordedBy: null,
        recordedByUserId: null,
        ...row,
      });
    }

    it("blocks DELETE when expenses exist in the exchanged currency (422)", async () => {
      const x = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      seedExpense({ currency: "THB" });
      const res = await request(app).delete(`/api/external/exchanges/${x.id}`);
      expect(res.status).toBe(422);
      expect(res.body.code).toBe("EXCHANGE_RATE_IN_USE");
      expect(res.body.currencies).toEqual(["THB"]);
      expect(res.body.error).toContain("THB");
      expect(state.store.externalExchangesTable).toHaveLength(1);
    });

    it("allows DELETE when the only expenses in that currency are soft-deleted", async () => {
      const x = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      seedExpense({
        currency: "THB",
        deletedAt: new Date("2026-03-04T00:00:00Z"),
      });
      const res = await request(app).delete(`/api/external/exchanges/${x.id}`);
      expect(res.status).toBe(200);
      expect(state.store.externalExchangesTable).toHaveLength(0);
    });

    it("allows DELETE when the currency still has a configured rate", async () => {
      // THB is in the plan's configured exchangeRates, so the derived rate
      // disappearing still leaves a usable (configured) rate.
      state.store.tripsTable[0].exchangeRates = [
        { currency: "USD", rate: 20000 },
        { currency: "THB", rate: 600 },
      ];
      const x = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      seedExpense({ currency: "THB" });
      const res = await request(app).delete(`/api/external/exchanges/${x.id}`);
      expect(res.status).toBe(200);
      expect(state.store.externalExchangesTable).toHaveLength(0);
    });

    it("allows DELETE when another exchange still provides the rate", async () => {
      const x = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      seedExchange({
        fromCurrency: "USD",
        amountGiven: 50,
        toCurrency: "THB",
        amountReceived: 1700,
      });
      seedExpense({ currency: "THB" });
      const res = await request(app).delete(`/api/external/exchanges/${x.id}`);
      expect(res.status).toBe(200);
      expect(state.store.externalExchangesTable).toHaveLength(1);
    });

    it("blocks DELETE on a chained loss (USD→THB removal strands VND expenses)", async () => {
      const first = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      seedExchange({
        fromCurrency: "THB",
        amountGiven: 1000,
        toCurrency: "VND",
        amountReceived: 750000,
      });
      seedExpense({ currency: "VND" });
      const res = await request(app).delete(
        `/api/external/exchanges/${first.id}`,
      );
      expect(res.status).toBe(422);
      expect(res.body.code).toBe("EXCHANGE_RATE_IN_USE");
      expect(res.body.currencies).toEqual(["VND"]);
      expect(state.store.externalExchangesTable).toHaveLength(2);
    });

    it("blocks PATCH that re-points the only rate source away from a spent currency", async () => {
      const x = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      seedExpense({ currency: "THB" });
      const res = await request(app)
        .patch(`/api/external/exchanges/${x.id}`)
        .send({ toCurrency: "VND", amountReceived: 750000 });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe("EXCHANGE_RATE_IN_USE");
      expect(res.body.currencies).toEqual(["THB"]);
      expect(state.store.externalExchangesTable[0].toCurrency).toBe("THB");
    });

    it("allows PATCH that only fixes the amounts (rate stays usable)", async () => {
      const x = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      seedExpense({ currency: "THB" });
      const res = await request(app)
        .patch(`/api/external/exchanges/${x.id}`)
        .send({ amountGiven: 110, amountReceived: 3850 });
      expect(res.status).toBe(200);
      expect(state.store.externalExchangesTable[0]).toMatchObject({
        amountGiven: 110,
        amountReceived: 3850,
      });
    });

    it("allows DELETE when expenses exist only in unaffected currencies", async () => {
      const x = seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      seedExpense({ currency: "USD" });
      seedExpense({ currency: "LAK" });
      const res = await request(app).delete(`/api/external/exchanges/${x.id}`);
      expect(res.status).toBe(200);
      expect(state.store.externalExchangesTable).toHaveLength(0);
    });
  });

  // ----- GET detail: exchanges + effectiveRates + cashBalances ---------------

  describe("GET /external/trips/:tripId derived surfaces", () => {
    it("serializes exchanges with the derived rate", async () => {
      seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      const res = await request(app).get(`/api/external/trips/${TRIP_ID}`);
      expect(res.status).toBe(200);
      expect(res.body.exchanges).toHaveLength(1);
      expect(res.body.exchanges[0]).toMatchObject({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
        rate: 35,
      });
    });

    it("derived rate replaces the configured rate (weighted average)", async () => {
      // 100 USD -> 3500 THB at 20,000 LAK/USD = 2,000,000 LAK for 3500 THB.
      // Then 100 USD -> 3300 THB = another 2,000,000 LAK for 3300 THB.
      // Weighted THB rate = 4,000,000 / 6,800 ≈ 588.235 LAK per THB.
      seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3300,
      });
      const res = await request(app).get(`/api/external/trips/${TRIP_ID}`);
      expect(res.status).toBe(200);
      const rates = res.body.trip.effectiveRates as {
        currency: string;
        rate: number;
      }[];
      const usd = rates.find((r) => r.currency === "USD");
      const thb = rates.find((r) => r.currency === "THB");
      expect(usd?.rate).toBe(20000);
      expect(thb?.rate).toBeCloseTo(4000000 / 6800, 3);
    });

    it("computes cash balances: brought − given + received − cash spend", async () => {
      seedExchange({
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3500,
      });
      state.store.dailyExpensesTable.push(
        {
          id: 1,
          tripId: TRIP_ID,
          activityId: null,
          expenseDate: "2026-03-02",
          deletedAt: null,
          category: "Food",
          description: "Lunch",
          amountPaid: 500,
          currency: "THB",
          exchangeRate: 588,
          amountLak: 294000,
          paymentMethod: "CASH",
          recordedBy: null,
          recordedByUserId: null,
        },
        {
          id: 2,
          tripId: TRIP_ID,
          activityId: null,
          expenseDate: "2026-03-03",
          deletedAt: null,
          category: "Hotel",
          description: "Room",
          amountPaid: 200,
          currency: "USD",
          exchangeRate: 20000,
          amountLak: 4000000,
          paymentMethod: "CREDIT_CARD",
          recordedBy: null,
          recordedByUserId: null,
        },
      );
      const res = await request(app).get(`/api/external/trips/${TRIP_ID}`);
      expect(res.status).toBe(200);
      const balances = res.body.summary.cashBalances as {
        currency: string;
        amount: number;
      }[];
      const usd = balances.find((b) => b.currency === "USD");
      const thb = balances.find((b) => b.currency === "THB");
      // USD: 1000 brought − 100 exchanged away; the $200 CREDIT_CARD spend
      // must NOT reduce cash.
      expect(usd?.amount).toBe(900);
      // THB: 3500 received − 500 cash spend.
      expect(thb?.amount).toBe(3000);
    });

    it("returns empty balances for a plan with no cash and no exchanges", async () => {
      state.store.tripsTable[0].cashAmounts = null;
      state.store.tripsTable[0].totalCash = null;
      const res = await request(app).get(`/api/external/trips/${TRIP_ID}`);
      expect(res.status).toBe(200);
      expect(res.body.summary.cashBalances).toEqual([]);
      expect(res.body.exchanges).toEqual([]);
    });
  });
});
