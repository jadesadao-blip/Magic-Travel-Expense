/**
 * Unit tests for the pre-trip attachment preservation helpers in
 * preTripExpenseGenerator:
 *
 *  - deletePreTripExpenses now removes the attachment rows linked to the
 *    auto-generated pre-trip expenses BEFORE deleting the expenses, so a plan
 *    edit / DRAFT→ACTIVE regeneration never orphans attachment rows.
 *  - capturePreTripAttachments snapshots the attachments currently linked to a
 *    trip's pre-trip expenses, keyed by budget category id, so they can be
 *    re-linked after regeneration (used by the DRAFT→ACTIVE transition, which
 *    carries no explicit attachment plan).
 *
 * @workspace/db is mocked to a table-symbol stub and objectStorage is stubbed so
 * no real Postgres or storage calls are made. The executor passed to each helper
 * is a hand-built fake that records the drizzle chain calls and returns canned
 * rows, letting us assert on ordering and arguments without a database.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@workspace/db", () => ({
  db: {},
  tripsTable: { __name: "tripsTable" },
  budgetCategoriesTable: { __name: "budgetCategoriesTable" },
  dailyExpensesTable: { __name: "dailyExpensesTable" },
  attachmentsTable: { __name: "attachmentsTable" },
}));

vi.mock("../lib/tripData", () => ({
  toFiniteNumber: (v: unknown) => Number(v) || 0,
}));

vi.mock("../lib/objectStorage", () => ({
  ObjectNotFoundError: class extends Error {},
  ObjectStorageService: class {
    async getObjectEntityFile() {
      return {};
    }
  },
}));

import {
  deletePreTripExpenses,
  capturePreTripAttachments,
} from "../lib/preTripExpenseGenerator";

// ---------------------------------------------------------------------------
// Fake executor
// ---------------------------------------------------------------------------
//
// Models just the drizzle chains the two helpers use:
//   select(fields).from(table).where(cond)                    → Promise<rows>
//   select(fields).from(table).innerJoin(t, on).where(cond)   → Promise<rows>
//   delete(table).where(cond)                                 → Promise<void>
//
// `selectResults` is a FIFO queue: each terminal .where() shifts the next entry.

type DeleteCall = { table: unknown; whereArg: unknown };

function makeExecutor(selectResults: unknown[][]) {
  const deleteCalls: DeleteCall[] = [];
  const executor = {
    select(_fields?: unknown) {
      return {
        from(_table: unknown) {
          return {
            where(_cond: unknown) {
              return Promise.resolve(selectResults.shift() ?? []);
            },
            innerJoin(_other: unknown, _on: unknown) {
              return {
                where(_cond: unknown) {
                  return Promise.resolve(selectResults.shift() ?? []);
                },
              };
            },
          };
        },
      };
    },
    delete(table: unknown) {
      return {
        where(whereArg: unknown) {
          deleteCalls.push({ table, whereArg });
          return Promise.resolve();
        },
      };
    },
    insert() {
      return { values: () => Promise.resolve() };
    },
  };
  return { executor, deleteCalls };
}

// ---------------------------------------------------------------------------
// deletePreTripExpenses
// ---------------------------------------------------------------------------

describe("deletePreTripExpenses", () => {
  beforeEach(() => vi.clearAllMocks());

  it("deletes linked attachment rows before deleting the expenses", async () => {
    // First select returns the pre-trip expense ids.
    const { executor, deleteCalls } = makeExecutor([[{ id: 11 }, { id: 12 }]]);

    await deletePreTripExpenses(7, executor as never);

    // Two deletes: attachments first, then expenses.
    expect(deleteCalls).toHaveLength(2);
    expect((deleteCalls[0].table as { __name: string }).__name).toBe(
      "attachmentsTable",
    );
    expect((deleteCalls[1].table as { __name: string }).__name).toBe(
      "dailyExpensesTable",
    );
  });

  it("skips the attachment delete when there are no pre-trip expenses", async () => {
    // No pre-trip expenses → nothing to clean up first.
    const { executor, deleteCalls } = makeExecutor([[]]);

    await deletePreTripExpenses(7, executor as never);

    // Only the expenses delete runs (a no-op against an empty set).
    expect(deleteCalls).toHaveLength(1);
    expect((deleteCalls[0].table as { __name: string }).__name).toBe(
      "dailyExpensesTable",
    );
  });
});

// ---------------------------------------------------------------------------
// capturePreTripAttachments
// ---------------------------------------------------------------------------

describe("capturePreTripAttachments", () => {
  beforeEach(() => vi.clearAllMocks());

  it("groups attachments by budget category id", async () => {
    const { executor } = makeExecutor([
      [
        { categoryId: 101, fileType: "image/png", fileUrl: "/objects/a.png" },
        { categoryId: 101, fileType: "application/pdf", fileUrl: "/objects/b.pdf" },
        { categoryId: 202, fileType: "image/jpeg", fileUrl: "/objects/c.jpg" },
      ],
    ]);

    const result = await capturePreTripAttachments(7, executor as never);

    expect(result).toHaveLength(2);
    const cat101 = result.find((r) => r.categoryId === 101);
    const cat202 = result.find((r) => r.categoryId === 202);
    expect(cat101?.attachments).toEqual([
      { fileType: "image/png", fileUrl: "/objects/a.png" },
      { fileType: "application/pdf", fileUrl: "/objects/b.pdf" },
    ]);
    expect(cat202?.attachments).toEqual([
      { fileType: "image/jpeg", fileUrl: "/objects/c.jpg" },
    ]);
  });

  it("drops rows with a null category id", async () => {
    const { executor } = makeExecutor([
      [
        { categoryId: null, fileType: "image/png", fileUrl: "/objects/x.png" },
        { categoryId: 303, fileType: "image/png", fileUrl: "/objects/y.png" },
      ],
    ]);

    const result = await capturePreTripAttachments(7, executor as never);

    expect(result).toHaveLength(1);
    expect(result[0].categoryId).toBe(303);
  });

  it("returns an empty array when there are no linked attachments", async () => {
    const { executor } = makeExecutor([[]]);

    const result = await capturePreTripAttachments(7, executor as never);

    expect(result).toEqual([]);
  });
});
