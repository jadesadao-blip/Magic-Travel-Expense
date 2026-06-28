/**
 * Shared per-diem reduction rule.
 *
 * The "70% president reduction" used to be implemented twice — once in the web
 * trip-budget allocation (`getAutoSubItems`) and once in the API per-diem
 * expense generator (`generatePerDiemExpenses`). When the two diverged, the
 * auto-generated actual per-diem no longer equalled the planned budget and the
 * trip was falsely flagged "over budget". This package is the single source of
 * truth both sides import, so the rule can only ever change in one place.
 *
 * The rule:
 *  - When an L8 president is on the trip, certain participants get 70% of their
 *    daily per-diem rate.
 *  - OVERSEAS: every female participant is reduced (incl. a female president).
 *  - DOMESTIC: every non-president is reduced (gender-independent).
 *  - Without a president on the trip, nobody is reduced.
 */

export type PerDiemTripType = "domestic" | "overseas";
export type PerDiemGender = "MALE" | "FEMALE" | "UNSPECIFIED";

/** The per-diem daily-rate multiplier applied by the president reduction. */
export const PER_DIEM_PRESIDENT_REDUCTION = 0.7;

/** The employee level number that designates the president. */
export const PRESIDENT_LEVEL_NUMBER = 8;

/** Whether the given employee level number is the president (L8). */
export function isPresidentLevel(
  levelNumber: number | null | undefined,
): boolean {
  return (levelNumber ?? 0) === PRESIDENT_LEVEL_NUMBER;
}

/**
 * Decide whether a participant counts as female for the per-diem 70% rule.
 * The stored gender is authoritative: an explicit MALE is never reclassified as
 * female by the courtesy-title heuristic, and an explicit FEMALE is always
 * female regardless of name. The Ms / Mrs / Miss name-prefix fallback only
 * applies when the gender field is unset (UNSPECIFIED / null / undefined).
 */
export function isFemaleParticipant(
  gender: PerDiemGender | string | null | undefined,
  name: string | null | undefined,
): boolean {
  if (gender === "FEMALE") return true;
  if (gender === "MALE") return false;
  return /^\s*(ms|mrs|miss)\b\.?/i.test(name ?? "");
}

export interface PerDiemReductionInput {
  tripType: PerDiemTripType;
  /** Whether an L8 president is present on the trip. */
  tripHasPresident: boolean;
  /** Whether THIS participant is the president (L8). */
  isPresident: boolean;
  /** Whether THIS participant counts as female (see isFemaleParticipant). */
  isFemale: boolean;
}

/**
 * Whether the 70% president reduction applies to a single participant.
 *  - Overseas: president present AND participant is female.
 *  - Domestic: president present AND participant is NOT the president.
 */
export function appliesPerDiemReduction(input: PerDiemReductionInput): boolean {
  if (!input.tripHasPresident) return false;
  return input.tripType === "overseas" ? input.isFemale : !input.isPresident;
}

/**
 * The daily-rate multiplier for a single participant: 0.7 when the reduction
 * applies, otherwise 1. Multiply the participant's daily per-diem rate by this.
 */
export function perDiemReductionMultiplier(
  input: PerDiemReductionInput,
): number {
  return appliesPerDiemReduction(input) ? PER_DIEM_PRESIDENT_REDUCTION : 1;
}
