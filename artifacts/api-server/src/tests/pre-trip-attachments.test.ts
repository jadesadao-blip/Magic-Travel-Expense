/**
 * Unit tests for the pre-trip expense generator + attachment linker.
 *
 * These lock in the mapping that binds a supporting document (uploaded on a
 * flight / accommodation / visa budget block at plan creation) to the correct
 * auto-generated "already paid" pre-trip expense.
 *
 * What is verified:
 *  - generatePreTripExpenses stamps each auto expense with its source budget
 *    row's id as categoryId (the join key the linker relies on).
 *  - linkPreTripAttachments routes each attachment to the pre-trip expense
 *    whose categoryId matches the plan entry — even when the plan order does
 *    NOT match the generated-expense order — so a flight receipt never lands on
 *    the accommodation cost.
 *  - An attachment whose object was never actually uploaded (fails the
 *    object-storage backing check with ObjectNotFoundError) is dropped, leaving
 *    no dangling attachment row, while its siblings still persist.
 *  - A non-ObjectNotFound storage failure aborts (is not silently swallowed).
 *
 * A tiny in-memory store stands in for Postgres: generate writes pre-trip
 * expense rows (with generated ids) that the linker then reads back, so the
 * full generate→link pipeline is exercised end to end without a real DB.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// drizzle-orm: condition builders are no-ops; our fake executor keys off the
// table object identity passed to .from()/.insert()/.delete(), not the WHERE.
// ---------------------------------------------------------------------------
vi.mock("drizzle-orm", () => ({
  and: () => ({}),
  eq: () => ({}),
  inArray: () => ({}),
}));

// ---------------------------------------------------------------------------
// Object storage: an object is "backed" only when its url is in existingUrls;
// urls in throwingUrls raise a generic (non-ObjectNotFound) error.
// ---------------------------------------------------------------------------
const storage = vi.hoisted(() => ({
  existingUrls: new Set<string>(),
  throwingUrls: new Set<string>(),
}));

vi.mock("../lib/objectStorage", () => {
  class ObjectNotFoundError extends Error {
    constructor() {
      super("Object not found");
      this.name = "ObjectNotFoundError";
      Object.setPrototypeOf(this, ObjectNotFoundError.prototype);
    }
  }
  return {
    ObjectNotFoundError,
    ObjectStorageService: class {
      async getObjectEntityFile(objectPath: string): Promise<unknown> {
        if (storage.throwingUrls.has(objectPath)) {
          throw new Error("storage exploded");
        }
        if (!storage.existingUrls.has(objectPath)) {
          throw new ObjectNotFoundError();
        }
        return {};
      }
    },
  };
});

// tripData: only toFiniteNumber is used by the generator.
vi.mock("../lib/tripData", () => ({
  toFiniteNumber: (value: unknown): number => {
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) ? n : 0;
  },
}));

// @workspace/db: distinct table marker objects so the executor can tell which
// table a query targets by referential identity. Hoisted so the (also hoisted)
// vi.mock factory can reference them safely.
const tables = vi.hoisted(() => ({
  tripsTable: { __t: "trips" },
  budgetCategoriesTable: { __t: "budgetCategories" },
  dailyExpensesTable: { __t: "dailyExpenses" },
  attachmentsTable: { __t: "attachments" },
}));

const { tripsTable, budgetCategoriesTable, dailyExpensesTable, attachmentsTable } =
  tables;

vi.mock("@workspace/db", () => ({
  db: {},
  tripsTable: tables.tripsTable,
  budgetCategoriesTable: tables.budgetCategoriesTable,
  dailyExpensesTable: tables.dailyExpensesTable,
  attachmentsTable: tables.attachmentsTable,
}));

import {
  generatePreTripExpenses,
  linkPreTripAttachments,
  PRE_TRIP_REMARK,
} from "../lib/preTripExpenseGenerator";

// ---------------------------------------------------------------------------
// In-memory store + fake executor
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

interface Store {
  trip: Row | null;
  categories: Row[];
  expenses: Row[];
  attachments: Row[];
  nextExpenseId: number;
  nextAttId: number;
}

function makeStore(): Store {
  return {
    trip: null,
    categories: [],
    expenses: [],
    attachments: [],
    nextExpenseId: 1,
    nextAttId: 1,
  };
}

/**
 * Minimal drizzle-shaped executor over the in-memory store. Supports the exact
 * chains the generator/linker use:
 *   select().from(trips).where().limit(1)
 *   select({...}).from(budgetCategories).where()
 *   select({...}).from(dailyExpenses).where()
 *   insert(dailyExpenses|attachments).values(rows)
 *   delete(dailyExpenses).where()
 */
function makeExecutor(store: Store) {
  const rowsFor = (table: unknown): Row[] => {
    if (table === tripsTable) return store.trip ? [store.trip] : [];
    if (table === budgetCategoriesTable) return store.categories;
    if (table === dailyExpensesTable) {
      // Mirrors the linker's WHERE: auto-generated pre-trip rows only.
      return store.expenses.filter(
        (e) => e.isAutoGenerated === true && e.remark === PRE_TRIP_REMARK,
      );
    }
    return [];
  };

  return {
    select(_cols?: unknown) {
      return {
        from(table: unknown) {
          return {
            where(_cond?: unknown) {
              const rows = rowsFor(table);
              const p = Promise.resolve(rows) as Promise<Row[]> & {
                limit: (n: number) => Promise<Row[]>;
              };
              p.limit = (n: number) => Promise.resolve(rows.slice(0, n));
              return p;
            },
          };
        },
      };
    },
    insert(table: unknown) {
      return {
        values(vals: Row | Row[]) {
          const arr = Array.isArray(vals) ? vals : [vals];
          if (table === dailyExpensesTable) {
            for (const v of arr) {
              store.expenses.push({ id: store.nextExpenseId++, ...v });
            }
          } else if (table === attachmentsTable) {
            for (const v of arr) {
              store.attachments.push({ id: store.nextAttId++, ...v });
            }
          }
          return Promise.resolve();
        },
      };
    },
    update(table: unknown) {
      return {
        set(patch: Partial<Row>) {
          return {
            where(_cond?: unknown) {
              // The linker flips isNoBill=false on the pre-trip rows it linked
              // attachments to; apply the patch to those in-memory rows so tests
              // can assert the "with receipt" bill status.
              if (table === dailyExpensesTable) {
                for (const e of store.expenses) {
                  if (e.isAutoGenerated === true && e.remark === PRE_TRIP_REMARK) {
                    Object.assign(e, patch);
                  }
                }
              }
              return Promise.resolve();
            },
          };
        },
      };
    },
    delete(table: unknown) {
      return {
        where(_cond?: unknown) {
          if (table === dailyExpensesTable) {
            store.expenses = store.expenses.filter(
              (e) =>
                !(e.isAutoGenerated === true && e.remark === PRE_TRIP_REMARK),
            );
          }
          return Promise.resolve();
        },
      };
    },
  } as any;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const TRIP_ID = 42;

function seedTrip(store: Store) {
  store.trip = { id: TRIP_ID, startDate: "2025-09-01" };
}

/** A flight, accommodation and visa budget row, each with a distinct id. */
function seedPreTripCategories(store: Store) {
  store.categories = [
    {
      id: 201,
      categoryName: "ຄ່າປີ້ຍົນ", // flight
      subItem: null,
      participantUserId: null,
      allocatedAmount: 1_000_000,
      currency: "LAK",
      rateSnapshot: 1,
    },
    {
      id: 202,
      categoryName: "ຄ່າທີ່ພັກ", // accommodation
      subItem: null,
      participantUserId: null,
      allocatedAmount: 2_000_000,
      currency: "LAK",
      rateSnapshot: 1,
    },
    {
      id: 203,
      categoryName: "ຄ່າວີຊາ", // visa
      subItem: null,
      participantUserId: null,
      allocatedAmount: 500_000,
      currency: "LAK",
      rateSnapshot: 1,
    },
  ];
}

const FLIGHT_URL = "/objects/uploads/flight.pdf";
const ACCOM_URL = "/objects/uploads/accom.pdf";
const VISA_URL = "/objects/uploads/visa.pdf";

function expenseByCategory(store: Store, categoryId: number): Row | undefined {
  return store.expenses.find((e) => e.categoryId === categoryId);
}

function attachmentsForExpense(store: Store, expenseId: unknown): Row[] {
  return store.attachments.filter((a) => a.expenseId === expenseId);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("pre-trip attachment mapping", () => {
  let store: Store;
  let exec: ReturnType<typeof makeExecutor>;

  beforeEach(() => {
    vi.clearAllMocks();
    storage.existingUrls = new Set([FLIGHT_URL, ACCOM_URL, VISA_URL]);
    storage.throwingUrls = new Set();
    store = makeStore();
    seedTrip(store);
    seedPreTripCategories(store);
    exec = makeExecutor(store);
  });

  it("stamps each generated pre-trip expense with its source budget row id", async () => {
    const count = await generatePreTripExpenses(TRIP_ID, exec);

    expect(count).toBe(3);
    const stampedIds = store.expenses.map((e) => e.categoryId).sort();
    expect(stampedIds).toEqual([201, 202, 203]);
    // Every generated row is marked auto + carries the pre-trip remark.
    for (const e of store.expenses) {
      expect(e.isAutoGenerated).toBe(true);
      expect(e.remark).toBe(PRE_TRIP_REMARK);
    }
  });

  it("routes each attachment to the pre-trip expense of the matching cost", async () => {
    await generatePreTripExpenses(TRIP_ID, exec);

    // Plan deliberately ordered visa → flight → accommodation to prove the
    // linker keys off categoryId, not array position.
    const plan = [
      { categoryId: 203, attachments: [{ fileType: "pdf", fileUrl: VISA_URL }] },
      { categoryId: 201, attachments: [{ fileType: "pdf", fileUrl: FLIGHT_URL }] },
      { categoryId: 202, attachments: [{ fileType: "pdf", fileUrl: ACCOM_URL }] },
    ];

    const linked = await linkPreTripAttachments(TRIP_ID, plan, exec);
    expect(linked).toBe(3);

    const flightExpense = expenseByCategory(store, 201)!;
    const accomExpense = expenseByCategory(store, 202)!;
    const visaExpense = expenseByCategory(store, 203)!;

    const flightAtt = attachmentsForExpense(store, flightExpense.id);
    const accomAtt = attachmentsForExpense(store, accomExpense.id);
    const visaAtt = attachmentsForExpense(store, visaExpense.id);

    expect(flightAtt).toHaveLength(1);
    expect(flightAtt[0].fileUrl).toBe(FLIGHT_URL);
    expect(accomAtt).toHaveLength(1);
    expect(accomAtt[0].fileUrl).toBe(ACCOM_URL);
    expect(visaAtt).toHaveLength(1);
    expect(visaAtt[0].fileUrl).toBe(VISA_URL);

    // No attachment is cross-bound to the wrong cost.
    expect(store.attachments).toHaveLength(3);
  });

  it("drops an attachment whose object was never uploaded, leaving no dangling row", async () => {
    await generatePreTripExpenses(TRIP_ID, exec);

    // The accommodation object never completed its upload.
    storage.existingUrls.delete(ACCOM_URL);

    const plan = [
      { categoryId: 201, attachments: [{ fileType: "pdf", fileUrl: FLIGHT_URL }] },
      { categoryId: 202, attachments: [{ fileType: "pdf", fileUrl: ACCOM_URL }] },
      { categoryId: 203, attachments: [{ fileType: "pdf", fileUrl: VISA_URL }] },
    ];

    const linked = await linkPreTripAttachments(TRIP_ID, plan, exec);

    // Only the two backed objects persist; the missing one is dropped.
    expect(linked).toBe(2);
    expect(store.attachments).toHaveLength(2);
    const urls = store.attachments.map((a) => a.fileUrl).sort();
    expect(urls).toEqual([FLIGHT_URL, VISA_URL].sort());

    // The accommodation expense is left with zero attachments (no dangling row).
    const accomExpense = expenseByCategory(store, 202)!;
    expect(attachmentsForExpense(store, accomExpense.id)).toHaveLength(0);
  });

  it("keeps only the backed attachments when a single cost has a mix", async () => {
    await generatePreTripExpenses(TRIP_ID, exec);

    const GOOD_URL = FLIGHT_URL;
    const MISSING_URL = "/objects/uploads/flight-missing.pdf";

    const plan = [
      {
        categoryId: 201,
        attachments: [
          { fileType: "pdf", fileUrl: GOOD_URL },
          { fileType: "pdf", fileUrl: MISSING_URL },
        ],
      },
    ];

    const linked = await linkPreTripAttachments(TRIP_ID, plan, exec);
    expect(linked).toBe(1);

    const flightExpense = expenseByCategory(store, 201)!;
    const flightAtt = attachmentsForExpense(store, flightExpense.id);
    expect(flightAtt).toHaveLength(1);
    expect(flightAtt[0].fileUrl).toBe(GOOD_URL);
  });

  it("propagates a non-ObjectNotFound storage failure instead of swallowing it", async () => {
    await generatePreTripExpenses(TRIP_ID, exec);

    storage.throwingUrls = new Set([FLIGHT_URL]);

    const plan = [
      { categoryId: 201, attachments: [{ fileType: "pdf", fileUrl: FLIGHT_URL }] },
    ];

    await expect(linkPreTripAttachments(TRIP_ID, plan, exec)).rejects.toThrow(
      "storage exploded",
    );
    expect(store.attachments).toHaveLength(0);
  });

  it("ignores plan entries whose categoryId has no generated pre-trip expense", async () => {
    await generatePreTripExpenses(TRIP_ID, exec);

    const plan = [
      // 999 is not a pre-trip budget row → no expense to attach to.
      { categoryId: 999, attachments: [{ fileType: "pdf", fileUrl: FLIGHT_URL }] },
    ];

    const linked = await linkPreTripAttachments(TRIP_ID, plan, exec);
    expect(linked).toBe(0);
    expect(store.attachments).toHaveLength(0);
  });
});
