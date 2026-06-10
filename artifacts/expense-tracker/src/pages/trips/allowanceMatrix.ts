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

export const OVERSEAS_ALLOWANCE: Record<string, AllowanceRates> = {
  "ໄທ (Thailand)": {
    meal:  { "1": 50,  "2-3": 60,  "4-5": 70,  "6": 80,  "7": 90,  "8": 110 },
    hotel: { "1": 60,  "2-3": 70,  "4-5": 80,  "6": 100, "7": 120, "8": 150 },
  },
  "ຈີນ (China/HK)": {
    meal:  { "1": 60,  "2-3": 70,  "4-5": 80,  "6": 100, "7": 110, "8": 120 },
    hotel: { "1": 70,  "2-3": 80,  "4-5": 90,  "6": 110, "7": 130, "8": 150 },
  },
  "ຫວຽດນາມ (Vietnam)": {
    meal:  { "1": 50,  "2-3": 60,  "4-5": 70,  "6": 80,  "7": 90,  "8": 100 },
    hotel: { "1": 60,  "2-3": 70,  "4-5": 80,  "6": 100, "7": 120, "8": 150 },
  },
  "ລັດເຊຍ (Russia)": {
    meal:  { "1": 55,  "2-3": 65,  "4-5": 75,  "6": 90,  "7": 110, "8": 130 },
    hotel: { "1": 80,  "2-3": 90,  "4-5": 110, "6": 130, "7": 160, "8": 200 },
  },
  "ກຳປູເຈຍ (Cambodia)": {
    meal:  { "1": 50,  "2-3": 60,  "4-5": 70,  "6": 80,  "7": 90,  "8": 100 },
    hotel: { "1": 60,  "2-3": 70,  "4-5": 80,  "6": 100, "7": 120, "8": 150 },
  },
  "ມຽນມາ (Myanmar)": {
    meal:  { "1": 50,  "2-3": 60,  "4-5": 70,  "6": 80,  "7": 90,  "8": 110 },
    hotel: { "1": 60,  "2-3": 70,  "4-5": 80,  "6": 100, "7": 120, "8": 150 },
  },
  "ສິງກະໂປ (Singapore)": {
    meal:  { "1": 60,  "2-3": 70,  "4-5": 80,  "6": 100, "7": 110, "8": 120 },
    hotel: { "1": 100, "2-3": 120, "4-5": 150, "6": 190, "7": 220, "8": 250 },
  },
  "ອັງກິດ (United Kingdom)": {
    meal:  { "1": 75,  "2-3": 90,  "4-5": 110, "6": 130, "7": 160, "8": 200 },
    hotel: { "1": 120, "2-3": 140, "4-5": 170, "6": 200, "7": 250, "8": 320 },
  },
  "ສະຫະລັດອາລັບເອມິເລດ (UAE)": {
    meal:  { "1": 65,  "2-3": 80,  "4-5": 95,  "6": 110, "7": 130, "8": 160 },
    hotel: { "1": 100, "2-3": 120, "4-5": 140, "6": 170, "7": 210, "8": 270 },
  },
  "ຍີ່ປຸ່ນ (Japan)": {
    meal:  { "1": 70,  "2-3": 85,  "4-5": 100, "6": 120, "7": 150, "8": 180 },
    hotel: { "1": 110, "2-3": 130, "4-5": 150, "6": 180, "7": 220, "8": 280 },
  },
};

export function getOverseasRates(
  destination: string,
  levelNumber: number,
): { meal: number; hotel: number } | null {
  const countryData = OVERSEAS_ALLOWANCE[destination];
  if (!countryData) return null;
  const group = getLevelGroup(levelNumber);
  return {
    meal: countryData.meal[group],
    hotel: countryData.hotel[group],
  };
}
