/** Pending-approval screen shown after onboarding while a user's account is
 * still PENDING (`components/PendingApprovalGate.tsx`). Mirrors the web
 * PendingApprovalScreen in `artifacts/expense-tracker/src/App.tsx`. */
export const pendingLo = {
  title: "ລໍຖ້າການອະນຸມັດ",
  subtitle: "ໂປຣໄຟລ໌ຂອງທ່ານຖືກບັນທຶກແລ້ວ — ກຳລັງລໍຖ້າ Admin ອະນຸມັດ",
  statusHeading: "ບັນຊີຂອງທ່ານຢູ່ໃນສະຖານະ PENDING",
  nameLabel: "ຊື່:",
  deptLabel: "ພະແນກ:",
  instructions: 'ເມື່ອ Admin ອະນຸມັດແລ້ວ ກົດ "ກວດສອບສະຖານະ" ເພື່ອເຂົ້າໃຊ້ງານ',
  checkStatus: "ກວດສອບສະຖານະ",
  signOut: "ອອກຈາກລະບົບ",
};

export type PendingStrings = typeof pendingLo;

export const pendingEn: PendingStrings = {
  title: "Awaiting approval",
  subtitle: "Your profile has been saved — waiting for an Admin to approve it",
  statusHeading: "Your account is PENDING",
  nameLabel: "Name:",
  deptLabel: "Department:",
  instructions: 'Once an Admin approves you, tap "Check status" to start using the app',
  checkStatus: "Check status",
  signOut: "Sign out",
};

/** Backward-compatible default export (Lao). */
export const pending = pendingLo;
