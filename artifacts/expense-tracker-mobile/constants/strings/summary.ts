import { bi } from "./format";

/** Trip summary screen (`app/(home)/trip/summary.tsx`). */
export const summaryLo = {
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
  reserveReturn: "ເງິນແຮສົ່ງຄືນ",
  reserveShortfall: "ເງິນແຮບໍ່ພໍ",
  reserveBudget: "ເງິນແຮທັງໝົດ",
  reserveSpent: "ເງິນແຮໃຊ້ໄປ",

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
  subtotalLabel: (currency: string) => `ລວມ ${currency}`,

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

export type SummaryStrings = typeof summaryLo;

export const summaryEn: SummaryStrings = {
  brandBadge: "MT",
  brandName: "MagicTravel",
  tripSubtitle: "Trip summary",

  paymentMethodCash: "Cash",
  paymentMethodBankTransfer: "Bank transfer",
  paymentMethodSalaryDeduction: "Salary deduction",

  deleteErrorMessage: "Could not delete the expense",
  errorTitle: "Error",
  deleteConfirm: (description: string) =>
    `Do you want to delete "${description}"?`,
  deleteTitle: "Delete expense",
  cancel: "Cancel",
  delete: "Delete",

  balanceRefund: "Refund",
  balanceReimburse: "Reimburse",
  balanceEven: "Even",

  overviewTitle: "Overview",
  totalBudget: "Total budget",
  totalSpent: "Total spent",
  budgetOver: (amount: string) => `₭ ${amount} over budget`,
  budgetRemaining: (amount: string) => `₭ ${amount} remaining`,
  totalAdvance: "Total advance",
  remainingAdvance: "Remaining advance",
  reserveReturn: "Reserve to return",
  reserveShortfall: "Reserve shortfall",
  reserveBudget: "Reserve budget",
  reserveSpent: "Reserve spent",

  settlementStoredTitle: "Settlement summary",
  settlementPreviewTitle: "Balance",
  usdLabel: "💵 USD",
  fcyLabel: (code: string) => `🌏 ${code}`,
  received: "Received",
  exchanged: "Exchanged",
  remaining: "Remaining",
  used: "Used",
  returned: "Returned",
  negativeWarning:
    "⚠️ Negative balance — you may need to return money to the company. Check the expenses before closing the trip.",
  settlementGroupLabel: "Settle",
  netExpense: "Net expense",
  closingRate: "Closing rate",
  reimburseDirection: "Company reimburses you",
  returnDirection: "Return money to the company",
  paymentMethodLabel: "Payment method",
  bankReferenceLabel: "Reference no.",
  noteLabel: "Note",

  dailyBreakdownTitle: "Daily spending",
  prepaidLabel: "Prepaid (before the trip)",
  dayLabel: (n: number) => `Day ${n}`,
  overBadge: "Over budget",

  categoriesTitle: "Budget categories",
  categoryBudgetLabel: "Budget:",
  subtotalLabel: (currency: string) => `Total ${currency}`,

  advanceCashTitle: "Advance Cash",
  advanceAccessibility: (name: string, amount: string) =>
    `Advance ${name}, ₭ ${amount}`,
  dateLabel: "Date",
  givenByLabel: "Given by",
  currencyLabel: "Currency",
  amountLabel: "Amount",
  exchangeRateLabel: "Exchange rate",
  equalsLak: "Equals LAK",
  totalAll: "Grand total",

  daySummaryTitle: "Summary by day",
  other: "Other",
  dayAccessibility: (dayLabel: string, date: string, amount: string) =>
    `${dayLabel}, ${date}, ₭ ${amount}`,
  categoryA11y: (name: string) => `Category ${name}`,
  itemCount: (n: number) => `${n} item(s)`,
  categoryChartA11y: "Category breakdown",
  filterLabel: "Filter: ",
  clearFilterA11y: "Clear filter",
  noExpenses: "No expenses",
  deleteA11y: (description: string) => `Delete: ${description}`,
  editA11y: (description: string) => `Edit: ${description}`,
  noCategory: "No category",
  recordedBy: (name: string) => `Recorded by: ${name}`,
};

/** Backward-compatible default export (Lao). */
export const summary = summaryLo;
