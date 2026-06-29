/**
 * Unit tests for the reclaimDeletedReceipts backfill.
 *
 * What is verified:
 *  - No leaked rows → no-op {0,0,0} and storage never touched
 *  - Leaked attachment rows are deleted and their unreferenced objects freed
 *  - An object still referenced by a surviving (non-deleted) expense is spared
 *  - An object already gone from storage is counted as missing, not reclaimed
 *  - A non-ObjectNotFound delete failure is swallowed (does not abort the pass)
 *
 * All cloud storage and database I/O is stubbed — no real GCS or Postgres.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({
  // Attachment rows joined to a soft-deleted expense (the "leaked" set).
  leakedRows: [] as Array<{ id: number; fileUrl: string }>,

  // fileUrls still referenced by a surviving (non-deleted) expense.
  survivingFileUrls: [] as Array<string>,

  // Captures the row ids passed to the delete(...).where(inArray(...)).
  deletedRowIds: null as null | Array<number>,

  // Captures the urls passed to the reference-check select.
  referenceQueryUrls: null as null | Array<string>,

  deletedPaths: [] as Array<string>,
  deleteMissingFor: new Set<string>(),
  deleteFailsFor: new Set<string>(),

  deleteObjectEntity: vi.fn(),
}));

vi.mock("../lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

// The backfill issues two distinct query shapes. We distinguish them by which
// builder method is called: select().from().innerJoin().where() returns the
// leaked rows; select().from().where() returns the surviving references.
vi.mock("drizzle-orm", () => ({
  eq: () => ({}),
  isNotNull: () => ({}),
  inArray: (col: unknown, values: Array<unknown>) => ({ __inArray: { col, values } }),
}));

vi.mock("@workspace/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        // Leaked-rows query (has innerJoin)
        innerJoin: () => ({
          where: () => Promise.resolve(state.leakedRows),
        }),
        // Reference-check query (no innerJoin)
        where: (cond: any) => {
          const urls: Array<string> = cond?.__inArray?.values ?? [];
          state.referenceQueryUrls = urls;
          const rows = state.survivingFileUrls
            .filter((u) => urls.includes(u))
            .map((fileUrl) => ({ fileUrl }));
          return Promise.resolve(rows);
        },
      }),
    }),
    delete: () => ({
      where: (cond: any) => {
        state.deletedRowIds = cond?.__inArray?.values ?? [];
        return Promise.resolve();
      },
    }),
  },
  attachmentsTable: { id: "id", fileUrl: "file_url", expenseId: "expense_id" },
  dailyExpensesTable: { id: "id", deletedAt: "deleted_at" },
}));

vi.mock("../lib/objectStorage", () => ({
  ObjectStorageService: class {
    deleteObjectEntity(...args: unknown[]) {
      return state.deleteObjectEntity(...args);
    }
  },
  ObjectNotFoundError: class ObjectNotFoundError extends Error {
    constructor() {
      super("Object not found");
      this.name = "ObjectNotFoundError";
      Object.setPrototypeOf(this, ObjectNotFoundError.prototype);
    }
  },
}));

import { reclaimDeletedReceipts } from "../lib/reclaimDeletedReceipts";
import { ObjectNotFoundError } from "../lib/objectStorage";

describe("reclaimDeletedReceipts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.leakedRows = [];
    state.survivingFileUrls = [];
    state.deletedRowIds = null;
    state.referenceQueryUrls = null;
    state.deletedPaths = [];
    state.deleteMissingFor = new Set();
    state.deleteFailsFor = new Set();

    state.deleteObjectEntity.mockImplementation((path: string) => {
      if (state.deleteMissingFor.has(path)) {
        return Promise.reject(new ObjectNotFoundError());
      }
      if (state.deleteFailsFor.has(path)) {
        return Promise.reject(new Error("boom"));
      }
      state.deletedPaths.push(path);
      return Promise.resolve();
    });
  });

  it("is a no-op when no leaked rows exist", async () => {
    const res = await reclaimDeletedReceipts();

    expect(res).toEqual({ reclaimed: 0, spared: 0, missing: 0 });
    expect(state.deletedRowIds).toBeNull();
    expect(state.deleteObjectEntity).not.toHaveBeenCalled();
  });

  it("deletes leaked rows and frees their unreferenced objects", async () => {
    state.leakedRows = [
      { id: 10, fileUrl: "/objects/uploads/1/a" },
      { id: 11, fileUrl: "/objects/uploads/1/b" },
    ];

    const res = await reclaimDeletedReceipts();

    expect(state.deletedRowIds).toEqual([10, 11]);
    expect(state.referenceQueryUrls).toEqual([
      "/objects/uploads/1/a",
      "/objects/uploads/1/b",
    ]);
    expect(state.deletedPaths).toEqual([
      "/objects/uploads/1/a",
      "/objects/uploads/1/b",
    ]);
    expect(res).toEqual({ reclaimed: 2, spared: 0, missing: 0 });
  });

  it("spares an object still referenced by a surviving expense", async () => {
    state.leakedRows = [
      { id: 1, fileUrl: "/objects/uploads/1/shared" },
      { id: 2, fileUrl: "/objects/uploads/1/orphan" },
    ];
    state.survivingFileUrls = ["/objects/uploads/1/shared"];

    const res = await reclaimDeletedReceipts();

    expect(state.deletedPaths).toEqual(["/objects/uploads/1/orphan"]);
    expect(res).toEqual({ reclaimed: 1, spared: 1, missing: 0 });
  });

  it("dedupes a url referenced by multiple leaked rows into one delete", async () => {
    state.leakedRows = [
      { id: 1, fileUrl: "/objects/uploads/1/dup" },
      { id: 2, fileUrl: "/objects/uploads/1/dup" },
    ];

    const res = await reclaimDeletedReceipts();

    expect(state.deletedRowIds).toEqual([1, 2]);
    expect(state.deletedPaths).toEqual(["/objects/uploads/1/dup"]);
    expect(res).toEqual({ reclaimed: 1, spared: 0, missing: 0 });
  });

  it("counts an already-gone object as missing, not reclaimed", async () => {
    state.leakedRows = [{ id: 1, fileUrl: "/objects/uploads/1/gone" }];
    state.deleteMissingFor = new Set(["/objects/uploads/1/gone"]);

    const res = await reclaimDeletedReceipts();

    expect(res).toEqual({ reclaimed: 0, spared: 0, missing: 1 });
  });

  it("swallows a non-ObjectNotFound delete failure and keeps going", async () => {
    state.leakedRows = [
      { id: 1, fileUrl: "/objects/uploads/1/bad" },
      { id: 2, fileUrl: "/objects/uploads/1/good" },
    ];
    state.deleteFailsFor = new Set(["/objects/uploads/1/bad"]);

    const res = await reclaimDeletedReceipts();

    expect(state.deleteObjectEntity).toHaveBeenCalledTimes(2);
    expect(state.deletedPaths).toEqual(["/objects/uploads/1/good"]);
    expect(res).toEqual({ reclaimed: 1, spared: 0, missing: 0 });
  });
});
