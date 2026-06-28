/** tripParticipant UI copy. Filled by i18n conversion. */
export const tripParticipantLo = {
  loadingOption: "ກຳລັງໂຫຼດ…",
  selectTraveler: "— ເລືອກຜູ້ເດີນທາງ —",
  externalGuestOption: "✚ ແຂກພາຍນອກ / ທີ່ປຶກສາ…",
  noLevelAdminTitle: "ພະນັກງານຍັງບໍ່ມີລະດັບ — ກົດເພື່ອໄປຕັ້ງລະດັບ",
  noLevelTitle: "ພະນັກງານຍັງບໍ່ມີລະດັບ — ອັດຕາຈະເປັນ 0",
  guestNamePlaceholder: "ພິມຊື່ແຂກ / ທີ່ປຶກສາ…",
  externalGuestBadge: "ແຂກພາຍນອກ",
  equivalentLevel: "ທຽບເທົ່າ Level:",
  selectShort: "— ເລືອກ —",
  levelOption: (num: number, name: string) => `Level ${num} — ${name}`,
  levelBadge: (num: number) => `ລະດັບ ${num}`,
  rateKip: (meal: string, accommodation: string) => `ກິນ ${meal} / ທີ່ພັກ ${accommodation} ₭/ວັນ`,
  rateUsd: (meal: string, hotel: string | null) =>
    `ກິນ ${meal}${hotel !== null ? ` / ທີ່ພັກ ${hotel}` : ""} USD/ວັນ`,
  title: "ຜູ້ເດີນທາງ",
  subtitle: "ເລືອກພະນັກງານ ຫຼື ແຂກພາຍນອກ",
  addHintPrefix: "ກົດ",
  addHintSuffix: "ເພື່ອເພີ່ມຜູ້ເດີນທາງ",
};
export type TripParticipantStrings = typeof tripParticipantLo;
export const tripParticipantEn: TripParticipantStrings = {
  loadingOption: "Loading…",
  selectTraveler: "— Select traveler —",
  externalGuestOption: "✚ External guest / consultant…",
  noLevelAdminTitle: "Employee has no level — tap to set the level",
  noLevelTitle: "Employee has no level — rate will be 0",
  guestNamePlaceholder: "Type guest / consultant name…",
  externalGuestBadge: "External guest",
  equivalentLevel: "Equivalent Level:",
  selectShort: "— Select —",
  levelOption: (num: number, name: string) => `Level ${num} — ${name}`,
  levelBadge: (num: number) => `Level ${num}`,
  rateKip: (meal: string, accommodation: string) => `Meals ${meal} / Lodging ${accommodation} ₭/day`,
  rateUsd: (meal: string, hotel: string | null) =>
    `Meals ${meal}${hotel !== null ? ` / Lodging ${hotel}` : ""} USD/day`,
  title: "Travelers",
  subtitle: "Select an employee or external guest",
  addHintPrefix: "Tap",
  addHintSuffix: "to add a traveler",
};
