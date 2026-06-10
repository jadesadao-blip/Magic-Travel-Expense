/**
 * Unit tests for the pure date validation helper in src/lib/dateValidation.ts.
 *
 * validateExpenseDate(expenseDate, tripStartDate, tripEndDate)
 *
 * Rules:
 *   - Within trip range                    → { valid: true,  outsideRange: false }
 *   - Exactly 1 day before start           → { valid: true,  outsideRange: true  }
 *   - Exactly 1 day after end              → { valid: true,  outsideRange: true  }
 *   - More than 1 day before start         → { valid: false, error: "DATE_OUT_OF_RANGE" }
 *   - More than 1 day after end            → { valid: false, error: "DATE_OUT_OF_RANGE" }
 */

import { describe, it, expect } from "vitest";
import { validateExpenseDate, isExpenseDateOutsideRange } from "../lib/dateValidation";

const TRIP_START = "2025-06-10";
const TRIP_END   = "2025-06-20";

describe("validateExpenseDate", () => {
  describe("dates within range", () => {
    it("returns valid + in-range on the first day of the trip", () => {
      expect(validateExpenseDate(TRIP_START, TRIP_START, TRIP_END)).toEqual({
        valid: true,
        outsideRange: false,
      });
    });

    it("returns valid + in-range on the last day of the trip", () => {
      expect(validateExpenseDate(TRIP_END, TRIP_START, TRIP_END)).toEqual({
        valid: true,
        outsideRange: false,
      });
    });

    it("returns valid + in-range for a mid-trip date", () => {
      expect(validateExpenseDate("2025-06-15", TRIP_START, TRIP_END)).toEqual({
        valid: true,
        outsideRange: false,
      });
    });

    it("handles single-day trips (start === end)", () => {
      expect(validateExpenseDate("2025-06-10", "2025-06-10", "2025-06-10")).toEqual({
        valid: true,
        outsideRange: false,
      });
    });
  });

  describe("grace period — exactly 1 day outside range", () => {
    it("returns valid + outsideRange for date 1 day before start", () => {
      expect(validateExpenseDate("2025-06-09", TRIP_START, TRIP_END)).toEqual({
        valid: true,
        outsideRange: true,
      });
    });

    it("returns valid + outsideRange for date 1 day after end", () => {
      expect(validateExpenseDate("2025-06-21", TRIP_START, TRIP_END)).toEqual({
        valid: true,
        outsideRange: true,
      });
    });

    it("handles month boundary for 1 day before start", () => {
      expect(validateExpenseDate("2025-05-31", "2025-06-01", "2025-06-10")).toEqual({
        valid: true,
        outsideRange: true,
      });
    });

    it("handles year boundary for 1 day after end", () => {
      expect(validateExpenseDate("2026-01-01", "2025-12-25", "2025-12-31")).toEqual({
        valid: true,
        outsideRange: true,
      });
    });
  });

  describe("out of range — more than 1 day outside", () => {
    it("returns invalid for date 2 days before start", () => {
      expect(validateExpenseDate("2025-06-08", TRIP_START, TRIP_END)).toEqual({
        valid: false,
        error: "DATE_OUT_OF_RANGE",
      });
    });

    it("returns invalid for date 2 days after end", () => {
      expect(validateExpenseDate("2025-06-22", TRIP_START, TRIP_END)).toEqual({
        valid: false,
        error: "DATE_OUT_OF_RANGE",
      });
    });

    it("returns invalid for a date far in the past", () => {
      const result = validateExpenseDate("2020-01-01", TRIP_START, TRIP_END);
      expect(result.valid).toBe(false);
      if (!result.valid) expect(result.error).toBe("DATE_OUT_OF_RANGE");
    });

    it("returns invalid for a date far in the future", () => {
      const result = validateExpenseDate("2030-12-31", TRIP_START, TRIP_END);
      expect(result.valid).toBe(false);
      if (!result.valid) expect(result.error).toBe("DATE_OUT_OF_RANGE");
    });
  });
});

describe("isExpenseDateOutsideRange", () => {
  it("returns false for a date within trip range", () => {
    expect(isExpenseDateOutsideRange("2025-06-15", TRIP_START, TRIP_END)).toBe(false);
  });

  it("returns true for a date exactly 1 day before start", () => {
    expect(isExpenseDateOutsideRange("2025-06-09", TRIP_START, TRIP_END)).toBe(true);
  });

  it("returns true for a date exactly 1 day after end", () => {
    expect(isExpenseDateOutsideRange("2025-06-21", TRIP_START, TRIP_END)).toBe(true);
  });

  it("returns false for an invalid date (more than 1 day out)", () => {
    expect(isExpenseDateOutsideRange("2025-06-08", TRIP_START, TRIP_END)).toBe(false);
    expect(isExpenseDateOutsideRange("2025-06-22", TRIP_START, TRIP_END)).toBe(false);
  });
});
