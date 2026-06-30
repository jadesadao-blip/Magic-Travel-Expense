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
