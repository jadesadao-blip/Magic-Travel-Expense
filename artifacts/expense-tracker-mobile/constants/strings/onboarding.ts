/** Onboarding gate shown to new users with an incomplete profile
 * (`components/OnboardingGate.tsx`). Mirrors the web onboarding page. */
export const onboardingLo = {
  title: "ຕັ້ງຄ່າໂປຣໄຟລ໌",
  subtitle: "ກະລຸນາຕື່ມຂໍ້ມູນຂອງທ່ານກ່ອນເລີ່ມໃຊ້ງານ",
  fullNameLabel: "ຊື່ ແລະ ນາມສະກຸນ",
  fullNamePlaceholder: "ຊື່ເຕັມ",
  departmentLabel: "ພະແນກ",
  saveAndContinue: "ບັນທຶກ ແລະ ສືບຕໍ່",
  nameRequired: "ກະລຸນາປ້ອນຊື່",
  departmentRequired: "ກະລຸນາເລືອກພະແນກ",
  saveFailed: "ບັນທຶກບໍ່ສຳເລັດ ກະລຸນາລອງໃໝ່",
};

export type OnboardingStrings = typeof onboardingLo;

export const onboardingEn: OnboardingStrings = {
  title: "Set up your profile",
  subtitle: "Please complete your details before you start",
  fullNameLabel: "Full name",
  fullNamePlaceholder: "Full name",
  departmentLabel: "Department",
  saveAndContinue: "Save and continue",
  nameRequired: "Please enter your name",
  departmentRequired: "Please select a department",
  saveFailed: "Could not save, please try again",
};

/** Backward-compatible default export (Lao). */
export const onboarding = onboardingLo;
