/** Per-diem section on the trip detail screen (`components/PerDiemSection.tsx`). */
export const perDiemLo = {
  title: "Per Diem",
  generateSuccessTitle: "ສ້າງຂໍ້ມູນ per diem ສຳເລັດ",
  generateSuccessDesc: (n: number) => `ສ້າງ ${n} ລາຍການ`,
  generateFailDesc: "ບໍ່ສາມາດສ້າງ per diem ໄດ້",
  updateFailDesc: "ບໍ່ສາມາດອັບເດດໄດ້",
  rateInvalidDesc: "ອັດຕາຕ້ອງເປັນຕົວເລກ >= 0",
  loadFailTitle: "ໂຫຼດຂໍ້ມູນ per diem ບໍ່ສຳເລັດ",
  loadFailHint: "ກະລຸນາລອງໃໝ່ພາຍຫຼັງ",
  retry: "ລອງໃໝ່",
  regenerate: "ສ້າງໃໝ່",
  generate: "ສ້າງ Per Diem",
  disabled: "Per diem ຖືກປິດໃຊ້ງານສຳລັບການເດີນທາງນີ້",
  empty: "ຍັງບໍ່ມີຂໍ້ມູນ per diem",
  emptyHint: 'ກົດ "ສ້າງ Per Diem" ເພື່ອຄິດໄລ່ຕາມລະດັບພະນັກງານ',
  totalLabel: "ລວມ Per Diem",
  dayCount: (n: number) => `(${n} ມື້)`,
  colDate: "ວັນທີ",
  colHalfDay: "ເຄິ່ງວັນ",
  colRate: "ອັດຕາ",
  colAmount: "ຈຳນວນ",
  fullDay: "ເຕັມ",
  errorTitle: "ຂໍ້ຜິດພາດ",
  save: "ບັນທຶກ",
  cancel: "ຍົກເລີກ",
};

export type PerDiemStrings = typeof perDiemLo;

export const perDiemEn: PerDiemStrings = {
  title: "Per Diem",
  generateSuccessTitle: "Per diem generated successfully",
  generateSuccessDesc: (n: number) => `Generated ${n} records`,
  generateFailDesc: "Could not generate per diem",
  updateFailDesc: "Could not update",
  rateInvalidDesc: "Rate must be a number >= 0",
  loadFailTitle: "Failed to load per diem data",
  loadFailHint: "Please try again later",
  retry: "Retry",
  regenerate: "Regenerate",
  generate: "Generate Per Diem",
  disabled: "Per diem is disabled for this trip",
  empty: "No per diem data yet",
  emptyHint: 'Press "Generate Per Diem" to calculate by employee level',
  totalLabel: "Total Per Diem",
  dayCount: (n: number) => `(${n} days)`,
  colDate: "Date",
  colHalfDay: "Half day",
  colRate: "Rate",
  colAmount: "Amount",
  fullDay: "Full",
  errorTitle: "Error",
  save: "Save",
  cancel: "Cancel",
};

/** Backward-compatible default export (Lao). */
export const perDiem = perDiemLo;
