import { describe, it, expect, vi, afterEach } from "vitest";
import { todayString, parseLocalDate, formatLocalDate, formatDateInput } from "../src/index.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("todayString", () => {
  it("returns today as YYYY-MM-DD in local timezone", () => {
    const result = todayString();
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("returns the local date, not the UTC date, in TZ=America/New_York (UTC-5)", () => {
    // Simulate 11 PM on 2026-06-18 local Eastern time (= 03:00 UTC 2026-06-19).
    // new Date().toISOString() would return "2026-06-19T03:00:00.000Z" — the next
    // day in UTC. todayString() must return "2026-06-18" (local date).
    const local11pm = new Date("2026-06-18T23:00:00"); // local midnight-minus-1h
    vi.useFakeTimers({ now: local11pm.getTime() });

    const result = todayString();

    // In TZ=America/New_York the fake timestamp is 2026-06-18 23:00 local, so
    // the local date is still "2026-06-18".
    expect(result).toBe("2026-06-18");
  });

  it("does NOT return the UTC-tomorrow date when local time is before midnight", () => {
    // 2026-01-15 22:00 local Eastern time = 2026-01-16 03:00 UTC.
    // Broken implementations using toISOString().split("T")[0] would return
    // "2026-01-16". todayString() must return "2026-01-15".
    const local10pm = new Date("2026-01-15T22:00:00");
    vi.useFakeTimers({ now: local10pm.getTime() });

    expect(todayString()).toBe("2026-01-15");
  });

  it("handles month boundary correctly in UTC-negative timezone", () => {
    // 2026-06-30 22:30 local Eastern = 2026-07-01 02:30 UTC.
    // Broken impl returns "2026-07-01"; todayString() must return "2026-06-30".
    const eomLocal = new Date("2026-06-30T22:30:00");
    vi.useFakeTimers({ now: eomLocal.getTime() });

    expect(todayString()).toBe("2026-06-30");
  });

  it("handles year boundary correctly in UTC-negative timezone", () => {
    // 2025-12-31 23:00 local Eastern = 2026-01-01 04:00 UTC.
    const yearEnd = new Date("2025-12-31T23:00:00");
    vi.useFakeTimers({ now: yearEnd.getTime() });

    expect(todayString()).toBe("2025-12-31");
  });
});

describe("parseLocalDate", () => {
  it("parses a date-only string as local midnight, not UTC midnight", () => {
    const d = parseLocalDate("2026-06-18");
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(5); // June (0-indexed)
    expect(d.getDate()).toBe(18);
  });

  it("passes through a Date object unchanged", () => {
    const now = new Date();
    expect(parseLocalDate(now)).toBe(now);
  });

  it("handles a full ISO string with T", () => {
    const d = parseLocalDate("2026-06-18T00:00:00.000Z");
    expect(d).toBeInstanceOf(Date);
    expect(isNaN(d.getTime())).toBe(false);
  });
});

describe("formatLocalDate", () => {
  it("formats a date-only string as dd/MM/yyyy", () => {
    expect(formatLocalDate("2026-06-18")).toBe("18/06/2026");
  });

  it("does not shift the date in UTC-negative timezone", () => {
    // If parseLocalDate weren't used internally, new Date("2026-06-18") would
    // be UTC midnight and display as 17/06/2026 in TZ=America/New_York.
    expect(formatLocalDate("2026-06-18")).toBe("18/06/2026");
  });
});

describe("formatDateInput", () => {
  it("returns raw digits below 5 chars", () => {
    expect(formatDateInput("2026")).toBe("2026");
  });

  it("formats YYYYMM", () => {
    expect(formatDateInput("202606")).toBe("2026-06");
  });

  it("formats YYYYMMDD", () => {
    expect(formatDateInput("20260618")).toBe("2026-06-18");
  });

  it("strips non-digit characters before formatting", () => {
    expect(formatDateInput("2026-06-18")).toBe("2026-06-18");
  });
});
