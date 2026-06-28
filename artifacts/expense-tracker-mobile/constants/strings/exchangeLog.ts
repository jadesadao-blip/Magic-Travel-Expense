/** Exchange log screen (`app/(home)/trip/exchange-log.tsx`). */
export const exchangeLogLo = {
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
  uploadErrorTitle: "ອັບໂຫຼດ",
  uploadErrorMessage: "ບໍ່ສາມາດອັບໂຫຼດຮູບໄດ້ ກະລຸນາລອງໃໝ່",
  permissionTitle: "ບໍ່ໄດ້ຮັບອານຸຍາດ",
  cameraPermissionMessage: "ກະລຸນາອານຸຍາດໃຊ້ກ້ອງ",
  errorTitle: "ຂໍ້ຜິດພາດ",
  enterPaidAmount: "ກະລຸນາໃສ່ຈຳນວນທີ່ຈ່າຍ",
  enterReceivedAmount: "ກະລຸນາໃສ່ຈຳນວນທີ່ໄດ້ຮັບ",
  currenciesMustDiffer: "ສະກຸນເງິນຕ້ອງຕ່າງກັນ",
  updateFailed: "ບໍ່ສາມາດແກ້ໄຂການແລກເງິນໄດ້",
  createFailed: "ບໍ່ສາມາດບັນທຶກການແລກເງິນໄດ້",
  ratesUpdatedToast: "ອັດຕາອັບໂຫຼດແລ້ວ",
  editTitle: "ແກ້ໄຂການແລກເງິນ",
  addTitle: "ບັນທຶກການແລກເງິນ",
  dateLabel: "ວັນທີ",
  paidLabel: "ຈ່າຍ",
  receivedLabel: "ໄດ້ຮັບ",
  marketRate: (secondsAgo: number) =>
    `ອັດຕາຕະຫຼາດ · ${secondsAgo < 5 ? "ຫາກໆນີ້" : `${secondsAgo}s ກ່ອນ`}`,
  rateFetchFailedHint:
    "ບໍ່ສາມາດດຶງອັດຕາຕະຫຼາດໄດ້ — ກະລຸນາໃສ່ອັດຕາດ້ວຍຕົນເອງຈາກໃບບິນແລກເງິນ",
  notesLabel: "ໝາຍເຫດ (ຖ້າມີ)",
  notesPlaceholder: "ເຊັ່ນ: ແລກທີ່ທະນາຄານ BCEL",
  submitButton: "ບັນທຶກ",
  receiptLabel: "ໃບເງິນ / ໃບບິນ",
  receiptLabelOptional: "ໃບເງິນ / ໃບບິນ (ຖ້າມີ)",
  uploadingLabel: "ກຳລັງອັບໂຫຼດ...",
  retakePhoto: "ຖ່າຍໃໝ່",
  uploadButton: "ອັບໂຫຼດ",
  takePhoto: "ຖ່າຍ",
  receiptRemove: "ລຶບ",
};

export type ExchangeLogStrings = typeof exchangeLogLo;

export const exchangeLogEn: ExchangeLogStrings = {
  screenTitle: "Exchange log",
  transactionLabel: "Transactions",
  from: "From",
  foreignCurrency: "Foreign currency",
  currencyPair: (fromCurrency: string, toCurrency: string) =>
    `${fromCurrency} → ${toCurrency}`,
  deleteConfirmTitle: "Delete exchange",
  deleteConfirmMessage: (fromCurrency: string, toCurrency: string, exchangeDate: string) =>
    `${fromCurrency} → ${toCurrency} (${exchangeDate})`,
  deleteConfirmButton: "Delete",
  iosActionOptions: ["Cancel", "Edit", "Delete"],
  androidActionOptions: ["Edit", "Delete", "Cancel"],
  webDeleteConfirm: (fromCurrency: string, toCurrency: string) =>
    `${fromCurrency} → ${toCurrency}\n\nDelete this entry?`,
  summaryTitle: "Exchange summary",
  allTransactionsTitle: "All transactions",
  emptyTitle: "No entries yet",
  emptyHint: 'Tap "Add" to record an exchange',
  addButton: "Add",
  uploadErrorTitle: "Upload",
  uploadErrorMessage: "Could not upload the image. Please try again.",
  permissionTitle: "Permission denied",
  cameraPermissionMessage: "Please allow camera access",
  errorTitle: "Error",
  enterPaidAmount: "Please enter the amount paid",
  enterReceivedAmount: "Please enter the amount received",
  currenciesMustDiffer: "Currencies must be different",
  updateFailed: "Could not update the exchange",
  createFailed: "Could not save the exchange",
  ratesUpdatedToast: "Rates updated",
  editTitle: "Edit exchange",
  addTitle: "Record exchange",
  dateLabel: "Date",
  paidLabel: "Paid",
  receivedLabel: "Received",
  marketRate: (secondsAgo: number) =>
    `Market rate · ${secondsAgo < 5 ? "just now" : `${secondsAgo}s ago`}`,
  rateFetchFailedHint:
    "Couldn't fetch the market rate — please enter the rate manually from your exchange receipt",
  notesLabel: "Note (optional)",
  notesPlaceholder: "e.g. Exchanged at BCEL bank",
  submitButton: "Save",
  receiptLabel: "Receipt / bill",
  receiptLabelOptional: "Receipt / bill (optional)",
  uploadingLabel: "Uploading...",
  retakePhoto: "Retake",
  uploadButton: "Upload",
  takePhoto: "Take photo",
  receiptRemove: "Remove",
};

/** Backward-compatible default export (Lao). */
export const exchangeLog = exchangeLogLo;
