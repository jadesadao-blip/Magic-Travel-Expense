// Relative tolerance for the over-budget (ເກີນງົບ) comparison. Auto per-diem
// actuals are converted at the trip's live USD rate while a category's
// allocation is stored in LAK at the rateSnapshot from the last plan save; the
// normal edit flow re-snapshots at that same rate, so equal amounts should
// match exactly, but residual rounding can leave the actual a few LAK over and
// falsely flag the category. A 1% tolerance absorbs that rounding gap without
// masking a genuine overspend. Must stay in sync with the server helper in
// artifacts/api-server/src/lib/budgetOverage.ts (enforced by
// budgetOverage.parity.test.ts).
export const OVER_BUDGET_TOLERANCE = 0.01;

export function isOverBudget(allocatedLak: number, actualLak: number): boolean {
  return actualLak - allocatedLak > allocatedLak * OVER_BUDGET_TOLERANCE;
}
