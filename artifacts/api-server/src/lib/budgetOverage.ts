export type BudgetWarning = {
  categoryName: string;
  allocatedLak: number;
  actualLak: number;
  overageAmountLak: number;
  overagePercent: number;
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

export function computeBudgetWarning(
  input: CategoryBudgetInput,
): BudgetWarning | null {
  if (input.actualLak <= input.allocatedLak) return null;
  const overageAmountLak = input.actualLak - input.allocatedLak;
  const overagePercent =
    input.allocatedLak > 0
      ? Math.round((overageAmountLak / input.allocatedLak) * 10000) / 100
      : 100;
  return {
    categoryName: input.categoryName,
    allocatedLak: input.allocatedLak,
    actualLak: input.actualLak,
    overageAmountLak,
    overagePercent,
  };
}

export function computeBudgetSummary(
  categories: CategoryBudgetInput[],
): BudgetSummary {
  let totalAllocatedLak = 0;
  let totalActualLak = 0;
  const overBudgetCategories: BudgetSummaryCategory[] = [];

  for (const cat of categories) {
    totalAllocatedLak += cat.allocatedLak;
    totalActualLak += cat.actualLak;
    if (cat.actualLak > cat.allocatedLak) {
      const overageAmountLak = cat.actualLak - cat.allocatedLak;
      const overagePercent =
        cat.allocatedLak > 0
          ? Math.round((overageAmountLak / cat.allocatedLak) * 10000) / 100
          : 100;
      overBudgetCategories.push({
        categoryName: cat.categoryName,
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
