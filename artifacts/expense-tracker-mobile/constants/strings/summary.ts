import { bi } from "./format";

/** Trip summary screen (`app/(home)/trip/summary.tsx`). */
export const summary = {
  brandBadge: "MT",
  brandName: "MagicTravel",
  tripSubtitle: "ສະຫຼຸບການເດີນທາງ",

  paymentMethodCash: "ເງິນສົດ",
  paymentMethodBankTransfer: "ໂອນທະນາຄານ",
  paymentMethodSalaryDeduction: "ຫັກຈາກເງິນເດືອນ",

  deleteErrorMessage: "ບໍ່ສາມາດລຶບລາຍຈ່າຍໄດ້",
  errorTitle: "ຂໍ້ຜິດພາດ",
  deleteConfirm: (description: string) =>
    `ທ່ານຕ້ອງການລຶບ "${description}" ແທ້ບໍ?`,
  deleteTitle: "ລຶບລາຍຈ່າຍ",
  cancel: "ຍົກເລີກ",
  delete: "ລຶບ",

  balanceRefund: "ຄືນເງິນ",
  balanceReimburse: "ຂໍຄືນ",
  balanceEven: "ຕ່ຽງກັນ",

  overviewTitle: "ພາບລວມ",
  totalBudget: "ງົບປະມານທັງໝົດ",
  totalSpent: "ຈ່າຍທັງໝົດ",
  budgetOver: (amount: string) => `₭ ${amount} ເກີນງົບ`,
  budgetRemaining: (amount: string) => `₭ ${amount} ຍັງເຫຼືອ`,
  totalAdvance: "ເງິນລ່ວງໜ້າທັງໝົດ",
  remainingAdvance: "ເງິນລ່ວງໜ້າຄົງເຫຼືອ",

  settlementStoredTitle: "ສະຫຼຸບການສະສາງ",
  settlementPreviewTitle: "ຍອດຄົງເຫຼືອ",
  usdLabel: "💵 USD",
  fcyLabel: (code: string) => `🌏 ${code}`,
  received: "ໄດ້",
  exchanged: "ແລກໄປ",
  remaining: "ຍັງເຫຼືອ",
  used: "ໃຊ້",
  returned: "ສົ່ງຄືນ",
  negativeWarning:
    "⚠️ ຍອດຄົງເຫຼືອຕິດລົບ — ທ່ານອາດຕ້ອງສົ່ງເງິນຄືນໃຫ້ບໍລິສັດ. ກວດສອບລາຍຈ່າຍກ່ອນປິດການເດີນທາງ.",
  settlementGroupLabel: "ສະສາງ",
  netExpense: "ໃຊ້ຈ່າຍສຸດທິ",
  closingRate: "ອັດຕາປິດ",
  reimburseDirection: "ບໍລິສັດຈ່າຍຄືນໃຫ້",
  returnDirection: "ສົ່ງເງິນຄືນບໍລິສັດ",
  paymentMethodLabel: "ວິທີການຊຳລະ",
  bankReferenceLabel: "ເລກອ້າງອີງ",
  noteLabel: "ໝາຍເຫດ",

  dailyBreakdownTitle: "ການໃຊ້ຈ່າຍລາຍວັນ",
  prepaidLabel: "ຈ່າຍລ່ວງໜ້າ (ກ່ອນເດີນທາງ)",
  dayLabel: (n: number) => `ວັນທີ ${n}`,
  overBadge: "ເກີນງົບ",

  categoriesTitle: "ໝວດໝູ່ງົບ",
  categoryBudgetLabel: "ງົບ:",

  advanceCashTitle: bi("ເງິນລ່ວງໜ້າ", "Advance Cash"),
  advanceAccessibility: (name: string, amount: string) =>
    `ເງິນລ່ວງໜ້າ ${name}, ₭ ${amount}`,
  dateLabel: "ວັນທີ",
  givenByLabel: "ໃຫ້ໂດຍ",
  currencyLabel: "ສະກຸນເງິນ",
  amountLabel: "ຈຳນວນ",
  exchangeRateLabel: "ອັດຕາແລກປ່ຽນ",
  equalsLak: "ເທົ່າກັບ LAK",
  totalAll: "ລວມທັງໝົດ",

  daySummaryTitle: "ສະຫຼຸບຕາມວັນ",
  other: "ອື່ນໆ",
  dayAccessibility: (dayLabel: string, date: string, amount: string) =>
    `${dayLabel}, ${date}, ₭ ${amount}`,
  categoryA11y: (name: string) => `ໝວດ ${name}`,
  itemCount: (n: number) => `${n} ລາຍການ`,
  categoryChartA11y: "ສ່ວນປະກອບໝວດ",
  filterLabel: "ຟິວເຕີ: ",
  clearFilterA11y: "ລຶບຟິວເຕີ",
  noExpenses: "ບໍ່ມີລາຍຈ່າຍ",
  deleteA11y: (description: string) => `ລຶບ: ${description}`,
  editA11y: (description: string) => `ແກ້ໄຂ: ${description}`,
  noCategory: "ບໍ່ມີໝວດ",
  recordedBy: (name: string) => `ບັນທຶກໂດຍ: ${name}`,
};
