/**
 * Smoke tests for date utilities re-exported from @workspace/dates.
 *
 * The canonical test suite lives in lib/dates/src/__tests__/index.test.ts.
 * These tests verify only that the import resolves correctly from the mobile
 * app's module path and that parseLocalDate produces the right local date
 * in this runner's timezone (TZ=America/New_York, set in package.json).
 */

import { parseLocalDate, todayString, formatDateInput } from "../utils/date";
import { format } from "date-fns";

describe("parseLocalDate — smoke test (import from mobile-app path)", () => {
  it("returns the correct local calendar date for a date-only string", () => {
    const result = parseLocalDate("2026-01-15");
    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(0);
    expect(result.getDate()).toBe(15);
  });

  it("returns the same Date instance when given a Date object", () => {
    const d = new Date(2026, 0, 15);
    expect(parseLocalDate(d)).toBe(d);
  });

  it("passes a full ISO string through unchanged", () => {
    const iso = "2026-01-15T00:00:00.000Z";
    expect(parseLocalDate(iso).getTime()).toBe(new Date(iso).getTime());
  });
});

describe("formatLocalDate (via format + parseLocalDate) — smoke test", () => {
  it("formats a date-only string to dd/MM/yyyy without shifting the day", () => {
    expect(format(parseLocalDate("2026-01-15"), "dd/MM/yyyy")).toBe("15/01/2026");
  });
});

describe("todayString — smoke test (import from mobile-app path)", () => {
  it("returns a YYYY-MM-DD string matching today's local date", () => {
    const result = todayString();
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const now = new Date();
    const expected = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    expect(result).toBe(expected);
  });
});

describe("formatDateInput — smoke test (import from mobile-app path)", () => {
  it("inserts dashes to produce a YYYY-MM-DD string from 8 digits", () => {
    expect(formatDateInput("20260618")).toBe("2026-06-18");
  });
});
