function toUtcDay(dateStr: string): number {
  return new Date(`${dateStr}T00:00:00Z`).getTime();
}

export type DateValidationResult =
  | { valid: false; error: string }
  | { valid: true; outsideRange: boolean };

/**
 * Validates an expense date relative to the trip's start/end dates.
 *
 * Expense dates are never rejected — staff may legitimately record expenses
 * before or after the planned trip window (e.g. early travel, late settlement),
 * for both billed and no-bill expenses. The result therefore always reports
 * `valid: true`; the `outsideRange` flag is purely informational so the UI can
 * surface a gentle "outside trip dates" badge without blocking the save.
 *
 * - Within trip range → { valid: true, outsideRange: false }
 * - Any date outside the range → { valid: true, outsideRange: true }
 */
export function validateExpenseDate(
  expenseDateStr: string,
  tripStartDateStr: string,
  tripEndDateStr: string,
): DateValidationResult {
  const expenseMs = toUtcDay(expenseDateStr);
  const startMs = toUtcDay(tripStartDateStr);
  const endMs = toUtcDay(tripEndDateStr);

  const inRange = expenseMs >= startMs && expenseMs <= endMs;
  return { valid: true, outsideRange: !inRange };
}

/**
 * Computes whether an expense date falls outside the trip range.
 * Returns false when the date is within [startDate, endDate].
 */
export function isExpenseDateOutsideRange(
  expenseDateStr: string,
  tripStartDateStr: string,
  tripEndDateStr: string,
): boolean {
  const result = validateExpenseDate(expenseDateStr, tripStartDateStr, tripEndDateStr);
  return result.valid && result.outsideRange;
}
