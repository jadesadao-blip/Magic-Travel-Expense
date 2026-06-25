/** Exchange log screen (`app/(home)/trip/exchange-log.tsx`). */
export const exchangeLog = {
  screenTitle: "ບັນທຶກການແລກເງິນ",
  transactionLabel: "ລາຍການ",
  from: "ຈາກ",
  foreignCurrency: "ສະກຸນຕ່າງປະເທດ",
  currencyPair: (fromCurrency: string, toCurrency: string) =>
    `${fromCurrency} → ${toCurrency}`,
  deleteConfirmTitle: "ລຶບການແລກເງິນ",
  deleteConfirmMessage: (fromCurrency: string, toCurrency: string, exchangeDate: string) =>
    `${fromCurrency} → ${toCurrency} (${exchangeDate})`,
  deleteConfirmButton: "ລຶບ",
  iosActionOptions: ["ຍົກເລີກ", "ແກ້ໄຂ", "ລຶບ"],
  androidActionOptions: ["ແກ້ໄຂ", "ລຶບ", "ຍົກເລີກ"],
  webDeleteConfirm: (fromCurrency: string, toCurrency: string) =>
    `${fromCurrency} → ${toCurrency}\n\nລຶບລາຍການນີ້?`,
  summaryTitle: "ສະຫຼຸບການແລກເງິນ",
  allTransactionsTitle: "ລາຍການທັງໝົດ",
  emptyTitle: "ຍັງບໍ່ມີລາຍການ",
  emptyHint: 'ກົດ "ບັນທຶກ" ເພື່ອເພີ່ມການແລກເງິນ',
  addButton: "ບັນທຶກ",
};
