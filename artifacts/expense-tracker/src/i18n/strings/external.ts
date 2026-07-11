/**
 * External user-facing screens (route /external): the simplified trips list,
 * trip detail, create form, expense modal and share dialog used by external
 * collaborators. See dashboard.ts for the bilingual pattern.
 */
export const externalLo = {
  // Layout / header
  brandNav: "ການເດີນທາງ",
  signOut: "ອອກຈາກລະບົບ",

  // Admin oversight page (/admin/external-plans) — read-only
  adminPlans: {
    title: "ແຜນການເດີນທາງບຸກຄົນພາຍນອກ",
    subtitle: "ເບິ່ງພຽງຢ່າງດຽວ: ແຜນທັງໝົດຂອງບຸກຄົນພາຍນອກ",
    colOwner: "ເຈົ້າຂອງ",
    colName: "ຊື່ການເດີນທາງ",
    colDestination: "ປາຍທາງ",
    colDates: "ວັນທີ",
    colPlanned: "ວາງແຜນ",
    colActual: "ຕົວຈິງ",
    colExpenses: "ລາຍການ",
    empty: "ຍັງບໍ່ມີແຜນຂອງບຸກຄົນພາຍນອກ",
    loadError: "ບໍ່ສາມາດໂຫຼດຂໍ້ມູນໄດ້",
    noPermission: "ທ່ານບໍ່ມີສິດເຂົ້າເຖິງໜ້ານີ້",
    view: "ເບິ່ງ",
    unknownOwner: "—",
  },

  // Trips list
  listTitle: "ການເດີນທາງ",
  listSubtitle: "ວາງແຜນ ແລະ ບັນທຶກຄ່າໃຊ້ຈ່າຍຕາມກິດຈະກຳ",
  createNew: "ສ້າງໃໝ່",
  emptyTitle: "ຍັງບໍ່ມີການເດີນທາງ",
  emptyDesc: "ເລີ່ມຕົ້ນໂດຍການສ້າງການເດີນທາງໃໝ່",
  emptyCta: "ສ້າງການເດີນທາງ",
  colPlanned: "ແຜນ",
  colActual: "ໃຊ້ຈິງ",
  actualWithCount: (n: number) => `ໃຊ້ຈິງ (${n})`,
  currencyBreakdown: "ຍອດລວມຕາມສະກຸນເງິນ",

  // Create form
  back: "ກັບຄືນ",
  newTripTitle: "ສ້າງການເດີນທາງໃໝ່",
  newTripSubtitle: "ໃສ່ພຽງຂໍ້ມູນພື້ນຖານ ແລະ ເງິນທີ່ນຳໄປ — ວາງແຜນກິດຈະກຳ ຫຼື ບັນທຶກລາຍຈ່າຍໄດ້ພາຍຫຼັງ",
  moneyTitle: "ງົບປະມານ ແລະ ເງິນສົດ",
  moneyHint: "ເລືອກສະກຸນເງິນ ແລະ ໃສ່ຈຳນວນເງິນສົດທັງໝົດທີ່ນຳໄປ",
  planLaterHint: "ຫຼັງຈາກສ້າງແລ້ວ, ທ່ານສາມາດເພີ່ມກິດຈະກຳທີ່ວາງແຜນ (ບໍ່ບັງຄັບ) ຫຼື ບັນທຶກລາຍຈ່າຍໂດຍກົງໃນໜ້າລາຍລະອຽດການເດີນທາງ",
  tripNameLabel: "ຊື່ການເດີນທາງ *",
  tripNamePlaceholder: "ເຊັ່ນ: ປະຊຸມທີ່ບາງກອກ",
  destinationLabel: "ປາຍທາງ",
  destinationPlaceholder: "ເລືອກປາຍທາງ (ບໍ່ບັງຄັບ)",
  destinationDomestic: "ເດີນທາງພາຍໃນປະເທດ",
  selectProvince: "ເລືອກແຂວງ...",
  startDateLabel: "ວັນທີເລີ່ມ *",
  endDateLabel: "ວັນທີສິ້ນສຸດ *",
  activitiesTitle: "ກິດຈະກຳ",
  activitiesHint: "ໃສ່ກິດຈະກຳ ແລະ ງົບປະມານທີ່ວາງແຜນ (ບໍ່ບັງຄັບ)",
  add: "ເພີ່ມ",
  activityNamePlaceholder: "ຊື່ກິດຈະກຳ",
  budgetPlaceholder: "ງົບ (₭)",
  budgetCurrencyLabel: "ສະກຸນເງິນຂອງງົບປະມານ",
  budgetCurrencyHint: "ຍອດຈະສະແດງເປັນສະກຸນທີ່ເລືອກ ພ້ອມທຽບເທົ່າເປັນກີບ (₭) ຕາມອັດຕານີ້",
  rateFromLog: (date: string) => `ຈາກ: ${date}`,
  activitySuggestionsLabel: "ແນະນຳ",
  activitySuggestions: [
    { key: "transport", label: "ຄ່າລົດ" },
    { key: "accommodation", label: "ຄ່າທີ່ພັກ" },
    { key: "food", label: "ຄ່າອາຫານ ແລະ ເຄື່ອງດື່ມ" },
    { key: "entrance", label: "ຄ່າເຂົ້າຊົມ" },
    { key: "souvenirs", label: "ຄ່າຂອງຝາກ" },
    { key: "other", label: "ອື່ນໆ" },
  ],
  createTrip: "ສ້າງການເດີນທາງ",
  validateName: "ກະລຸນາໃສ່ຊື່ການເດີນທາງ",
  validateDates: "ກະລຸນາເລືອກວັນທີ",
  validateEndBeforeStart: "ວັນທີສິ້ນສຸດຕ້ອງຫຼັງ ຫຼື ເທົ່າກັບວັນທີເລີ່ມ",
  createSuccess: "ສ້າງການເດີນທາງສຳເລັດ",
  createFail: "ສ້າງບໍ່ສຳເລັດ",
  totalBudgetLabel: "ຍອດລວມງົບປະມານ",
  approxKip: (amount: string) => `≈ ₭${amount}`,

  // Detail
  notFound: "ບໍ່ພົບການເດີນທາງ",
  viewOnly: "ເບິ່ງເທົ່ານັ້ນ",
  share: "ແບ່ງປັນ",
  exchangeRatesBtn: "ອັດຕາແລກປ່ຽນ",
  recordExpense: "ກິດຈະກຳ/ລາຍຈ່າຍ",
  remaining: "ຍັງເຫຼືອ",
  edit: "ແກ້ໄຂ",
  activitiesCompare: "ກິດຈະກຳ (ແຜນ ທຽບ ໃຊ້ຈິງ)",
  noActivities: "ຍັງບໍ່ມີກິດຈະກຳ",
  activitiesTotalLabel: "ລວມ",
  activitiesTotalPlanned: "ແຜນ",
  activitiesTotalActual: "ໃຊ້ຈິງ",
  budgetShort: "ງົບ",
  amountMustBePositive: "ຈຳນວນຕ້ອງຫຼາຍກວ່າ 0",
  planLabel: "ແຜນ:",
  actualLabel: "ໃຊ້ຈິງ:",
  addActivityPlaceholder: "ເພີ່ມກິດຈະກຳ",
  expensesTitle: (n: number) => `ລາຍຈ່າຍ / ກິດຈະກຳ (${n})`,
  noExpenses: "ຍັງບໍ່ມີລາຍຈ່າຍ",
  deleteActivityConfirm: "ລຶບກິດຈະກຳນີ້? ລາຍຈ່າຍທີ່ກ່ຽວຂ້ອງຈະຍັງຄົງຢູ່.",
  deleteExpenseConfirm: "ລຶບລາຍຈ່າຍນີ້?",
  addFail: "ເພີ່ມບໍ່ສຳເລັດ",
  editFail: "ແກ້ໄຂບໍ່ສຳເລັດ",
  deleteFail: "ລຶບບໍ່ສຳເລັດ",
  activityAlreadyExists: "ກິດຈະກຳນີ້ມີຢູ່ແລ້ວ",

  // Exchange rate editor dialog
  rateEditTitle: "ແກ້ໄຂອັດຕາແລກປ່ຽນ",
  rateEditHint: "ອັດຕາໃໝ່ໃຊ້ກັບລາຍຈ່າຍທີ່ບັນທຶກຫຼັງຈາກນີ້ເທົ່ານັ້ນ",
  affectedTitle: "ລາຍຈ່າຍທີ່ໃຊ້ອັດຕາເກົ່າ (ຈຳນວນເງິນຍັງຄົງເດີມ):",
  affectedRow: (count: number, currency: string) => `· ${count} ລາຍຈ່າຍ ${currency}`,
  noRates: "ຍັງບໍ່ມີອັດຕາ",
  ratePlaceholder: "ອັດຕາ",
  rateMustBePositive: "ອັດຕາຕ້ອງຫຼາຍກວ່າ 0",
  currencyExists: "ສະກຸນເງິນນີ້ມີຢູ່ແລ້ວ",
  rateInvalidFor: (currency: string) => `ອັດຕາຂອງ ${currency} ບໍ່ຖືກຕ້ອງ`,
  saveRatesSuccess: "ບັນທຶກອັດຕາສຳເລັດ",
  saveRatesFail: "ບັນທຶກອັດຕາບໍ່ສຳເລັດ",
  cancel: "ຍົກເລີກ",
  save: "ບັນທຶກ",
  saving: "ກຳລັງບັນທຶກ...",
  removeRateInUseTitle: (count: number, currency: string) =>
    `ລຶບອັດຕາ ${currency}? ມີ ${count} ລາຍຈ່າຍທີ່ໃຊ້ສະກຸນເງິນນີ້`,
  removeRateInUseBody:
    "ຫາກລຶບ, ລາຍຈ່າຍເຫຼົ່ານີ້ຈະບໍ່ມີອັດຕາ ແລະ ທ່ານຈຳເປັນຕ້ອງໃສ່ອັດຕາດ້ວຍຕົນເອງທຸກຄັ້ງທີ່ແກ້ໄຂ. ພິຈາລະນາປ່ຽນອັດຕາໃໝ່ແທນການລຶບ.",
  keepRate: "ຮັກສາອັດຕາ",
  removeRateAnyway: "ລຶບຕໍ່ໄປ",
  remapExpenses: "ປ່ຽນສະກຸນເງິນ",
  remapPickTitle: (count: number, from: string) =>
    `ປ່ຽນ ${count} ລາຍຈ່າຍ ${from} ໄປຫາສະກຸນໃດ?`,
  remapNoTargets: "ບໍ່ມີສະກຸນເງິນອື່ນ — ເພີ່ມອັດຕາໃໝ່ກ່ອນ",
  remapSuccess: (from: string, to: string) => `ປ່ຽນ ${from} → ${to} ສຳເລັດ`,
  remapFail: "ປ່ຽນສະກຸນເງິນບໍ່ສຳເລັດ",

  // Expense modal
  editExpenseTitle: "ແກ້ໄຂລາຍຈ່າຍ",
  newExpenseTitle: "ກິດຈະກຳ/ລາຍຈ່າຍ",
  scanReceipt: "ສະແກນໃບບິນ",
  attachFile: "ແນບໄຟລ໌",
  scanning: "ກຳລັງສະແກນ...",
  uploading: "ກຳລັງອັບໂຫຼດ...",
  categoryLabel: "ຫົວຂໍ້ *",
  categoryPlaceholder: "ເຊັ່ນ: ຄ່າອາຫານ, ຄ່າແທັກຊີ",
  activityFieldLabel: "ກິດຈະກຳ",
  noActivityOption: "— ບໍ່ມີ —",
  dateLabel: "ວັນທີ *",
  amountLabel: "ຈຳນວນ *",
  currencyLabel: "ສະກຸນເງິນ",
  rateLabel: (currency: string) => `ອັດຕາແລກປ່ຽນ (1 ${currency} = ? ₭)`,
  noRateWarning: (currency: string) => `ບໍ່ມີອັດຕາ ${currency} — ກະລຸນາໃສ່ອັດຕາເອງ`,
  liveRateHint: (rate: number) => `ອັດຕາປັດຈຸບັນ: 1 = ${rate.toLocaleString("en")} ₭`,
  useLiveRate: "ໃຊ້ອັດຕາປັດຈຸບັນ",
  totalKip: "ລວມ (ກີບ)",
  remarkLabel: "ໝາຍເຫດ",
  remarkPlaceholder: "(ບໍ່ບັງຄັບ)",
  saveExpenseEdit: "ບັນທຶກການແກ້ໄຂ",
  attachedFile: "ໄຟລ໌ແນບ",
  maxAttachments: (n: number) => `ແນບໄດ້ສູງສຸດ ${n} ໄຟລ໌`,
  attachmentsHint: (n: number, max: number) =>
    `ແນບ ${n}/${max} · ສູງສຸດ ${max} ຮູບ ຫຼື PDF`,
  onlyImagesPdf: "ຮອງຮັບສະເພາະ ຮູບພາບ ແລະ PDF",
  uploadSuccess: "ອັບໂຫຼດສຳເລັດ",
  attachedCount: (n: number) => `ແນບ ${n} ໄຟລ໌ແລ້ວ.`,
  uploadFail: "ອັບໂຫຼດບໍ່ສຳເລັດ",
  scanSuccess: "ສະແກນສຳເລັດ",
  scanSuccessDesc: "ກວດກາ ແລະ ແກ້ໄຂຕາມຕ້ອງການ.",
  scanFail: "ສະແກນບໍ່ສຳເລັດ",
  scanFailDesc: "ກະລຸນາປ້ອນຂໍ້ມູນດ້ວຍຕົນເອງ.",
  enterCategory: "ກະລຸນາໃສ່ຫົວຂໍ້",
  enterAmount: "ກະລຸນາໃສ່ຈຳນວນເງິນ",
  rateInvalid: "ອັດຕາແລກປ່ຽນບໍ່ຖືກຕ້ອງ",
  editSuccess: "ແກ້ໄຂສຳເລັດ",
  saveSuccess: "ບັນທຶກສຳເລັດ",
  saveFail: "ບັນທຶກບໍ່ສຳເລັດ",

  // Budget progress bars
  overBudget: "ເກີນງົບ",
  budgetUsed: (pct: number) => `${pct}% ໃຊ້ແລ້ວ`,

  // Day-split
  splitByDay: "ແຍກຕາມມື້ / Split by day",
  daySection: (n: number, date: string) => `ມື້ທີ ${n} — ${date}`,
  generalSection: "ທົ່ວໄປ / General",
  dayPickerLabel: "ວັນ",
  noDayOption: "ທົ່ວໄປ / General",

  // Expense grouping by day
  dayGroup: (n: number, date: string) => `ມື້ທີ ${n} · ${date}`,
  otherGroup: "ອື່ນໆ / Other",
  daySubtotal: (amount: string) => `ລວມ: ${amount}`,

  // Day picker (expense modal)
  dayLabel: "ມື້",
  dayNoneOption: "ທົ່ວໄປ / General",
  dayOption: (n: number, date: string) => `ມື້ທີ ${n} · ${date}`,

  // Total cash brought
  totalCashLabel: "ຈຳນວນເງິນທັງໝົດທີ່ເອົາໄປ",
  totalCashPlaceholder: "0",
  totalCashHint: "ເງິນສົດທັງໝົດທີ່ນຳໄປ (ທຽບເທົ່າ ₭)",
  totalCashDisplay: "ເງິນທີ່ເອົາໄປ",

  // Credit card funding
  creditCardToggle: "ມີບັດເຄຣດິດ",
  creditLimitLabel: "ວົງເງິນບັດເຄຣດິດ",
  creditLimitHint: "ວົງເງິນທີ່ໃຊ້ໄດ້ຂອງບັດເຄຣດິດ (ທຽບເທົ່າ ₭)",
  creditLimitDisplay: "ວົງເງິນບັດເຄຣດິດ",
  removeCreditCard: "ເອົາບັດເຄຣດິດອອກ",

  // Payment method (expense modal)
  paymentMethodLabel: "ຊຳລະດ້ວຍ",
  payCash: "ເງິນສົດ",
  payCredit: "ບັດເຄຣດິດ",

  // Funding-source split balances (detail page)
  fundingSplitTitle: "ຍອດຄົງເຫຼືອຕາມແຫຼ່ງເງິນ",
  fundingSpent: (amount: string) => `ໃຊ້ໄປ: ${amount}`,
  fundingRemaining: (amount: string) => `ເຫຼືອ: ${amount}`,

  // Cash exchange card (detail page)
  exchangeCardTitle: "ແລກປ່ຽນເງິນສົດ",
  exchangeAddBtn: "ແລກເງິນ",
  exchangeFromLabel: "ຈາກສະກຸນເງິນ",
  exchangeToLabel: "ໄປສະກຸນເງິນ",
  exchangeGivenLabel: "ຈຳນວນທີ່ຈ່າຍ",
  exchangeReceivedLabel: "ຈຳນວນທີ່ໄດ້ຮັບ",
  exchangeDerivedRate: (from: string, to: string, rate: string) =>
    `1 ${from} = ${rate} ${to}`,
  exchangeNoExchanges: "ຍັງບໍ່ມີການແລກປ່ຽນ",
  exchangeSaveSuccess: "ບັນທຶກການແລກປ່ຽນສຳເລັດ",
  exchangeSaveFail: "ບັນທຶກການແລກປ່ຽນບໍ່ສຳເລັດ",
  exchangeDeleteConfirm: "ລຶບການແລກປ່ຽນນີ້?",
  exchangeDeleteFail: "ລຶບການແລກປ່ຽນບໍ່ສຳເລັດ",
  exchangeSameCurrency: "ສະກຸນເງິນຕົ້ນທາງ ແລະ ປາຍທາງຕ້ອງຕ່າງກັນ",
  exchangeInvalidAmounts: "ກະລຸນາໃສ່ຈຳນວນເງິນທັງສອງຝັ່ງ (ຫຼາຍກວ່າ 0)",
  exchangeNoRateFrom: (currency: string) =>
    `ບໍ່ສາມາດຄິດໄລ່ອັດຕາຂອງ ${currency} — ກະລຸນາຕັ້ງອັດຕາກ່ອນ`,
  exchangeRateInUse: (currencies: string) =>
    `ຍັງມີລາຍຈ່າຍໃນສະກຸນເງິນ ${currencies} ທີ່ອາໄສອັດຕາຈາກການແລກປ່ຽນນີ້ — ກະລຸນາແກ້ໄຂລາຍຈ່າຍເຫຼົ່ານັ້ນກ່ອນ`,
  cashBalancesTitle: "ເງິນສົດຄົງເຫຼືອ",

  // Time-of-day slots
  slotLabel: "ຊ່ວງເວລາ",
  slotMorning: "ເຊົ້າ",
  slotNoon: "ສວຍ",
  slotNight: "ກາງຄືນ",

  // Expense type chips
  expenseTypeLabel: "ປະເພດ",
  expenseTypes: [
    { key: "transport", label: "ຄ່າລົດ" },
    { key: "food", label: "ຄ່າອາຫານ ແລະ ເຄື່ອງດື່ມ" },
    { key: "accommodation", label: "ຄ່າທີ່ພັກ" },
    { key: "admission", label: "ຄ່າເຂົ້າຊົມ" },
    { key: "shopping", label: "ຊື້ເຄື່ອງ" },
    { key: "souvenirs", label: "ຄ່າຂອງຝາກ" },
    { key: "other", label: "ອື່ນໆ" },
  ],
  descLabel: "ລາຍລະອຽດ",
  descPlaceholder: "(ບໍ່ບັງຄັບ)",

  // Read-only expense detail view
  viewDetails: "ລາຍລະອຽດລາຍຈ່າຍ",
  detailDate: "ວັນທີ",
  detailAmount: "ຈຳນວນ",
  noAttachment: "ບໍ່ມີໄຟລ໌ແນບ",
  openFile: "ເປີດໄຟລ໌",
  closeLabel: "ປິດ",
  detailsLabel: "ລາຍລະອຽດ",
  recordedByLabel: "ບັນທຶກໂດຍ",
  sectionOverview: "ຂໍ້ມູນລວມ",
  sectionAmount: "ຈຳນວນ",
  sectionAttachments: "ໄຟລ໌ແນບ",

  // Dismissable nudges
  nudgeDaySlot: "ເລືອກມື້ ແລະ ຊ່ວງເວລາ ເພື່ອຈັດລຽງລາຍຈ່າຍໃຫ້ເປັນລະບຽບ",
  nudgeCurrency: "ເລືອກສະກຸນເງິນຂອງປະເທດປາຍທາງ ພ້ອມອັດຕາເລີ່ມຕົ້ນ ທີ່ແກ້ໄຂໄດ້",
  nudgeDismiss: "ເຂົ້າໃຈແລ້ວ",

  // Share dialog
  view: "ເບິ່ງ",
  shareTitle: "ແບ່ງປັນແຜນ",
  shareHint: "ເພີ່ມຜູ້ໃຊ້ໃຫ້ເບິ່ງ ຫຼື ແກ້ໄຂແຜນນີ້",
  searchPlaceholder: "ຄົ້ນຫາຊື່ ຫຼື ອີເມວ",
  noUsersFound: "ບໍ່ພົບຜູ້ໃຊ້",
  peopleWithAccess: "ຜູ້ມີສິດເຂົ້າເຖິງ",
  loading: "ກຳລັງໂຫຼດ...",
  owner: "ເຈົ້າຂອງ",
  addUserSuccess: "ເພີ່ມຜູ້ໃຊ້ສຳເລັດ",
  addUserFail: "ເພີ່ມບໍ່ສຳເລັດ",
  changePermFail: "ປ່ຽນສິດບໍ່ສຳເລັດ",
  removeUserConfirm: (name: string) => `ລຶບ ${name} ອອກຈາກແຜນນີ້?`,
  removeUserSuccess: "ລຶບຜູ້ໃຊ້ສຳເລັດ",
  removeUserFail: "ລຶບບໍ່ສຳເລັດ",

  // Delete trip (from list)
  deleteTripLabel: "ລຶບການເດີນທາງ",
  deleteTripConfirmTitle: "ລຶບການເດີນທາງ?",
  deleteTripConfirmDesc: (name: string) => `ທ່ານກຳລັງລຶບ "${name}". ການກະທຳນີ້ບໍ່ສາມາດຍ້ອນຄືນໄດ້.`,
  deleteTripSuccess: "ລຶບການເດີນທາງສຳເລັດ",
  deleteTripStatusError: "ບໍ່ສາມາດລຶບແຜນທີ່ຢູ່ໃນຂະບວນການ",

  // Trip list money card (base currency, with ≈ Kip line)
  cardSpent: "ໃຊ້ໄປ",
  cardRemaining: "ຍັງເຫຼືອ",
  pctLeft: (pct: number) => `ເຫຼືອ ${pct}%`,

  // Edit plan info dialog (owner only)
  editPlanButton: "ແກ້ໄຂຂໍ້ມູນແຜນ",
  editPlanTitle: "ແກ້ໄຂຂໍ້ມູນການເດີນທາງ",
  editPlanSuccess: "ອັບເດດແຜນສຳເລັດ",
  editPlanFail: "ອັບເດດແຜນບໍ່ສຳເລັດ",
  editPlanEndBeforeStart: "ວັນທີສິ້ນສຸດຕ້ອງຫຼັງ ຫຼື ເທົ່າກັບວັນທີເລີ່ມ",

  // Edit / Delete chooser (header "Edit" button)
  editChooserTitle: "ຈັດການແຜນ",
  editChooserDesc: "ທ່ານຕ້ອງການເຮັດຫຍັງກັບແຜນນີ້?",

  // Multi-currency rows (create form + edit dialog)
  additionalCurrenciesLabel: "ສະກຸນເງິນເພີ່ມເຕີມ",
  additionalCurrenciesHint:
    "ເພີ່ມສະກຸນເງິນອື່ນທີ່ຈະໃຊ້ໃນການເດີນທາງ ພ້ອມອັດຕາແລກປ່ຽນຂອງແຕ່ລະສະກຸນ",
  addCurrency: "ເພີ່ມສະກຸນເງິນ",

  // Detail header
  travellerLabel: "ຜູ້ເດີນທາງ",
  sharedWith: "ແບ່ງປັນກັບ",

  // Profile editor
  profile: "ໂປຣໄຟລ໌",
  profileTitle: "ແກ້ໄຂໂປຣໄຟລ໌",
  displayNameLabel: "ຊື່ທີ່ສະແດງ",
  changePhoto: "ປ່ຽນຮູບ",
  profileNameRequired: "ກະລຸນາໃສ່ຊື່",
  profileSaveSuccess: "ບັນທຶກໂປຣໄຟລ໌ສຳເລັດ",
  profileSaveFail: "ບັນທຶກໂປຣໄຟລ໌ບໍ່ສຳເລັດ",
};

export type ExternalStrings = typeof externalLo;

export const externalEn: ExternalStrings = {
  // Layout / header
  brandNav: "Trips",
  signOut: "Sign out",

  // Admin oversight page (/admin/external-plans) — read-only
  adminPlans: {
    title: "External User Plans",
    subtitle: "Read-only oversight of all external-user trips",
    colOwner: "Owner",
    colName: "Trip name",
    colDestination: "Destination",
    colDates: "Dates",
    colPlanned: "Planned",
    colActual: "Actual",
    colExpenses: "Expenses",
    empty: "No external-user plans yet",
    loadError: "Could not load data",
    noPermission: "You don't have access to this page",
    view: "View",
    unknownOwner: "—",
  },

  // Trips list
  listTitle: "Trips",
  listSubtitle: "Plan and record expenses by activity",
  createNew: "New",
  emptyTitle: "No trips yet",
  emptyDesc: "Get started by creating a new trip",
  emptyCta: "Create a trip",
  colPlanned: "Planned",
  colActual: "Actual",
  actualWithCount: (n: number) => `Actual (${n})`,
  currencyBreakdown: "By currency",

  // Create form
  back: "Back",
  newTripTitle: "Create a new trip",
  newTripSubtitle: "Just the basics and the money you're bringing — plan activities or log expenses later",
  moneyTitle: "Budget & cash",
  moneyHint: "Choose a currency and enter the total cash you're bringing",
  planLaterHint: "After creating the trip, you can add planned activities (optional) or record expenses directly on the trip detail page",
  tripNameLabel: "Trip name *",
  tripNamePlaceholder: "e.g. Meeting in Bangkok",
  destinationLabel: "Destination",
  destinationPlaceholder: "Select destination (optional)",
  destinationDomestic: "Within Laos (domestic)",
  selectProvince: "Select province...",
  startDateLabel: "Start date *",
  endDateLabel: "End date *",
  activitiesTitle: "Activities",
  activitiesHint: "Add activities and planned budgets (optional)",
  add: "Add",
  activityNamePlaceholder: "Activity name",
  budgetPlaceholder: "Budget (₭)",
  budgetCurrencyLabel: "Budget currency",
  budgetCurrencyHint: "Amounts are shown in the selected currency with the Kip (₭) equivalent at this rate",
  rateFromLog: (date: string) => `From log: ${date}`,
  activitySuggestionsLabel: "Suggestions",
  activitySuggestions: [
    { key: "transport", label: "Transport" },
    { key: "accommodation", label: "Accommodation" },
    { key: "food", label: "Food & Drinks" },
    { key: "entrance", label: "Admission" },
    { key: "souvenirs", label: "Souvenirs" },
    { key: "other", label: "Other" },
  ],
  createTrip: "Create trip",
  validateName: "Please enter a trip name",
  validateDates: "Please select the dates",
  validateEndBeforeStart: "End date must be on or after the start date",
  createSuccess: "Trip created successfully",
  createFail: "Could not create",
  totalBudgetLabel: "Total budget",
  approxKip: (amount: string) => `≈ ₭${amount}`,

  // Detail
  notFound: "Trip not found",
  viewOnly: "View only",
  share: "Share",
  exchangeRatesBtn: "Exchange rates",
  recordExpense: "Activity / Expense",
  remaining: "Remaining",
  edit: "Edit",
  activitiesCompare: "Activities (planned vs actual)",
  noActivities: "No activities yet",
  activitiesTotalLabel: "Total",
  activitiesTotalPlanned: "Planned",
  activitiesTotalActual: "Actual",
  budgetShort: "Budget",
  amountMustBePositive: "Amount must be greater than 0",
  planLabel: "Planned:",
  actualLabel: "Actual:",
  addActivityPlaceholder: "Add an activity",
  expensesTitle: (n: number) => `Expenses / Activities (${n})`,
  noExpenses: "No expenses yet",
  deleteActivityConfirm: "Delete this activity? Related expenses will remain.",
  deleteExpenseConfirm: "Delete this expense?",
  addFail: "Could not add",
  editFail: "Could not edit",
  deleteFail: "Could not delete",
  activityAlreadyExists: "Activity already exists",

  // Exchange rate editor dialog
  rateEditTitle: "Edit exchange rates",
  rateEditHint: "New rates apply only to expenses recorded afterward",
  affectedTitle: "Expenses using the old rate (amounts stay unchanged):",
  affectedRow: (count: number, currency: string) => `· ${count} ${currency} expense(s)`,
  noRates: "No rates yet",
  ratePlaceholder: "Rate",
  rateMustBePositive: "Rate must be greater than 0",
  currencyExists: "This currency already exists",
  rateInvalidFor: (currency: string) => `The rate for ${currency} is invalid`,
  saveRatesSuccess: "Rates saved successfully",
  saveRatesFail: "Could not save rates",
  cancel: "Cancel",
  save: "Save",
  saving: "Saving...",
  removeRateInUseTitle: (count: number, currency: string) =>
    `Remove ${currency} rate? ${count} expense${count === 1 ? "" : "s"} use this currency`,
  removeRateInUseBody:
    "If you remove this rate, those expenses will have no rate on file. You will need to enter the rate manually each time you edit one of them. Consider updating the rate value instead of removing it.",
  keepRate: "Keep rate",
  removeRateAnyway: "Remove anyway",
  remapExpenses: "Re-map expenses",
  remapPickTitle: (count: number, from: string) =>
    `Move ${count} ${from} expense${count === 1 ? "" : "s"} to which currency?`,
  remapNoTargets: "No other currencies — add a rate first",
  remapSuccess: (from: string, to: string) => `Moved ${from} → ${to} successfully`,
  remapFail: "Could not re-map expenses",

  // Expense modal
  editExpenseTitle: "Edit expense",
  newExpenseTitle: "Activity / Expense",
  scanReceipt: "Scan receipt",
  attachFile: "Attach file",
  scanning: "Scanning...",
  uploading: "Uploading...",
  categoryLabel: "Title *",
  categoryPlaceholder: "e.g. Meals, Taxi",
  activityFieldLabel: "Activity",
  noActivityOption: "— None —",
  dateLabel: "Date *",
  amountLabel: "Amount *",
  currencyLabel: "Currency",
  rateLabel: (currency: string) => `Exchange rate (1 ${currency} = ? ₭)`,
  noRateWarning: (currency: string) => `No rate for ${currency} — please enter the rate manually`,
  liveRateHint: (rate: number) => `Live rate: 1 = ₭${rate.toLocaleString("en")}`,
  useLiveRate: "Use live rate",
  totalKip: "Total (Kip)",
  remarkLabel: "Note",
  remarkPlaceholder: "(optional)",
  saveExpenseEdit: "Save changes",
  attachedFile: "Attachment",
  maxAttachments: (n: number) => `You can attach up to ${n} files`,
  attachmentsHint: (n: number, max: number) =>
    `${n}/${max} attached · up to ${max} images or PDF`,
  onlyImagesPdf: "Only images and PDF are supported",
  uploadSuccess: "Uploaded successfully",
  attachedCount: (n: number) => `${n} file(s) attached.`,
  uploadFail: "Upload failed",
  scanSuccess: "Scan complete",
  scanSuccessDesc: "Review and edit as needed.",
  scanFail: "Scan failed",
  scanFailDesc: "Please enter the details manually.",
  enterCategory: "Please enter a title",
  enterAmount: "Please enter an amount",
  rateInvalid: "Invalid exchange rate",
  editSuccess: "Edited successfully",
  saveSuccess: "Saved successfully",
  saveFail: "Could not save",

  // Budget progress bars
  overBudget: "Over budget",
  budgetUsed: (pct: number) => `${pct}% used`,

  // Day-split
  splitByDay: "ແຍກຕາມມື້ / Split by day",
  daySection: (n: number, date: string) => `Day ${n} — ${date}`,
  generalSection: "General",
  dayPickerLabel: "Day",
  noDayOption: "General (no day)",

  // Expense grouping by day
  dayGroup: (n: number, date: string) => `Day ${n} · ${date}`,
  otherGroup: "Other",
  daySubtotal: (amount: string) => `Total: ${amount}`,

  // Day picker (expense modal)
  dayLabel: "Day",
  dayNoneOption: "General / no day",
  dayOption: (n: number, date: string) => `Day ${n} · ${date}`,

  // Total cash brought
  totalCashLabel: "Total cash brought",
  totalCashPlaceholder: "0",
  totalCashHint: "Total cash you're bringing (Kip ₭ equivalent)",
  totalCashDisplay: "Cash brought",

  // Credit card funding
  creditCardToggle: "I have a credit card",
  creditLimitLabel: "Credit card limit",
  creditLimitHint: "Spending limit available on the credit card (Kip ₭ equivalent)",
  creditLimitDisplay: "Credit card limit",
  removeCreditCard: "Remove credit card",

  // Payment method (expense modal)
  paymentMethodLabel: "Paid with",
  payCash: "Cash",
  payCredit: "Credit card",

  // Funding-source split balances (detail page)
  fundingSplitTitle: "Balance by funding source",
  fundingSpent: (amount: string) => `Spent: ${amount}`,
  fundingRemaining: (amount: string) => `Left: ${amount}`,

  // Cash exchange card (detail page)
  exchangeCardTitle: "Exchange cash",
  exchangeAddBtn: "Exchange",
  exchangeFromLabel: "From currency",
  exchangeToLabel: "To currency",
  exchangeGivenLabel: "Amount given",
  exchangeReceivedLabel: "Amount received",
  exchangeDerivedRate: (from: string, to: string, rate: string) =>
    `1 ${from} = ${rate} ${to}`,
  exchangeNoExchanges: "No exchanges yet",
  exchangeSaveSuccess: "Exchange saved",
  exchangeSaveFail: "Could not save the exchange",
  exchangeDeleteConfirm: "Delete this exchange?",
  exchangeDeleteFail: "Could not delete the exchange",
  exchangeSameCurrency: "From and to currencies must differ",
  exchangeInvalidAmounts: "Enter both amounts (greater than 0)",
  exchangeNoRateFrom: (currency: string) =>
    `No usable rate for ${currency} — set a rate first`,
  exchangeRateInUse: (currencies: string) =>
    `Expenses recorded in ${currencies} rely on this exchange for their rate — edit those expenses first`,
  cashBalancesTitle: "Cash on hand",

  // Time-of-day slots
  slotLabel: "Time of day",
  slotMorning: "Morning",
  slotNoon: "Noon",
  slotNight: "Night",

  // Expense type chips
  expenseTypeLabel: "Type",
  expenseTypes: [
    { key: "transport", label: "Transport" },
    { key: "food", label: "Food & Drinks" },
    { key: "accommodation", label: "Accommodation" },
    { key: "admission", label: "Admission" },
    { key: "shopping", label: "Shopping" },
    { key: "souvenirs", label: "Souvenirs" },
    { key: "other", label: "Other" },
  ],
  descLabel: "Details",
  descPlaceholder: "(optional)",

  // Read-only expense detail view
  viewDetails: "Expense details",
  detailDate: "Date",
  detailAmount: "Amount",
  noAttachment: "No attachment",
  openFile: "Open file",
  closeLabel: "Close",
  detailsLabel: "Details",
  recordedByLabel: "Recorded by",
  sectionOverview: "Overview",
  sectionAmount: "Amount",
  sectionAttachments: "Attachments",

  // Dismissable nudges
  nudgeDaySlot: "Pick a day and time of day to keep expenses tidy",
  nudgeCurrency: "Pick the destination's currency with an editable starting rate",
  nudgeDismiss: "Got it",

  // Share dialog
  view: "View",
  shareTitle: "Share plan",
  shareHint: "Add users to view or edit this plan",
  searchPlaceholder: "Search by name or email",
  noUsersFound: "No users found",
  peopleWithAccess: "People with access",
  loading: "Loading...",
  owner: "Owner",
  addUserSuccess: "User added successfully",
  addUserFail: "Could not add",
  changePermFail: "Could not change permission",
  removeUserConfirm: (name: string) => `Remove ${name} from this plan?`,
  removeUserSuccess: "User removed successfully",
  removeUserFail: "Could not remove",

  // Delete trip (from list)
  deleteTripLabel: "Delete trip",
  deleteTripConfirmTitle: "Delete trip?",
  deleteTripConfirmDesc: (name: string) => `You are about to delete "${name}". This cannot be undone.`,
  deleteTripSuccess: "Trip deleted successfully",
  deleteTripStatusError: "Cannot delete a trip that is in progress",

  // Trip list money card (base currency, with ≈ Kip line)
  cardSpent: "Spent",
  cardRemaining: "Remaining",
  pctLeft: (pct: number) => `${pct}% left`,

  // Edit plan info dialog (owner only)
  editPlanButton: "Edit plan info",
  editPlanTitle: "Edit trip info",
  editPlanSuccess: "Plan updated successfully",
  editPlanFail: "Could not update plan",
  editPlanEndBeforeStart: "End date must be on or after the start date",

  // Edit / Delete chooser (header "Edit" button)
  editChooserTitle: "Manage plan",
  editChooserDesc: "What would you like to do with this plan?",

  // Multi-currency rows (create form + edit dialog)
  additionalCurrenciesLabel: "Additional currencies",
  additionalCurrenciesHint:
    "Add other currencies you'll use on this trip, each with its own exchange rate",
  addCurrency: "Add currency",

  // Detail header
  travellerLabel: "Traveller",
  sharedWith: "Shared with",

  // Profile editor
  profile: "Profile",
  profileTitle: "Edit profile",
  displayNameLabel: "Display name",
  changePhoto: "Change photo",
  profileNameRequired: "Please enter a name",
  profileSaveSuccess: "Profile saved",
  profileSaveFail: "Could not save profile",
};
