import {
  appliesPerDiemReduction,
  PER_DIEM_PRESIDENT_REDUCTION,
  isFemaleParticipant as isFemaleParticipantShared,
} from "@workspace/perdiem-rules";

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
    // The overseas 70% reduction (president present + female participant) is
    // decided by the shared @workspace/perdiem-rules helper so the planned web
    // budget and this actual calculation can never drift apart.
    if (
      appliesPerDiemReduction({
        tripType: "overseas",
        tripHasPresident: params.tripHasPresident,
        isPresident: false,
        isFemale: params.gender === "FEMALE",
      })
    ) {
      multiplier = PER_DIEM_PRESIDENT_REDUCTION;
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
 * Re-exported from the shared @workspace/perdiem-rules package so the web
 * budget allocation and this server actual calculation use byte-identical
 * female detection — keeping the auto-generated per-diem expense equal to the
 * planned budget so it can never be falsely flagged as over budget.
 */
export const isFemaleParticipant = isFemaleParticipantShared;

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
