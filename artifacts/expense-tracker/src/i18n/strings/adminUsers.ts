/** adminUsers UI copy. Filled by i18n conversion. */
export const adminUsersLo = {
  // Gender labels & titles
  genderMale: "ທ້າວ (Mr)",
  genderFemale: "ນາງ (Ms)",
  genderUnspecified: "ບໍ່ລະບຸ",
  titleMale: "ທ້າວ",
  titleFemale: "ນາງ",

  // Page header
  title: "ລາຍຊື່ຜູ້ໃຊ້",
  subtitle: "ຈັດການບົດບາດ ແລະ ລະດັບພະນັກງານ",
  createUser: "ສ້າງຜູ້ໃຊ້",

  // Access denied
  noAccess: "ບໍ່ມີສິດເຂົ້າເຖິງ",
  adminOnly: "ໜ້ານີ້ສຳລັບ Admin ເທົ່ານັ້ນ",

  // Table headers
  colCode: "ລະຫັດ",
  colName: "ຊື່",
  colEmail: "ອີເມວ",
  colRole: "ບົດບາດ",
  colLevel: "ລະດັບ",
  noUsers: "ຍັງບໍ່ມີຜູ້ໃຊ້",

  // Row controls
  noLevel: "— ບໍ່ມີ —",
  editUserTitle: "ແກ້ໄຂຂໍ້ມູນຜູ້ໃຊ້",
  approveUserTitle: "ອະນຸມັດຜູ້ໃຊ້",
  approve: "ອະນຸມັດ",
  deactivateUserTitle: "ປິດໃຊ້ງານຜູ້ໃຊ້",

  // Deactivate dialog
  confirmDeactivateTitle: "ຢືນຢັນການປິດໃຊ້ງານ",
  deactivatePrompt: "ທ່ານຕ້ອງການປິດໃຊ້ງານບັນຊີ",
  deactivateSuffix: "ບໍ? ຂໍ້ມູນການເດີນທາງຈະຖືກເກັບໄວ້ ແຕ່ຜູ້ໃຊ້ຈະບໍ່ສາມາດເຂົ້າລະບົບໄດ້.",
  deactivating: "ກຳລັງດຳເນີນການ...",
  deactivate: "ປິດໃຊ້ງານ",

  // Create dialog
  createTitle: "ສ້າງຜູ້ໃຊ້ໃໝ່",
  emailLabel: "ອີເມວ *",
  passwordLabel: "ລະຫັດຜ່ານ *",
  passwordHint: "(ຢ່າງໜ້ອຍ 8 ຕົວ)",
  passwordPlaceholder: "ຢ່າງໜ້ອຍ 8 ຕົວອັກສອນ",
  prefixLabel: "ຄຳນຳໜ້າ",
  firstNameLabel: "ຊື່ *",
  firstNamePlaceholder: "ຊື່",
  lastNameLabel: "ນາມສະກຸນ",
  lastNamePlaceholder: "ນາມສະກຸນ",
  nickNameLabel: "ຊື່ຫຼິ້ນ",
  nickNamePlaceholder: "ຊື່ຫຼິ້ນ (ທາງເລືອກ)",
  roleLabel: "ບົດບາດ *",
  deptLabel: "ພະແນກ",
  selectDept: "— ເລືອກພະແນກ —",
  levelLabel: "ລະດັບ",
  externalDept: "ບຸກຄົນພາຍນອກ",
  externalBadge: "ບຸກຄົນພາຍນອກ / Personal",
  noLevelExternal: "— ບໍ່ມີ (ບຸກຄົນພາຍນອກ) —",
  createInfo: "ຜູ້ໃຊ້ສາມາດ sign in ດ້ວຍ email + ລະຫັດຜ່ານນີ້ໄດ້ທັນທີ — ບໍ່ຕ້ອງລໍຖ້າ invite email.",
  creating: "ກຳລັງສ້າງ...",

  // Edit dialog
  fullNameLabel: "ຊື່ເຕັມ *",
  fullNamePlaceholder: "ຊື່ ແລະ ນາມສະກຸນ",
  positionLabel: "ຕຳແໜ່ງ",
  positionPlaceholder: "ຕຳແໜ່ງ",
  deptPlaceholder: "ພະແນກ",
  statusLabel: "ສະຖານະ",

  // Toasts
  saveUserSuccess: "ບັນທຶກຂໍ້ມູນຜູ້ໃຊ້ສຳເລັດ",
  saveFailed: "ບັນທຶກບໍ່ສຳເລັດ",
  approveSuccess: "ອະນຸມັດສຳເລັດ",
  revertPendingSuccess: "ຍ້ອນກັບ PENDING ສຳເລັດ",
  roleUpdateSuccess: "ອັບເດດບົດບາດສຳເລັດ",
  levelUpdateSuccess: "ອັບເດດລະດັບສຳເລັດ",
  deactivateSuccess: "ປິດໃຊ້ງານບັນຊີສຳເລັດ",
  deactivateFailed: "ບໍ່ສຳເລັດ",
  createSuccess: "ສ້າງບັນຊີຜູ້ໃຊ້ສຳເລັດ",
  createFailed: "ສ້າງບໍ່ສຳເລັດ",
};
export type AdminUsersStrings = typeof adminUsersLo;
export const adminUsersEn: AdminUsersStrings = {
  genderMale: "Mr",
  genderFemale: "Ms",
  genderUnspecified: "Unspecified",
  titleMale: "Mr",
  titleFemale: "Ms",

  title: "User list",
  subtitle: "Manage roles and employee levels",
  createUser: "Create user",

  noAccess: "No access",
  adminOnly: "This page is for admins only",

  colCode: "Code",
  colName: "Name",
  colEmail: "Email",
  colRole: "Role",
  colLevel: "Level",
  noUsers: "No users yet",

  noLevel: "— None —",
  editUserTitle: "Edit user",
  approveUserTitle: "Approve user",
  approve: "Approve",
  deactivateUserTitle: "Deactivate user",

  confirmDeactivateTitle: "Confirm deactivation",
  deactivatePrompt: "Do you want to deactivate the account of",
  deactivateSuffix: "? Trip data will be retained but the user will no longer be able to log in.",
  deactivating: "Processing...",
  deactivate: "Deactivate",

  createTitle: "Create new user",
  emailLabel: "Email *",
  passwordLabel: "Password *",
  passwordHint: "(at least 8 characters)",
  passwordPlaceholder: "At least 8 characters",
  prefixLabel: "Title",
  firstNameLabel: "First name *",
  firstNamePlaceholder: "First name",
  lastNameLabel: "Last name",
  lastNamePlaceholder: "Last name",
  nickNameLabel: "Nickname",
  nickNamePlaceholder: "Nickname (optional)",
  roleLabel: "Role *",
  deptLabel: "Department",
  selectDept: "— Select department —",
  levelLabel: "Level",
  externalDept: "External person",
  externalBadge: "External / Personal",
  noLevelExternal: "— None (external) —",
  createInfo: "The user can sign in immediately with this email + password — no need to wait for an invite email.",
  creating: "Creating...",

  fullNameLabel: "Full name *",
  fullNamePlaceholder: "First and last name",
  positionLabel: "Position",
  positionPlaceholder: "Position",
  deptPlaceholder: "Department",
  statusLabel: "Status",

  saveUserSuccess: "User saved successfully",
  saveFailed: "Save failed",
  approveSuccess: "Approved successfully",
  revertPendingSuccess: "Reverted to PENDING",
  roleUpdateSuccess: "Role updated",
  levelUpdateSuccess: "Level updated",
  deactivateSuccess: "Account deactivated",
  deactivateFailed: "Failed",
  createSuccess: "User account created",
  createFailed: "Create failed",
};
