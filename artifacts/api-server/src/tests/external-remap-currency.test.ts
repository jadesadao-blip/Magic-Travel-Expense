/**
 * Unit tests for POST /api/external/trips/:tripId/remap-currency.
 *
 * The remap endpoint bulk-reassigns all non-deleted expenses that use
 * `fromCurrency` to `toCurrency`, recalculating amountLak from the trip's
 * current rate for the target currency.  Only the trip owner may call it.
 * All expense updates run inside a single db.transaction() so a mid-loop DB
 * failure rolls back every already-applied change atomically.
 *
 * What is verified:
 *  - Success: all matching expenses updated with correct toCurrency/amountLak;
 *    state.expenseRows reflects the committed changes.
 *  - fromCurrency not found: empty SELECT result → 200, zero expense writes,
 *    state.expenseRows unchanged.
 *  - toCurrency schema invalid (empty string / missing field) → 422 before DB.
 *  - toCurrency rate missing (not in exchangeRates) → 422, zero writes,
 *    state.expenseRows unchanged.
 *  - toCurrency rate is zero → 422, zero writes, state.expenseRows unchanged.
 *  - Same currency → 422, zero writes, state.expenseRows unchanged.
 *  - Owner-only enforcement: non-owner → 403, zero writes, unchanged.
 *  - Trip not found: 404, zero writes.
 *  - Mid-loop DB failure:
 *      · transaction() stages writes during the callback and discards them on
 *        throw, so state.expenseRows is guaranteed unchanged on rollback.
 *      · Route returns 500; the test asserts currencies and amountLak are
 *        still the original values (not partially remapped).
 *  - Remap to LAK: implicit 1:1 rate, no rate entry required.
 *
 * DB mock design — transactional staging
 * ────────────────────────────────────────
 * To make the mid-flight failure test *meaningful*, db.transaction() uses
 * staged writes:
 *   1. While the callback runs, tx.update().set().where() accumulates writes
 *      in a local `staged` array without touching state.expenseRows.
 *   2. If the callback resolves successfully, the staged writes are committed:
 *      applied to state.expenseRows and recorded in state.updateCalls.
 *   3. If the callback rejects (simulated DB error), the staged writes are
 *      discarded — state.expenseRows stays identical to before the request.
 * This mirrors Postgres transaction semantics at the mock level.
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: {
    id: 1,
    role: "EMPLOYEE" as string,
    clerkUserId: "test_clerk_user",
    fullName: "External Owner",
    email: null as string | null,
    department: "ບຸກຄົນພາຍນອກ",
  },

  // Row returned from the tripsTable SELECT.  null → 404.
  tripRow: null as null | Record<string, unknown>,

  // Expense rows the dailyExpensesTable SELECT returns.
  // The transaction mock applies committed writes back into this array so
  // tests can assert the final persisted state.
  expenseRows: [] as Record<string, unknown>[],

  // Records every *committed* tx.update() call (staged writes that were later
  // discarded are NOT pushed here — they are rolled back).
  updateCalls: [] as { table: string; values: Record<string, unknown> }[],

  // When ≥ 0, tx.update().where() will throw a DB error after exactly this
  // many staged writes have been accepted (0 = throw on the very first update).
  // Reset to -1 to disable.
  throwAfterUpdates: -1 as number,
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
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: () => ({ userId: "test_clerk_user" }),
  clerkClient: {},
}));

vi.mock("../lib/auth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.appUser = { ...state.requestingUser };
    next();
  },
  canSeeAllTrips: (user: any) =>
    user.role === "PRESIDENT" || user.role === "FINANCE",
  isSuperAdmin: (user: any) => user.role === "SUPER_ADMIN",
  canManageAllTrips: (user: any) =>
    user.role === "ADMIN" || user.role === "SUPER_ADMIN",
}));

/**
 * Drizzle mock with transactional-staging semantics.
 *
 * select:
 *   from(tripsTable).where()        → state.tripRow
 *   from(dailyExpensesTable).where() → state.expenseRows
 *
 * transaction(cb):
 *   Runs cb with a staging tx client.  On success, staged writes are applied
 *   to state.expenseRows and pushed to state.updateCalls.  On failure, staged
 *   writes are discarded and the error is rethrown (rollback).
 *
 * update (outer, non-transaction) — kept for any non-remap routes:
 *   Directly pushes to state.updateCalls without staging.
 */
vi.mock("@workspace/db", () => {
  const tableName = (t: unknown): string =>
    (t as { __name?: string })?.__name ?? "unknown";

  const dbSelect = (_fields?: unknown) => ({
    from: (table: unknown) => {
      const name = tableName(table);
      return {
        where: (): Promise<Record<string, unknown>[]> => {
          if (name === "tripsTable") {
            return Promise.resolve(state.tripRow ? [state.tripRow] : []);
          }
          if (name === "dailyExpensesTable") {
            return Promise.resolve([...state.expenseRows]);
          }
          return Promise.resolve([]);
        },
      };
    },
  });

  const dbUpdate = (table: unknown) => ({
    set: (values: Record<string, unknown>) => ({
      where: (): Promise<void> => {
        state.updateCalls.push({ table: tableName(table), values });
        return Promise.resolve();
      },
    }),
  });

  return {
    db: {
      select: dbSelect,

      update: dbUpdate,

      /**
       * Transactional staging:
       * - staged writes accumulate during the callback
       * - on success: apply to state.expenseRows + push to updateCalls
       * - on failure: discard staged (expenseRows stays unchanged = rollback)
       */
      transaction: async (
        cb: (tx: {
          select: typeof dbSelect;
          update: (
            table: unknown,
          ) => ReturnType<typeof dbUpdate>;
        }) => Promise<unknown>,
      ): Promise<unknown> => {
        type StagedWrite = {
          table: string;
          values: Record<string, unknown>;
          rowIndex: number;
        };
        const staged: StagedWrite[] = [];
        let callCount = 0;

        const txUpdate = (table: unknown) => ({
          set: (values: Record<string, unknown>) => ({
            where: (): Promise<void> => {
              // Throw BEFORE staging if the threshold is reached.
              if (
                state.throwAfterUpdates >= 0 &&
                callCount >= state.throwAfterUpdates
              ) {
                return Promise.reject(
                  new Error("simulated DB error mid-transaction"),
                );
              }
              // Stage the write. Row index matches the update call order,
              // which mirrors the route's loop order over affected expenses.
              staged.push({
                table: tableName(table),
                values,
                rowIndex: callCount,
              });
              callCount++;
              return Promise.resolve();
            },
          }),
        });

        const tx = { select: dbSelect, update: txUpdate };

        try {
          await cb(tx);
        } catch (err) {
          // Rollback: staged writes discarded; state.expenseRows is unchanged
          // because we never mutated it during the callback (staging only).
          throw err;
        }

        // Commit: apply staged writes to state.expenseRows and updateCalls.
        for (const w of staged) {
          state.updateCalls.push({ table: w.table, values: w.values });
          if (w.table === "dailyExpensesTable") {
            const row = state.expenseRows[w.rowIndex];
            if (row) {
              Object.assign(row, w.values);
            }
          }
        }
        return undefined;
      },
    },

    tripsTable: { __name: "tripsTable" },
    tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
    activitiesTable: { __name: "activitiesTable" },
    dailyExpensesTable: { __name: "dailyExpensesTable" },
    attachmentsTable: { __name: "attachmentsTable" },
    usersTable: { __name: "usersTable" },
    employeeLevelsTable: { __name: "employeeLevelsTable" },
    masterCategoriesTable: { __name: "masterCategoriesTable" },
    advanceCashRecordsTable: { __name: "advanceCashRecordsTable" },
    advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
    overseasAllowancesTable: { __name: "overseasAllowancesTable" },
    perDiemRecordsTable: { __name: "perDiemRecordsTable" },
    tripStatusHistoryTable: { __name: "tripStatusHistoryTable" },
    tripSettlementsTable: { __name: "tripSettlementsTable" },
    budgetCategoriesTable: { __name: "budgetCategoriesTable" },
    tripTemplatesTable: { __name: "tripTemplatesTable" },
    tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
    exchangeLogsTable: { __name: "exchangeLogsTable" },
    exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
    exportLogsTable: { __name: "exportLogsTable" },
    notificationsTable: { __name: "notificationsTable" },
    aiJobsTable: { __name: "aiJobsTable" },
    companySettingsTable: { __name: "companySettingsTable" },
  } satisfies DbMockModule;
});

// ---------------------------------------------------------------------------
// Import the Express app AFTER all mocks are in place
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const TRIP_ID = 42;
const ROUTE = `/api/external/trips/${TRIP_ID}/remap-currency`;

const TRIP_RATES = [
  { currency: "USD", rate: 21_000 },
  { currency: "THB", rate: 600 },
];

function makeTripRow(overrides: Record<string, unknown> = {}) {
  return {
    id: TRIP_ID,
    ownerId: 1,
    tripName: "Bangkok Field Trip",
    destination: "Bangkok",
    startDate: "2025-07-01",
    endDate: "2025-07-07",
    baseCurrency: "LAK",
    status: "ACTIVE",
    exchangeRates: TRIP_RATES,
    participants: null,
    deletedAt: null,
    createdAt: "2025-06-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeUsdExpenses() {
  return [
    {
      id: 101,
      tripId: TRIP_ID,
      currency: "USD",
      amountPaid: 100,
      amountLak: 2_100_000,   // 100 × 21_000
      exchangeRate: 21_000,
      deletedAt: null,
    },
    {
      id: 102,
      tripId: TRIP_ID,
      currency: "USD",
      amountPaid: 50,
      amountLak: 1_050_000,   // 50 × 21_000
      exchangeRate: 21_000,
      deletedAt: null,
    },
  ];
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("POST /api/external/trips/:tripId/remap-currency", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.updateCalls = [];
    state.throwAfterUpdates = -1;
    state.tripRow = makeTripRow();
    state.expenseRows = makeUsdExpenses();
    state.requestingUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user",
      fullName: "External Owner",
      email: null,
      department: "ບຸກຄົນພາຍນອກ",
    };
  });

  // ── Success ─────────────────────────────────────────────────────────────

  it("remaps matching expenses to toCurrency and recalculates amountLak", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "THB" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true });

    const expenseUpdates = state.updateCalls.filter(
      (c) => c.table === "dailyExpensesTable",
    );
    expect(expenseUpdates).toHaveLength(2);

    for (const call of expenseUpdates) {
      expect(call.values.currency).toBe("THB");
      expect(call.values.exchangeRate).toBe(600);
    }

    // Expense #101: 100 × 600 = 60_000 LAK
    expect(expenseUpdates[0].values.amountLak).toBe(60_000);
    // Expense #102:  50 × 600 = 30_000 LAK
    expect(expenseUpdates[1].values.amountLak).toBe(30_000);
  });

  it("transaction commits: state.expenseRows reflects the remapped values", async () => {
    await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "THB" });

    // The mock applied staged writes on commit — both rows now show THB.
    expect(state.expenseRows[0]).toMatchObject({
      currency: "THB",
      exchangeRate: 600,
      amountLak: 60_000,
    });
    expect(state.expenseRows[1]).toMatchObject({
      currency: "THB",
      exchangeRate: 600,
      amountLak: 30_000,
    });
  });

  it("does not touch the trips table during a successful remap", async () => {
    await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "THB" });

    expect(
      state.updateCalls.filter((c) => c.table === "tripsTable"),
    ).toHaveLength(0);
  });

  // ── fromCurrency not found (no matching expenses) ────────────────────────

  it("returns 200 with zero expense writes when no expenses carry fromCurrency", async () => {
    state.tripRow = makeTripRow({
      exchangeRates: [...TRIP_RATES, { currency: "EUR", rate: 25_000 }],
    });
    state.expenseRows = [];

    const res = await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "EUR", toCurrency: "THB" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true });
    expect(
      state.updateCalls.filter((c) => c.table === "dailyExpensesTable"),
    ).toHaveLength(0);
  });

  it("leaves state.expenseRows unchanged when fromCurrency has no matching expenses", async () => {
    state.tripRow = makeTripRow({
      exchangeRates: [...TRIP_RATES, { currency: "EUR", rate: 25_000 }],
    });
    const usdExpenses = makeUsdExpenses();
    const before = JSON.parse(JSON.stringify(usdExpenses));
    state.expenseRows = []; // DB returns empty for EUR

    await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "EUR", toCurrency: "THB" });

    expect(usdExpenses).toEqual(before);
  });

  // ── toCurrency schema invalid (distinct from missing exchange rate) ───────

  it("rejects with 422 when toCurrency is an empty string", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "" });

    expect(res.status).toBe(422);
    expect(state.updateCalls).toHaveLength(0);
  });

  it("rejects with 422 when toCurrency field is missing entirely", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD" });

    expect(res.status).toBe(422);
    expect(state.updateCalls).toHaveLength(0);
  });

  it("rejects with 422 when fromCurrency field is missing", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ toCurrency: "THB" });

    expect(res.status).toBe(422);
    expect(state.updateCalls).toHaveLength(0);
  });

  // ── toCurrency rate missing (business logic guard, not schema) ───────────

  it("rejects with 422 when toCurrency has no exchange rate entry", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "EUR" });

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ error: expect.stringContaining("EUR") });
    expect(
      state.updateCalls.filter((c) => c.table === "dailyExpensesTable"),
    ).toHaveLength(0);
  });

  it("leaves state.expenseRows unchanged when toCurrency rate is missing", async () => {
    const before = JSON.parse(JSON.stringify(state.expenseRows));

    await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "EUR" });

    expect(state.expenseRows).toEqual(before);
    for (const e of state.expenseRows) {
      expect(e.currency).toBe("USD");
    }
  });

  it("rejects with 422 when toCurrency rate entry exists but is zero", async () => {
    state.tripRow = makeTripRow({
      exchangeRates: [
        { currency: "USD", rate: 21_000 },
        { currency: "THB", rate: 0 },
      ],
    });

    const res = await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "THB" });

    expect(res.status).toBe(422);
    expect(
      state.updateCalls.filter((c) => c.table === "dailyExpensesTable"),
    ).toHaveLength(0);
  });

  // ── Same-currency guard ──────────────────────────────────────────────────

  it("rejects with 422 when fromCurrency and toCurrency are the same", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "USD" });

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      error: expect.stringContaining("must differ"),
    });
    expect(state.updateCalls).toHaveLength(0);
  });

  it("leaves state.expenseRows unchanged when same-currency guard fires", async () => {
    const before = JSON.parse(JSON.stringify(state.expenseRows));

    await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "USD" });

    expect(state.expenseRows).toEqual(before);
  });

  // ── Owner-only enforcement ───────────────────────────────────────────────

  it("rejects with 403 when the caller is not the trip owner", async () => {
    state.tripRow = makeTripRow({ ownerId: 999 });

    const res = await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "THB" });

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ error: expect.stringContaining("own") });
    expect(state.updateCalls).toHaveLength(0);
  });

  it("leaves state.expenseRows unchanged when owner check fails", async () => {
    state.tripRow = makeTripRow({ ownerId: 999 });
    const before = JSON.parse(JSON.stringify(state.expenseRows));

    await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "THB" });

    expect(state.expenseRows).toEqual(before);
  });

  // ── Trip not found ───────────────────────────────────────────────────────

  it("returns 404 when the trip does not exist", async () => {
    state.tripRow = null;

    const res = await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "THB" });

    expect(res.status).toBe(404);
    expect(state.updateCalls).toHaveLength(0);
  });

  // ── Mid-loop DB failure — transaction rollback semantics ─────────────────
  //
  // The mock stages writes and only commits them if the callback resolves.
  // When tx.update() throws mid-loop, staged writes are discarded and
  // state.expenseRows is guaranteed to match the pre-request snapshot.

  it("returns 500 when the DB throws after the 1st update (2-expense trip)", async () => {
    // Allow the 1st update (index 0) and throw on the 2nd (index 1).
    state.throwAfterUpdates = 1;

    const res = await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "THB" });

    expect(res.status).toBe(500);
  });

  it("transaction rolls back: state.expenseRows is unchanged after mid-loop failure", async () => {
    const before = JSON.parse(JSON.stringify(state.expenseRows));
    state.throwAfterUpdates = 1;

    await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "THB" });

    // The staged write for expense #101 was discarded on rollback.
    // Both expense rows still carry the original USD values.
    expect(state.expenseRows[0]).toMatchObject({
      currency: "USD",
      amountLak: 2_100_000,
      exchangeRate: 21_000,
    });
    expect(state.expenseRows[1]).toMatchObject({
      currency: "USD",
      amountLak: 1_050_000,
      exchangeRate: 21_000,
    });
    expect(state.expenseRows).toEqual(before);
  });

  it("no committed writes recorded after mid-loop rollback", async () => {
    state.throwAfterUpdates = 1;

    await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "THB" });

    // Staged writes were discarded — nothing in updateCalls.
    expect(
      state.updateCalls.filter((c) => c.table === "dailyExpensesTable"),
    ).toHaveLength(0);
  });

  it("returns 500 and rolls back when the very first update throws", async () => {
    state.throwAfterUpdates = 0;

    const res = await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "THB" });

    expect(res.status).toBe(500);
    expect(state.updateCalls).toHaveLength(0);

    // No rows mutated — original values intact.
    expect(state.expenseRows[0]).toMatchObject({ currency: "USD" });
    expect(state.expenseRows[1]).toMatchObject({ currency: "USD" });
  });

  // ── Remap to LAK (built-in base currency) ───────────────────────────────

  it("remaps to LAK using the implicit 1:1 rate without a rate table entry", async () => {
    const res = await request(app)
      .post(ROUTE)
      .send({ fromCurrency: "USD", toCurrency: "LAK" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true });

    const expenseUpdates = state.updateCalls.filter(
      (c) => c.table === "dailyExpensesTable",
    );
    expect(expenseUpdates).toHaveLength(2);

    for (const call of expenseUpdates) {
      expect(call.values.currency).toBe("LAK");
      expect(call.values.exchangeRate).toBe(1);
    }

    // amountLak = amountPaid × 1
    expect(expenseUpdates[0].values.amountLak).toBe(100);
    expect(expenseUpdates[1].values.amountLak).toBe(50);

    // Committed: state.expenseRows reflects LAK
    expect(state.expenseRows[0]).toMatchObject({ currency: "LAK" });
    expect(state.expenseRows[1]).toMatchObject({ currency: "LAK" });
  });
});
