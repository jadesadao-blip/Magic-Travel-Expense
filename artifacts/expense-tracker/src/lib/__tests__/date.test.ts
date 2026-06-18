/**
 * Unit tests for parseLocalDate (src/lib/date.ts).
 *
 * These tests run under TZ=America/New_York (UTC-5 / EST) — set via the `test`
 * script in package.json as `TZ=America/New_York vitest run`.
 *
 * UTC-5 is the timezone that triggers the date-only string bug:
 *
 *   new Date("2026-01-15") = UTC midnight = Jan 14 at 19:00 local (UTC-5)
 *   → getDate() returns 14 — the WRONG calendar date ("14 Jan" instead of "15 Jan")
 *
 * parseLocalDate() avoids this by appending "T00:00:00" to date-only strings,
 * forcing the engine to interpret the string as LOCAL midnight:
 *
 *   new Date("2026-01-15T00:00:00") = local midnight = Jan 15 00:00 local
 *   → getDate() returns 15 — the CORRECT calendar date
 *
 * Running in a non-UTC timezone makes these tests timezone-sensitive regression
 * guards: if parseLocalDate were simplified to `return new Date(d)`, the
 * "demonstrates the bug" suite would fail, catching the regression immediately.
 *
 * Covered:
 *  - YYYY-MM-DD string → local calendar date matches the digits in the string
 *  - YYYY-MM-DD string → equals new Date(year, month, day) (always local midnight)
 *  - Under UTC-5: naive new Date("YYYY-MM-DD") returns the wrong day (day - 1)
 *  - Under UTC-5: parseLocalDate returns the correct day
 *  - Under UTC-5: date-fns format() produces the wrong string with naive parse
 *  - Full ISO string (contains "T") → passed directly to new Date(), correct date
 *  - Date object → returned as-is (same reference)
 */

import { describe, it, expect } from "vitest";
import { format } from "date-fns";
import { parseLocalDate } from "../date";

describe("parseLocalDate — YYYY-MM-DD input", () => {
  it("returns the correct local calendar year, month, and day", () => {
    const result = parseLocalDate("2026-01-15");
    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(0);
    expect(result.getDate()).toBe(15);
  });

  it("equals new Date(year, month, day) — always local midnight, never UTC midnight", () => {
    const result = parseLocalDate("2026-01-15");
    const localMidnight = new Date(2026, 0, 15);
    expect(result.getTime()).toBe(localMidnight.getTime());
  });

  it("handles the last day of a month correctly", () => {
    const result = parseLocalDate("2026-03-31");
    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(2);
    expect(result.getDate()).toBe(31);
  });

  it("handles the first day of the year correctly", () => {
    const result = parseLocalDate("2026-01-01");
    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(0);
    expect(result.getDate()).toBe(1);
    expect(result.getTime()).toBe(new Date(2026, 0, 1).getTime());
  });

  it("handles December 31 correctly", () => {
    const result = parseLocalDate("2025-12-31");
    expect(result.getFullYear()).toBe(2025);
    expect(result.getMonth()).toBe(11);
    expect(result.getDate()).toBe(31);
  });
});

describe("parseLocalDate — UTC-5 regression (the date-only string timezone bug)", () => {
  it("test environment is UTC-5 (America/New_York EST) — confirms timezone-sensitive assertions are valid", () => {
    // getTimezoneOffset() returns minutes WEST of UTC.
    // UTC-5 → +300 minutes (Jan is EST, no daylight saving).
    expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(300);
  });

  it("naive new Date('YYYY-MM-DD') shifts the date backward in UTC-5 (demonstrates the bug)", () => {
    // UTC midnight Jan 15 = Jan 14 at 19:00 local (UTC-5).
    // getDate() returns 14 — the wrong calendar date.
    const naiveParse = new Date("2026-01-15");
    expect(naiveParse.getDate()).toBe(14);
  });

  it("parseLocalDate('YYYY-MM-DD') returns the correct day in UTC-5 (demonstrates the fix)", () => {
    // parseLocalDate appends T00:00:00 → local midnight → getDate() = 15.
    const safe = parseLocalDate("2026-01-15");
    expect(safe.getDate()).toBe(15);
  });

  it("naive parse and parseLocalDate diverge on a date-only string in UTC-5", () => {
    const naiveParse = new Date("2026-06-18");
    const safeParse = parseLocalDate("2026-06-18");

    // Under UTC-5: naive UTC-midnight resolves to local June 17
    expect(naiveParse.getDate()).toBe(17);
    // parseLocalDate always resolves to the written local day
    expect(safeParse.getDate()).toBe(18);
    // The two instants are different
    expect(naiveParse.getTime()).not.toBe(safeParse.getTime());
  });

  it("date-fns format() produces wrong output with naive parse but correct output with parseLocalDate", () => {
    const naive = new Date("2026-01-15");
    const safe = parseLocalDate("2026-01-15");

    // Naive: format sees Jan 14 in local time → "14 Jan 2026"
    expect(format(naive, "dd MMM yyyy")).toBe("14 Jan 2026");
    // Safe: format sees Jan 15 in local time → "15 Jan 2026"
    expect(format(safe, "dd MMM yyyy")).toBe("15 Jan 2026");
  });
});

describe("parseLocalDate — full ISO string input (contains 'T')", () => {
  it("passes the string directly to new Date(), preserving the UTC offset", () => {
    const iso = "2026-01-15T00:00:00.000Z";
    const result = parseLocalDate(iso);
    expect(result.getTime()).toBe(new Date(iso).getTime());
  });

  it("returns the same UTC instant for a full ISO string with named offset", () => {
    const iso = "2026-06-10T08:30:00+07:00";
    const result = parseLocalDate(iso);
    expect(result.getTime()).toBe(new Date(iso).getTime());
  });

  it("returns the same instant when the ISO string has no offset (local time assumed)", () => {
    const iso = "2026-06-10T00:00:00";
    const result = parseLocalDate(iso);
    expect(result.getTime()).toBe(new Date(iso).getTime());
  });
});

describe("parseLocalDate — Date object input", () => {
  it("returns the exact same Date instance (no wrapping or copying)", () => {
    const d = new Date(2026, 0, 15);
    const result = parseLocalDate(d);
    expect(result).toBe(d);
  });

  it("preserves the time of an existing Date object unchanged", () => {
    const d = new Date(2026, 5, 18, 14, 30, 0);
    const result = parseLocalDate(d);
    expect(result.getTime()).toBe(d.getTime());
  });
});

describe("parseLocalDate — regression suite: date-only strings must not shift backward", () => {
  it("produces the same local date as the explicit local-midnight constructor for multiple dates", () => {
    const cases = [
      { str: "2026-01-15", y: 2026, m: 0, d: 15 },
      { str: "2026-06-01", y: 2026, m: 5, d: 1 },
      { str: "2025-12-31", y: 2025, m: 11, d: 31 },
    ];
    for (const { str, y, m, d } of cases) {
      const result = parseLocalDate(str);
      const expected = new Date(y, m, d);
      expect(result.getTime()).toBe(expected.getTime());
    }
  });
});
