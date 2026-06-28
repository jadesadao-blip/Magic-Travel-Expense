/** App shell copy: Clerk auth screens, pending-approval, landing redirect. */
export const appLo = {
  clerk: {
    signInTitle: "ຍິນດີຕ້ອນຮັບກັບມາ",
    signInSubtitle: "ເຂົ້າສູ່ລະບົບເພື່ອຈັດການຄ່າໃຊ້ຈ່າຍ",
    signUpTitle: "ສ້າງບັນຊີໃໝ່",
    signUpSubtitle: "ເລີ່ມຕົ້ນບັນທຶກຄ່າໃຊ້ຈ່າຍຂອງທ່ານ",
  },
  pending: {
    title: "ລໍຖ້າການອະນຸມັດ",
    subtitle: "ໂປຣໄຟລ໌ຂອງທ່ານຖືກບັນທຶກແລ້ວ — ກຳລັງລໍຖ້າ Admin ອະນຸມັດ",
    statusHeading: "ບັນຊີຂອງທ່ານຢູ່ໃນສະຖານະ PENDING",
    nameLabel: "ຊື່:",
    deptLabel: "ພະແນກ:",
    instructions: 'ເມື່ອ Admin ອະນຸມັດແລ້ວ ກົດ "ກວດສອບສະຖານະ" ຫຼື ໂຫຼດໜ້າໃໝ່ ເພື່ອເຂົ້າໃຊ້ງານ',
    checkStatus: "ກວດສອບສະຖານະ",
    signOut: "ອອກຈາກລະບົບ",
  },
  landing: {
    tagline: "ແອັບບັນທຶກຄ່າໃຊ້ຈ່າຍການເດີນທາງທີ່ໄວ້ໃຈໄດ້. ບັນທຶກທຸກລາຍຈ່າຍຢ່າງຊັດເຈນ ແລະ ງ່າຍດາຍ.",
    signIn: "ເຂົ້າສູ່ລະບົບ (Sign In)",
  },
};
export type AppStrings = typeof appLo;
export const appEn: AppStrings = {
  clerk: {
    signInTitle: "Welcome back",
    signInSubtitle: "Sign in to manage your expenses",
    signUpTitle: "Create an account",
    signUpSubtitle: "Start tracking your expenses",
  },
  pending: {
    title: "Awaiting approval",
    subtitle: "Your profile has been saved — waiting for an Admin to approve it",
    statusHeading: "Your account is PENDING",
    nameLabel: "Name:",
    deptLabel: "Department:",
    instructions: 'Once an Admin approves you, tap "Check status" or reload the page to start using the app',
    checkStatus: "Check status",
    signOut: "Sign out",
  },
  landing: {
    tagline: "A reliable travel expense tracker. Record every expense clearly and easily.",
    signIn: "Sign In",
  },
};
