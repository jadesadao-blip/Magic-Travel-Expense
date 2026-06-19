/**
 * Unit tests for the toIso() helper used in e2e/helpers.ts.
 *
 * These tests run under TZ=America/New_York (UTC-5) via the package.json
 * "test" script, which validates the UTC-negative timezone fix without
 * requiring the full Playwright e2e stack to be running.
 *
 * Core invariant:
 *   toIso(0) must always equal today's *local* date (YYYY-MM-DDT00:00:00.000Z),
 *   not the UTC date — which can be tomorrow during the final hours of the
 *   local day in UTC-negative timezones.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { todayString } from "@workspace/dates";

afterEach(() => {
  vi.useRealTimers();
});

/**
 * Inline reimplementation of e2e/helpers.ts toIso() so this test file
 * does not import @playwright/test (which is only valid inside Playwright
 * worker processes, not vitest/jsdom).
 */
function toIso(daysFromToday: number): string {
  const [y, m, d] = todayString().split("-").map(Number);
  const dt = new Date(y, m - 1, d + daysFromToday);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}T00:00:00.000Z`;
}

describe("toIso (e2e helper) — UTC-negative timezone safety", () => {
  it("toIso(0) returns today's local date even at 11 PM Eastern time", () => {
    // 2026-06-18 23:00 local Eastern = 2026-06-19 03:00 UTC.
    // Broken impl: toIso(0) → "2026-06-19T00:00:00.000Z" (UTC date, +1 day).
    // Fixed impl:  toIso(0) → "2026-06-18T00:00:00.000Z" (local date).
    vi.useFakeTimers({ now: new Date("2026-06-18T23:00:00").getTime() });

    expect(toIso(0)).toBe("2026-06-18T00:00:00.000Z");
  });

  it("toIso(0) returns the local date at 10 PM Eastern (not UTC-tomorrow)", () => {
    // 2026-01-15 22:00 local Eastern = 2026-01-16 03:00 UTC.
    vi.useFakeTimers({ now: new Date("2026-01-15T22:00:00").getTime() });

    expect(toIso(0)).toBe("2026-01-15T00:00:00.000Z");
  });

  it("toIso(0) is correct at month end in UTC-negative timezone", () => {
    // 2026-06-30 23:30 local Eastern = 2026-07-01 03:30 UTC.
    vi.useFakeTimers({ now: new Date("2026-06-30T23:30:00").getTime() });

    expect(toIso(0)).toBe("2026-06-30T00:00:00.000Z");
  });

  it("toIso(0) is correct at year end in UTC-negative timezone", () => {
    // 2025-12-31 23:00 local Eastern = 2026-01-01 04:00 UTC.
    vi.useFakeTimers({ now: new Date("2025-12-31T23:00:00").getTime() });

    expect(toIso(0)).toBe("2025-12-31T00:00:00.000Z");
  });

  it("toIso(-10) subtracts 10 days from today (local)", () => {
    vi.useFakeTimers({ now: new Date("2026-06-18T23:00:00").getTime() });

    expect(toIso(-10)).toBe("2026-06-08T00:00:00.000Z");
  });

  it("toIso(10) adds 10 days from today (local)", () => {
    vi.useFakeTimers({ now: new Date("2026-06-18T23:00:00").getTime() });

    expect(toIso(10)).toBe("2026-06-28T00:00:00.000Z");
  });

  it("toIso(-10) and toIso(10) span a valid date range containing today", () => {
    vi.useFakeTimers({ now: new Date("2026-06-18T23:00:00").getTime() });

    const start = toIso(-10);
    const end = toIso(10);
    const today = toIso(0);

    expect(start < today).toBe(true);
    expect(today < end).toBe(true);
  });
});
