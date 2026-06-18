/**
 * Regression tests for date display in TripDetailScreen ([id].tsx) and
 * TripSummaryScreen (summary.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The API returns date fields (day.date, trip.startDate, trip.endDate,
 * rec.givenAt) as YYYY-MM-DD strings.  Both screens call `formatLocalDate()`
 * from utils/date.ts to render these for the user.
 *
 * `formatLocalDate` internally calls `parseLocalDate`, which appends
 * "T00:00:00" to date-only strings to force local-midnight interpretation.
 * Without that guard, bare `new Date("YYYY-MM-DD")` in a timezone with a
 * negative UTC offset (e.g. UTC-5) produces UTC midnight, which local time
 * resolves to the *previous* calendar day — a silent one-day-early display bug.
 *
 * These tests import `formatLocalDate` and `parseLocalDate` directly from the
 * production module.  If the implementation regresses (e.g., someone replaces
 * parseLocalDate with bare new Date()), the tests below will catch it.
 *
 * TIMEZONE STRATEGY
 * ─────────────────
 * The `test` npm script runs `TZ=America/New_York jest`, putting the whole
 * Jest process at UTC-5 / UTC-4.  That makes the UTC-vs-local-midnight delta
 * observable in every CI run:
 *
 *   new Date("2026-01-15")           → UTC midnight → local Jan 14 19:00
 *   new Date("2026-01-15T00:00:00")  → local midnight → local Jan 15 00:00
 *
 * `formatLocalDate("2026-01-15")` must return "15/01/2026", not "14/01/2026".
 */

import { formatLocalDate, parseLocalDate } from "../utils/date";

// ---------------------------------------------------------------------------
// formatLocalDate — the production function called by both screens
// ---------------------------------------------------------------------------

describe("formatLocalDate — timeline day date (TripDetailScreen)", () => {
  it("formats a YYYY-MM-DD day date to the correct local calendar day", () => {
    // In America/New_York (UTC-5):
    //   new Date("2026-03-10") → UTC midnight → local Mar 9 19:00 → "09/03/2026" ✗
    //   parseLocalDate appends T00:00:00 → local midnight → "10/03/2026"         ✓
    expect(formatLocalDate("2026-03-10")).toBe("10/03/2026");
  });

  it("formats a year-boundary day date correctly", () => {
    expect(formatLocalDate("2025-12-31")).toBe("31/12/2025");
    expect(formatLocalDate("2026-01-01")).toBe("01/01/2026");
  });

  it("formats an expenseDate that matches its timeline day header", () => {
    expect(formatLocalDate("2026-06-18")).toBe("18/06/2026");
  });

  it("formats a mid-year expenseDate without date shift", () => {
    expect(formatLocalDate("2026-07-04")).toBe("04/07/2026");
  });
});

describe("formatLocalDate — advance-cash givenAt date (TripSummaryScreen)", () => {
  it("formats a YYYY-MM-DD givenAt string to the correct local calendar day", () => {
    expect(formatLocalDate("2026-01-15")).toBe("15/01/2026");
  });

  it("formats a Date object using its local representation", () => {
    const d = new Date(2026, 2, 5); // March 5 2026 local midnight
    expect(formatLocalDate(d)).toBe("05/03/2026");
  });

  it("passes an ISO string with T through unchanged (no double-shift)", () => {
    const iso = "2026-03-10T00:00:00"; // already local midnight
    const { format } = require("date-fns");
    expect(formatLocalDate(iso)).toBe(format(new Date(iso), "dd/MM/yyyy"));
  });
});

describe("formatLocalDate — trip start/end dates (TripDetailScreen)", () => {
  it("formats a trip startDate YYYY-MM-DD to the correct day", () => {
    expect(formatLocalDate("2026-03-01")).toBe("01/03/2026");
  });

  it("formats a trip endDate YYYY-MM-DD to the correct day", () => {
    expect(formatLocalDate("2026-03-07")).toBe("07/03/2026");
  });

  it("single-day trip: startDate and endDate format to the same string", () => {
    expect(formatLocalDate("2026-06-18")).toBe(formatLocalDate("2026-06-18"));
  });
});

// ---------------------------------------------------------------------------
// UTC-midnight shift regression guard
//
// Explicitly proves that formatLocalDate differs from the buggy path
// (bare new Date()) in any timezone with a negative UTC offset.
// ---------------------------------------------------------------------------

describe("formatLocalDate — UTC-midnight date-shift regression guard", () => {
  it("produces the correct day while bare new Date() produces the previous day", () => {
    // In America/New_York (UTC-5), new Date("2026-03-10") → UTC midnight →
    // local time Mar 9 19:00 → format() yields "09/03/2026".
    // formatLocalDate() uses parseLocalDate → local midnight → "10/03/2026".
    const { format } = require("date-fns");
    const dateStr = "2026-03-10";
    const correct = formatLocalDate(dateStr);
    const buggy = format(new Date(dateStr), "dd/MM/yyyy");
    expect(correct).toBe("10/03/2026");
    expect(buggy).toBe("09/03/2026");
    expect(correct).not.toBe(buggy);
  });

  it("produces the correct day for a year-boundary date", () => {
    const { format } = require("date-fns");
    const dateStr = "2026-01-01";
    const correct = formatLocalDate(dateStr);
    const buggy = format(new Date(dateStr), "dd/MM/yyyy");
    expect(correct).toBe("01/01/2026");
    expect(buggy).not.toBe(correct); // buggy shows "31/12/2025" in UTC-5
  });
});

// ---------------------------------------------------------------------------
// parseLocalDate — properties relied on by formatLocalDate
// ---------------------------------------------------------------------------

describe("parseLocalDate — contract relied on by formatLocalDate", () => {
  it("getDate() matches the day in a YYYY-MM-DD string", () => {
    expect(parseLocalDate("2026-03-10").getDate()).toBe(10);
    expect(parseLocalDate("2026-01-01").getDate()).toBe(1);
  });

  it("getHours() is 0 — local midnight, not UTC midnight", () => {
    expect(parseLocalDate("2026-06-18").getHours()).toBe(0);
  });

  it("returns the same Date instance when passed a Date object", () => {
    const d = new Date(2026, 5, 18, 9, 30, 0);
    expect(parseLocalDate(d)).toBe(d);
  });
});
