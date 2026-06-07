/**
 * Convert an incoming date value (a `Date` produced by `zod.coerce.date()`, or
 * an already-formatted string) into the `YYYY-MM-DD` form expected by Postgres
 * `date` columns configured with `mode: "string"`.
 */
export function toDateOnly(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return value.slice(0, 10);
}
