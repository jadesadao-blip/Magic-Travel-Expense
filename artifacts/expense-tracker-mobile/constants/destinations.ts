export const DESTINATION_LIST = [
  { label: "ກຳປູເຈຍ (Cambodia)", code: "KH", emoji: "🇰🇭" },
  { label: "ໄທ (Thailand)", code: "TH", emoji: "🇹🇭" },
  { label: "ຫວຽດນາມ (Vietnam)", code: "VN", emoji: "🇻🇳" },
  { label: "ມຽນມາ (Myanmar)", code: "MM", emoji: "🇲🇲" },
  { label: "ຈີນ/ຮົງກົງ (China/HK)", code: "CN", emoji: "🇨🇳" },
  { label: "ມາເລເຊຍ/ອິນໂດ (Malaysia/Indonesia)", code: "MY", emoji: "🇲🇾" },
  { label: "ສິງກະໂປ (Singapore)", code: "SG", emoji: "🇸🇬" },
  { label: "ອິນເດຍ (India)", code: "IN", emoji: "🇮🇳" },
  { label: "ຍີ່ປຸ່ນ (Japan)", code: "JP", emoji: "🇯🇵" },
  { label: "ເກົາຫຼີໃຕ້ (South Korea)", code: "KR", emoji: "🇰🇷" },
  { label: "ອາເມລິກາ (America)", code: "US", emoji: "🇺🇸" },
  { label: "ອົດສະຕຣາລີ/NZ (Australia/NZ)", code: "AU", emoji: "🇦🇺" },
  { label: "ຢູໂລບ (Europe)", code: "EU", emoji: "🇪🇺" },
  { label: "ລັດເຊຍ (Russia)", code: "RU", emoji: "🇷🇺" },
  { label: "ອັງກິດ (United Kingdom)", code: "GB", emoji: "🇬🇧" },
  { label: "ສະຫະລັດອາລັບເອມິເລດ (UAE)", code: "AE", emoji: "🇦🇪" },
] as const;

export function getDestinationEmoji(destination: string): string {
  return DESTINATION_LIST.find((d) => d.label === destination)?.emoji ?? "";
}

/**
 * ISO 3166-1 alpha-2 code for a stored destination. Falls back to "LA" (Laos)
 * for domestic / unknown destinations so the flag image always resolves.
 */
export function getCountryCode(destination: string): string {
  return DESTINATION_LIST.find((d) => d.label === destination)?.code ?? "LA";
}

/**
 * Country flag IMAGE url (flagcdn). A hosted PNG renders consistently across
 * platforms, unlike Unicode flag emoji which fall back to letters on some OSes.
 */
export function getFlagImageUrl(code: string, width = 40): string {
  return `https://flagcdn.com/w${width}/${code.toLowerCase()}.png`;
}
