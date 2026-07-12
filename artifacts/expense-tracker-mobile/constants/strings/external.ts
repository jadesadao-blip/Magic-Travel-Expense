/**
 * Strings for the external (activities-based) user experience.
 *
 * External users plan trips around free-typed activities and log expenses
 * against them, with a planned-vs-actual summary. They never see the
 * employee per-diem / approval / settlement flows.
 */
export const externalLo = {
  // List screen
  listTitle: "ການເດີນທາງ",
  listSubtitle: "ວາງແຜນ ແລະ ບັນທຶກຄ່າໃຊ້ຈ່າຍຕາມກິດຈະກຳ",
  newTrip: "ສ້າງໃໝ່",
  emptyTitle: "ຍັງບໍ່ມີການເດີນທາງ",
  emptySubtitle: "ເລີ່ມຕົ້ນໂດຍການສ້າງການເດີນທາງໃໝ່",
  createTrip: "ສ້າງການເດີນທາງ",
  loadFailedTitle: "ໂຫຼດບໍ່ສຳເລັດ",
  loadFailedMessage: "ເກີດຂໍ້ຜິດພາດ ກະລຸນາລອງໃໝ່",
  retry: "ລອງໃໝ່",
  planned: "ແຜນ",
  actual: "ໃຊ້ຈິງ",
  actualCount: (n: number) => `ໃຊ້ຈິງ (${n})`,
  currencyBreakdown: "ຍອດລວມຕາມສະກຸນເງິນ",
  signOut: "ອອກຈາກລະບົບ",
  signOutMessage: "ທ່ານແນ່ໃຈບໍ່?",
  signOutConfirm: "ອອກ",
  cancel: "ຍົກເລີກ",

  // New trip screen
  newTitle: "ສ້າງການເດີນທາງໃໝ່",
  newSubtitle: "ໃສ່ພຽງຂໍ້ມູນພື້ນຖານ ແລະ ເງິນທີ່ນຳໄປ — ວາງແຜນກິດຈະກຳ ຫຼື ບັນທຶກລາຍຈ່າຍໄດ້ພາຍຫຼັງ",
  planLaterHint: "ຫຼັງຈາກສ້າງແລ້ວ, ທ່ານສາມາດເພີ່ມກິດຈະກຳທີ່ວາງແຜນ ຫຼື ບັນທຶກລາຍຈ່າຍໂດຍກົງໃນໜ້າລາຍລະອຽດການເດີນທາງ",
  back: "ກັບຄືນ",
  nameLabel: "ຊື່ການເດີນທາງ *",
  namePlaceholder: "ເຊັ່ນ: ປະຊຸມທີ່ບາງກອກ",
  destinationLabel: "ປາຍທາງ",
  destinationPlaceholder: "ປາຍທາງ (ບໍ່ບັງຄັບ)",
  destinationDomestic: "ເດີນທາງພາຍໃນປະເທດ",
  selectProvince: "ເລືອກແຂວງ...",
  startDateLabel: "ວັນທີເລີ່ມ *",
  endDateLabel: "ວັນທີສິ້ນສຸດ *",
  datePlaceholder: "YYYY-MM-DD",
  activitiesTitle: "ກິດຈະກຳ",
  activitiesSubtitle: "ໃສ່ກິດຈະກຳ ແລະ ງົບປະມານທີ່ວາງແຜນ (ບໍ່ບັງຄັບ)",
  addActivity: "ເພີ່ມ",
  activityNamePlaceholder: "ຊື່ກິດຈະກຳ",
  activityBudgetPlaceholder: "ງົບ (₭)",
  activitySuggestionsLabel: "ແນະນຳ",
  activitySuggestions: [
    { key: "transport", label: "ຄ່າລົດ" },
    { key: "accommodation", label: "ຄ່າທີ່ພັກ" },
    { key: "food", label: "ຄ່າອາຫານ ແລະ ເຄື່ອງດື່ມ" },
    { key: "entrance", label: "ຄ່າເຂົ້າຊົມ" },
    { key: "souvenirs", label: "ຄ່າຂອງຝາກ" },
    { key: "other", label: "ອື່ນໆ" },
  ],
  errorNameRequired: "ກະລຸນາໃສ່ຊື່ການເດີນທາງ",
  errorDateRequired: "ກະລຸນາເລືອກວັນທີ",
  errorCreateFailed: "ສ້າງບໍ່ສຳເລັດ",
  errorConflict: "ການເດີນທາງທີ່ຄ້າຍຄືກັນມີຢູ່ແລ້ວ ກະລຸນາລອງໃຊ້ວັນທີອື່ນ",
  errorTitle: "ຂໍ້ຜິດພາດ",

  // Detail screen
  notFound: "ບໍ່ພົບການເດີນທາງ",
  addExpense: "ກິດຈະກຳ / ລາຍຈ່າຍ",
  remaining: "ຍັງເຫຼືອ",
  activitiesPlanVsActual: "ກິດຈະກຳ (ແຜນ ທຽບ ໃຊ້ຈິງ)",
  noActivities: "ຍັງບໍ່ມີກິດຈະກຳ",
  planLabel: "ແຜນ",
  actualLabel: "ໃຊ້ຈິງ",
  approxKip: (amount: string) => `≈ ₭${amount}`,
  addActivityPlaceholder: "ເພີ່ມກິດຈະກຳ",
  budgetPlaceholder: "ງົບ",
  expensesTitle: (n: number) => `ລາຍຈ່າຍ / ກິດຈະກຳ (${n})`,
  noExpenses: "ຍັງບໍ່ມີລາຍຈ່າຍ",
  deleteActivityConfirm: "ລຶບກິດຈະກຳນີ້? ລາຍຈ່າຍທີ່ກ່ຽວຂ້ອງຈະຍັງຄົງຢູ່.",
  deleteExpenseConfirm: "ລຶບລາຍຈ່າຍນີ້?",
  delete: "ລຶບ",
  addFailed: "ເພີ່ມບໍ່ສຳເລັດ",
  editFailed: "ແກ້ໄຂບໍ່ສຳເລັດ",
  deleteFailed: "ລຶບບໍ່ສຳເລັດ",
  invalidBudget: "ຈຳນວນຕ້ອງຫຼາຍກວ່າ 0",
  activityAlreadyExists: "ກິດຈະກຳນີ້ມີຢູ່ແລ້ວ",

  // Expense sheet
  editExpenseTitle: "ແກ້ໄຂກິດຈະກຳ / ລາຍຈ່າຍ",
  addExpenseTitle: "ກິດຈະກຳ / ລາຍຈ່າຍ",
  scanReceipt: "ສະແກນໃບບິນ",
  attachFile: "ແນບຮູບ",
  scanning: "ກຳລັງສະແກນ...",
  uploading: "ກຳລັງອັບໂຫຼດ...",
  scanSuccess: "ສະແກນສຳເລັດ",
  scanFailed: "ສະແກນບໍ່ສຳເລັດ ກະລຸນາໃສ່ຂໍ້ມູນເອງ",
  uploadFailed: "ອັບໂຫຼດບໍ່ສຳເລັດ",
  maxAttachments: (n: number) => `ແນບໄດ້ສູງສຸດ ${n} ໄຟລ໌`,
  cameraPermissionTitle: "ບໍ່ໄດ້ຮັບອານຸຍາດ",
  cameraPermissionMessage: "ກະລຸນາອານຸຍາດໃຊ້ກ້ອງ",
  categoryLabel: "ປະເພດ *",
  categoryPlaceholder: "ເຊັ່ນ: ຄ່າອາຫານ, ຄ່າແທັກຊີ",
  descLabel: "ລາຍລະອຽດ",
  descPlaceholder: "(ບໍ່ບັງຄັບ)",
  activityLabel: "ກິດຈະກຳ",
  noActivityOption: "— ບໍ່ມີ —",
  dateLabel: "ວັນທີ *",
  amountLabel: "ຈຳນວນ *",
  currencyLabel: "ສະກຸນເງິນ",
  rateLabel: (currency: string) => `ອັດຕາແລກປ່ຽນ (1 ${currency} = ? ₭)`,
  liveRateHint: (rate: number) => `ອັດຕາປັດຈຸບັນ: 1 = ${rate.toLocaleString("en")} ₭`,
  useLiveRate: "ໃຊ້ອັດຕາປັດຈຸບັນ",
  totalLak: "ລວມ (ກີບ)",
  remarkLabel: "ໝາຍເຫດ",
  remarkPlaceholder: "(ບໍ່ບັງຄັບ)",
  save: "ບັນທຶກ",
  saveEdit: "ບັນທຶກການແກ້ໄຂ",
  errorCategory: "ກະລຸນາໃສ່ປະເພດ",
  errorAmount: "ກະລຸນາໃສ່ຈຳນວນເງິນ",
  errorRate: "ອັດຕາແລກປ່ຽນບໍ່ຖືກຕ້ອງ",
  noRateWarning: (currency: string) => `ບໍ່ມີອັດຕາ ${currency} — ກະລຸນາໃສ່ອັດຕາເອງ`,
  saveFailed: "ບັນທຶກບໍ່ສຳເລັດ",

  // Exchange rate editor
  exchangeRates: "ອັດຕາແລກປ່ຽນ",
  editRates: "ແກ້ໄຂອັດຕາ",
  ratesTitle: "ແກ້ໄຂອັດຕາແລກປ່ຽນ",
  ratesSubtitle: "ອັດຕາໃໝ່ໃຊ້ກັບລາຍຈ່າຍທີ່ບັນທຶກຫຼັງຈາກນີ້ເທົ່ານັ້ນ",
  ratesImpactTitle: "ລາຍຈ່າຍທີ່ໃຊ້ອັດຕາເກົ່າ (ຈຳນວນເງິນຍັງຄົງເດີມ):",
  ratesImpactRow: (count: number, currency: string) => `· ${count} ລາຍຈ່າຍ ${currency}`,
  currencyPlaceholder: "ສະກຸນເງິນ (USD, THB...)",
  ratePlaceholder: "ອັດຕາ (₭)",
  addRate: "ເພີ່ມ",
  saveRates: "ບັນທຶກ",
  noRates: "ຍັງບໍ່ມີອັດຕາ",
  rateHint: (currency: string) => `1 ${currency} = ? ₭`,
  rateSaveFailed: "ບັນທຶກອັດຕາບໍ່ສຳເລັດ",
  duplicateCurrency: "ສະກຸນເງິນນີ້ມີຢູ່ແລ້ວ",
  invalidRate: "ອັດຕາຕ້ອງຫຼາຍກວ່າ 0",
  rateInvalidFor: (currency: string) => `ອັດຕາຂອງ ${currency} ບໍ່ຖືກຕ້ອງ`,
  removeRateInUseConfirm: (count: number, currency: string) =>
    `ລຶບອັດຕາ ${currency}? ມີ ${count} ລາຍຈ່າຍທີ່ໃຊ້ສະກຸນເງິນນີ້.\n\nຫາກລຶບ, ລາຍຈ່າຍເຫຼົ່ານີ້ຈະບໍ່ມີອັດຕາ ແລະ ທ່ານຈຳເປັນຕ້ອງໃສ່ອັດຕາດ້ວຍຕົນເອງທຸກຄັ້ງທີ່ແກ້ໄຂ. ພິຈາລະນາປ່ຽນອັດຕາໃໝ່ແທນການລຶບ.`,
  removeRateAnyway: "ລຶບຕໍ່ໄປ",
  keepRate: "ຮັກສາອັດຕາ",
  remapExpenses: "ປ່ຽນສະກຸນເງິນ",
  remapPickTitle: (count: number, from: string) =>
    `ປ່ຽນ ${count} ລາຍຈ່າຍ ${from} ໄປຫາສະກຸນໃດ?`,
  remapNoTargets: "ບໍ່ມີສະກຸນເງິນອື່ນ — ເພີ່ມອັດຕາໃໝ່ກ່ອນ",
  remapSuccess: (from: string, to: string) => `ປ່ຽນ ${from} → ${to} ສຳເລັດ`,
  remapFail: "ປ່ຽນສະກຸນເງິນບໍ່ສຳເລັດ",

  // Activities totals row
  activitiesTotalLabel: "ລວມ",
  activitiesTotalPlanned: "ແຜນ",
  activitiesTotalActual: "ໃຊ້ຈິງ",

  // Budget progress bars
  overBudget: "ເກີນງົບ",
  budgetUsed: (pct: number) => `${pct}% ໃຊ້ແລ້ວ`,

  // Day-split toggle (create form)
  splitByDay: "ແຍກຕາມມື້",
  daySection: (n: number, date: string) => `ມື້ທີ ${n} — ${date}`,
  generalSection: "ທົ່ວໄປ / General",
  dayPickerLabel: "ວັນ",
  noDayOption: "ທົ່ວໄປ / General",

  // Expense grouping by day
  dayGroup: (n: number, date: string) => `ມື້ທີ ${n} · ${date}`,
  otherGroup: "ອື່ນໆ / Other",
  daySubtotal: (amount: string) => `ລວມ: ${amount}`,

  // Day picker (expense sheet)
  dayLabel: "ມື້",
  dayNoneOption: "ທົ່ວໄປ / General",
  dayOption: (n: number, date: string) => `ມື້ທີ ${n} · ${date}`,

  // Total cash brought
  totalCashLabel: "ຈຳນວນເງິນທັງໝົດທີ່ເອົາໄປ",
  totalCashPlaceholder: "0",
  totalCashHint: "ເງິນສົດທັງໝົດທີ່ນຳໄປ (ທຽບເທົ່າ ₭)",
  totalCashDisplay: "ເງິນທີ່ເອົາໄປ",

  // Credit card (create form + detail + expense sheet)
  creditCardToggle: "ມີບັດເຄຣດິດ",
  creditLimitLabel: "ວົງເງິນບັດເຄຣດິດ",
  creditLimitHint: "ວົງເງິນທີ່ໃຊ້ໄດ້ຂອງບັດເຄຣດິດ (ທຽບເທົ່າ ₭)",
  creditLimitDisplay: "ວົງເງິນບັດເຄຣດິດ",
  paymentMethodLabel: "ຊຳລະດ້ວຍ",
  payCash: "ເງິນສົດ",
  payCredit: "ບັດເຄຣດິດ",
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

  // Trip card money rows (base currency, with ≈ Kip line)
  cardSpent: "ໃຊ້ໄປ",
  cardRemaining: "ຍັງເຫຼືອ",
  pctLeft: (pct: number) => `ເຫຼືອ ${pct}%`,

  // Detail header + profile
  travellerLabel: "ຜູ້ເດີນທາງ",
  sharedWith: "ແບ່ງປັນກັບ",
  profile: "ໂປຣໄຟລ໌",
  profileTitle: "ແກ້ໄຂໂປຣໄຟລ໌",
  displayNameLabel: "ຊື່ທີ່ສະແດງ",
  changePhoto: "ປ່ຽນຮູບ",
  photoSourceTitle: "ເລືອກຮູບໂປຣໄຟລ໌",
  takePhoto: "ຖ່າຍຮູບ",
  chooseFromGallery: "ເລືອກຈາກຄັງຮູບ",
  galleryPermissionMessage: "ກະລຸນາອານຸຍາດເຂົ້າເຖິງຄັງຮູບ",
  profileNameRequired: "ກະລຸນາໃສ່ຊື່",
  profileSaveSuccess: "ບັນທຶກໂປຣໄຟລ໌ສຳເລັດ",
  profileSaveFail: "ບັນທຶກໂປຣໄຟລ໌ບໍ່ສຳເລັດ",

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

  // Read-only expense detail view
  viewDetails: "ລາຍລະອຽດລາຍຈ່າຍ",
  detailDate: "ວັນທີ",
  detailAmount: "ຈຳນວນ",
  attachedFile: "ໄຟລ໌ແນບ",
  noAttachment: "ບໍ່ມີໄຟລ໌ແນບ",
  openFile: "ເປີດໄຟລ໌",
  detailsLabel: "ລາຍລະອຽດ",
  recordedByLabel: "ບັນທຶກໂດຍ",
  sectionOverview: "ຂໍ້ມູນລວມ",
  sectionAmount: "ຈຳນວນ",
  sectionAttachments: "ໄຟລ໌ແນບ",

  // Budget currency (create form)
  budgetCurrencyLabel: "ສະກຸນເງິນຂອງງົບປະມານ",
  budgetCurrencyHint: "ຍອດຈະສະແດງເປັນສະກຸນທີ່ເລືອກ ພ້ອມທຽບເທົ່າເປັນກີບ (₭) ຕາມອັດຕານີ້",

  // Dismissable nudges
  nudgeDaySlot: "ເລືອກມື້ ແລະ ຊ່ວງເວລາ ເພື່ອຈັດລຽງລາຍຈ່າຍໃຫ້ເປັນລະບຽບ",
  nudgeCurrency: "ເລືອກສະກຸນເງິນຂອງປະເທດປາຍທາງ ພ້ອມອັດຕາເລີ່ມຕົ້ນ ທີ່ແກ້ໄຂໄດ້",
  nudgeDismiss: "ເຂົ້າໃຈແລ້ວ",

  // Sharing
  share: "ແບ່ງປັນ",
  viewOnly: "ເບິ່ງເທົ່ານັ້ນ",
  shareTitle: "ແບ່ງປັນແຜນ",
  shareSubtitle: "ເພີ່ມຜູ້ໃຊ້ໃຫ້ເບິ່ງ ຫຼື ແກ້ໄຂແຜນນີ້",
  shareSearchPlaceholder: "ຄົ້ນຫາຊື່ ຫຼື ອີເມວ",
  shareNoResults: "ບໍ່ພົບຜູ້ໃຊ້",
  shareAccessList: "ຜູ້ມີສິດເຂົ້າເຖິງ",
  shareOwner: "ເຈົ້າຂອງ",
  sharePermView: "ເບິ່ງ",
  sharePermEdit: "ແກ້ໄຂ",
  shareLoading: "ກຳລັງໂຫຼດ...",
  shareRemoveConfirm: (name: string) => `ລຶບ ${name} ອອກຈາກແຜນນີ້?`,
  shareAddFailed: "ເພີ່ມບໍ່ສຳເລັດ",
  shareUpdateFailed: "ປ່ຽນສິດບໍ່ສຳເລັດ",
  shareRemoveFailed: "ລຶບບໍ່ສຳເລັດ",
  shareAdded: "ເພີ່ມຜູ້ໃຊ້ສຳເລັດ",
  shareRemoved: "ລຶບຜູ້ໃຊ້ສຳເລັດ",

  // Edit plan info (name + dates) — owner only
  editPlanButton: "ແກ້ໄຂຂໍ້ມູນແຜນ",
  editPlanTitle: "ແກ້ໄຂຂໍ້ມູນການເດີນທາງ",
  editPlanSuccess: "ອັບເດດແຜນສຳເລັດ",
  editPlanFail: "ອັບເດດແຜນບໍ່ສຳເລັດ",
  editPlanEndBeforeStart: "ວັນທີສິ້ນສຸດຕ້ອງຫຼັງ ຫຼື ເທົ່າກັບວັນທີເລີ່ມ",

  // Edit / Delete chooser (header "Edit" button)
  edit: "ແກ້ໄຂ",
  editChooserTitle: "ຈັດການແຜນ",
  editChooserDesc: "ທ່ານຕ້ອງການເຮັດຫຍັງກັບແຜນນີ້?",

  // Multi-currency rows (create form + edit dialog)
  additionalCurrenciesLabel: "ສະກຸນເງິນເພີ່ມເຕີມ",
  additionalCurrenciesHint:
    "ເພີ່ມສະກຸນເງິນອື່ນທີ່ຈະໃຊ້ໃນການເດີນທາງ ພ້ອມອັດຕາແລກປ່ຽນຂອງແຕ່ລະສະກຸນ",
  addCurrency: "ເພີ່ມສະກຸນເງິນ",

  // Delete trip (from list)
  deleteTripLabel: "ລຶບການເດີນທາງ",
  deleteTripConfirmTitle: "ລຶບການເດີນທາງ?",
  deleteTripConfirmDesc: (name: string) => `ທ່ານກຳລັງລຶບ "${name}". ການກະທຳນີ້ບໍ່ສາມາດຍ້ອນຄືນໄດ້.`,
  deleteTripSuccess: "ລຶບການເດີນທາງສຳເລັດ",
  deleteTripStatusError: "ບໍ່ສາມາດລຶບແຜນທີ່ຢູ່ໃນຂະບວນການ",
  deleteTripError: "ລຶບບໍ່ສຳເລັດ",
};

export type ExternalStrings = typeof externalLo;

export const externalEn: ExternalStrings = {
  // List screen
  listTitle: "Trips",
  listSubtitle: "Plan and log expenses by activity",
  newTrip: "New",
  emptyTitle: "No trips yet",
  emptySubtitle: "Get started by creating a new trip",
  createTrip: "Create trip",
  loadFailedTitle: "Failed to load",
  loadFailedMessage: "Something went wrong, please try again",
  retry: "Retry",
  planned: "Planned",
  actual: "Actual",
  actualCount: (n: number) => `Actual (${n})`,
  currencyBreakdown: "By currency",
  signOut: "Sign out",
  signOutMessage: "Are you sure?",
  signOutConfirm: "Sign out",
  cancel: "Cancel",

  // New trip screen
  newTitle: "Create a new trip",
  newSubtitle: "Just the basics and the money you're bringing — plan activities or log expenses later",
  planLaterHint: "After creating the trip, you can add planned activities or record expenses directly on the trip detail page",
  back: "Back",
  nameLabel: "Trip name *",
  namePlaceholder: "e.g. Meeting in Bangkok",
  destinationLabel: "Destination",
  destinationPlaceholder: "Destination (optional)",
  destinationDomestic: "Within Laos (domestic)",
  selectProvince: "Select province...",
  startDateLabel: "Start date *",
  endDateLabel: "End date *",
  datePlaceholder: "YYYY-MM-DD",
  activitiesTitle: "Activities",
  activitiesSubtitle: "Add activities and planned budgets (optional)",
  addActivity: "Add",
  activityNamePlaceholder: "Activity name",
  activityBudgetPlaceholder: "Budget (₭)",
  activitySuggestionsLabel: "Suggestions",
  activitySuggestions: [
    { key: "transport", label: "Transport" },
    { key: "accommodation", label: "Accommodation" },
    { key: "food", label: "Food & Drinks" },
    { key: "entrance", label: "Admission" },
    { key: "souvenirs", label: "Souvenirs" },
    { key: "other", label: "Other" },
  ],
  errorNameRequired: "Please enter a trip name",
  errorDateRequired: "Please choose the dates",
  errorCreateFailed: "Could not create the trip",
  errorConflict: "A trip with this destination and date already exists, please try a different date.",
  errorTitle: "Error",

  // Detail screen
  notFound: "Trip not found",
  addExpense: "Activity / Expense",
  remaining: "Remaining",
  activitiesPlanVsActual: "Activities (planned vs actual)",
  noActivities: "No activities yet",
  planLabel: "Planned",
  actualLabel: "Actual",
  approxKip: (amount: string) => `≈ ₭${amount}`,
  addActivityPlaceholder: "Add activity",
  budgetPlaceholder: "Budget",
  expensesTitle: (n: number) => `Expenses / Activities (${n})`,
  noExpenses: "No expenses yet",
  deleteActivityConfirm: "Delete this activity? Related expenses will remain.",
  deleteExpenseConfirm: "Delete this expense?",
  delete: "Delete",
  addFailed: "Could not add",
  editFailed: "Could not edit",
  deleteFailed: "Could not delete",
  invalidBudget: "Amount must be positive",
  activityAlreadyExists: "Activity already exists",

  // Expense sheet
  editExpenseTitle: "Edit activity / expense",
  addExpenseTitle: "Activity / Expense",
  scanReceipt: "Scan receipt",
  attachFile: "Attach file",
  scanning: "Scanning...",
  uploading: "Uploading...",
  scanSuccess: "Scan successful",
  scanFailed: "Scan failed, please enter the details manually",
  uploadFailed: "Upload failed",
  maxAttachments: (n: number) => `Up to ${n} file(s) can be attached`,
  cameraPermissionTitle: "Permission denied",
  cameraPermissionMessage: "Please allow camera access",
  categoryLabel: "Category *",
  categoryPlaceholder: "e.g. Meals, Taxi",
  descLabel: "Details",
  descPlaceholder: "(optional)",
  activityLabel: "Activity",
  noActivityOption: "— None —",
  dateLabel: "Date *",
  amountLabel: "Amount *",
  currencyLabel: "Currency",
  rateLabel: (currency: string) => `Exchange rate (1 ${currency} = ? ₭)`,
  liveRateHint: (rate: number) => `Live rate: 1 = ₭${rate.toLocaleString("en")}`,
  useLiveRate: "Use live rate",
  totalLak: "Total (kip)",
  remarkLabel: "Remark",
  remarkPlaceholder: "(optional)",
  save: "Save",
  saveEdit: "Save changes",
  errorCategory: "Please enter a category",
  errorAmount: "Please enter an amount",
  errorRate: "Invalid exchange rate",
  noRateWarning: (currency: string) => `No exchange rate on file for ${currency} — enter the rate manually`,
  saveFailed: "Could not save",

  // Exchange rate editor
  exchangeRates: "Exchange rates",
  editRates: "Edit rates",
  ratesTitle: "Edit exchange rates",
  ratesSubtitle: "Updated rates apply only to expenses recorded after this change",
  ratesImpactTitle: "Expenses using the old rate (existing amounts unchanged):",
  ratesImpactRow: (count: number, currency: string) => `· ${count} ${currency} expense${count === 1 ? "" : "s"}`,
  currencyPlaceholder: "Currency (USD, THB...)",
  ratePlaceholder: "Rate (₭)",
  addRate: "Add",
  saveRates: "Save",
  noRates: "No rates yet",
  rateHint: (currency: string) => `1 ${currency} = ? ₭`,
  rateSaveFailed: "Could not save rates",
  duplicateCurrency: "This currency is already listed",
  invalidRate: "Rate must be greater than 0",
  rateInvalidFor: (currency: string) => `The rate for ${currency} is invalid`,
  removeRateInUseConfirm: (count: number, currency: string) =>
    `Remove ${currency} rate? ${count} expense${count === 1 ? "" : "s"} use this currency.\n\nIf you remove it, those expenses will have no rate on file and you will need to enter the rate manually each time you edit one. Consider updating the rate value instead.`,
  removeRateAnyway: "Remove anyway",
  keepRate: "Keep rate",
  remapExpenses: "Re-map expenses",
  remapPickTitle: (count: number, from: string) =>
    `Move ${count} ${from} expense${count === 1 ? "" : "s"} to which currency?`,
  remapNoTargets: "No other currencies — add a rate first",
  remapSuccess: (from: string, to: string) => `Moved ${from} → ${to} successfully`,
  remapFail: "Could not re-map expenses",

  // Activities totals row
  activitiesTotalLabel: "Total",
  activitiesTotalPlanned: "Planned",
  activitiesTotalActual: "Actual",

  // Budget progress bars
  overBudget: "Over budget",
  budgetUsed: (pct: number) => `${pct}% used`,

  // Day-split toggle (create form)
  splitByDay: "Split by day",
  daySection: (n: number, date: string) => `Day ${n} — ${date}`,
  generalSection: "General",
  dayPickerLabel: "Day",
  noDayOption: "General (no day)",

  // Expense grouping by day
  dayGroup: (n: number, date: string) => `Day ${n} · ${date}`,
  otherGroup: "Other",
  daySubtotal: (amount: string) => `Total: ${amount}`,

  // Day picker (expense sheet)
  dayLabel: "Day",
  dayNoneOption: "General / no day",
  dayOption: (n: number, date: string) => `Day ${n} · ${date}`,

  // Total cash brought
  totalCashLabel: "Total cash brought",
  totalCashPlaceholder: "0",
  totalCashHint: "Total cash you're bringing (Kip ₭ equivalent)",
  totalCashDisplay: "Cash brought",

  // Credit card (create form + detail + expense sheet)
  creditCardToggle: "I have a credit card",
  creditLimitLabel: "Credit card limit",
  creditLimitHint: "Spending limit available on the credit card (Kip ₭ equivalent)",
  creditLimitDisplay: "Credit card limit",
  paymentMethodLabel: "Paid with",
  payCash: "Cash",
  payCredit: "Credit card",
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

  // Trip card money rows (base currency, with ≈ Kip line)
  cardSpent: "Spent",
  cardRemaining: "Remaining",
  pctLeft: (pct: number) => `${pct}% left`,

  // Detail header + profile
  travellerLabel: "Traveller",
  sharedWith: "Shared with",
  profile: "Profile",
  profileTitle: "Edit profile",
  displayNameLabel: "Display name",
  changePhoto: "Change photo",
  photoSourceTitle: "Choose profile photo",
  takePhoto: "Take photo",
  chooseFromGallery: "Choose from gallery",
  galleryPermissionMessage: "Please allow photo library access",
  profileNameRequired: "Please enter a name",
  profileSaveSuccess: "Profile saved",
  profileSaveFail: "Could not save profile",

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

  // Read-only expense detail view
  viewDetails: "Expense details",
  detailDate: "Date",
  detailAmount: "Amount",
  attachedFile: "Attachment",
  noAttachment: "No attachment",
  openFile: "Open file",
  detailsLabel: "Details",
  recordedByLabel: "Recorded by",
  sectionOverview: "Overview",
  sectionAmount: "Amount",
  sectionAttachments: "Attachments",

  // Budget currency (create form)
  budgetCurrencyLabel: "Budget currency",
  budgetCurrencyHint: "Amounts are shown in the selected currency with the Kip (₭) equivalent at this rate",

  // Dismissable nudges
  nudgeDaySlot: "Pick a day and time of day to keep expenses tidy",
  nudgeCurrency: "Pick the destination's currency with an editable starting rate",
  nudgeDismiss: "Got it",

  // Sharing
  share: "Share",
  viewOnly: "View only",
  shareTitle: "Share plan",
  shareSubtitle: "Add people to view or edit this plan",
  shareSearchPlaceholder: "Search name or email",
  shareNoResults: "No users found",
  shareAccessList: "People with access",
  shareOwner: "Owner",
  sharePermView: "View",
  sharePermEdit: "Edit",
  shareLoading: "Loading...",
  shareRemoveConfirm: (name: string) => `Remove ${name} from this plan?`,
  shareAddFailed: "Could not add",
  shareUpdateFailed: "Could not change permission",
  shareRemoveFailed: "Could not remove",
  shareAdded: "Person added",
  shareRemoved: "Person removed",

  // Edit plan info (name + dates) — owner only
  editPlanButton: "Edit plan info",
  editPlanTitle: "Edit trip info",
  editPlanSuccess: "Plan updated successfully",
  editPlanFail: "Could not update plan",
  editPlanEndBeforeStart: "End date must be on or after the start date",

  // Edit / Delete chooser (header "Edit" button)
  edit: "Edit",
  editChooserTitle: "Manage plan",
  editChooserDesc: "What would you like to do with this plan?",

  // Multi-currency rows (create form + edit dialog)
  additionalCurrenciesLabel: "Additional currencies",
  additionalCurrenciesHint:
    "Add other currencies you'll use on this trip, each with its own exchange rate",
  addCurrency: "Add currency",

  // Delete trip (from list)
  deleteTripLabel: "Delete trip",
  deleteTripConfirmTitle: "Delete trip?",
  deleteTripConfirmDesc: (name: string) => `You are about to delete "${name}". This cannot be undone.`,
  deleteTripSuccess: "Trip deleted successfully",
  deleteTripStatusError: "Cannot delete a trip that is in progress",
  deleteTripError: "Could not delete trip",
};

/** Backward-compatible default export (Lao). */
export const external = externalLo;
