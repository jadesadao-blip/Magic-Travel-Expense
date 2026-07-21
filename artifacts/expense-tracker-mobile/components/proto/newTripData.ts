import type { Participant } from "@/components/proto/budgetEngine";

/** Staff directory offered by the participant picker. */
export const STAFF: readonly Participant[] = [
  { id: "u1", name: "ສົມສະໜຸກ ວົງໄຊ", level: 5, gender: "MALE" },
  { id: "u2", name: "ຄຳມູນ ພົມມະຈັນ", level: 3, gender: "MALE" },
  { id: "u3", name: "ນາງ ບຸນມີ ສີສະຫວາດ", level: 4, gender: "FEMALE" },
  { id: "u4", name: "ນາງ ດາລາ ແກ້ວປັນຍາ", level: 6, gender: "FEMALE" },
  { id: "u5", name: "ທ່ານ ສົມພອນ ໄຊຍະສານ", level: 8, gender: "MALE" },
  { id: "u6", name: "ວິໄລ ຈັນທະວົງ", level: 2, gender: "MALE" },
  { id: "u7", name: "ນາງ ສຸກສະຫວັນ ພັນທະວົງ", level: 3, gender: "FEMALE" },
  { id: "u8", name: "ບຸນທັນ ສີບຸນເຮືອງ", level: 7, gender: "MALE" },
  { id: "u9", name: "ນາງ ມະນີວັນ ອິນທະວົງ", level: 5, gender: "FEMALE" },
  { id: "u10", name: "ໄຊຍະສິດ ວົງສະຫວັນ", level: 4, gender: "MALE" },
  { id: "u11", name: "ນາງ ພອນສະຫວັນ ຄຳມະນີ", level: 2, gender: "FEMALE" },
  { id: "u12", name: "ອາລຸນ ສຸວັນນະລາດ", level: 6, gender: "MALE" },
];

/**
 * Projects a trip can be charged to.
 *
 * Long enough to make the point that a chip row cannot hold this — real
 * deployments carry dozens, which is why the form uses a searchable picker.
 */
export const PROJECTS: readonly { code: string; name: string }[] = [
  { code: "OPS-26", name: "ງານປະຈຳ 2026" },
  { code: "EXP-CN", name: "ຂະຫຍາຍຕະຫຼາດຈີນ" },
  { code: "AUD-Q3", name: "ກວດສອບ Q3" },
  { code: "TRN-26", name: "ຝຶກອົບຮົມພະນັກງານ" },
  { code: "MKT-26", name: "ການຕະຫຼາດ ແລະ ໂຄສະນາ" },
  { code: "IT-INF", name: "ພື້ນຖານໂຄງລ່າງ IT" },
  { code: "HR-REC", name: "ຮັບສະໝັກພະນັກງານ" },
  { code: "FIN-AU", name: "ກວດສອບບັນຊີປະຈຳປີ" },
  { code: "LOG-WH", name: "ຄັງສິນຄ້າ ແລະ ຂົນສົ່ງ" },
  { code: "CSR-26", name: "ກິດຈະກຳສັງຄົມ" },
  { code: "NPD-01", name: "ພັດທະນາຜະລິດຕະພັນໃໝ່" },
  { code: "LEG-CT", name: "ນິຕິກຳ ແລະ ສັນຍາ" },
];

/** All 18 Lao provinces. */
export const LAO_PROVINCES: readonly string[] = [
  "ວຽງຈັນ (ນະຄອນຫຼວງ)",
  "ວຽງຈັນ (ແຂວງ)",
  "ຫຼວງພະບາງ",
  "ຈຳປາສັກ",
  "ສະຫວັນນະເຂດ",
  "ຫຼວງນ້ຳທາ",
  "ຊຽງຂວາງ",
  "ຜົ້ງສາລີ",
  "ອຸດົມໄຊ",
  "ບໍ່ແກ້ວ",
  "ໄຊຍະບູລີ",
  "ຫົວພັນ",
  "ບໍລິຄຳໄຊ",
  "ຄຳມ່ວນ",
  "ສາລະວັນ",
  "ເຊກອງ",
  "ອັດຕະປື",
  "ໄຊສົມບູນ",
];

export const COUNTRIES: readonly {
  name: string;
  flag: string;
  currency: string;
  code: string;
}[] = [
  { name: "ໄທ", flag: "🇹🇭", currency: "THB", code: "TH" },
  { name: "ຫວຽດນາມ", flag: "🇻🇳", currency: "VND", code: "VN" },
  { name: "ຈີນ", flag: "🇨🇳", currency: "CNY", code: "CN" },
  { name: "ສິງກະໂປ", flag: "🇸🇬", currency: "SGD", code: "SG" },
  { name: "ຍີ່ປຸ່ນ", flag: "🇯🇵", currency: "JPY", code: "JP" },
  { name: "ເກົາຫຼີໃຕ້", flag: "🇰🇷", currency: "KRW", code: "KR" },
  { name: "ມາເລເຊຍ", flag: "🇲🇾", currency: "MYR", code: "MY" },
  { name: "ອິນໂດເນເຊຍ", flag: "🇮🇩", currency: "IDR", code: "ID" },
  { name: "ຟີລິບປິນ", flag: "🇵🇭", currency: "PHP", code: "PH" },
  { name: "ກຳປູເຈຍ", flag: "🇰🇭", currency: "KHR", code: "KH" },
  { name: "ມຽນມາ", flag: "🇲🇲", currency: "MMK", code: "MM" },
  { name: "ອົດສະຕຣາລີ", flag: "🇦🇺", currency: "AUD", code: "AU" },
  { name: "ສະຫະລັດອາເມລິກາ", flag: "🇺🇸", currency: "USD", code: "US" },
  { name: "ຝຣັ່ງ", flag: "🇫🇷", currency: "EUR", code: "FR" },
];

/** Currencies offered when adding an exchange rate row. */
export const CURRENCY_CATALOG: readonly { code: string; name: string; seedRate: number }[] = [
  { code: "USD", name: "ໂດລາ ສະຫະລັດ", seedRate: 22_000 },
  { code: "THB", name: "ບາດ ໄທ", seedRate: 620 },
  { code: "CNY", name: "ຢວນ ຈີນ", seedRate: 3_050 },
  { code: "VND", name: "ດົ່ງ ຫວຽດນາມ", seedRate: 0.88 },
  { code: "EUR", name: "ເອີໂຣ", seedRate: 23_800 },
  { code: "JPY", name: "ເຢນ ຍີ່ປຸ່ນ", seedRate: 145 },
  { code: "KRW", name: "ວອນ ເກົາຫຼີ", seedRate: 16 },
  { code: "SGD", name: "ໂດລາ ສິງກະໂປ", seedRate: 16_300 },
  { code: "MYR", name: "ຣິງກິດ ມາເລເຊຍ", seedRate: 4_900 },
  { code: "AUD", name: "ໂດລາ ອົດສະຕຣາລີ", seedRate: 14_500 },
];

/** Corporate cards and their remaining limits, in LAK. */
export const CREDIT_CARDS: readonly { id: string; label: string; limitLak: number }[] = [
  { id: "c1", label: "BCEL Visa · ****4021", limitLak: 30_000_000 },
  { id: "c2", label: "JDB Master · ****7788", limitLak: 15_000_000 },
];

/** Seed exchange rates against LAK; editable on the form. */
export const DEFAULT_RATES: Record<string, number> = {
  USD: 22_000,
  CNY: 3_050,
  VND: 0.88,
  THB: 620,
};

/** Pre-set plans that fill the form in one tap. */
export const TEMPLATES: readonly {
  id: string;
  name: string;
  kind: "DOMESTIC" | "OVERSEAS";
  destination: string;
  days: number;
}[] = [
  { id: "tpl1", name: "ກວດງານພາຍໃນ 3 ວັນ", kind: "DOMESTIC", destination: "ສະຫວັນນະເຂດ", days: 3 },
  { id: "tpl2", name: "ປະຊຸມຕ່າງປະເທດ 5 ວັນ", kind: "OVERSEAS", destination: "ຈີນ", days: 5 },
  { id: "tpl3", name: "ງານວາງສະແດງ 4 ວັນ", kind: "OVERSEAS", destination: "ໄທ", days: 4 },
];

/** Trip code, matching the app's `AIDC-<CC>-<YY>-<SEQ>` convention. */
export function tripCode(kind: "DOMESTIC" | "OVERSEAS", destination: string): string {
  const cc =
    kind === "DOMESTIC"
      ? "LA"
      : (COUNTRIES.find((c) => c.name === destination)?.code ?? "XX");
  return `AIDC-${cc}-26-001`;
}
