/**
 * Shared over-budget rule — the single source of truth for both the API server
 * and the web client.
 *
 * The over-budget tolerance + `isOverBudget` helper used to be defined twice:
 * once in the server and once in the web client, kept in sync only by a parity
 * test. When the two drifted, a category could read "over budget" (ເກີນງົບ) in
 * the UI but not in the report (or vice versa). This package is the one copy
 * both sides import, so the rule can only ever change in a single place.
 */

export type BudgetWarningRow = {
  subItem: string | null;
  allocatedLak: number;
  actualLak: number;
  overageAmountLak: number;
  overagePercent: number;
};

export type BudgetWarning = {
  categoryName: string;
  allocatedLak: number;
  actualLak: number;
  overageAmountLak: number;
  overagePercent: number;
  rows: BudgetWarningRow[];
};

export type BudgetSummaryCategory = {
  categoryName: string;
  allocatedLak: number;
  actualLak: number;
  overageAmountLak: number;
  overagePercent: number;
};

export type BudgetSummary = {
  totalAllocatedLak: number;
  totalActualLak: number;
  totalVarianceLak: number;
  overBudgetCount: number;
  overBudgetCategories: BudgetSummaryCategory[];
};

export type CategoryBudgetInput = {
  categoryName: string;
  allocatedLak: number;
  actualLak: number;
};

export type CategoryBudgetRowInput = {
  subItem: string | null;
  allocatedLak: number;
  actualLak: number;
};

/**
 * Relative tolerance for the over-budget comparison.
 *
 * Auto-generated per-diem (ອັດຕາກິນ) actuals are converted to LAK at the trip's
 * live USD exchange rate, while a category's allocation is stored in LAK using
 * the rateSnapshot captured when the plan was last saved. The normal plan-edit
 * flow re-snapshots every category at the same rate the per-diem is regenerated
 * with, so equal amounts should match exactly — but residual floating-point /
 * rounding differences can leave the actual a few LAK above the allocation and
 * falsely trip the "over budget" (ເກີນງົບ) flag. A small relative tolerance
 * absorbs that rounding gap without masking a genuine overspend.
 */
export const OVER_BUDGET_TOLERANCE = 0.01; // 1%

/**
 * True only when `actualLak` exceeds `allocatedLak` by more than the rounding
 * tolerance. When `allocatedLak` is 0 the tolerance is 0, so any positive actual
 * counts as over budget (matches the zero-allocation = 100% overage behaviour).
 */
export function isOverBudget(allocatedLak: number, actualLak: number): boolean {
  return actualLak - allocatedLak > allocatedLak * OVER_BUDGET_TOLERANCE;
}

export function computeBudgetWarning(
  input: CategoryBudgetInput,
  rows?: CategoryBudgetRowInput[],
): BudgetWarning | null {
  if (!isOverBudget(input.allocatedLak, input.actualLak)) return null;
  const overageAmountLak = input.actualLak - input.allocatedLak;
  const overagePercent =
    input.allocatedLak > 0
      ? Math.round((overageAmountLak / input.allocatedLak) * 10000) / 100
      : 100;

  const warningRows: BudgetWarningRow[] = (rows ?? [])
    .filter((r) => isOverBudget(r.allocatedLak, r.actualLak))
    .map((r) => {
      const rowOverage = r.actualLak - r.allocatedLak;
      const rowOveragePct =
        r.allocatedLak > 0
          ? Math.round((rowOverage / r.allocatedLak) * 10000) / 100
          : 100;
      return {
        subItem: r.subItem,
        allocatedLak: r.allocatedLak,
        actualLak: r.actualLak,
        overageAmountLak: rowOverage,
        overagePercent: rowOveragePct,
      };
    })
    .sort((a, b) => b.overagePercent - a.overagePercent);

  return {
    categoryName: input.categoryName,
    allocatedLak: input.allocatedLak,
    actualLak: input.actualLak,
    overageAmountLak,
    overagePercent,
    rows: warningRows,
  };
}

export function computeBudgetSummary(
  categories: CategoryBudgetInput[],
): BudgetSummary {
  // Merge rows that share the same categoryName before computing totals and
  // overage — prevents double-counting when the same category name appears
  // multiple times (e.g. one accommodation row per participant).
  const grouped = new Map<string, { allocatedLak: number; actualLak: number }>();
  for (const cat of categories) {
    const existing = grouped.get(cat.categoryName);
    if (existing) {
      existing.allocatedLak += cat.allocatedLak;
      existing.actualLak += cat.actualLak;
    } else {
      grouped.set(cat.categoryName, {
        allocatedLak: cat.allocatedLak,
        actualLak: cat.actualLak,
      });
    }
  }

  let totalAllocatedLak = 0;
  let totalActualLak = 0;
  const overBudgetCategories: BudgetSummaryCategory[] = [];

  for (const [categoryName, cat] of grouped) {
    totalAllocatedLak += cat.allocatedLak;
    totalActualLak += cat.actualLak;
    if (isOverBudget(cat.allocatedLak, cat.actualLak)) {
      const overageAmountLak = cat.actualLak - cat.allocatedLak;
      const overagePercent =
        cat.allocatedLak > 0
          ? Math.round((overageAmountLak / cat.allocatedLak) * 10000) / 100
          : 100;
      overBudgetCategories.push({
        categoryName,
        allocatedLak: cat.allocatedLak,
        actualLak: cat.actualLak,
        overageAmountLak,
        overagePercent,
      });
    }
  }

  overBudgetCategories.sort((a, b) => b.overagePercent - a.overagePercent);

  return {
    totalAllocatedLak,
    totalActualLak,
    totalVarianceLak: totalAllocatedLak - totalActualLak,
    overBudgetCount: overBudgetCategories.length,
    overBudgetCategories,
  };
}
