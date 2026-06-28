/** libExcel UI copy — Excel import parser errors, warnings and uncertainty reasons. */
export const libExcelLo = {
  pdfNotSupported:
    "ໄຟລ໌ PDF ບໍ່ສາມາດ parse ຄ່າໃຊ້ຈ່າຍໄດ້ອັດຕະໂນມັດ — ກະລຸນາສົ່ງໄຟລ໌ .xlsx ທີ່ສ້າງຈາກ Excel",
  emptyFile: "ໄຟລ໌ Excel ຫວ່າງເປົ່າ — ບໍ່ພົບຂໍ້ມູນ",
  noCurrencyColumn: "ບໍ່ພົບຄໍລຳສະກຸນເງິນ (LAK/CNY/USD) — ຈະໃຊ້ການຄາດເດົາ",
  fallbackLayout: "ໃຊ້ layout ສຳຮອງ (Name/Amount/Currency) — ກວດສອບ ວັນທີ ແລະ ໝວດ",
  noDescription: "ບໍ່ພົບລາຍລະອຽດ",
  noClearAmount: "ບໍ່ພົບຈຳນວນເງິນຊັດເຈນ",
  amountZero: "ຈຳນວນເງິນເປັນ 0",
  dateGuessed: "ວັນທີຄາດເດົາຈາກລຳດັບ — ກວດສອບດ້ວຍຕົນເອງ",
  noBudgetCategory: "ບໍ່ພົບໝວດງົບ (I–V) — ຈະສ້າງໝວດ 'ທົ່ວໄປ' ໃຫ້ອັດຕະໂນມັດ",
  noExpenses: "ບໍ່ພົບລາຍຈ່າຍ (VI) — ກວດເບິ່ງວ່າແຖວ VI. ສະສາງ... ມີຢູ່ໃນໄຟລ໌",
};
export type LibExcelStrings = typeof libExcelLo;
export const libExcelEn: LibExcelStrings = {
  pdfNotSupported:
    "PDF files can't be parsed automatically — please upload an .xlsx file created from Excel",
  emptyFile: "Excel file is empty — no data found",
  noCurrencyColumn: "No currency column found (LAK/CNY/USD) — using best-guess detection",
  fallbackLayout: "Using fallback layout (Name/Amount/Currency) — verify the date and category",
  noDescription: "No description found",
  noClearAmount: "No clear amount found",
  amountZero: "Amount is 0",
  dateGuessed: "Date guessed from row order — please verify manually",
  noBudgetCategory:
    "No budget categories found (I–V) — a 'General' category will be created automatically",
  noExpenses: "No expenses found (VI) — check that the 'VI. settlement…' rows exist in the file",
};
