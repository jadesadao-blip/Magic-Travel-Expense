/** libLedger UI copy: reserve-ledger event labels. */
export const libLedgerLo = {
  advanceReceived: (cur: string) => `ເງິນແຮທີ່ໄດ້ຮັບ (${cur})`,
  exchangeLabel: (from: string, to: string) => `ແລກ ${from} → ${to}`,
  expenseFallback: "ຄ່າໃຊ້ຈ່າຍ",
};
export type LibLedgerStrings = typeof libLedgerLo;
export const libLedgerEn: LibLedgerStrings = {
  advanceReceived: (cur: string) => `Reserve received (${cur})`,
  exchangeLabel: (from: string, to: string) => `Exchange ${from} → ${to}`,
  expenseFallback: "Expense",
};
