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

/**
 * Return today's date as a YYYY-MM-DD string in the device's local timezone.
 *
 * DO NOT use `new Date().toISOString().split("T")[0]` — that returns the UTC
 * date.  In Laos (UTC+7) the first 7 hours of each local day still belong to
 * the previous UTC day, so the ISO approach would default the expense form to
 * yesterday.  Using getFullYear/getMonth/getDate gives the correct local day
 * in every timezone.
 */
export function todayString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Format a raw digit sequence typed by the user into a YYYY-MM-DD string.
 * Non-digit characters are stripped first so the caller can pass either a
 * raw typed value ("20260618") or an already-formatted value ("2026-06-18").
 *
 * This is the canonical date-input formatter for the AddExpenseSheet TextInput
 * onChangeText handler.
 */
export function formatDateInput(text: string): string {
  const clean = text.replace(/\D/g, "");
  if (clean.length <= 4) return clean;
  if (clean.length <= 6) return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
}
