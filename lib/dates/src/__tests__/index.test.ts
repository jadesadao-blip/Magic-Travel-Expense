/**
 * Canonical test suite for @workspace/dates (lib/dates/src/index.ts).
 *
 * WHY THIS FILE EXISTS
 * ────────────────────
 * The shared lib is the source-of-truth for date utilities used across both the
 * web and mobile apps.  Testing here once verifies the implementation directly,
 * independent of any consuming app's test runner or module aliases.
 *
 * TIMEZONE STRATEGY
 * ─────────────────
 * The `test` npm script sets TZ=America/New_York so the process runs in UTC-5
 * (EST, no daylight saving in January).  This is the timezone that exposes the
 * date-only-string bug:
 *
 *   new Date("2026-01-15")          → UTC midnight → Jan 14 19:00 local (UTC-5)
 *   new Date("2026-01-15T00:00:00") → local midnight → Jan 15 00:00 local
 *
 * Running in UTC-5 makes timezone-sensitive tests into regression guards: a
 * naive `return new Date(d)` would immediately fail the UTC-5 suite.
 *
 * COVERED
 * ───────
 * - parseLocalDate  — date-only string, full ISO string, Date object
 * - formatLocalDate — date-only string, ISO string, Date object
 * - todayString     — structure and local-date correctness
 * - formatDateInput — progressive digit formatting
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { format } from "date-fns";
import {
  parseLocalDate,
  formatLocalDate,
  todayString,
  formatDateInput,
} from "../index";

// ─────────────────────────────────────────────────────────────────────────────
// parseLocalDate
// ─────────────────────────────────────────────────────────────────────────────

describe("parseLocalDate — date-only string (YYYY-MM-DD)", () => {
  it("returns the correct local year, month, and day", () => {
    const result = parseLocalDate("2026-01-15");
    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(0); // January
    expect(result.getDate()).toBe(15);
  });

  it("equals new Date(year, month, day) — local midnight constructor", () => {
    expect(parseLocalDate("2026-01-15").getTime()).toBe(
      new Date(2026, 0, 15).getTime(),
    );
  });

  it("sets hours to 0 — exactly local midnight", () => {
    expect(parseLocalDate("2026-06-18").getHours()).toBe(0);
  });

  it("handles the last day of a month", () => {
    const result = parseLocalDate("2026-03-31");
    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(2); // March
    expect(result.getDate()).toBe(31);
  });

  it("handles the first day of a year", () => {
    const result = parseLocalDate("2026-01-01");
    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(0);
    expect(result.getDate()).toBe(1);
    expect(result.getTime()).toBe(new Date(2026, 0, 1).getTime());
  });

  it("handles December 31 (year boundary)", () => {
    const result = parseLocalDate("2025-12-31");
    expect(result.getFullYear()).toBe(2025);
    expect(result.getMonth()).toBe(11);
    expect(result.getDate()).toBe(31);
  });

  it("matches the local-midnight constructor for a set of representative dates", () => {
    const cases = [
      { str: "2026-01-15", y: 2026, m: 0, d: 15 },
      { str: "2026-06-01", y: 2026, m: 5, d: 1 },
      { str: "2025-12-31", y: 2025, m: 11, d: 31 },
    ];
    for (const { str, y, m, d } of cases) {
      expect(parseLocalDate(str).getTime()).toBe(new Date(y, m, d).getTime());
    }
  });
});

describe("parseLocalDate — UTC-5 regression (the date-only string bug)", () => {
  it("test environment is UTC-5 — confirms timezone-sensitive assertions are valid", () => {
    // getTimezoneOffset() → minutes WEST of UTC; UTC-5 = 300 in January (EST).
    expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(300);
  });

  it("naive new Date('YYYY-MM-DD') shifts the date backward in UTC-5 (demonstrates the bug)", () => {
    // UTC midnight Jan 15 = Jan 14 19:00 local in UTC-5; getDate() returns 14.
    expect(new Date("2026-01-15").getDate()).toBe(14);
  });

  it("parseLocalDate returns the correct day in UTC-5 (demonstrates the fix)", () => {
    // Appending T00:00:00 → local midnight → getDate() = 15.
    expect(parseLocalDate("2026-01-15").getDate()).toBe(15);
  });

  it("naive parse and parseLocalDate diverge on a date-only string in UTC-5", () => {
    const naive = new Date("2026-06-18");
    const safe = parseLocalDate("2026-06-18");
    expect(naive.getDate()).toBe(17); // UTC midnight resolves to local June 17
    expect(safe.getDate()).toBe(18); // local midnight resolves to local June 18
    expect(naive.getTime()).not.toBe(safe.getTime());
  });

  it("date-fns format() produces wrong output with naive parse, correct with parseLocalDate", () => {
    const naive = new Date("2026-01-15");
    const safe = parseLocalDate("2026-01-15");
    expect(format(naive, "dd MMM yyyy")).toBe("14 Jan 2026"); // wrong day
    expect(format(safe, "dd MMM yyyy")).toBe("15 Jan 2026"); // correct day
  });
});

describe("parseLocalDate — full ISO string (contains 'T')", () => {
  it("passes a UTC ISO string (Z suffix) directly to new Date(), same instant", () => {
    const iso = "2026-01-15T00:00:00.000Z";
    expect(parseLocalDate(iso).getTime()).toBe(new Date(iso).getTime());
  });

  it("passes an ISO string with explicit offset through unchanged", () => {
    const iso = "2026-06-10T08:30:00+07:00";
    expect(parseLocalDate(iso).getTime()).toBe(new Date(iso).getTime());
  });

  it("passes a local-time ISO string (no offset) through unchanged", () => {
    const iso = "2026-06-10T00:00:00";
    expect(parseLocalDate(iso).getTime()).toBe(new Date(iso).getTime());
  });
});

describe("parseLocalDate — Date object input", () => {
  it("returns the exact same Date instance (no copy)", () => {
    const d = new Date(2026, 0, 15);
    expect(parseLocalDate(d)).toBe(d);
  });

  it("preserves the time of an existing Date object unchanged", () => {
    const d = new Date(2026, 5, 18, 14, 30, 0);
    expect(parseLocalDate(d).getTime()).toBe(d.getTime());
  });
});

describe("parseLocalDate — sort stability", () => {
  it("earlier date-only string sorts before a later one", () => {
    const a = parseLocalDate("2026-01-10");
    const b = parseLocalDate("2026-01-15");
    expect(a.getTime()).toBeLessThan(b.getTime());
  });

  it("same-day date-only strings produce equal timestamps", () => {
    expect(parseLocalDate("2026-03-20").getTime()).toBe(
      parseLocalDate("2026-03-20").getTime(),
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// formatLocalDate
// ─────────────────────────────────────────────────────────────────────────────

describe("formatLocalDate — date-only string input", () => {
  it("formats a date-only string to dd/MM/yyyy", () => {
    expect(formatLocalDate("2026-01-15")).toBe("15/01/2026");
  });

  it("formats January 1 correctly (zero-padding)", () => {
    expect(formatLocalDate("2026-01-01")).toBe("01/01/2026");
  });

  it("formats December 31 correctly (year boundary)", () => {
    expect(formatLocalDate("2025-12-31")).toBe("31/12/2025");
  });

  it("produces the correct day even in UTC-5 (regression guard against naive parse)", () => {
    // Naive new Date("2026-01-15") → UTC midnight → local Jan 14 → "14/01/2026"
    // formatLocalDate must produce "15/01/2026"
    expect(formatLocalDate("2026-01-15")).toBe("15/01/2026");
    expect(format(new Date("2026-01-15"), "dd/MM/yyyy")).toBe("14/01/2026"); // bug
  });

  it("formats multiple representative dates correctly", () => {
    expect(formatLocalDate("2026-06-01")).toBe("01/06/2026");
    expect(formatLocalDate("2026-03-31")).toBe("31/03/2026");
    expect(formatLocalDate("2026-09-05")).toBe("05/09/2026");
  });
});

describe("formatLocalDate — Date object input", () => {
  it("formats a local-midnight Date object correctly", () => {
    const d = new Date(2026, 2, 5); // March 5 2026 local midnight
    expect(formatLocalDate(d)).toBe("05/03/2026");
  });

  it("formats a Date with an explicit time component (uses date portion in local TZ)", () => {
    const d = new Date(2026, 5, 18, 14, 30, 0); // June 18 14:30 local
    expect(formatLocalDate(d)).toBe("18/06/2026");
  });
});

describe("formatLocalDate — ISO string input", () => {
  it("formats a local-time ISO string using the local date", () => {
    // "T00:00:00" with no offset → local midnight → correct local date
    expect(formatLocalDate("2026-06-20T00:00:00")).toBe("20/06/2026");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// todayString
// ─────────────────────────────────────────────────────────────────────────────

describe("todayString", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns a YYYY-MM-DD formatted string", () => {
    vi.setSystemTime(new Date(2026, 5, 18, 10, 0, 0)); // June 18 2026 local 10:00
    const result = todayString();
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("returns the correct local year, month, and day", () => {
    vi.setSystemTime(new Date(2026, 5, 18, 10, 0, 0));
    expect(todayString()).toBe("2026-06-18");
  });

  it("pads single-digit months and days with a leading zero", () => {
    vi.setSystemTime(new Date(2026, 0, 5, 8, 0, 0)); // Jan 5 2026
    expect(todayString()).toBe("2026-01-05");
  });

  it("handles January 1 (year and month boundary)", () => {
    vi.setSystemTime(new Date(2026, 0, 1, 0, 0, 0));
    expect(todayString()).toBe("2026-01-01");
  });

  it("handles December 31 (year boundary)", () => {
    vi.setSystemTime(new Date(2025, 11, 31, 23, 59, 59));
    expect(todayString()).toBe("2025-12-31");
  });

  it("uses local date, not UTC date (regression guard for late-night UTC difference)", () => {
    // In UTC-5, 21:00 local = 02:00 UTC the next day.
    // todayString() must return the LOCAL date (June 17), not the UTC date (June 18).
    vi.setSystemTime(new Date(2026, 5, 17, 21, 0, 0)); // local June 17 21:00
    expect(todayString()).toBe("2026-06-17");
  });

  it("round-trips through parseLocalDate to the same local day", () => {
    vi.setSystemTime(new Date(2026, 5, 18, 10, 0, 0));
    const str = todayString();
    const parsed = parseLocalDate(str);
    const now = new Date();
    expect(parsed.getFullYear()).toBe(now.getFullYear());
    expect(parsed.getMonth()).toBe(now.getMonth());
    expect(parsed.getDate()).toBe(now.getDate());
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// formatDateInput
// ─────────────────────────────────────────────────────────────────────────────

describe("formatDateInput — progressive digit formatting", () => {
  it("returns an empty string unchanged", () => {
    expect(formatDateInput("")).toBe("");
  });

  it("returns up to 4 digits unchanged (year in progress)", () => {
    expect(formatDateInput("2")).toBe("2");
    expect(formatDateInput("20")).toBe("20");
    expect(formatDateInput("202")).toBe("202");
    expect(formatDateInput("2026")).toBe("2026");
  });

  it("adds a dash after 4 digits when month digits are present", () => {
    expect(formatDateInput("20260")).toBe("2026-0");
    expect(formatDateInput("202606")).toBe("2026-06");
  });

  it("adds a second dash after 6 digits when day digits are present", () => {
    expect(formatDateInput("2026061")).toBe("2026-06-1");
    expect(formatDateInput("20260618")).toBe("2026-06-18");
  });

  it("strips non-digit characters before formatting", () => {
    expect(formatDateInput("2026-06-18")).toBe("2026-06-18");
    expect(formatDateInput("2026/06/18")).toBe("2026-06-18");
  });

  it("truncates to 8 significant digits (YYYYMMDD) — extra digits are dropped", () => {
    expect(formatDateInput("202606189999")).toBe("2026-06-18");
  });

  it("handles partial year entry without crashing", () => {
    expect(formatDateInput("1")).toBe("1");
    expect(formatDateInput("19")).toBe("19");
    expect(formatDateInput("199")).toBe("199");
  });

  it("handles already-formatted string as a no-op", () => {
    expect(formatDateInput("2026-01-15")).toBe("2026-01-15");
  });
});
