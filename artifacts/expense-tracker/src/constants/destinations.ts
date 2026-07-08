import type { Locale } from "@/i18n";

export const DESTINATION_LIST = [
  { label: "ກຳປູເຈຍ (Cambodia)", labelEn: "Cambodia", code: "KH" },
  { label: "ໄທ (Thailand)", labelEn: "Thailand", code: "TH" },
  { label: "ຫວຽດນາມ (Vietnam)", labelEn: "Vietnam", code: "VN" },
  { label: "ມຽນມາ (Myanmar)", labelEn: "Myanmar", code: "MM" },
  { label: "ຈີນ/ຮົງກົງ (China/HK)", labelEn: "China / Hong Kong", code: "CN" },
  { label: "ມາເລເຊຍ/ອິນໂດ (Malaysia/Indonesia)", labelEn: "Malaysia / Indonesia", code: "MY" },
  { label: "ສິງກະໂປ (Singapore)", labelEn: "Singapore", code: "SG" },
  { label: "ອິນເດຍ (India)", labelEn: "India", code: "IN" },
  { label: "ຍີ່ປຸ່ນ (Japan)", labelEn: "Japan", code: "JP" },
  { label: "ເກົາຫຼີໃຕ້ (South Korea)", labelEn: "South Korea", code: "KR" },
  { label: "ອາເມລິກາ (America)", labelEn: "United States", code: "US" },
  { label: "ອົດສະຕຣາລີ/NZ (Australia/NZ)", labelEn: "Australia / New Zealand", code: "AU" },
  { label: "ຢູໂລບ (Europe)", labelEn: "Europe", code: "EU" },
  { label: "ລັດເຊຍ (Russia)", labelEn: "Russia", code: "RU" },
  { label: "ອັງກິດ (United Kingdom)", labelEn: "United Kingdom", code: "GB" },
  { label: "ສະຫະລັດອາລັບເອມິເລດ (UAE)", labelEn: "United Arab Emirates", code: "AE" },
] as const;

export function getCountryCodePreview(destination: string): string {
  // Mirrors the API's getCountryCode/generateTripCode: unrecognised (domestic)
  // destinations default to "LA" (Laos) rather than a slice of the raw string,
  // so the previewed trip code matches what the server will actually generate.
  const found = DESTINATION_LIST.find((d) => d.label === destination);
  return found?.code ?? "LA";
}

/**
 * Convert an ISO 3166-1 alpha-2 country code (or "EU") to its Unicode flag emoji.
 * e.g. "KH" → "🇰🇭", "EU" → "🇪🇺"
 */
export function getFlagEmoji(code: string): string {
  if (code === "EU") return "🇪🇺";
  const codePoints = [...code.toUpperCase()].map(
    (c) => 0x1f1e6 + c.charCodeAt(0) - 65,
  );
  return String.fromCodePoint(...codePoints);
}

/**
 * Build a country flag IMAGE url (flagcdn) from an ISO 3166-1 alpha-2 code.
 * Unlike Unicode flag emoji — which fall back to plain letters (e.g. "SG") on
 * Windows and some Android builds — a hosted PNG renders consistently.
 * `width` is the CDN asset width; render smaller for a crisp result.
 */
export function getFlagImageUrl(code: string, width = 40): string {
  return `https://flagcdn.com/w${width}/${code.toLowerCase()}.png`;
}

/**
 * Resolve a stored destination value (always the canonical Lao `label`) to the
 * label shown in the active locale. Unknown / free-text values pass through
 * unchanged so we never hide custom destinations.
 */
export function localizeDestination(destination: string, locale: Locale): string {
  if (locale !== "en") return destination;
  const found = DESTINATION_LIST.find((d) => d.label === destination);
  return found?.labelEn ?? destination;
}
