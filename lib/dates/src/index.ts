import { format } from "date-fns";

/**
 * Parse a date-only string (YYYY-MM-DD) as local midnight, not UTC midnight.
 * Using plain `new Date("2026-01-15")` treats it as UTC 00:00, which shifts
 * the date backward in negative-offset timezones (e.g. UTC-5 → Jan 14 19:00).
 * Appending "T00:00:00" forces the JS engine to interpret it as local time.
 *
 * Also safe for full ISO strings (contains "T") and for Date objects
 * (returned as-is) — so this function is a safe drop-in for `new Date(d)`.
 */
export function parseLocalDate(d: string | Date): Date {
  if (d instanceof Date) return d;
  return new Date(d.includes("T") ? d : d + "T00:00:00");
}

/**
 * Format a date-only string (YYYY-MM-DD) or Date as "dd/MM/yyyy" using local
 * time.  This is the canonical display format for all date fields in this
 * application (timeline day headers, advance-cash dates, trip start/end dates).
 *
 * Internally uses parseLocalDate to avoid the UTC-midnight date-shift bug that
 * bare `new Date(dateStr)` causes in timezones with a negative UTC offset.
 */
export function formatLocalDate(d: string | Date): string {
  return format(parseLocalDate(d), "dd/MM/yyyy");
}
