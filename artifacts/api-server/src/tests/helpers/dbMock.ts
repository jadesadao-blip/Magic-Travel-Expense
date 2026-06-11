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
 * "Table") and also permits any additional keys (e.g. re-exported drizzle
 * helpers). When a new table is added to `@workspace/db` the compiler
 * immediately flags every `satisfies DbMockModule` that is missing the new
 * key — catching the gap at compile time instead of at runtime.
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
 * The expected shape of the object returned by a `vi.mock("@workspace/db")`
 * factory.
 *
 * - Requires `db` (the drizzle client stub).
 * - Requires every table export (auto-derived from `@workspace/db`).
 * - Allows any additional keys (e.g. re-exported drizzle helpers like `eq`).
 *
 * Usage:
 *
 *   vi.mock("@workspace/db", () => ({
 *     db: { … },
 *     tripsTable: {},
 *     // … all tables
 *   } satisfies DbMockModule));
 */
export type DbMockModule = { db: object } & TableSentinels & Record<string, unknown>;
