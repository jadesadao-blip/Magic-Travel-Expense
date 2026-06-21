/**
 * Unit tests for the pure, synchronous helpers in src/lib/tripData.ts.
 *
 * lakRate  — resolves the LAK exchange rate for a given currency symbol
 * dayNumberFor — maps an expense date to a 1-based trip day number
 *
 * Both functions have no DB dependency and require no mocks.
 */

import { describe, it, expect } from "vitest";
import { lakRate, dayNumberFor } from "../lib/tripData";

// ---------------------------------------------------------------------------
// lakRate
// ---------------------------------------------------------------------------

describe("lakRate", () => {
  const rates = [
    { currency: "THB", rate: 160 },
    { currency: "USD", rate: 20000 },
    { currency: "EUR", rate: 22000 },
  ];

  it("returns 1 for LAK (passthrough — no conversion needed)", () => {
    expect(lakRate("LAK", rates)).toBe(1);
  });

  it("returns the matching rate when the currency is found", () => {
    expect(lakRate("THB", rates)).toBe(160);
    expect(lakRate("USD", rates)).toBe(20000);
    expect(lakRate("EUR", rates)).toBe(22000);
  });

  it("falls back to 1 when rate is 0 (guard against divide-by-zero)", () => {
    const zeroRates = [{ currency: "THB", rate: 0 }];
    expect(lakRate("THB", zeroRates)).toBe(1);
  });

  it("falls back to 1 when the currency is not in the rates array", () => {
    expect(lakRate("JPY", rates)).toBe(1);
  });

  it("falls back to 1 when the rates array is empty", () => {
    expect(lakRate("USD", [])).toBe(1);
  });

  it("returns 1 for an empty-string currency", () => {
    expect(lakRate("", rates)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// dayNumberFor
// ---------------------------------------------------------------------------

describe("dayNumberFor", () => {
  it("returns day 1 when the expense is on the same day as the trip start", () => {
    expect(dayNumberFor("2025-06-01", "2025-06-01")).toBe(1);
  });

  it("returns day 2 for an expense one day after the start", () => {
    expect(dayNumberFor("2025-06-01", "2025-06-02")).toBe(2);
  });

  it("returns the correct day number for a multi-day offset", () => {
    expect(dayNumberFor("2025-06-01", "2025-06-05")).toBe(5);
    expect(dayNumberFor("2025-01-01", "2025-01-31")).toBe(31);
  });

  it("returns 0 (pre-trip) when the expense date is before the trip start", () => {
    expect(dayNumberFor("2025-06-10", "2025-06-08")).toBe(0);
    expect(dayNumberFor("2025-06-10", "2025-01-01")).toBe(0);
  });

  it("handles month and year boundaries correctly", () => {
    expect(dayNumberFor("2025-01-30", "2025-02-01")).toBe(3);
    expect(dayNumberFor("2024-12-31", "2025-01-01")).toBe(2);
  });
});
