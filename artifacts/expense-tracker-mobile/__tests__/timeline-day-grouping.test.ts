/**
 * Regression guards for the trip detail timeline's day grouping header.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * TripDetailScreen renders each timeline day block header as:
 *
 *   <Text style={s.dayDate}>{formatLocalDate(day.date)}</Text>   ← line 938 of [id].tsx
 *
 * `day.date` is a YYYY-MM-DD string returned by the API (TripTimelineDay.date).
 * If `formatLocalDate` is ever removed or replaced with bare `new Date()`, users
 * in timezones with a negative UTC offset see the wrong calendar day:
 *
 *   format(new Date("2026-03-10"), "dd/MM/yyyy")  → "09/03/2026"  ✗  (UTC-5 shift)
 *   formatLocalDate("2026-03-10")                 → "10/03/2026"  ✓
 *
 * DISPLAY PATHS COVERED
 * ─────────────────────
 * Raw-string path:  day.date itself — the YYYY-MM-DD string the API sends,
 *                   e.g. "2026-03-10".  Rendering this directly would show the
 *                   ISO string, not the user-facing date.
 *
 * Formatted path:   formatLocalDate(day.date) — what the component actually
 *                   renders.  This import IS the production function; if it
 *                   regresses, these tests fail.
 *
 * TIMEZONE STRATEGY
 * ─────────────────
 * The `test` npm script runs `TZ=America/New_York jest`, pinning Jest to UTC-5
 * / UTC-4.  That makes the UTC-vs-local-midnight delta observable in every run:
 *
 *   new Date("2026-03-10")           → UTC midnight → local Mar 9 19:00
 *   new Date("2026-03-10T00:00:00")  → local midnight → local Mar 10 00:00
 *
 * Mirrors: app/(home)/trip/[id].tsx
 */

import { format } from "date-fns";
import { formatLocalDate } from "../utils/date";

// ---------------------------------------------------------------------------
// Minimal fixture type — mirrors TripTimelineDay.date from the API shape
// ---------------------------------------------------------------------------

type DayFixture = {
  dayNumber: number;
  date: string; // YYYY-MM-DD string returned by the API
};

// ---------------------------------------------------------------------------
// Formatted display path
//
// These tests import `formatLocalDate` directly from the production module —
// the same import used by the component on line 938 of [id].tsx.
// If the implementation regresses, these tests will catch it.
// ---------------------------------------------------------------------------

describe("Timeline day grouping header — formatted path: formatLocalDate(day.date)", () => {
  it("renders a YYYY-MM-DD day.date as dd/MM/yyyy for a mid-year date", () => {
    const day: DayFixture = { dayNumber: 1, date: "2026-03-10" };
    // In America/New_York (UTC-5), new Date("2026-03-10") → UTC midnight →
    // local Mar 9 19:00 → "09/03/2026" (wrong).
    // formatLocalDate appends T00:00:00 → local midnight → "10/03/2026" (correct).
    expect(formatLocalDate(day.date)).toBe("10/03/2026");
  });

  it("renders the first day of the year correctly", () => {
    const day: DayFixture = { dayNumber: 1, date: "2026-01-01" };
    expect(formatLocalDate(day.date)).toBe("01/01/2026");
  });

  it("renders the last day of the year correctly", () => {
    const day: DayFixture = { dayNumber: 3, date: "2025-12-31" };
    expect(formatLocalDate(day.date)).toBe("31/12/2025");
  });

  it("renders a mid-year date without a date shift", () => {
    const day: DayFixture = { dayNumber: 2, date: "2026-06-18" };
    expect(formatLocalDate(day.date)).toBe("18/06/2026");
  });
});

// ---------------------------------------------------------------------------
// Raw-string display path
//
// Explicitly documents that day.date is the YYYY-MM-DD API string —
// not the user-facing formatted string.  Rendering day.date directly would
// show "2026-03-10" rather than "10/03/2026".
// ---------------------------------------------------------------------------

describe("Timeline day grouping header — raw-string path: day.date value", () => {
  it("day.date is the raw YYYY-MM-DD API string, not the dd/MM/yyyy display string", () => {
    const day: DayFixture = { dayNumber: 1, date: "2026-03-10" };
    expect(day.date).toBe("2026-03-10");
    expect(day.date).not.toBe(formatLocalDate(day.date));
  });

  it("raw day.date never equals the formatted output — for multiple dates", () => {
    const days: DayFixture[] = [
      { dayNumber: 1, date: "2026-03-10" },
      { dayNumber: 2, date: "2026-01-01" },
      { dayNumber: 3, date: "2025-12-31" },
      { dayNumber: 4, date: "2026-06-18" },
    ];
    for (const day of days) {
      expect(day.date).not.toBe(formatLocalDate(day.date));
    }
  });
});

// ---------------------------------------------------------------------------
// UTC-midnight date-shift regression guard
//
// Proves that formatLocalDate(day.date) and bare format(new Date(day.date))
// produce DIFFERENT results in America/New_York (UTC-5).  If this test starts
// passing when correct === buggy, it means either:
//   a) TZ=America/New_York was removed from the test script, or
//   b) formatLocalDate now behaves the same as bare new Date() — a regression.
// ---------------------------------------------------------------------------

describe("Timeline day grouping header — UTC-midnight date-shift regression guard", () => {
  it("formatLocalDate yields the correct day; bare new Date() yields the previous day", () => {
    const day: DayFixture = { dayNumber: 1, date: "2026-03-10" };
    // Correct: formatLocalDate is the actual production function from utils/date.ts
    const correct = formatLocalDate(day.date);
    // Buggy:   what the component would show if formatLocalDate were replaced
    //          with format(new Date(day.date), "dd/MM/yyyy")
    const buggy = format(new Date(day.date), "dd/MM/yyyy");
    expect(correct).toBe("10/03/2026");
    expect(buggy).toBe("09/03/2026");
    expect(correct).not.toBe(buggy);
  });

  it("year-boundary date shifts to the previous year under the buggy path", () => {
    const day: DayFixture = { dayNumber: 1, date: "2026-01-01" };
    const correct = formatLocalDate(day.date);
    const buggy = format(new Date(day.date), "dd/MM/yyyy");
    expect(correct).toBe("01/01/2026");
    expect(buggy).toBe("31/12/2025");
    expect(correct).not.toBe(buggy);
  });

  it("year-end date shifts to the previous month under the buggy path", () => {
    const day: DayFixture = { dayNumber: 3, date: "2025-12-31" };
    const correct = formatLocalDate(day.date);
    const buggy = format(new Date(day.date), "dd/MM/yyyy");
    expect(correct).toBe("31/12/2025");
    expect(buggy).toBe("30/12/2025");
    expect(correct).not.toBe(buggy);
  });
});

// ---------------------------------------------------------------------------
// Multi-day trip timeline — consecutive and month-spanning days
// ---------------------------------------------------------------------------

describe("Timeline day grouping header — multi-day trip ordering", () => {
  it("consecutive days format to consecutive calendar dates", () => {
    const days: DayFixture[] = [
      { dayNumber: 1, date: "2026-03-10" },
      { dayNumber: 2, date: "2026-03-11" },
      { dayNumber: 3, date: "2026-03-12" },
    ];
    expect(days.map((d) => formatLocalDate(d.date))).toEqual([
      "10/03/2026",
      "11/03/2026",
      "12/03/2026",
    ]);
  });

  it("month-spanning trip formats correctly across the month boundary", () => {
    const days: DayFixture[] = [
      { dayNumber: 1, date: "2026-02-27" },
      { dayNumber: 2, date: "2026-02-28" },
      { dayNumber: 3, date: "2026-03-01" },
    ];
    expect(days.map((d) => formatLocalDate(d.date))).toEqual([
      "27/02/2026",
      "28/02/2026",
      "01/03/2026",
    ]);
  });

  it("formatted dates are strictly increasing (no duplicates or reversals)", () => {
    const days: DayFixture[] = [
      { dayNumber: 1, date: "2026-03-10" },
      { dayNumber: 2, date: "2026-03-11" },
      { dayNumber: 3, date: "2026-03-12" },
    ];
    const timestamps = days.map((d) => {
      const [dd, mm, yyyy] = formatLocalDate(d.date).split("/").map(Number);
      return new Date(yyyy, mm - 1, dd).getTime();
    });
    for (let i = 1; i < timestamps.length; i++) {
      expect(timestamps[i]).toBeGreaterThan(timestamps[i - 1]);
    }
  });
});
