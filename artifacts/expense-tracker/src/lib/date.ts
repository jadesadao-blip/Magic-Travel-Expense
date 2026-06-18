/**
 * Parse a date-only string (YYYY-MM-DD) as local midnight, not UTC midnight.
 * Using plain `new Date("2026-01-15")` treats it as UTC 00:00, which shifts
 * the date backward in positive-offset timezones (e.g. UTC+7 → Jan 14 17:00).
 * Appending "T00:00:00" forces the JS engine to interpret it as local time.
 *
 * Also safe for full ISO strings (contains "T") and for Date objects
 * (returned as-is) — so this function is a safe drop-in for `new Date(d)`.
 */
export function parseLocalDate(d: string | Date): Date {
  if (d instanceof Date) return d;
  return new Date(d.includes("T") ? d : d + "T00:00:00");
}
