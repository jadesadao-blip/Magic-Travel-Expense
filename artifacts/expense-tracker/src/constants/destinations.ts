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

export function getCountryCodePreview(destination: string): string {
  const found = DESTINATION_LIST.find((d) => d.label === destination);
  return found?.code ?? destination.slice(0, 2).toUpperCase();
}
