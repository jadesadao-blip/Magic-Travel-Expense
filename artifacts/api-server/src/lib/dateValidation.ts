const MS_PER_DAY = 1000 * 60 * 60 * 24;

function toUtcDay(dateStr: string): number {
  return new Date(`${dateStr}T00:00:00Z`).getTime();
}

export type DateValidationResult =
  | { valid: false; error: string }
  | { valid: true; outsideRange: boolean };

/**
 * Validates that an expense date falls within the allowed window relative to
 * the trip's start/end dates.
 *
 * - Within trip range → { valid: true, outsideRange: false }
 * - Exactly ±1 day outside range (travel-day grace) → { valid: true, outsideRange: true }
 * - More than 1 day outside range → { valid: false, error }
 */
export function validateExpenseDate(
  expenseDateStr: string,
  tripStartDateStr: string,
  tripEndDateStr: string,
): DateValidationResult {
  const expenseMs = toUtcDay(expenseDateStr);
  const startMs = toUtcDay(tripStartDateStr);
  const endMs = toUtcDay(tripEndDateStr);

  if (expenseMs >= startMs && expenseMs <= endMs) {
    return { valid: true, outsideRange: false };
  }

  const daysBeforeStart = Math.floor((startMs - expenseMs) / MS_PER_DAY);
  const daysAfterEnd = Math.floor((expenseMs - endMs) / MS_PER_DAY);

  if (daysBeforeStart === 1 || daysAfterEnd === 1) {
    return { valid: true, outsideRange: true };
  }

  return {
    valid: false,
    error: "DATE_OUT_OF_RANGE",
  };
}

/**
 * Computes whether an expense date is outside the trip range (by exactly 1 day).
 * Returns false if the date is within range or more than 1 day outside (invalid).
 */
export function isExpenseDateOutsideRange(
  expenseDateStr: string,
  tripStartDateStr: string,
  tripEndDateStr: string,
): boolean {
  const result = validateExpenseDate(expenseDateStr, tripStartDateStr, tripEndDateStr);
  return result.valid && result.outsideRange;
}
