/** Reserve settlement ledger card (`components/TripLedgerCard.tsx`). */
export const ledgerLo = {
  title: "ສະສາງເງິນແຮ",
  balanceRemaining: (cur: string) => `ຍອດ ${cur} ຄົງເຫຼືອ`,
  date: "ວັນທີ",
  item: "ລາຍການ",
  in: "ເຂົ້າ",
  out: "ອອກ",
  balance: "ຍອດ",
  advanceReceived: (cur: string) => `ເງິນແຮທີ່ໄດ້ຮັບ (${cur})`,
  exchangeLabel: (from: string, to: string) => `ແລກ ${from} → ${to}`,
  expenseFallback: "ຄ່າໃຊ້ຈ່າຍ",
};

export type LedgerStrings = typeof ledgerLo;

export const ledgerEn: LedgerStrings = {
  title: "Reserve settlement",
  balanceRemaining: (cur: string) => `${cur} balance remaining`,
  date: "Date",
  item: "Item",
  in: "In",
  out: "Out",
  balance: "Balance",
  advanceReceived: (cur: string) => `Reserve received (${cur})`,
  exchangeLabel: (from: string, to: string) => `Exchange ${from} → ${to}`,
  expenseFallback: "Expense",
};

/** Backward-compatible default export (Lao). */
export const ledger = ledgerLo;
