/**
 * Unit tests for the pure budget-overage helpers.
 *
 * computeBudgetWarning — returns a BudgetWarning when actualLak > allocatedLak,
 *                        null otherwise.
 * computeBudgetSummary — aggregates a list of CategoryBudgetInputs into a
 *                        BudgetSummary, sorted by overagePercent DESC.
 *
 * No DB dependency — no mocks required.
 */

import { describe, it, expect } from "vitest";
import {
  computeBudgetWarning,
  computeBudgetSummary,
  isOverBudget,
} from "../lib/budgetOverage";

// ---------------------------------------------------------------------------
// isOverBudget — relative rounding tolerance
// ---------------------------------------------------------------------------

describe("isOverBudget", () => {
  it("is false when actual equals allocated", () => {
    expect(isOverBudget(5_000_000, 5_000_000)).toBe(false);
  });

  it("is false when actual is under allocated", () => {
    expect(isOverBudget(5_000_000, 4_000_000)).toBe(false);
  });

  it("is false for a tiny rounding gap within the 1% tolerance", () => {
    // 4 200 000 budget, 4 200 030 actual (≈0.0007% over) — must NOT flag.
    expect(isOverBudget(4_200_000, 4_200_030)).toBe(false);
  });

  it("is false just below the 1% tolerance boundary", () => {
    // 0.9% over → within tolerance.
    expect(isOverBudget(1_000_000, 1_009_000)).toBe(false);
  });

  it("is true for a genuine overspend beyond the 1% tolerance", () => {
    // 5% over → flagged.
    expect(isOverBudget(1_000_000, 1_050_000)).toBe(true);
  });

  it("flags any positive actual when allocation is zero", () => {
    expect(isOverBudget(0, 1)).toBe(true);
    expect(isOverBudget(0, 0)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// computeBudgetWarning
// ---------------------------------------------------------------------------

describe("computeBudgetWarning", () => {
  // -------------------------------------------------------------------------
  // Under-budget / at-budget → null
  // -------------------------------------------------------------------------

  it("returns null when actualLak is less than allocatedLak (under budget)", () => {
    const result = computeBudgetWarning({
      categoryName: "Meals",
      allocatedLak: 500000,
      actualLak: 300000,
    });

    expect(result).toBeNull();
  });

  it("returns null when actualLak equals allocatedLak (exactly at budget)", () => {
    const result = computeBudgetWarning({
      categoryName: "Transport",
      allocatedLak: 200000,
      actualLak: 200000,
    });

    expect(result).toBeNull();
  });

  it("returns null when both allocatedLak and actualLak are zero", () => {
    const result = computeBudgetWarning({
      categoryName: "Misc",
      allocatedLak: 0,
      actualLak: 0,
    });

    expect(result).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Over-budget → BudgetWarning with correct fields
  // -------------------------------------------------------------------------

  it("returns a BudgetWarning when actualLak exceeds allocatedLak", () => {
    const result = computeBudgetWarning({
      categoryName: "Accommodation",
      allocatedLak: 500000,
      actualLak: 600000,
    });

    expect(result).not.toBeNull();
    expect(result!.categoryName).toBe("Accommodation");
    expect(result!.allocatedLak).toBe(500000);
    expect(result!.actualLak).toBe(600000);
    expect(result!.overageAmountLak).toBe(100000);
  });

  it("computes overagePercent correctly as (overage / allocated) * 100, rounded to 2 dp", () => {
    // 100 000 overage on 500 000 allocated = 20.00 %
    const result = computeBudgetWarning({
      categoryName: "Meals",
      allocatedLak: 500000,
      actualLak: 600000,
    });

    expect(result!.overagePercent).toBe(20);
  });

  it("rounds overagePercent to two decimal places", () => {
    // 1 overage on 3 allocated = 33.33…% → rounds to 33.33
    const result = computeBudgetWarning({
      categoryName: "Misc",
      allocatedLak: 3,
      actualLak: 4,
    });

    expect(result!.overagePercent).toBe(33.33);
  });

  // -------------------------------------------------------------------------
  // Zero-allocation edge case
  // -------------------------------------------------------------------------

  it("returns overagePercent=100 when allocatedLak is 0 and actualLak > 0", () => {
    const result = computeBudgetWarning({
      categoryName: "Entertainment",
      allocatedLak: 0,
      actualLak: 50000,
    });

    expect(result).not.toBeNull();
    expect(result!.overagePercent).toBe(100);
    expect(result!.overageAmountLak).toBe(50000);
  });

  // -------------------------------------------------------------------------
  // rows parameter — filtering, sorting, edge cases
  // -------------------------------------------------------------------------

  it("returns an empty rows array when the rows argument is omitted", () => {
    const result = computeBudgetWarning({
      categoryName: "Food",
      allocatedLak: 500,
      actualLak: 600,
    });
    expect(result!.rows).toEqual([]);
  });

  it("returns an empty rows array when an empty rows array is passed", () => {
    const result = computeBudgetWarning(
      { categoryName: "Food", allocatedLak: 500, actualLak: 600 },
      [],
    );
    expect(result!.rows).toEqual([]);
  });

  it("excludes rows where actualLak is at or below allocatedLak", () => {
    const result = computeBudgetWarning(
      { categoryName: "Food", allocatedLak: 500, actualLak: 800 },
      [
        { subItem: "Lunch", allocatedLak: 300, actualLak: 200 },  // under — excluded
        { subItem: "Equal", allocatedLak: 100, actualLak: 100 },  // equal — excluded
        { subItem: "Dinner", allocatedLak: 100, actualLak: 500 }, // over  — included
      ],
    );
    expect(result!.rows).toHaveLength(1);
    expect(result!.rows[0].subItem).toBe("Dinner");
  });

  it("assigns row overagePercent=100 when row allocatedLak is 0", () => {
    const result = computeBudgetWarning(
      { categoryName: "Misc", allocatedLak: 0, actualLak: 50 },
      [{ subItem: "Unplanned", allocatedLak: 0, actualLak: 50 }],
    );
    expect(result!.rows[0].overagePercent).toBe(100);
  });

  it("sorts rows by overagePercent DESC", () => {
    const result = computeBudgetWarning(
      { categoryName: "Travel", allocatedLak: 1000, actualLak: 2500 },
      [
        { subItem: "Hotel", allocatedLak: 500, actualLak: 600 },   // 20%
        { subItem: "Flight", allocatedLak: 200, actualLak: 600 },  // 200%
        { subItem: "Taxi", allocatedLak: 300, actualLak: 1300 },   // ~333%
      ],
    );
    const names = result!.rows.map((r) => r.subItem);
    expect(names).toEqual(["Taxi", "Flight", "Hotel"]);
  });

  it("preserves a null subItem value on a row", () => {
    const result = computeBudgetWarning(
      { categoryName: "Food", allocatedLak: 100, actualLak: 200 },
      [{ subItem: null, allocatedLak: 100, actualLak: 200 }],
    );
    expect(result!.rows[0].subItem).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// computeBudgetSummary
// ---------------------------------------------------------------------------

describe("computeBudgetSummary", () => {
  // -------------------------------------------------------------------------
  // Empty input
  // -------------------------------------------------------------------------

  it("returns all-zero totals and empty overBudgetCategories for an empty input", () => {
    const summary = computeBudgetSummary([]);

    expect(summary.totalAllocatedLak).toBe(0);
    expect(summary.totalActualLak).toBe(0);
    expect(summary.totalVarianceLak).toBe(0);
    expect(summary.overBudgetCount).toBe(0);
    expect(summary.overBudgetCategories).toEqual([]);
  });

  // -------------------------------------------------------------------------
  // Single category — under budget
  // -------------------------------------------------------------------------

  it("returns overBudgetCount=0 and empty overBudgetCategories when no category is over budget", () => {
    const summary = computeBudgetSummary([
      { categoryName: "Meals", allocatedLak: 500000, actualLak: 300000 },
    ]);

    expect(summary.overBudgetCount).toBe(0);
    expect(summary.overBudgetCategories).toEqual([]);
  });

  it("computes totalAllocatedLak and totalActualLak for a single under-budget category", () => {
    const summary = computeBudgetSummary([
      { categoryName: "Transport", allocatedLak: 200000, actualLak: 150000 },
    ]);

    expect(summary.totalAllocatedLak).toBe(200000);
    expect(summary.totalActualLak).toBe(150000);
    expect(summary.totalVarianceLak).toBe(50000); // allocated − actual
  });

  // -------------------------------------------------------------------------
  // Single category — exactly at budget
  // -------------------------------------------------------------------------

  it("does not include an at-budget category in overBudgetCategories", () => {
    const summary = computeBudgetSummary([
      { categoryName: "Accommodation", allocatedLak: 400000, actualLak: 400000 },
    ]);

    expect(summary.overBudgetCount).toBe(0);
    expect(summary.overBudgetCategories).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // Single category — over budget
  // -------------------------------------------------------------------------

  it("includes an over-budget category in overBudgetCategories with correct fields", () => {
    const summary = computeBudgetSummary([
      { categoryName: "Meals", allocatedLak: 500000, actualLak: 600000 },
    ]);

    expect(summary.overBudgetCount).toBe(1);
    expect(summary.overBudgetCategories).toHaveLength(1);

    const cat = summary.overBudgetCategories[0];
    expect(cat.categoryName).toBe("Meals");
    expect(cat.allocatedLak).toBe(500000);
    expect(cat.actualLak).toBe(600000);
    expect(cat.overageAmountLak).toBe(100000);
    expect(cat.overagePercent).toBe(20);
  });

  it("computes totalVarianceLak as totalAllocatedLak − totalActualLak (negative when over)", () => {
    const summary = computeBudgetSummary([
      { categoryName: "Meals", allocatedLak: 100000, actualLak: 150000 },
    ]);

    expect(summary.totalVarianceLak).toBe(-50000);
  });

  // -------------------------------------------------------------------------
  // Zero-allocation category — over budget
  // -------------------------------------------------------------------------

  it("assigns overagePercent=100 to an over-budget category with zero allocation", () => {
    const summary = computeBudgetSummary([
      { categoryName: "Misc", allocatedLak: 0, actualLak: 30000 },
    ]);

    expect(summary.overBudgetCount).toBe(1);
    expect(summary.overBudgetCategories[0].overagePercent).toBe(100);
  });

  // -------------------------------------------------------------------------
  // Multi-category trip
  // -------------------------------------------------------------------------

  it("sums totals across all categories regardless of over/under status", () => {
    const summary = computeBudgetSummary([
      { categoryName: "Meals", allocatedLak: 500000, actualLak: 400000 },
      { categoryName: "Transport", allocatedLak: 200000, actualLak: 250000 },
      { categoryName: "Accommodation", allocatedLak: 800000, actualLak: 800000 },
    ]);

    expect(summary.totalAllocatedLak).toBe(1500000);
    expect(summary.totalActualLak).toBe(1450000);
    expect(summary.totalVarianceLak).toBe(50000);
  });

  it("counts only categories that exceed their allocation in overBudgetCount", () => {
    const summary = computeBudgetSummary([
      { categoryName: "Meals", allocatedLak: 500000, actualLak: 300000 },   // under
      { categoryName: "Transport", allocatedLak: 200000, actualLak: 250000 }, // over
      { categoryName: "Accommodation", allocatedLak: 400000, actualLak: 400000 }, // at-budget
      { categoryName: "Entertainment", allocatedLak: 100000, actualLak: 180000 }, // over
    ]);

    expect(summary.overBudgetCount).toBe(2);
    expect(summary.overBudgetCategories.map((c) => c.categoryName)).toEqual(
      expect.arrayContaining(["Transport", "Entertainment"]),
    );
  });

  // -------------------------------------------------------------------------
  // DESC sort order by overagePercent
  // -------------------------------------------------------------------------

  it("sorts overBudgetCategories by overagePercent DESC", () => {
    // Transport: 50/200 = 25% over; Entertainment: 80/100 = 80% over
    // Expected order: Entertainment (80%), Transport (25%)
    const summary = computeBudgetSummary([
      { categoryName: "Transport", allocatedLak: 200000, actualLak: 250000 },
      { categoryName: "Entertainment", allocatedLak: 100000, actualLak: 180000 },
      { categoryName: "Meals", allocatedLak: 500000, actualLak: 300000 },
    ]);

    expect(summary.overBudgetCategories[0].categoryName).toBe("Entertainment");
    expect(summary.overBudgetCategories[0].overagePercent).toBe(80);
    expect(summary.overBudgetCategories[1].categoryName).toBe("Transport");
    expect(summary.overBudgetCategories[1].overagePercent).toBe(25);
  });

  it("sorts three over-budget categories by overagePercent DESC", () => {
    const summary = computeBudgetSummary([
      { categoryName: "A", allocatedLak: 100000, actualLak: 110000 }, // 10%
      { categoryName: "B", allocatedLak: 100000, actualLak: 150000 }, // 50%
      { categoryName: "C", allocatedLak: 100000, actualLak: 130000 }, // 30%
    ]);

    const names = summary.overBudgetCategories.map((c) => c.categoryName);
    expect(names).toEqual(["B", "C", "A"]);
  });

  // -------------------------------------------------------------------------
  // Same-name grouping — prevents double-counting per-participant rows
  // -------------------------------------------------------------------------

  it("merges two inputs that share a categoryName into one grouped entry", () => {
    // Two Accommodation rows (one per participant): allocations and actuals sum
    const summary = computeBudgetSummary([
      { categoryName: "Accommodation", allocatedLak: 200000, actualLak: 150000 },
      { categoryName: "Accommodation", allocatedLak: 200000, actualLak: 250000 },
    ]);

    // Totals should reflect the merged view
    expect(summary.totalAllocatedLak).toBe(400000);
    expect(summary.totalActualLak).toBe(400000);
    // Combined: 400 000 spent vs 400 000 allocated → exactly at budget, not over
    expect(summary.overBudgetCount).toBe(0);
    expect(summary.overBudgetCategories).toHaveLength(0);
  });

  it("correctly flags a same-name group as over budget when merged totals exceed allocation", () => {
    // Two Accommodation rows: combined 450 000 spent vs 400 000 allocated → 12.5% over
    const summary = computeBudgetSummary([
      { categoryName: "Accommodation", allocatedLak: 200000, actualLak: 150000 },
      { categoryName: "Accommodation", allocatedLak: 200000, actualLak: 300000 },
    ]);

    expect(summary.overBudgetCount).toBe(1);
    expect(summary.overBudgetCategories).toHaveLength(1);
    expect(summary.overBudgetCategories[0]).toMatchObject({
      categoryName: "Accommodation",
      allocatedLak: 400000,
      actualLak: 450000,
      overageAmountLak: 50000,
      overagePercent: 12.5,
    });
  });

  it("treats groups with different names independently even if they have the same amounts", () => {
    const summary = computeBudgetSummary([
      { categoryName: "Meals", allocatedLak: 100000, actualLak: 120000 },
      { categoryName: "Transport", allocatedLak: 100000, actualLak: 120000 },
    ]);

    expect(summary.overBudgetCount).toBe(2);
    expect(summary.overBudgetCategories.map((c) => c.categoryName)).toEqual(
      expect.arrayContaining(["Meals", "Transport"]),
    );
  });

  it("merges three inputs sharing a name and uses the summed values for overage calculation", () => {
    // Three per-participant Accommodation rows — only the merged total matters
    const summary = computeBudgetSummary([
      { categoryName: "Accommodation", allocatedLak: 100000, actualLak: 80000 },
      { categoryName: "Accommodation", allocatedLak: 100000, actualLak: 90000 },
      { categoryName: "Accommodation", allocatedLak: 100000, actualLak: 110000 },
    ]);

    // Total allocated: 300 000, total actual: 280 000 → under budget
    expect(summary.totalAllocatedLak).toBe(300000);
    expect(summary.totalActualLak).toBe(280000);
    expect(summary.overBudgetCount).toBe(0);
  });
});
