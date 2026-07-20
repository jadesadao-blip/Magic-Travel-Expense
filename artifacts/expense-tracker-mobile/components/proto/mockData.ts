/**
 * Static fixtures + plain-language copy for the interactive prototype.
 *
 * Nothing here touches the API, Clerk, or the real i18n catalog — the point is
 * to review structure and wording without a backend. Copy lives beside the data
 * on purpose: the wording *is* the thing under review.
 */

/** Trip status, same enum the real app uses. */
export type Status = "DRAFT" | "ACTIVE" | "SUBMITTED" | "APPROVED" | "REJECTED" | "CLEARED";

/**
 * Plain-language status copy.
 *
 * Three problems in the shipped app this fixes:
 *
 * 1. INCONSISTENCY — the same status is named differently per screen.
 *    `APPROVED` reads "ອະນຸມັດແລ້ວ" in the home filter but "ລໍຖ້າສະສາງ" on the
 *    card right below it. `REJECTED` is "ຕີກັບ" in one place and "ຕ້ອງແກ້ໄຂ"
 *    in another. One status must have exactly one name.
 *
 * 2. JARGON — "ສະສາງ" is accounting vocabulary. Staff filing a lunch receipt
 *    should not need it. Replaced with what actually happens to the money.
 *
 * 3. NO NEXT STEP — a status told you where the trip sat but never what you
 *    were supposed to do about it. `next` answers that in one short line.
 */
export const STATUS: Record<
  Status,
  { label: string; next: string; tone: "neutral" | "info" | "warning" | "success" | "destructive" }
> = {
  DRAFT: {
    label: "ຍັງບໍ່ທັນເລີ່ມ",
    next: "ເພີ່ມລາຍຈ່າຍໄດ້ເລີຍ ເມື່ອເລີ່ມເດີນທາງ",
    tone: "neutral",
  },
  ACTIVE: {
    label: "ກຳລັງເດີນທາງ",
    next: "ບັນທຶກລາຍຈ່າຍໃຫ້ຄົບ ແລ້ວຈຶ່ງສົ່ງໃຫ້ຫົວໜ້າ",
    tone: "info",
  },
  SUBMITTED: {
    label: "ສົ່ງໃຫ້ຫົວໜ້າແລ້ວ",
    next: "ລໍຖ້າຫົວໜ້າກວດ — ຍັງບໍ່ຕ້ອງເຮັດຫຍັງ",
    tone: "warning",
  },
  APPROVED: {
    // Was "ລໍຖ້າສະສາງ". Says who is doing what, in words anyone knows.
    label: "ຫົວໜ້າອະນຸມັດແລ້ວ",
    next: "ລໍຖ້າການເງິນຈ່າຍເງິນຄືນ",
    tone: "success",
  },
  REJECTED: {
    // Was "ຕີກັບ" — blunt and unclear. This says what to do instead.
    label: "ຕ້ອງແກ້ໄຂ",
    next: "ອ່ານຄຳເຫັນຂອງຫົວໜ້າ ແກ້ໄຂ ແລ້ວສົ່ງໃໝ່",
    tone: "destructive",
  },
  CLEARED: {
    // Was "ສະສາງສຳເລັດ".
    label: "ຈ່າຍເງິນຄືນແລ້ວ",
    next: "ຈົບແລ້ວ ບໍ່ຕ້ອງເຮັດຫຍັງຕໍ່",
    tone: "success",
  },
};

/**
 * The wording audit, rendered in the ຄຳສັບ tab.
 *
 * `why` is the part that matters at review time — it records the reason a term
 * was hard, so a future change can disagree on purpose rather than by accident.
 */
export const GLOSSARY: readonly {
  old: string;
  next: string;
  why: string;
  severity: "jargon" | "inconsistent" | "translit" | "vague";
}[] = [
  {
    old: "ສະສາງ",
    next: "ຈ່າຍເງິນຄືນ",
    why: "ຄຳບັນຊີ. ພະນັກງານທົ່ວໄປບໍ່ຮູ້ຄວາມໝາຍ ແຕ່ພົບໃນ 3 ສະຖານະ.",
    severity: "jargon",
  },
  {
    old: "ເງິນແຮ",
    next: "ເງິນເບີກລ່ວງໜ້າ",
    why: "ບອກຊັດວ່າແມ່ນເງິນທີ່ຮັບມາກ່ອນເດີນທາງ.",
    severity: "jargon",
  },
  {
    old: "ໄທມ໌ລາຍ",
    next: "ລາຍການຕາມວັນ",
    why: "ທັບສັບ timeline — ບໍ່ມີຄວາມໝາຍໃນພາສາລາວ.",
    severity: "translit",
  },
  {
    old: "ຕີກັບ",
    next: "ຕ້ອງແກ້ໄຂ",
    why: "ສະຖານະດຽວກັນແຕ່ໃຊ້ 2 ຄຳຄົນລະໜ້າຈໍ. ຄຳໃໝ່ບອກສິ່ງທີ່ຕ້ອງເຮັດ.",
    severity: "inconsistent",
  },
  {
    old: "ອະນຸມັດແລ້ວ / ລໍຖ້າສະສາງ",
    next: "ຫົວໜ້າອະນຸມັດແລ້ວ",
    why: "ສະຖານະ APPROVED ອັນດຽວ ແຕ່ມີ 2 ຊື່ໃນໜ້າດຽວກັນ.",
    severity: "inconsistent",
  },
  {
    old: "ຍອດສຸດທິ",
    next: "ຍອດລວມສຸດທ້າຍ",
    why: "ຄຳບັນຊີ. ຄຳໃໝ່ເຂົ້າໃຈໄດ້ທັນທີ.",
    severity: "jargon",
  },
  {
    old: "ຕ່ຽງກັນ",
    next: "ບໍ່ມີເງິນຄ້າງ",
    why: "ບອກຜົນລັບຊັດເຈນ ແທນຄຳທີ່ຕ້ອງຕີຄວາມ.",
    severity: "vague",
  },
  {
    old: "ການນຳໃຊ້",
    next: "ໃຊ້ໄປແລ້ວ",
    why: "ຄຳກວ້າງເກີນ ບໍ່ບອກວ່າວັດແທກຫຍັງ.",
    severity: "vague",
  },
];

export interface MockExpense {
  id: string;
  title: string;
  category: string;
  icon: "coffee" | "home" | "truck" | "file-text" | "gift";
  amountLak: number;
  foreign?: string;
  paid: "ເງິນສົດ" | "ບັດເຄຣດິດ" | "ເບີກລ່ວງໜ້າ";
  day: number;
  date: string;
  overBudget?: boolean;
}

export interface MockTrip {
  id: string;
  name: string;
  place: string;
  dates: string;
  status: Status;
  budgetLak: number;
  spentLak: number;
  advanceLak: number;
  days: number;
  people: number;
  note?: string;
  expenses: MockExpense[];
  /**
   * Category split for trips whose individual expenses are not itemised here,
   * as fractions summing to 1.
   *
   * Without this every unitemised trip's total collapses into a single "other"
   * bucket, which made the category chart read 95% "other" — arithmetically
   * correct and completely uninformative. Real trips have a known shape
   * (accommodation dominates, meals follow), so the fixture carries it.
   */
  mix?: Record<string, number>;
}

/** Typical split for a business trip, used where expenses are not itemised. */
const TYPICAL_MIX: Record<string, number> = {
  "ຄ່າທີ່ພັກ": 0.42,
  "ຄ່າອາຫານ": 0.22,
  "ຄ່າພາຫະນະ": 0.18,
  "ຄ່າຮັບຮອງ": 0.12,
  "ຄ່າເອກະສານ": 0.06,
};

export const TRIPS: readonly MockTrip[] = [
  {
    id: "t1",
    name: "ປະຊຸມລູກຄ້າ ນະຄອນຫຼວງ",
    place: "ຫວຽດນາມ · ຮ່າໂນ້ຍ",
    dates: "12 – 18 ກໍລະກົດ",
    status: "ACTIVE",
    budgetLak: 12_000_000,
    spentLak: 8_420_000,
    advanceLak: 10_000_000,
    days: 7,
    people: 3,
    expenses: [
      {
        id: "e1",
        title: "ອາຫານທ່ຽງກັບລູກຄ້າ",
        category: "ຄ່າອາຫານ",
        icon: "coffee",
        amountLak: 250_000,
        foreign: "฿1,700",
        paid: "ເງິນສົດ",
        day: 3,
        date: "14 ກໍລະກົດ",
      },
      {
        id: "e2",
        title: "ໂຮງແຮມ 2 ຄືນ",
        category: "ຄ່າທີ່ພັກ",
        icon: "home",
        amountLak: 1_800_000,
        foreign: "$82.00",
        paid: "ບັດເຄຣດິດ",
        day: 3,
        date: "14 ກໍລະກົດ",
      },
      {
        id: "e3",
        title: "ແທັກຊີ ສະໜາມບິນ → ໂຮງແຮມ",
        category: "ຄ່າພາຫະນະ",
        icon: "truck",
        amountLak: 420_000,
        paid: "ເບີກລ່ວງໜ້າ",
        day: 2,
        date: "13 ກໍລະກົດ",
        overBudget: true,
      },
      {
        id: "e4",
        title: "ຄ່າພິມເອກະສານປະຊຸມ",
        category: "ຄ່າເອກະສານ",
        icon: "file-text",
        amountLak: 95_000,
        paid: "ເງິນສົດ",
        day: 2,
        date: "13 ກໍລະກົດ",
      },
      {
        id: "e5",
        title: "ຂອງຝາກລູກຄ້າ",
        category: "ຄ່າຮັບຮອງ",
        icon: "gift",
        amountLak: 1_250_000,
        foreign: "$57.00",
        paid: "ບັດເຄຣດິດ",
        day: 1,
        date: "12 ກໍລະກົດ",
      },
    ],
  },
  {
    id: "t2",
    name: "ກວດງານໜ້າວຽກ ພາກໃຕ້",
    place: "ລາວ · ຈຳປາສັກ",
    dates: "2 – 5 ກໍລະກົດ",
    status: "SUBMITTED",
    budgetLak: 6_000_000,
    spentLak: 5_240_000,
    advanceLak: 5_000_000,
    days: 4,
    people: 2,
    expenses: [],
    mix: TYPICAL_MIX,
  },
  {
    id: "t3",
    name: "ງານວາງສະແດງສິນຄ້າ",
    place: "ຈີນ · ກວາງໂຈວ",
    dates: "5 – 9 ມິຖຸນາ",
    status: "REJECTED",
    budgetLak: 18_000_000,
    spentLak: 19_200_000,
    advanceLak: 18_000_000,
    days: 5,
    people: 4,
    note: "ໃບບິນຄ່າທີ່ພັກວັນທີ 7 ບໍ່ຊັດເຈນ ກະລຸນາແນບໃໝ່",
    expenses: [],
    mix: TYPICAL_MIX,
  },
  {
    id: "t4",
    name: "ອົບຮົມພະນັກງານໃໝ່",
    place: "ລາວ · ຫຼວງພະບາງ",
    dates: "20 – 22 ພຶດສະພາ",
    status: "CLEARED",
    budgetLak: 4_500_000,
    spentLak: 3_980_000,
    advanceLak: 4_000_000,
    days: 3,
    people: 6,
    expenses: [],
    mix: TYPICAL_MIX,
  },
  {
    id: "t5",
    name: "ເຈລະຈາສັນຍາຜູ້ສະໜອງ",
    place: "ໄທ · ບາງກອກ",
    dates: "8 – 11 ເມສາ",
    status: "CLEARED",
    budgetLak: 9_000_000,
    spentLak: 8_150_000,
    advanceLak: 9_000_000,
    days: 4,
    people: 2,
    expenses: [],
    mix: TYPICAL_MIX,
  },
  {
    id: "t6",
    name: "ກວດໂຮງງານຄູ່ຄ້າ",
    place: "ຈີນ · ຊຽງໄຮ້",
    dates: "3 – 8 ມີນາ",
    status: "CLEARED",
    budgetLak: 22_000_000,
    spentLak: 20_450_000,
    advanceLak: 21_000_000,
    days: 6,
    people: 3,
    expenses: [],
    mix: TYPICAL_MIX,
  },
  {
    id: "t7",
    name: "ສຳມະນາຂະແໜງການ",
    place: "ຫວຽດນາມ · ໂຮ່ຈິມິນ",
    dates: "14 – 17 ກຸມພາ",
    status: "CLEARED",
    budgetLak: 11_000_000,
    spentLak: 10_320_000,
    advanceLak: 10_000_000,
    days: 4,
    people: 2,
    expenses: [],
    mix: TYPICAL_MIX,
  },
  {
    id: "t8",
    name: "ເປີດສາຂາໃໝ່ ສະຫວັນນະເຂດ",
    place: "ລາວ · ສະຫວັນນະເຂດ",
    dates: "22 – 25 ມິຖຸນາ",
    status: "APPROVED",
    budgetLak: 5_500_000,
    spentLak: 5_120_000,
    advanceLak: 5_000_000,
    days: 4,
    people: 3,
    expenses: [],
    mix: TYPICAL_MIX,
  },
];

/** Categories offered on the add-expense screen, most-used first. */
export const CATEGORIES: readonly { name: string; icon: MockExpense["icon"] }[] = [
  { name: "ຄ່າອາຫານ", icon: "coffee" },
  { name: "ຄ່າທີ່ພັກ", icon: "home" },
  { name: "ຄ່າພາຫະນະ", icon: "truck" },
  { name: "ຄ່າເອກະສານ", icon: "file-text" },
  { name: "ຄ່າຮັບຮອງ", icon: "gift" },
];

/** Formats LAK without decimals — the currency has no minor unit in practice. */
export function kip(amount: number): string {
  return `${Math.round(amount).toLocaleString("en-US")} ₭`;
}

/** Short form for headline figures where the exact kip does not aid the reader. */
export function kipShort(amount: number): string {
  if (Math.abs(amount) >= 1_000_000) return `${(amount / 1_000_000).toFixed(1)}M ₭`;
  if (Math.abs(amount) >= 1_000) return `${Math.round(amount / 1_000)}K ₭`;
  return `${amount} ₭`;
}
