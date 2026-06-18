/**
 * Unit tests for parseLocalDate (utils/date.ts) and the advance-cash date
 * rendering logic used in app/(home)/trip/summary.tsx.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The summary screen renders each advance-cash record's `givenAt` date with:
 *
 *   format(parseLocalDate(rec.givenAt), "dd/MM/yyyy")
 *
 * The API returns `givenAt` either as a date-only string ("2026-01-15") or as
 * a UTC-midnight ISO string ("2026-01-15T00:00:00.000Z").  In timezones with
 * a negative UTC offset (UTC-1 through UTC-12), passing either form directly
 * to `new Date()` produces a Date at UTC midnight, which local time resolves
 * to the *previous* calendar day.  `parseLocalDate` fixes this by appending
 * "T00:00:00" (local midnight) to date-only strings.
 *
 * TIMEZONE STRATEGY
 * ─────────────────
 * The `test` npm script runs `TZ=America/New_York jest`, so the entire Jest
 * process runs in a UTC-5 / UTC-4 timezone.  This makes the difference
 * between UTC midnight and local midnight observable in every test run:
 *
 *   new Date("2026-01-15")           → UTC midnight → local time Jan 14 19:00
 *   new Date("2026-01-15T00:00:00")  → local midnight → local time Jan 15 00:00
 *
 * parseLocalDate("2026-01-15") appends "T00:00:00" → local midnight → correct.
 * A regression to bare new Date("2026-01-15") would format to "14/01/2026" and
 * the `diverges from the naive new Date() path` test below would catch it.
 */

import { parseLocalDate } from "../utils/date";
import { format } from "date-fns";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * The exact format call used in summary.tsx for advance-cash dates.
 * Kept as a replica so changes to the component force an update here.
 *
 * Mirrors: format(parseLocalDate(rec.givenAt), "dd/MM/yyyy")
 */
function formatAdvanceCashDate(givenAt: string | Date): string {
  return format(parseLocalDate(givenAt), "dd/MM/yyyy");
}

/**
 * What the BUGGY implementation would produce: bare new Date() with no guard.
 * Used in assertions that explicitly contrast correct vs. incorrect behavior.
 */
function formatBuggy(givenAt: string): string {
  return format(new Date(givenAt), "dd/MM/yyyy");
}

// ---------------------------------------------------------------------------
// parseLocalDate — date-only string
//
// These tests run under TZ=America/New_York (UTC-5 / UTC-4), so the
// difference between UTC midnight and local midnight is measurable.
// ---------------------------------------------------------------------------

describe("parseLocalDate — date-only string (YYYY-MM-DD)", () => {
  it("produces the same instant as new Date(y, m-1, d) — local midnight constructor", () => {
    // new Date(y, m-1, d) always creates local midnight regardless of TZ.
    // parseLocalDate must match it; bare new Date("YYYY-MM-DD") would not in
    // any timezone where UTC offset ≠ 0.
    const dateStr = "2026-01-15";
    const [y, m, d] = dateStr.split("-").map(Number);
    const expectedLocalMidnight = new Date(y, m - 1, d);
    expect(parseLocalDate(dateStr).getTime()).toBe(expectedLocalMidnight.getTime());
  });

  it("returns a Date whose local getDate() matches the day in the string", () => {
    expect(parseLocalDate("2026-01-15").getDate()).toBe(15);
    expect(parseLocalDate("2025-12-31").getDate()).toBe(31);
    expect(parseLocalDate("2026-01-01").getDate()).toBe(1);
  });

  it("returns local midnight — getHours() is 0", () => {
    expect(parseLocalDate("2026-06-18").getHours()).toBe(0);
  });

  it("formats to the correct calendar day (the key regression guard)", () => {
    // In America/New_York, new Date("2026-01-15") → UTC midnight → Jan 14 19:00 local.
    // format() works in local time, so the buggy path shows "14/01/2026".
    // parseLocalDate appends T00:00:00 → local midnight → "15/01/2026".
    expect(formatAdvanceCashDate("2026-01-15")).toBe("15/01/2026");
  });

  it("diverges from the naive new Date() path in a negative-offset timezone", () => {
    // This assertion explicitly demonstrates the bug that parseLocalDate prevents.
    // In UTC-5 (America/New_York), new Date("2026-01-15") → UTC midnight → lands
    // on Jan 14 19:00 local, so format() shows "14/01/2026".
    // parseLocalDate appends T00:00:00 → local midnight → "15/01/2026".
    const dateStr = "2026-01-15";
    const correct = formatAdvanceCashDate(dateStr); // uses parseLocalDate
    const buggy = formatBuggy(dateStr);             // uses bare new Date()
    expect(correct).toBe("15/01/2026");
    expect(buggy).toBe("14/01/2026"); // wrong day — what users in UTC-N would see without the fix
    expect(buggy).not.toBe(correct);  // the two must differ under a negative offset
  });

  it("handles year-boundary date-only strings correctly", () => {
    expect(formatAdvanceCashDate("2025-12-31")).toBe("31/12/2025");
    expect(formatAdvanceCashDate("2026-01-01")).toBe("01/01/2026");
  });
});

// ---------------------------------------------------------------------------
// parseLocalDate — ISO string pass-through (timezone-independent)
// ---------------------------------------------------------------------------

describe("parseLocalDate — full ISO string containing 'T'", () => {
  it("passes a UTC-midnight ISO string (Z suffix) through unchanged", () => {
    const iso = "2026-01-15T00:00:00.000Z";
    expect(parseLocalDate(iso).getTime()).toBe(new Date(iso).getTime());
  });

  it("passes a local-midnight ISO string (no Z) through unchanged", () => {
    const iso = "2026-06-20T00:00:00";
    expect(parseLocalDate(iso).getTime()).toBe(new Date(iso).getTime());
  });

  it("passes an ISO string with explicit offset through unchanged", () => {
    const iso = "2026-03-10T08:30:00+07:00";
    expect(parseLocalDate(iso).getTime()).toBe(new Date(iso).getTime());
  });
});

// ---------------------------------------------------------------------------
// parseLocalDate — Date object input
// ---------------------------------------------------------------------------

describe("parseLocalDate — Date object input", () => {
  it("returns the same Date instance when a Date is passed", () => {
    const d = new Date(2026, 5, 18, 9, 30, 0);
    expect(parseLocalDate(d)).toBe(d);
  });
});

// ---------------------------------------------------------------------------
// formatAdvanceCashDate — additional rendering scenarios
// ---------------------------------------------------------------------------

describe("formatAdvanceCashDate — summary screen rendering", () => {
  it("formats a UTC-midnight ISO string (Z) using local time", () => {
    // parseLocalDate passes ISO strings through as-is (they contain "T").
    // The rendered day depends on the local timezone — in UTC-5, UTC midnight
    // for Jan 15 renders as Jan 14 19:00 local → "14/01/2026".
    const iso = "2026-01-15T00:00:00.000Z";
    expect(formatAdvanceCashDate(iso)).toBe(
      format(new Date(iso), "dd/MM/yyyy"),
    );
  });

  it("formats a Date object using its local representation", () => {
    const d = new Date(2026, 2, 5); // March 5 2026 local midnight
    expect(formatAdvanceCashDate(d)).toBe("05/03/2026");
  });
});

// ---------------------------------------------------------------------------
// Sorting correctness — summary.tsx sorts advance records by parseLocalDate
// ---------------------------------------------------------------------------

describe("parseLocalDate — sort stability for advance-cash records", () => {
  it("earlier date-only string sorts before later date-only string", () => {
    const a = parseLocalDate("2026-01-10");
    const b = parseLocalDate("2026-01-15");
    expect(a.getTime()).toBeLessThan(b.getTime());
  });

  it("same-day records have equal timestamps", () => {
    const a = parseLocalDate("2026-03-20");
    const b = parseLocalDate("2026-03-20");
    expect(a.getTime()).toBe(b.getTime());
  });
});
