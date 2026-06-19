import { todayString } from "@workspace/dates";

/**
 * Returns an ISO-8601 date string offset from today by `daysFromToday`.
 *
 * Uses `todayString()` (local-timezone date) as the base to avoid the UTC
 * off-by-one-day bug: `new Date()` in UTC-negative timezones can return
 * tomorrow's UTC date during the final hours of the local day.
 *
 * Shared by all mobile e2e specs that need trip date ranges or expense dates.
 */
export function toIso(daysFromToday: number): string {
  const [y, m, d] = todayString().split("-").map(Number);
  const dt = new Date(y, m - 1, d + daysFromToday);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}T00:00:00.000Z`;
}
