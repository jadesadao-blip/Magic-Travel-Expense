/**
 * FALLBACK allowance matrix — used only for countries NOT yet stored in
 * the overseas_allowances DB table (e.g. Russia, UK, UAE).
 *
 * Primary source for the 13 spec countries is the DB (overseas_allowances).
 * For domestic rates, use employee_levels.perDiemRate / accommodationRate.
 */

export type LevelGroup = "1" | "2-3" | "4-5" | "6" | "7" | "8";

export interface AllowanceRates {
  meal: Record<LevelGroup, number>;
  hotel: Record<LevelGroup, number>;
}

export function getLevelGroup(levelNumber: number): LevelGroup {
  if (levelNumber <= 1) return "1";
  if (levelNumber <= 3) return "2-3";
  if (levelNumber <= 5) return "4-5";
  if (levelNumber === 6) return "6";
  if (levelNumber === 7) return "7";
  return "8";
}

// Fallback rates for countries not in the DB (Russia, UK, UAE etc.)
export const OVERSEAS_ALLOWANCE_FALLBACK: Record<string, AllowanceRates> = {
  "ລັດເຊຍ (Russia)": {
    meal:  { "1": 55,  "2-3": 65,  "4-5": 75,  "6": 90,  "7": 110, "8": 130 },
    hotel: { "1": 80,  "2-3": 90,  "4-5": 110, "6": 130, "7": 160, "8": 200 },
  },
  "ອັງກິດ (United Kingdom)": {
    meal:  { "1": 75,  "2-3": 90,  "4-5": 110, "6": 130, "7": 160, "8": 200 },
    hotel: { "1": 120, "2-3": 140, "4-5": 170, "6": 200, "7": 250, "8": 320 },
  },
  "ສະຫະລັດອາລັບເອມິເລດ (UAE)": {
    meal:  { "1": 65,  "2-3": 80,  "4-5": 95,  "6": 110, "7": 130, "8": 160 },
    hotel: { "1": 100, "2-3": 120, "4-5": 140, "6": 170, "7": 210, "8": 270 },
  },
};

export function getOverseasRatesFallback(
  destination: string,
  levelNumber: number,
): { meal: number; hotel: number } | null {
  const countryData = OVERSEAS_ALLOWANCE_FALLBACK[destination];
  if (!countryData) return null;
  const group = getLevelGroup(levelNumber);
  return {
    meal: countryData.meal[group],
    hotel: countryData.hotel[group],
  };
}

// Keep legacy export name for backward compatibility with any other code that
// imports getOverseasRates — now routes through the fallback table only.
export function getOverseasRates(
  destination: string,
  levelNumber: number,
): { meal: number; hotel: number } | null {
  return getOverseasRatesFallback(destination, levelNumber);
}
