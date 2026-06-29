/**
 * Unit tests for the pure, synchronous helpers in src/lib/tripData.ts.
 *
 * lakRate  — resolves the LAK exchange rate for a given currency symbol
 * dayNumberFor — maps an expense date to a 1-based trip day number
 *
 * Both functions have no DB dependency and require no mocks.
 */

import { describe, it, expect } from "vitest";
import { lakRate, dayNumberFor, toFiniteNumber, serializeCategory } from "../lib/tripData";
import type { BudgetCategory } from "@workspace/db";

// ---------------------------------------------------------------------------
// toFiniteNumber — degrades malformed numeric column values to a finite 0 so a
// single bad expense row (Postgres float8 can hold NaN/Infinity) cannot poison
// the trip summary / report totals it feeds.
// ---------------------------------------------------------------------------

describe("toFiniteNumber", () => {
  it("passes through ordinary finite numbers (incl. negatives and 0)", () => {
    expect(toFiniteNumber(180000)).toBe(180000);
    expect(toFiniteNumber(-250)).toBe(-250);
    expect(toFiniteNumber(0)).toBe(0);
  });

  it("coerces numeric strings", () => {
    expect(toFiniteNumber("320000")).toBe(320000);
  });

  it("degrades null / undefined / empty string to 0", () => {
    expect(toFiniteNumber(null)).toBe(0);
    expect(toFiniteNumber(undefined)).toBe(0);
    expect(toFiniteNumber("")).toBe(0);
  });

  it("degrades NaN and non-numeric strings to 0", () => {
    expect(toFiniteNumber(Number.NaN)).toBe(0);
    expect(toFiniteNumber("abc")).toBe(0);
  });

  // The key reason `Number(x) || 0` is insufficient: Infinity is truthy and
  // would slip through, so the explicit Number.isFinite guard is required.
  it("degrades Infinity and -Infinity to 0", () => {
    expect(toFiniteNumber(Number.POSITIVE_INFINITY)).toBe(0);
    expect(toFiniteNumber(Number.NEGATIVE_INFINITY)).toBe(0);
  });
});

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

// ---------------------------------------------------------------------------
// serializeCategory — allocatedAmountLak and remaining must stay finite even
// when the float8 columns (allocatedAmount / rateSnapshot) hold NaN or Infinity
// (Postgres float8 can legitimately store these values).
// ---------------------------------------------------------------------------

function makeCat(overrides: Partial<BudgetCategory> = {}): BudgetCategory {
  return {
    id: 1,
    tripId: 10,
    categoryName: "ການເດີນທາງ",
    subItem: null,
    participantUserId: null,
    allocatedAmount: 500000,
    currency: "LAK",
    rateSnapshot: 1,
    createdAt: new Date("2025-06-01T00:00:00Z"),
    ...overrides,
  };
}

describe("serializeCategory", () => {
  it("returns correct allocatedAmountLak and remaining for normal values", () => {
    const result = serializeCategory(makeCat({ allocatedAmount: 200000, rateSnapshot: 1 }), 80000);
    expect(result.allocatedAmountLak).toBe(200000);
    expect(result.remaining).toBe(120000);
    expect(Number.isFinite(result.allocatedAmountLak)).toBe(true);
    expect(Number.isFinite(result.remaining)).toBe(true);
  });

  it("applies rateSnapshot to convert foreign-currency allocatedAmount to LAK", () => {
    // 100 USD × 20 000 LAK/USD = 2 000 000 LAK
    const result = serializeCategory(makeCat({ allocatedAmount: 100, rateSnapshot: 20000 }), 0);
    expect(result.allocatedAmountLak).toBe(2000000);
    expect(result.remaining).toBe(2000000);
  });

  it("keeps allocatedAmountLak and remaining finite when allocatedAmount is NaN", () => {
    const result = serializeCategory(makeCat({ allocatedAmount: Number.NaN, rateSnapshot: 1 }), 50000);
    expect(Number.isFinite(result.allocatedAmountLak)).toBe(true);
    expect(result.allocatedAmountLak).toBe(0);
    // remaining = 0 - 50 000 = -50 000 (finite; over-budget signal)
    expect(Number.isFinite(result.remaining)).toBe(true);
  });

  it("keeps allocatedAmountLak and remaining finite when allocatedAmount is Infinity", () => {
    const result = serializeCategory(makeCat({ allocatedAmount: Number.POSITIVE_INFINITY, rateSnapshot: 1 }), 0);
    expect(Number.isFinite(result.allocatedAmountLak)).toBe(true);
    expect(result.allocatedAmountLak).toBe(0);
    expect(Number.isFinite(result.remaining)).toBe(true);
  });

  it("keeps allocatedAmountLak and remaining finite when rateSnapshot is NaN", () => {
    const result = serializeCategory(makeCat({ allocatedAmount: 300000, rateSnapshot: Number.NaN }), 0);
    expect(Number.isFinite(result.allocatedAmountLak)).toBe(true);
    expect(result.allocatedAmountLak).toBe(0);
    expect(Number.isFinite(result.remaining)).toBe(true);
  });

  it("keeps allocatedAmountLak and remaining finite when rateSnapshot is Infinity", () => {
    const result = serializeCategory(makeCat({ allocatedAmount: 300000, rateSnapshot: Number.POSITIVE_INFINITY }), 0);
    expect(Number.isFinite(result.allocatedAmountLak)).toBe(true);
    expect(result.allocatedAmountLak).toBe(0);
    expect(Number.isFinite(result.remaining)).toBe(true);
  });
});
