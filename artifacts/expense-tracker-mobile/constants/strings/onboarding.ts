/** Onboarding gate shown to new users with an incomplete profile
 * (`components/OnboardingGate.tsx`). Mirrors the web onboarding page. */
export const onboardingLo = {
  accountTypeTitle: "ເລືອກປະເພດບັນຊີ",
  accountTypeSubtitle: "ທ່ານເປັນພະນັກງານບໍລິສັດ ຫຼື ບຸກຄົນພາຍນອກ?",
  employeeOption: "ພະນັກງານ / Employee",
  employeeOptionDesc: "ພະນັກງານຂອງບໍລິສັດ — ໃຊ້ລະບົບເບີກຈ່າຍການເດີນທາງ",
  externalOption: "ບຸກຄົນພາຍນອກ / Personal",
  externalOptionDesc: "ຜູ້ໃຊ້ທົ່ວໄປ — ວາງແຜນກິດຈະກຳ ແລະ ບັນທຶກຄ່າໃຊ້ຈ່າຍເອງ",
  backToAccountType: "ກັບຄືນ",
  title: "ຕັ້ງຄ່າໂປຣໄຟລ໌",
  subtitle: "ກະລຸນາຕື່ມຂໍ້ມູນຂອງທ່ານກ່ອນເລີ່ມໃຊ້ງານ",
  fullNameLabel: "ຊື່ ແລະ ນາມສະກຸນ",
  fullNamePlaceholder: "ຊື່ເຕັມ",
  departmentLabel: "ພະແນກ",
  saveAndContinue: "ບັນທຶກ ແລະ ສືບຕໍ່",
  nameRequired: "ກະລຸນາປ້ອນຊື່",
  departmentRequired: "ກະລຸນາເລືອກພະແນກ",
  saveFailed: "ບັນທຶກບໍ່ສຳເລັດ ກະລຸນາລອງໃໝ່",
  saveFailedTitle: "ບັນທຶກບໍ່ສຳເລັດ",
  saveFailedNetwork: "ການເຊື່ອມຕໍ່ລົ້ມເຫລວ — ກວດສອບ internet ຂອງທ່ານ ແລ້ວກົດ “ບັນທຶກ” ອີກຄັ້ງ. ຂໍ້ມູນທີ່ທ່ານປ້ອນຍັງຄົງຢູ່.",
  saveFailedServer: "ເຊີບເວີມີບັນຫາ ກະລຸນາລອງໃໝ່ໃນອີກບໍ່ດົນ. ຂໍ້ມູນທີ່ທ່ານປ້ອນຍັງຄົງຢູ່.",
};

export type OnboardingStrings = typeof onboardingLo;

export const onboardingEn: OnboardingStrings = {
  accountTypeTitle: "Choose your account type",
  accountTypeSubtitle: "Are you a company employee or a personal user?",
  employeeOption: "Employee / ພະນັກງານ",
  employeeOptionDesc: "Company employee — uses the travel expense system",
  externalOption: "Personal / ບຸກຄົນພາຍນອກ",
  externalOptionDesc: "Personal user — plan activities and record your own expenses",
  backToAccountType: "Back",
  title: "Set up your profile",
  subtitle: "Please complete your details before you start",
  fullNameLabel: "Full name",
  fullNamePlaceholder: "Full name",
  departmentLabel: "Department",
  saveAndContinue: "Save and continue",
  nameRequired: "Please enter your name",
  departmentRequired: "Please select a department",
  saveFailed: "Could not save, please try again",
  saveFailedTitle: "Couldn’t save",
  saveFailedNetwork:
    "Connection failed — check your internet and press “Save” again. What you typed is still here.",
  saveFailedServer:
    "The server had a problem — please try again in a moment. What you typed is still here.",
};

/** Backward-compatible default export (Lao). */
export const onboarding = onboardingLo;
