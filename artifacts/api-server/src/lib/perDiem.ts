export type TripType = "domestic" | "overseas";
export type Gender = "MALE" | "FEMALE" | "UNSPECIFIED";

export interface PerDiemParams {
  tripType: TripType;
  employeeLevel: number;
  gender: Gender;
  tripHasPresident: boolean;
  numberOfDays: number;
  mealRateUsd?: number;
  mealRateLak?: number;
  usdToLakRate?: number;
}

export interface PerDiemResult {
  dailyRate: number;
  multiplier: number;
  totalAmount: number;
  currency: "USD" | "LAK";
  ruleApplied: string | null;
}

export function calculatePerDiem(params: PerDiemParams): PerDiemResult {
  if (params.tripType === "overseas") {
    const dailyRate = params.mealRateUsd ?? 0;
    let multiplier = 1.0;
    let ruleApplied: string | null = null;
    if (params.tripHasPresident && params.gender === "FEMALE") {
      multiplier = 0.7;
      ruleApplied = "female_70pct_with_president";
    }
    return {
      dailyRate,
      multiplier,
      totalAmount: dailyRate * multiplier * params.numberOfDays,
      currency: "USD",
      ruleApplied,
    };
  }

  const dailyRate = params.mealRateLak ?? 0;
  return {
    dailyRate,
    multiplier: 1.0,
    totalAmount: dailyRate * params.numberOfDays,
    currency: "LAK",
    ruleApplied: null,
  };
}

/**
 * Decide whether a participant counts as female for the per-diem 70% rule.
 * Mirrors the budget allocation logic (web getAutoSubItems): the stored gender
 * is authoritative, with a courtesy-title prefix (Ms / Mrs / Miss) used only as
 * a fallback when the gender field is missing. Keeping this identical on both
 * sides ensures the auto-generated per-diem expense always equals the planned
 * budget, so it can never be falsely flagged as over budget.
 */
export function isFemaleParticipant(
  gender: Gender | string | null | undefined,
  name: string | null | undefined,
): boolean {
  // Stored gender is authoritative: an explicit MALE must never be reclassified
  // as female by the name-prefix heuristic. The courtesy-title fallback only
  // applies when gender is unset (UNSPECIFIED/null).
  if (gender === "FEMALE") return true;
  if (gender === "MALE") return false;
  return /^\s*(ms|mrs|miss)\b\.?/i.test(name ?? "");
}

export function formatPerDiemBreakdown(
  params: PerDiemParams,
  result: PerDiemResult,
): string {
  const rateStr =
    result.currency === "USD"
      ? `$${result.dailyRate}`
      : `${result.dailyRate.toLocaleString()} ₭`;
  const multiplierStr =
    result.multiplier !== 1.0 ? ` × ${Math.round(result.multiplier * 100)}%` : "";
  const daysStr = `× ${params.numberOfDays} ມື້`;
  const totalStr =
    result.currency === "USD"
      ? `$${result.totalAmount.toFixed(2)}`
      : `${Math.round(result.totalAmount).toLocaleString()} ₭`;
  return `${rateStr}${multiplierStr} ${daysStr} = ${totalStr}`;
}
