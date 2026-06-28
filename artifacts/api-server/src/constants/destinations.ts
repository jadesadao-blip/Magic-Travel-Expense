export const DESTINATION_LIST = [
  { label: "ກຳປູເຈຍ (Cambodia)", code: "KH" },
  { label: "ໄທ (Thailand)", code: "TH" },
  { label: "ຫວຽດນາມ (Vietnam)", code: "VN" },
  { label: "ມຽນມາ (Myanmar)", code: "MM" },
  { label: "ຈີນ/ຮົງກົງ (China/HK)", code: "CN" },
  { label: "ມາເລເຊຍ/ອິນໂດ (Malaysia/Indonesia)", code: "MY" },
  { label: "ສິງກະໂປ (Singapore)", code: "SG" },
  { label: "ອິນເດຍ (India)", code: "IN" },
  { label: "ຍີ່ປຸ່ນ (Japan)", code: "JP" },
  { label: "ເກົາຫຼີໃຕ້ (South Korea)", code: "KR" },
  { label: "ອາເມລິກາ (America)", code: "US" },
  { label: "ອົດສະຕຣາລີ/NZ (Australia/NZ)", code: "AU" },
  { label: "ຢູໂລບ (Europe)", code: "EU" },
  { label: "ລັດເຊຍ (Russia)", code: "RU" },
  { label: "ອັງກິດ (United Kingdom)", code: "GB" },
  { label: "ສະຫະລັດອາລັບເອມິເລດ (UAE)", code: "AE" },
] as const;

// Foreign currency (FCY) used at each destination. Used by the export
// templates for the "destination currency" columns. Defaults to USD when a
// destination has no well-defined local trading currency for the company.
export const COUNTRY_CURRENCY: Record<string, string> = {
  KH: "USD", // Cambodia (USD widely used)
  TH: "THB",
  VN: "VND",
  MM: "MMK",
  CN: "CNY",
  MY: "MYR",
  SG: "SGD",
  IN: "INR",
  JP: "JPY",
  KR: "KRW",
  US: "USD",
  AU: "AUD",
  EU: "EUR",
  RU: "RUB",
  GB: "GBP",
  AE: "AED",
};

/**
 * Returns the foreign currency (FCY) for a trip's destination, e.g. VND for
 * Vietnam, CNY for China. Falls back to USD when unknown.
 */
export function getDestinationCurrency(destination: string | null | undefined): string {
  if (!destination) return "USD";
  const code = getCountryCode(destination);
  return (code ? COUNTRY_CURRENCY[code] : undefined) ?? "USD";
}

/**
 * Canonical destination value for Vientiane Capital. Domestic trips to this
 * destination receive no per-diem (no meal allowance, no accommodation); only
 * advance cash (ເງິນແຮ) applies.
 */
export const VIENTIANE_CAPITAL = "ນະຄອນຫຼວງວຽງຈັນ";

/**
 * Returns true when the destination is Vientiane Capital. Tolerant of
 * surrounding whitespace so callers can pass raw stored values.
 */
export function isVientianeCapital(
  destination: string | null | undefined,
): boolean {
  if (!destination) return false;
  return destination.trim() === VIENTIANE_CAPITAL;
}

/**
 * Resolve a trip destination to its overseas country code (e.g. "VN", "TH"), or
 * `null` when the destination is not a recognised overseas country.
 *
 * Returning `null` for unknown destinations is deliberate: domestic Lao trips
 * (and any free-text destination not in the overseas list) must NEVER resolve to
 * a code that could match a row in `overseas_allowances`, or the per-diem
 * generator would pay USD overseas per-diem instead of LAK level rates. A
 * previous `destination.slice(0, 2).toUpperCase()` fallback could silently
 * collide with a real overseas country code, so it has been removed in favour of
 * explicit `null` (unknown) handling. Callers that need a concrete code for a
 * non-overseas trip (e.g. trip-code generation) supply their own domestic
 * default.
 */
export function getCountryCode(destination: string): string | null {
  const found = DESTINATION_LIST.find((d) => d.label === destination);
  if (found) return found.code;
  if (/vietnam|ຫວຽດ/i.test(destination)) return "VN";
  if (/china|ຈີນ/i.test(destination)) return "CN";
  if (/thai|ໄທ/i.test(destination)) return "TH";
  if (/singapore|ສິງ/i.test(destination)) return "SG";
  if (/japan|ຍີ່ປຸ່ນ/i.test(destination)) return "JP";
  if (/korea|ເກົາ/i.test(destination)) return "KR";
  if (/myanmar|ມຽນ/i.test(destination)) return "MM";
  if (/cambodia|ກຳປູ/i.test(destination)) return "KH";
  if (/malaysia|ມາເລ/i.test(destination)) return "MY";
  if (/india|ອິນເດຍ/i.test(destination)) return "IN";
  if (/australia|ອົດສະ/i.test(destination)) return "AU";
  if (/europe|ຢູໂລ/i.test(destination)) return "EU";
  if (/russia|ລັດເຊຍ/i.test(destination)) return "RU";
  if (/united kingdom|britain|ອັງກິດ/i.test(destination)) return "GB";
  if (/uae|emirates|ອາລັບ/i.test(destination)) return "AE";
  return null;
}
