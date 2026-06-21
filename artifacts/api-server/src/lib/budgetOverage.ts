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

export function computeBudgetWarning(
  input: CategoryBudgetInput,
  rows?: CategoryBudgetRowInput[],
): BudgetWarning | null {
  if (input.actualLak <= input.allocatedLak) return null;
  const overageAmountLak = input.actualLak - input.allocatedLak;
  const overagePercent =
    input.allocatedLak > 0
      ? Math.round((overageAmountLak / input.allocatedLak) * 10000) / 100
      : 100;

  const warningRows: BudgetWarningRow[] = (rows ?? [])
    .filter((r) => r.actualLak > r.allocatedLak)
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
    if (cat.actualLak > cat.allocatedLak) {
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
