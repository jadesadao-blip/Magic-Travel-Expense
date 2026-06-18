/**
 * Date serialisation regression tests for the trip creation / edit form
 * (trips/new.tsx, lines ~830–844).
 *
 * The form serialises startDate and endDate with:
 *   parseLocalDate(dateString).toISOString()
 *
 * where dateString is a YYYY-MM-DD string from an <input type="date"> element.
 *
 * These tests run under TZ=America/New_York (UTC-5 / EST) — set via the `test`
 * script in package.json as `TZ=America/New_York vitest run`.
 *
 * Note: `.toISOString()` always emits the UTC representation, so both
 * `new Date("2026-01-15").toISOString()` and
 * `parseLocalDate("2026-01-15").toISOString()` begin with "2026-01-15".
 * The day-shift bug only manifests when local date getters (getDate(),
 * date-fns format(), etc.) are applied.  The use of parseLocalDate() here is
 * a consistency guard — it keeps new.tsx aligned with every other date path in
 * the codebase and prevents a silent off-by-one if the serialisation is ever
 * changed to use local-time methods.
 *
 * Covered:
 *  - parseLocalDate(dateString).toISOString() begins with the input YYYY-MM-DD
 *  - Covers a mid-month date, month-start, year-boundary, and year-start
 *  - Confirms the test environment offset is non-zero (UTC-5)
 *  - Verifies getDate() on a parseLocalDate result returns the correct local day
 *    (the contrast with bare new Date() that motivates parseLocalDate usage)
 */

import { describe, it, expect } from "vitest";
import { parseLocalDate } from "@/lib/date";

describe("trip form date serialisation — parseLocalDate(dateString).toISOString()", () => {
  it("confirms the test environment is running under a negative UTC offset (UTC-5)", () => {
    const offsetMinutes = new Date().getTimezoneOffset();
    expect(offsetMinutes).toBeGreaterThan(0);
  });

  it("getDate() on parseLocalDate returns the correct local calendar day (avoids UTC-midnight shift)", () => {
    const result = parseLocalDate("2026-01-15");
    expect(result.getDate()).toBe(15);
    const naiveParse = new Date("2026-01-15");
    expect(naiveParse.getDate()).not.toBe(15);
  });

  it("serialises a mid-month startDate: ISO string starts with the correct YYYY-MM-DD", () => {
    const iso = parseLocalDate("2026-01-15").toISOString();
    expect(iso.startsWith("2026-01-15")).toBe(true);
  });

  it("serialises a mid-month endDate: ISO string starts with the correct YYYY-MM-DD", () => {
    const iso = parseLocalDate("2026-01-20").toISOString();
    expect(iso.startsWith("2026-01-20")).toBe(true);
  });

  it("serialises a month-start date (Mar 1) without shifting to the prior Feb 28", () => {
    const iso = parseLocalDate("2026-03-01").toISOString();
    expect(iso.startsWith("2026-03-01")).toBe(true);
  });

  it("serialises a year-boundary date (Dec 31) without shifting to Dec 30", () => {
    const iso = parseLocalDate("2025-12-31").toISOString();
    expect(iso.startsWith("2025-12-31")).toBe(true);
  });

  it("serialises a year-start date (Jan 1) without shifting to the prior Dec 31", () => {
    const iso = parseLocalDate("2027-01-01").toISOString();
    expect(iso.startsWith("2027-01-01")).toBe(true);
  });

  it("produces the correct ISO prefix for both startDate and endDate independently", () => {
    const start = "2026-06-10";
    const end = "2026-06-18";
    expect(parseLocalDate(start).toISOString().startsWith(start)).toBe(true);
    expect(parseLocalDate(end).toISOString().startsWith(end)).toBe(true);
  });
});
