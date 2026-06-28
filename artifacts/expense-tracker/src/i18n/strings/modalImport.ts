/** modalImport UI copy. Filled by i18n conversion. */
export const modalImportLo = {
  title: "ນຳເຂົ້າຂໍ້ມູນຈາກ Excel",
  description: "ຮອງຮັບໄຟລ໌ .xlsx ທີ່ມີໂຄງສ້າງ ງົບ + ສະສາງ ມາດຕະຖານ",

  // Upload step
  dropPrompt: "ລາກໄຟລ໌ .xlsx ມາໃສ່ນີ້",
  clickToSelect: "ຫຼືກົດເພື່ອເລືອກໄຟລ໌",
  supportedStructure: "ໂຄງສ້າງໄຟລ໌ທີ່ຮອງຮັບ",
  structureRow1: "ແຖວເທິງ: ຂໍ້ມູນທຣິບ (ຊື່ໂຄງການ, ວັນທີ, ປາຍທາງ)",
  structureRow2: "I–V: ໝວດງົບປະມານ (ຂໍ້ V = ເງິນແຮ)",
  structureRow3: "VI: ສະສາງລາຍຈ່າຍຕົວຈິງ",
  structureRow4: "ຖັນ LAK / USD / CNY / VND ຈະຖືກດຶງອັດຕະໂນມັດ",
  structureRow5: 'ແຜ່ນ "No Bill" — ຈະ flag ວ່າ ບໍ່ມີໃບບິນ',
  parseFailed: "ບໍ່ສາມາດອ່ານໄຟລ໌ໄດ້",

  // Preview step
  tripInfo: "ຂໍ້ມູນທຣິບ",
  nameLabel: "ຊື່",
  destinationLabel: "ປາຍທາງ",
  rangeLabel: "ໄລຍະ",
  baseCurrencyLabel: "ສະກຸນຫຼັກ",
  budgetCategoriesCount: (n: number) => `ໝວດງົບ (${n})`,
  uncertainRows: (n: number) => `${n} ແຖວ`,
  uncertainNeedCheckPrefix: "ຕ້ອງການກວດສອບດ້ວຍຕົນເອງ — ເບິ່ງ",
  uncertainNeedCheckSuffix: "ໃນລາຍການດ້ານລຸ່ມ",
  expensesCount: (n: number) => `ລາຍຈ່າຍ (${n})`,
  noExpenses: "ບໍ່ພົບລາຍຈ່າຍ",
  needsCheck: "ຕ້ອງການກວດສອບ",
  reload: "ໂຫຼດໃໝ່",

  // Choose step
  choosePrompt: "ທ່ານຕ້ອງການເຮັດຫຍັງກັບຂໍ້ມູນທີ່ນຳເຂົ້ານີ້?",
  createNewTrip: "ສ້າງການເດີນທາງໃໝ່",
  createNewTripDesc: (name: string) => `ສ້າງທຣິບ "${name}" ພ້ອມໝວດ + ລາຍຈ່າຍຄົບ`,
  addToExistingTrip: "ເພີ່ມໃສ່ທຣິບທີ່ມີຢູ່ແລ້ວ",
  addToExistingTripDesc: "ຈະສ້າງໝວດ + ລາຍຈ່າຍໃສ່ທຣິບທີ່ທ່ານເລືອກ",
  selectTripPlaceholder: "ເລືອກທຣິບ…",
  whatWillBeImported: "ສິ່ງທີ່ຈະຖືກນຳເຂົ້າ:",
  summaryCategories: (n: number) => `${n} ໝວດງົບ`,
  summaryExpenses: (n: number) => `${n} ລາຍຈ່າຍ`,
  summaryNoBill: (n: number) => `${n} ລາຍການ No Bill`,
  summaryUncertain: (n: number) => `${n} ແຖວຕ້ອງການກວດສອບ — ແກ້ໄຂຫຼັງນຳເຂົ້າໄດ້`,
  importAction: "ນຳເຂົ້າ",

  // Import progress
  creatingTrip: "ກຳລັງສ້າງການເດີນທາງ…",
  creatingCategories: "ກຳລັງສ້າງໝວດໝູ່…",
  importingExpenses: (done: number, total: number) =>
    `ກຳລັງນຳເຂົ້າລາຍຈ່າຍ (${done} / ${total})…`,
  importing: "ກຳລັງນຳເຂົ້າ…",

  // Done step
  importDone: "ນຳເຂົ້າສຳເລັດ!",
  redirecting: "ກຳລັງໄປຫາໜ້າທຣິບ…",

  // Toast
  importFailedTitle: "ນຳເຂົ້າຂໍ້ມູນລົ້ມເຫຼວ",
  genericError: "ເກີດຂໍ້ຜິດພາດ",
};
export type ModalImportStrings = typeof modalImportLo;
export const modalImportEn: ModalImportStrings = {
  title: "Import from Excel",
  description: "Supports .xlsx files with the standard budget + settlement structure",

  dropPrompt: "Drag a .xlsx file here",
  clickToSelect: "or click to select a file",
  supportedStructure: "Supported file structure",
  structureRow1: "Top rows: trip info (project name, dates, destination)",
  structureRow2: "I–V: budget categories (item V = reserve)",
  structureRow3: "VI: actual expense settlement",
  structureRow4: "LAK / USD / CNY / VND columns are picked up automatically",
  structureRow5: 'A "No Bill" sheet — will be flagged as having no receipt',
  parseFailed: "Could not read the file",

  tripInfo: "Trip info",
  nameLabel: "Name",
  destinationLabel: "Destination",
  rangeLabel: "Range",
  baseCurrencyLabel: "Base currency",
  budgetCategoriesCount: (n: number) => `Budget categories (${n})`,
  uncertainRows: (n: number) => `${n} rows`,
  uncertainNeedCheckPrefix: "need manual review — see",
  uncertainNeedCheckSuffix: "in the list below",
  expensesCount: (n: number) => `Expenses (${n})`,
  noExpenses: "No expenses found",
  needsCheck: "Needs review",
  reload: "Reload",

  choosePrompt: "What would you like to do with this imported data?",
  createNewTrip: "Create a new trip",
  createNewTripDesc: (name: string) => `Create trip "${name}" with full categories + expenses`,
  addToExistingTrip: "Add to an existing trip",
  addToExistingTripDesc: "Categories + expenses will be added to the trip you select",
  selectTripPlaceholder: "Select a trip…",
  whatWillBeImported: "What will be imported:",
  summaryCategories: (n: number) => `${n} budget categories`,
  summaryExpenses: (n: number) => `${n} expenses`,
  summaryNoBill: (n: number) => `${n} No Bill items`,
  summaryUncertain: (n: number) => `${n} rows need review — editable after import`,
  importAction: "Import",

  creatingTrip: "Creating trip…",
  creatingCategories: "Creating categories…",
  importingExpenses: (done: number, total: number) =>
    `Importing expenses (${done} / ${total})…`,
  importing: "Importing…",

  importDone: "Import complete!",
  redirecting: "Going to the trip page…",

  importFailedTitle: "Failed to import data",
  genericError: "An error occurred",
};
