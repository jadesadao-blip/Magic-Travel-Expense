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

export function getCountryCode(destination: string): string {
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
  return destination.slice(0, 2).toUpperCase();
}
