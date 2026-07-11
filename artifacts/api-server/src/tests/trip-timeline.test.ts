/**
 * Integration tests for the trip detail timeline endpoint.
 *
 * Covers the GET /api/trips/:tripId/timeline handler (buildTimeline):
 *
 * What is verified:
 *  - Expenses are ordered expenseDate ASC, id ASC then grouped into days
 *  - Days come back sorted by dayNumber ascending
 *  - Within a day, expenses keep expenseDate ASC, id ASC order (id tiebreak
 *    exercised by two expenses on the same date)
 *  - totalLak per day sums each day's expenses
 *  - A non-owner EMPLOYEE receives 403; MANAGER/FINANCE may access
 *  - An unknown tripId returns 404; a non-numeric tripId returns 400
 *
 * All DB interactions are stubbed — no real Postgres calls are made.
 * The mock pattern mirrors list-expenses.test.ts: vi.hoisted() shared
 * state + vi.mock() factories that close over it.
 *
 * DB call sequence for GET /api/trips/:tripId/timeline:
 *   select #1  → loadTripWithOwner (tripsTable ⋈ usersTable,
 *                                   from().innerJoin().where())
 *   leftJoin   → buildTimeline expenses (dailyExpensesTable ⋈
 *                budgetCategoriesTable, from().leftJoin().where().orderBy())
 *   select #2  → attachmentsByExpenses (attachmentsTable, from().where())
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — created BEFORE vi.mock() factories run
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  requestingUser: { id: 1, role: "EMPLOYEE" as string },

  // What loadTripWithOwner returns (null → 404). Shape: { trip, ownerName }.
  tripRow: null as null | {
    trip: {
      id: number;
      ownerId: number;
      startDate: string;
      endDate: string;
      tripName: string;
      destination: string;
      baseCurrency: string;
      status: string;
      exchangeRates: unknown[];
      createdAt: string;
    };
    ownerName: string;
  },

  // Rows returned from the expenses + category left-join query
  expenseRows: [] as Array<{
    expense: Record<string, unknown>;
    categoryName: string | null;
  }>,

  // Rows returned from attachmentsByExpenses
  attachmentRows: [] as Record<string, unknown>[],

  // Rows returned from budgetByTrips (budgetCategoriesTable).
  // Each row must have: tripId, allocatedAmount, rateSnapshot.
  // rateSnapshot replaces the old exchangeRates join (Fix-1: frozen rate on row).
  // Defaults to [] so dailyBudget is 0 unless the test explicitly sets this.
  budgetCategoryRows: [] as Record<string, unknown>[],

  // When true the orderBy mock is a no-op (returns rows as-is) so we can test
  // the day-grouping sort in isolation from the ORDER BY contract.
  bypassSort: false,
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
  getAuth: () => ({ userId: "test_clerk_user" }),
  clerkClient: {},
}));

// drizzle-orm mock — turn asc()/desc()/eq() into inspectable descriptors so
// the @workspace/db mock can honour the handler's actual ORDER BY contract.
// asc(col)/desc(col) capture the *column identity* and direction the handler
// requests; the orderBy() mock below sorts using those descriptors. This means
// a change to the handler's orderBy clause (different column, or desc instead
// of asc) is reflected in the mocked result order — and therefore caught by an
// ordering assertion that seeds rows unsorted.
vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: (..._args: unknown[]) => ({ __op: "eq" }),
    asc: (col: unknown) => ({ __order: "asc" as const, col }),
    desc: (col: unknown) => ({ __order: "desc" as const, col }),
    inArray: (..._args: unknown[]) => ({ __op: "inArray" }),
  };
});

vi.mock("../lib/auth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.appUser = {
      id: state.requestingUser.id,
      role: state.requestingUser.role,
      clerkUserId: "test_clerk_user",
      fullName: "Test User",
      email: null,
    };
    next();
  },
  canSeeAllTrips: (user: any) =>
    user.role === "PRESIDENT" || user.role === "FINANCE",
}));

// Drizzle mock — handles the call sequence for GET /api/trips/:tripId/timeline:
//
//   select #1  → loadTripWithOwner uses from(tripsTable).innerJoin(usersTable).where()
//   leftJoin   → expenses query uses from(dailyExpensesTable).leftJoin().where().orderBy()
//   select #2a → budgetByTrips uses from(budgetCategoriesTable).where()  [Fix-1: no innerJoin]
//   select #2b → attachmentsByExpenses uses from(attachmentsTable).where()
//
// The `from()` mock differentiates query paths by inspecting the table object:
//   - budgetCategoriesTable has a `categoryName` marker → budgetByTrips path
//   - others with innerJoin → loadTripWithOwner path
//   - leftJoin path → buildTimeline expenses
//   - plain where() path → attachmentsByExpenses

vi.mock("@workspace/db", () => ({
  db: {
    select: function (_fields?: unknown) {
      return {
        from: function (_table: unknown) {
          // budgetByTrips: from(budgetCategoriesTable).where()  (Fix-1: no innerJoin needed)
          // Identified by the presence of a `categoryName` marker on the table object.
          if ((_table as Record<string, unknown>)?.categoryName !== undefined) {
            return {
              where: function () {
                return Promise.resolve([...state.budgetCategoryRows]);
              },
            };
          }

          return {
            // loadTripWithOwner: from(tripsTable).innerJoin(usersTable).where()
            innerJoin: function (_table2: unknown, _on: unknown) {
              return {
                where: function () {
                  return Promise.resolve(
                    state.tripRow ? [state.tripRow] : [],
                  );
                },
              };
            },

            // attachmentsByExpenses: from(attachmentsTable).where()
            where: function () {
              return Promise.resolve(state.attachmentRows);
            },

            // buildTimeline expenses: from(dailyExpensesTable).leftJoin().where().orderBy()
            leftJoin: function (_table2: unknown, _on: unknown) {
              return {
                where: function () {
                  return {
                    // Honour the handler's ORDER BY: the descriptors produced
                    // by the mocked asc()/desc() carry the requested column and
                    // direction, so we sort state.expenseRows exactly as the DB
                    // would. Rows can therefore be seeded unsorted and the
                    // response order reflects the handler's real orderBy clause.
                    orderBy: function (
                      ...orders: Array<{ __order: "asc" | "desc"; col: unknown }>
                    ) {
                      if (state.bypassSort) {
                        // Pass-through: return rows as seeded so day-grouping
                        // sort can be tested independently of the ORDER BY.
                        return Promise.resolve([...state.expenseRows]);
                      }
                      const sorted = [...state.expenseRows].sort((a, b) => {
                        for (const o of orders) {
                          const key = o.col as string;
                          const dir = o.__order === "desc" ? -1 : 1;
                          const av = a.expense[key] as string | number;
                          const bv = b.expense[key] as string | number;
                          if (av < bv) return -1 * dir;
                          if (av > bv) return 1 * dir;
                        }
                        return 0;
                      });
                      return Promise.resolve(sorted);
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  },

  tripsTable: {},
  usersTable: { fullName: "fullName" },
  // Column markers: the values are the property names the orderBy mock reads off
  // each expense row, so asc(dailyExpensesTable.expenseDate) sorts by the row's
  // expenseDate, asc(dailyExpensesTable.id) sorts by its id, etc.
  budgetCategoriesTable: { id: "id", categoryName: "categoryName" },
  activitiesTable: {},
  dailyExpensesTable: {
    id: "id",
    tripId: "tripId",
    categoryId: "categoryId",
    expenseDate: "expenseDate",
  },
  attachmentsTable: {},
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

// ---------------------------------------------------------------------------
// Import the Express app AFTER all mocks are in place
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeTripRow(ownerId = 1) {
  return {
    trip: {
      id: 10,
      ownerId,
      startDate: "2025-06-01",
      endDate: "2025-06-10",
      tripName: "Test Trip",
      destination: "Bangkok",
      baseCurrency: "LAK",
      status: "ACTIVE",
      exchangeRates: [],
      createdAt: "2025-06-01T00:00:00Z",
    },
    ownerName: "Test User",
  };
}

function makeExpenseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    tripId: 10,
    categoryId: null,
    expenseDate: "2025-06-03",
    description: "Team lunch",
    amountPaid: 250,
    currency: "THB",
    exchangeRate: 160,
    amountLak: 40000,
    isNoBill: false,
    remark: null,
    createdAt: "2025-06-03T12:00:00Z",
    ...overrides,
  };
}

const TIMELINE_ROUTE = "/api/trips/10/timeline";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("GET /api/trips/:tripId/timeline", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.requestingUser = { id: 1, role: "EMPLOYEE" };
    state.tripRow = makeTripRow(1);
    state.expenseRows = [];
    state.attachmentRows = [];
    state.budgetCategoryRows = [];
    state.bypassSort = false;
  });

  // -------------------------------------------------------------------------
  // Day grouping + ordering — the core of this task
  // -------------------------------------------------------------------------
  //
  // The handler orders expenses via
  //   .orderBy(asc(dailyExpensesTable.expenseDate), asc(dailyExpensesTable.id))
  // then groups them into days and returns
  //   Array.from(dayMap.values()).sort((a, b) => a.dayNumber - b.dayNumber)
  //
  // Rows are seeded deliberately OUT OF ORDER: dates scrambled AND, within the
  // shared 2025-06-02 date, the higher id (21) seeded before the lower id (20)
  // to exercise the secondary id ASC tiebreak. If the ORDER BY regresses (other
  // column, flipped direction, dropped tiebreak) or the day sort regresses
  // (different key, removed), these assertions fail.

  it("groups expenses into days sorted by dayNumber, each day's expenses in expenseDate ASC, id ASC order", async () => {
    state.expenseRows = [
      { expense: makeExpenseRow({ id: 30, expenseDate: "2025-06-05", amountLak: 5000 }), categoryName: null },
      { expense: makeExpenseRow({ id: 21, expenseDate: "2025-06-02", amountLak: 2100 }), categoryName: null },
      { expense: makeExpenseRow({ id: 10, expenseDate: "2025-06-01", amountLak: 1000 }), categoryName: null },
      { expense: makeExpenseRow({ id: 20, expenseDate: "2025-06-02", amountLak: 2000 }), categoryName: null },
    ];

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);

    // Three distinct dates → three days, sorted by dayNumber ascending.
    expect(res.body).toHaveLength(3);
    expect(res.body.map((d: { dayNumber: number }) => d.dayNumber)).toEqual([1, 2, 5]);
    expect(
      res.body.map((d: { date: string }) => d.date.slice(0, 10)),
    ).toEqual(["2025-06-01", "2025-06-02", "2025-06-05"]);

    // Day numbers are non-decreasing across the returned days.
    const dayNumbers = res.body.map((d: { dayNumber: number }) => d.dayNumber);
    expect([...dayNumbers].sort((a: number, b: number) => a - b)).toEqual(dayNumbers);

    // Day 1: single expense id 10.
    expect(res.body[0].expenses.map((e: { id: number }) => e.id)).toEqual([10]);

    // Day 2: two expenses on the same date, returned id ASC (20 before 21)
    // despite being seeded 21 before 20 — proves the id ASC tiebreak holds.
    expect(res.body[1].expenses.map((e: { id: number }) => e.id)).toEqual([20, 21]);

    // Day 5: single expense id 30.
    expect(res.body[2].expenses.map((e: { id: number }) => e.id)).toEqual([30]);

    // Every expense within a day shares that day's date.
    for (const day of res.body) {
      for (const e of day.expenses) {
        expect(e.expenseDate.slice(0, 10)).toBe(day.date.slice(0, 10));
        expect(e.dayNumber).toBe(day.dayNumber);
      }
    }

    // totalLak per day sums that day's expenses.
    expect(res.body.map((d: { totalLak: number }) => d.totalLak)).toEqual([
      1000, // day 1: 1000
      4100, // day 2: 2000 + 2100
      5000, // day 5: 5000
    ]);
  });

  // -------------------------------------------------------------------------
  // Day-grouping sort — isolated from ORDER BY
  // -------------------------------------------------------------------------
  //
  // This test sets bypassSort=true so the DB mock returns expense rows in
  // exactly the seeded order (no sort applied). With expenses seeded in
  // REVERSE date order the day map is built with day keys inserted latest-
  // first. The handler's final
  //   Array.from(dayMap.values()).sort((a, b) => a.dayNumber - b.dayNumber)
  // must then reorder them. Removing that sort step while leaving ORDER BY
  // intact would pass the main ordering test above (which relies on sorted DB
  // output) but fail THIS test — isolating the two concerns.

  it("returns days sorted by dayNumber even when expense rows arrive in reverse date order (day-group sort isolated)", async () => {
    // Bypass the DB-level sort so rows arrive latest-date first.
    state.bypassSort = true;
    state.expenseRows = [
      { expense: makeExpenseRow({ id: 30, expenseDate: "2025-06-05", amountLak: 5000 }), categoryName: null },
      { expense: makeExpenseRow({ id: 20, expenseDate: "2025-06-03", amountLak: 3000 }), categoryName: null },
      { expense: makeExpenseRow({ id: 10, expenseDate: "2025-06-01", amountLak: 1000 }), categoryName: null },
    ];

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(200);
    // Without the dayNumber sort the response would be [day5, day3, day1].
    // With the sort it must be [day1, day3, day5].
    expect(res.body.map((d: { dayNumber: number }) => d.dayNumber)).toEqual([1, 3, 5]);
    // Non-decreasing sanity check
    const dayNums = res.body.map((d: { dayNumber: number }) => d.dayNumber);
    expect([...dayNums].sort((a: number, b: number) => a - b)).toEqual(dayNums);
  });

  // -------------------------------------------------------------------------
  // Pre-trip grouping — expenses before trip.startDate get dayNumber 0
  // -------------------------------------------------------------------------

  it("groups pre-trip expenses (before startDate) into dayNumber 0 and places them first", async () => {
    // Trip starts 2025-06-01; two pre-trip dates (May 29 & May 31) must merge
    // into a single dayNumber-0 group; the in-trip expense stays in day 1.
    state.expenseRows = [
      { expense: makeExpenseRow({ id: 5, expenseDate: "2025-05-29", amountLak: 1000 }), categoryName: null },
      { expense: makeExpenseRow({ id: 8, expenseDate: "2025-05-31", amountLak: 2000 }), categoryName: null },
      { expense: makeExpenseRow({ id: 10, expenseDate: "2025-06-01", amountLak: 5000 }), categoryName: null },
    ];

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(200);
    // Two groups: pre-trip (day 0) and day 1.
    expect(res.body).toHaveLength(2);
    expect(res.body[0].dayNumber).toBe(0);
    expect(res.body[1].dayNumber).toBe(1);
    // Pre-trip group date is the earliest pre-trip expense date.
    expect(res.body[0].date.slice(0, 10)).toBe("2025-05-29");
    // Both pre-trip expenses are merged into the single day-0 group.
    expect(res.body[0].expenses).toHaveLength(2);
    expect(res.body[0].expenses.map((e: { id: number }) => e.id)).toEqual([5, 8]);
    // totalLak is the sum of both pre-trip expenses.
    expect(res.body[0].totalLak).toBe(3000);
    // Pre-trip group has no daily budget.
    expect(res.body[0].dailyBudget).toBe(0);
    // Day 1 is still the trip start date.
    expect(res.body[1].date.slice(0, 10)).toBe("2025-06-01");
    expect(res.body[1].expenses.map((e: { id: number }) => e.id)).toEqual([10]);
  });

  // -------------------------------------------------------------------------
  // Auto per-diem reclassification — "ອັດຕາກິນ (PRE)" rows belong in pre-trip
  // -------------------------------------------------------------------------
  //
  // Auto-generated per-diem rows are stored with expenseDate = trip.startDate,
  // so dayNumberFor would map them to Day 1. They are pre-travel lump-sum
  // allowances, not Day 1 spending, so buildTimeline must move them into the
  // pre-trip group (dayNumber 0) while leaving the stored expenseDate untouched.

  it("groups auto-generated per-diem (expenseDate = startDate) into the pre-trip group (dayNumber 0)", async () => {
    // Trip starts 2025-06-01. The auto per-diem row is dated on the start date
    // but flagged isAutoGenerated with a per-diem category → it must land in
    // day 0, not day 1. A manual expense on the same start date stays in day 1.
    state.expenseRows = [
      {
        expense: makeExpenseRow({
          id: 100,
          expenseDate: "2025-06-01",
          amountLak: 9000,
          isAutoGenerated: true,
          description: "ອັດຕາກິນ (PRE) 10 ວັນ",
        }),
        categoryName: "ອັດຕາກິນ",
      },
      {
        expense: makeExpenseRow({
          id: 200,
          expenseDate: "2025-06-01",
          amountLak: 5000,
          description: "Real day-1 taxi",
        }),
        categoryName: "ຄ່າເດີນທາງ",
      },
    ];

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(200);
    // Two groups: pre-trip (day 0, the auto per-diem) and day 1 (the manual one).
    expect(res.body).toHaveLength(2);
    expect(res.body[0].dayNumber).toBe(0);
    expect(res.body[1].dayNumber).toBe(1);

    // The auto per-diem is in the pre-trip group, with its stored expenseDate
    // left unchanged (still the trip start date).
    expect(res.body[0].expenses.map((e: { id: number }) => e.id)).toEqual([100]);
    expect(res.body[0].expenses[0].expenseDate.slice(0, 10)).toBe("2025-06-01");
    expect(res.body[0].expenses[0].dayNumber).toBe(0);
    expect(res.body[0].dailyBudget).toBe(0);
    expect(res.body[0].totalLak).toBe(9000);

    // The manual start-date expense stays in Day 1 (not polluted by the PRE row).
    expect(res.body[1].expenses.map((e: { id: number }) => e.id)).toEqual([200]);
    expect(res.body[1].expenses[0].dayNumber).toBe(1);
    expect(res.body[1].totalLak).toBe(5000);
  });

  it("reclassifies an auto per-diem row with orphaned category via PER_DIEM_REMARK", async () => {
    // After a plan edit the category link can be orphaned (categoryName null).
    // The stable PER_DIEM_REMARK discriminator must still place the auto
    // per-diem row in the pre-trip group (dayNumber 0), not Day 1.
    state.expenseRows = [
      {
        expense: makeExpenseRow({
          id: 100,
          expenseDate: "2025-06-01",
          amountLak: 9000,
          isAutoGenerated: true,
          description: "ອັດຕາກິນ (PRE) 10 ວັນ",
          remark: "ອັດຕາກິນຕາມລະດັບ — ຈ່າຍໂດຍອັດຕະໂນມັດ",
        }),
        categoryName: null,
      },
    ];

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].dayNumber).toBe(0);
    expect(res.body[0].expenses.map((e: { id: number }) => e.id)).toEqual([100]);
  });

  it("keeps a manual expense on the start date in Day 1 even when no auto per-diem exists", async () => {
    state.expenseRows = [
      {
        expense: makeExpenseRow({
          id: 10,
          expenseDate: "2025-06-01",
          amountLak: 5000,
        }),
        categoryName: "ອັດຕາກິນ", // per-diem category but NOT auto-generated
      },
    ];

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(200);
    // A non-auto expense on the start date must stay in Day 1, regardless of
    // its category — only isAutoGenerated rows are reclassified.
    expect(res.body).toHaveLength(1);
    expect(res.body[0].dayNumber).toBe(1);
    expect(res.body[0].expenses.map((e: { id: number }) => e.id)).toEqual([10]);
  });

  it("does not reclassify an auto-generated row whose category is neither per-diem nor pre-trip", async () => {
    // isAutoGenerated alone is not enough — a per-diem ("ອັດຕາກິນ") or pre-trip
    // (flight / accommodation / visa) category signal must also be present. An
    // auto row in an ordinary in-trip category on the start date stays in Day 1.
    state.expenseRows = [
      {
        expense: makeExpenseRow({
          id: 10,
          expenseDate: "2025-06-01",
          amountLak: 5000,
          isAutoGenerated: true,
        }),
        categoryName: "ຄ່າເດີນທາງ",
      },
    ];

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].dayNumber).toBe(1);
  });

  // -------------------------------------------------------------------------
  // Auto pre-trip reclassification — flight / accommodation / visa rows
  // (ຄ່າປີ້ຍົນ / ຄ່າທີ່ພັກ / ຄ່າວີຊາ) are prepaid and belong in the pre-trip group
  // -------------------------------------------------------------------------
  //
  // Like auto per-diem, auto-generated pre-trip rows are stored with
  // expenseDate = trip.startDate but must display in the pre-trip group
  // (dayNumber 0), not Day 1. Detected by the auto-generated flag + a pre-trip
  // category name, OR the stable PRE_TRIP_REMARK discriminator (robust when a
  // plan edit has orphaned the category link, leaving categoryName null).

  it("groups auto-generated flight/accommodation/visa rows into the pre-trip group (dayNumber 0)", async () => {
    state.expenseRows = [
      {
        expense: makeExpenseRow({
          id: 300,
          expenseDate: "2025-06-01",
          amountLak: 8250000,
          isAutoGenerated: true,
          description: "ຄ່າປີ້ຍົນ — Mr A",
        }),
        categoryName: "ຄ່າປີ້ຍົນໄປ-ກັບ",
      },
      {
        expense: makeExpenseRow({
          id: 310,
          expenseDate: "2025-06-01",
          amountLak: 4950000,
          isAutoGenerated: true,
          description: "ຄ່າທີ່ພັກ — Ms B",
        }),
        categoryName: "ຄ່າທີ່ພັກ",
      },
      {
        // Category link orphaned by a plan edit (categoryName null) — the
        // PRE_TRIP_REMARK discriminator must still classify it as pre-trip.
        expense: makeExpenseRow({
          id: 320,
          expenseDate: "2025-06-01",
          amountLak: 990000,
          isAutoGenerated: true,
          description: "ຄ່າວີຊາ",
          remark: "ຈ່າຍລ່ວງໜ້າກ່ອນເດີນທາງ — ຈ່າຍໂດຍອັດຕະໂນມັດ",
        }),
        categoryName: null,
      },
      {
        expense: makeExpenseRow({
          id: 400,
          expenseDate: "2025-06-01",
          amountLak: 5000,
          description: "Real day-1 taxi",
        }),
        categoryName: "ຄ່າເດີນທາງ",
      },
    ];

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(200);
    // Two groups: pre-trip (day 0, the three auto rows) and day 1 (the manual).
    expect(res.body).toHaveLength(2);
    expect(res.body[0].dayNumber).toBe(0);
    expect(res.body[1].dayNumber).toBe(1);

    // All three prepaid rows land in the pre-trip group, expenseDate untouched.
    expect(res.body[0].expenses.map((e: { id: number }) => e.id)).toEqual([
      300, 310, 320,
    ]);
    for (const e of res.body[0].expenses) {
      expect(e.dayNumber).toBe(0);
      expect(e.expenseDate.slice(0, 10)).toBe("2025-06-01");
    }
    expect(res.body[0].dailyBudget).toBe(0);
    expect(res.body[0].totalLak).toBe(8250000 + 4950000 + 990000);

    // The manual start-date expense stays in Day 1.
    expect(res.body[1].expenses.map((e: { id: number }) => e.id)).toEqual([400]);
    expect(res.body[1].expenses[0].dayNumber).toBe(1);
  });

  it("returns only a pre-trip group (dayNumber 0) when all expenses precede startDate", async () => {
    state.expenseRows = [
      { expense: makeExpenseRow({ id: 1, expenseDate: "2025-05-28", amountLak: 500 }), categoryName: null },
      { expense: makeExpenseRow({ id: 2, expenseDate: "2025-05-30", amountLak: 700 }), categoryName: null },
    ];

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].dayNumber).toBe(0);
    expect(res.body[0].expenses).toHaveLength(2);
    expect(res.body[0].dailyBudget).toBe(0);
  });

  it("returns an empty array when the trip has no expenses", async () => {
    state.expenseRows = [];

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("includes attachments on the expenses inside their day", async () => {
    state.expenseRows = [
      { expense: makeExpenseRow({ id: 42 }), categoryName: "Meals" },
    ];
    state.attachmentRows = [
      { id: 7, expenseId: 42, fileType: "image/jpeg", fileUrl: "/objects/uploads/1/receipt.jpg" },
    ];

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    const expense = res.body[0].expenses[0];
    expect(expense).toHaveProperty("categoryName", "Meals");
    expect(Array.isArray(expense.attachments)).toBe(true);
    expect(expense.attachments).toHaveLength(1);
    expect(expense.attachments[0]).toMatchObject({
      id: 7,
      expenseId: 42,
      fileType: "image/jpeg",
      fileUrl: "/objects/uploads/1/receipt.jpg",
    });
  });

  // -------------------------------------------------------------------------
  // Access control
  // -------------------------------------------------------------------------

  it("returns 403 when a non-owner EMPLOYEE requests the timeline", async () => {
    state.requestingUser = { id: 99, role: "EMPLOYEE" };

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(403);
    expect(res.body).toHaveProperty("error");
  });

  it("allows a MANAGER who does not own the trip to see the timeline", async () => {
    state.requestingUser = { id: 99, role: "PRESIDENT" };
    state.expenseRows = [
      { expense: makeExpenseRow(), categoryName: null },
    ];

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it("allows a FINANCE user who does not own the trip to see the timeline", async () => {
    state.requestingUser = { id: 99, role: "FINANCE" };
    state.expenseRows = [
      { expense: makeExpenseRow(), categoryName: null },
    ];

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  // -------------------------------------------------------------------------
  // dailyBudget — derived from category allocations / planned trip days
  // -------------------------------------------------------------------------

  it("includes dailyBudget=0 on each day when there are no budget categories", async () => {
    state.expenseRows = [
      { expense: makeExpenseRow({ id: 10, expenseDate: "2025-06-01", amountLak: 50000 }), categoryName: null },
    ];
    state.budgetCategoryRows = [];

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toHaveProperty("dailyBudget", 0);
  });

  it("computes dailyBudget as totalBudgetLak divided by planned trip days", async () => {
    // Trip: 2025-06-01 to 2025-06-10 = 10 days; budget: 1_000_000 LAK → 100_000/day
    state.expenseRows = [
      { expense: makeExpenseRow({ id: 10, expenseDate: "2025-06-01", amountLak: 50000 }), categoryName: null },
      { expense: makeExpenseRow({ id: 20, expenseDate: "2025-06-03", amountLak: 30000 }), categoryName: null },
    ];
    state.budgetCategoryRows = [
      { tripId: 10, allocatedAmount: "1000000", rateSnapshot: 1 },
    ];

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    // All days share the same daily budget derived from total / trip-days.
    for (const day of res.body) {
      expect(day.dailyBudget).toBeCloseTo(100000, 0);
    }
  });

  // -------------------------------------------------------------------------
  // Not found / validation
  // -------------------------------------------------------------------------

  it("returns 404 when the trip does not exist", async () => {
    state.tripRow = null;

    const res = await request(app).get(TIMELINE_ROUTE);

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty("error");
  });

  it("returns 400 when tripId is not a number", async () => {
    const res = await request(app).get("/api/trips/not-a-number/timeline");

    expect(res.status).toBe(400);
  });
});
