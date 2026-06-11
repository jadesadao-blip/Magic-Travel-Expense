/**
 * Shared test helper for mocking `@workspace/db`.
 *
 * ## Problem
 * Every route test file stubs `@workspace/db` with `vi.mock()`. If a route
 * imports a table that is not exported from the mock, the import resolves to
 * `undefined` at runtime, which causes an unhandled TypeError that surfaces as
 * a mysterious 500 response — with no hint that a table is missing from the
 * mock.
 *
 * ## Solution
 * Use `DbMockModule` as the `satisfies` constraint on the `vi.mock()` factory
 * return value:
 *
 * ```ts
 * import type { DbMockModule } from "./helpers/dbMock";
 *
 * vi.mock("@workspace/db", () => ({
 *   db: { … },
 *   tripsTable: {},
 *   usersTable: {},
 *   // … every table — TypeScript errors if any are missing
 * } satisfies DbMockModule));
 * ```
 *
 * `DbMockModule` requires one key per table export (every export that ends in
 * "Table") and also permits any additional non-drizzle-orm keys.
 *
 * When a new table is added to `@workspace/db` the compiler immediately flags
 * every `satisfies DbMockModule` that is missing the new key — catching the
 * gap at compile time instead of at runtime.
 *
 * ## Drizzle-orm helpers do NOT belong here
 * Helpers such as `eq`, `and`, `isNull`, `asc`, etc. are exported by
 * `drizzle-orm`, NOT by `@workspace/db`. If a route imports one of these it
 * should be mocked with `vi.mock("drizzle-orm")`, not placed in the
 * `@workspace/db` factory. `DbMockModule` explicitly forbids those keys so
 * that the type checker catches any accidental misplacement.
 */

import type * as Db from "@workspace/db";

/**
 * The union of all table-export keys from `@workspace/db`.
 * Automatically stays in sync with the real schema — no manual maintenance.
 */
type TableExportKeys = keyof {
  [K in keyof typeof Db as K extends `${string}Table` ? K : never]: true;
};

/**
 * A complete map of every table sentinel object.
 *
 * TypeScript will error at compile time if any table export from
 * `@workspace/db` is missing from the returned object.
 */
export type TableSentinels = Record<TableExportKeys, object>;

/**
 * drizzle-orm query-builder helpers that are NOT re-exported from
 * `@workspace/db`. Placing these in a `vi.mock("@workspace/db")` factory is
 * a mistake — they must go in `vi.mock("drizzle-orm")` instead.
 *
 * `DbMockModule` maps every key in this union to `never` so that `satisfies`
 * produces a compile-time error if any of them appear in the DB mock.
 */
export type ForbiddenDrizzleKeys =
  | "eq" | "and" | "or" | "not"
  | "isNull" | "isNotNull"
  | "asc" | "desc"
  | "gte" | "lte" | "gt" | "lt" | "ne"
  | "inArray" | "notInArray"
  | "ilike" | "like" | "between"
  | "count" | "sum" | "avg" | "min" | "max"
  | "sql";

/**
 * The expected shape of the object returned by a `vi.mock("@workspace/db")`
 * factory.
 *
 * - Requires `db` (the drizzle client stub).
 * - Requires every table export (auto-derived from `@workspace/db`).
 * - Explicitly forbids drizzle-orm operator keys (use `vi.mock("drizzle-orm")`
 *   for those — see `ForbiddenDrizzleKeys`).
 * - Allows any other additional keys via the trailing `Record<string, unknown>`.
 *
 * Usage:
 *
 *   vi.mock("@workspace/db", () => ({
 *     db: { … },
 *     tripsTable: {},
 *     // … all tables
 *   } satisfies DbMockModule));
 */
export type DbMockModule =
  { db: object }
  & TableSentinels
  & { readonly [K in ForbiddenDrizzleKeys]?: never }
  & Record<string, unknown>;
