/**
 * Centralised catalog of every user-facing error / status message returned by
 * the API server.
 *
 * WHY THIS FILE EXISTS
 * ────────────────────
 * API error strings are displayed in the mobile app.  Before this catalog
 * existed, messages were inlined as bare Lao strings scattered across route
 * handlers.  A developer could add a new error without providing an English
 * variant and nothing would flag it.
 *
 * This file is the single source of truth.  Every entry is a `{ lo, en }`
 * pair.  The structural test `tests/messages-catalog.test.ts` imports this
 * module and asserts that:
 *   1. every exported constant is an object (not a bare string)
 *   2. both `lo` and `en` are non-empty strings
 *   3. `lo` and `en` are different (i.e. the message was actually translated)
 *
 * HOW TO ADD A NEW MESSAGE
 * ────────────────────────
 *   1. Add a new `export const` entry below with both `lo` and `en` text.
 *   2. Import and use it in the relevant route handler instead of an inline
 *      string literal.
 *   3. The catalog test will automatically cover it on the next run.
 *
 * Messages that are fully dynamic (interpolated at call-site) are excluded;
 * only fixed strings belong here.
 */

export type ApiMessage = { lo: string; en: string };

// ── Generic ──────────────────────────────────────────────────────────────────

export const MSG_RECORD_NOT_FOUND: ApiMessage = {
  lo: "ບໍ່ພົບຂໍ້ມູນ",
  en: "Record not found",
};

export const MSG_INVALID_DATA: ApiMessage = {
  lo: "ຂໍ້ມູນບໍ່ຖືກຕ້ອງ",
  en: "Invalid data",
};

export const MSG_CONCURRENT_REQUEST: ApiMessage = {
  lo: "ມີຄຳຂໍກ່ອນໜ້ານີ້ກຳລັງດຳເນີນຢູ່ — concurrent request rejected",
  en: "A prior request is still in progress — concurrent request rejected",
};

// ── Trips ─────────────────────────────────────────────────────────────────────

export const MSG_TRIP_OWNER_ONLY: ApiMessage = {
  lo: "Forbidden: ສະເພາະເຈົ້າຂອງການເດີນທາງເທົ່ານັ້ນ",
  en: "Forbidden: only the trip owner can perform this action",
};

export const MSG_REJECTION_REASON_REQUIRED: ApiMessage = {
  lo: "ຕ້ອງໃສ່ເຫດຜົນໃນການຕີກັບ",
  en: "A rejection reason is required",
};

export const MSG_TRIP_NOT_FOUND: ApiMessage = {
  lo: "ບໍ່ພົບການເດີນທາງ",
  en: "Trip not found",
};

export const MSG_TRIP_NOT_FOUND_OR_NOT_DELETED: ApiMessage = {
  lo: "ບໍ່ພົບການເດີນທາງ ຫຼື ຍັງບໍ່ໄດ້ຖືກລຶບ",
  en: "Trip not found or not yet deleted",
};

export const MSG_TRIP_LOCKED: ApiMessage = {
  lo: "ບໍ່ສາມາດແກ້ໄຂແຜນໄດ້: ການເດີນທາງຖືກລັອກແລ້ວ",
  en: "Cannot edit budget: trip is locked",
};

export const MSG_TRIP_STATUS_TRANSITION_FORBIDDEN: ApiMessage = {
  lo: "ບໍ່ອະນຸຍາດການປ່ຽນສະຖານະນີ້",
  en: "This status transition is not allowed",
};

export const MSG_TRIP_MUST_BE_ACTIVE_FOR_EXCHANGE: ApiMessage = {
  lo: "ການເດີນທາງຕ້ອງຢູ່ໃນສະຖານະ ACTIVE ເພື່ອບັນທຶກການແລກປ່ຽນ",
  en: "Trip must be ACTIVE to record exchange rates",
};

export const MSG_TRIP_MUST_BE_ACTIVE_OR_DRAFT_TO_EDIT: ApiMessage = {
  lo: "ການເດີນທາງຕ້ອງຢູ່ໃນສະຖານະ ACTIVE ຫຼື DRAFT ເພື່ອແກ້ໄຂ",
  en: "Trip must be ACTIVE or DRAFT to edit",
};

export const MSG_TRIP_MUST_BE_ACTIVE_OR_DRAFT_TO_DELETE: ApiMessage = {
  lo: "ການເດີນທາງຕ້ອງຢູ່ໃນສະຖານະ ACTIVE ຫຼື DRAFT ເພື່ອລຶບ",
  en: "Trip must be ACTIVE or DRAFT to delete",
};

// ── Settlement ────────────────────────────────────────────────────────────────

export const MSG_SETTLEMENT_NOT_FOUND: ApiMessage = {
  lo: "ບໍ່ພົບຂໍ້ມູນການຊໍາລະ",
  en: "Settlement record not found",
};

export const MSG_SETTLEMENT_ALREADY_RECORDED: ApiMessage = {
  lo: "ການຊໍາລະນີ້ຖືກບັນທຶກແລ້ວ — ກະລຸນາໂຫຼດໜ້າໃໝ່",
  en: "This settlement has already been recorded — please reload",
};

export const MSG_PAYMENT_METHOD_REQUIRED: ApiMessage = {
  lo: "ກະລຸນາເລືອກວິທີການຈ່າຍເງິນ",
  en: "Please select a payment method",
};

export const MSG_BANK_REFERENCE_REQUIRED: ApiMessage = {
  lo: "ກະລຸນາໃສ່ເລກອ້າງອີງທະນາຄານ",
  en: "Please enter a bank reference number",
};

export const MSG_SALARY_DEDUCTION_REMARK_REQUIRED: ApiMessage = {
  lo: "ກະລຸນາໃສ່ໝາຍເຫດການຫັກເງິນເດືອນ",
  en: "Please enter a salary deduction remark",
};

export const MSG_BANK_REFERENCE_OR_PAYMENT_REMARK_REQUIRED: ApiMessage = {
  lo: "ກະລຸນາໃສ່ເລກອ້າງອີງທະນາຄານ ຫຼື ໝາຍເຫດການຈ່າຍເງິນ",
  en: "Please enter a bank reference number or payment remark",
};

// ── Expenses ──────────────────────────────────────────────────────────────────

export const MSG_INVALID_CATEGORY_ID: ApiMessage = {
  lo: "categoryId ບໍ່ຖືກຕ້ອງ ຫຼື ບໍ່ຂຶ້ນກັບທຣິບນີ້",
  en: "categoryId is invalid or does not belong to this trip",
};

export const MSG_PER_DIEM_AUTO_MANAGED: ApiMessage = {
  lo: "ອັດຕາກິນຖືກສ້າງໂດຍອັດຕະໂນມັດຈາກແຜນງົບ",
  en: "Per-diem is auto-managed from the trip budget plan",
};

export const MSG_PER_DIEM_AUTO_DELETE_FORBIDDEN: ApiMessage = {
  lo: "ອັດຕາກິນອັດຕະໂນມັດ — ສະເພາະ Finance/Admin ສາມາດລຶບໄດ້",
  en: "Auto-generated per-diem — only Finance/Admin may delete it",
};

export const MSG_EXPENSE_NOT_FOUND: ApiMessage = {
  lo: "ບໍ່ພົບລາຍຈ່າຍ",
  en: "Expense not found",
};

export const MSG_EXPENSE_NOT_FOUND_OR_NOT_DELETED: ApiMessage = {
  lo: "ບໍ່ພົບລາຍຈ່າຍ ຫຼື ຍັງບໍ່ໄດ້ຖືກລຶບ",
  en: "Expense not found or not yet deleted",
};

export const MSG_EXPENSE_ALREADY_SAVED: ApiMessage = {
  lo: "ລາຍຈ່າຍນີ້ຖືກບັນທຶກແລ້ວ — ກະລຸນາໂຫຼດໜ້າໃໝ່",
  en: "This expense has already been saved — please reload",
};

export const MSG_EXPENSE_EDIT_OWN_ONLY: ApiMessage = {
  lo: "ທ່ານ ສາມາດແກ້ໄຂ ສະເພາະ ລາຍຈ່າຍ ທີ່ທ່ານ ໄດ້ບັນທຶກ ເທົ່ານັ້ນ",
  en: "You can only edit expenses that you recorded",
};

export const MSG_EXPENSE_DELETE_OWN_ONLY: ApiMessage = {
  lo: "ທ່ານ ສາມາດລຶບ ສະເພາະ ລາຍຈ່າຍ ທີ່ທ່ານ ໄດ້ບັນທຶກ ເທົ່ານັ້ນ",
  en: "You can only delete expenses that you recorded",
};

export const MSG_NO_BILL_REMARK_REQUIRED: ApiMessage = {
  lo: "ກະລຸນາໃສ່ໝາຍເຫດສຳລັບລາຍການທີ່ບໍ່ມີໃບບິນ",
  en: "Please enter a remark for no-bill expenses",
};

// ── Advance Cash ──────────────────────────────────────────────────────────────

export const MSG_ADVANCE_CASH_ACTIVE_OR_APPROVED_ONLY: ApiMessage = {
  lo: "ສາມາດເພີ່ມເງິນລ່ວງໜ້າໄດ້ສະເພາະການເດີນທາງທີ່ ACTIVE ຫຼື APPROVED ເທົ່ານັ້ນ",
  en: "Advance cash can only be added for ACTIVE or APPROVED trips",
};

export const MSG_ADVANCE_CASH_ALREADY_SAVED: ApiMessage = {
  lo: "ລາຍການນີ້ຖືກບັນທຶກແລ້ວ — ກະລຸນາໂຫຼດໜ້າໃໝ່",
  en: "This record has already been saved — please reload",
};

export const MSG_LINE_ITEM_NOT_FOUND: ApiMessage = {
  lo: "ບໍ່ພົບລາຍການ",
  en: "Record not found",
};

// ── Categories ────────────────────────────────────────────────────────────────

export const MSG_BUDGET_CATEGORY_NOT_FOUND: ApiMessage = {
  lo: "ບໍ່ພົບໝວດງົບປະມານ",
  en: "Budget category not found",
};

export const MSG_MASTER_CATEGORY_NOT_FOUND: ApiMessage = {
  lo: "ບໍ່ພົບໝວດໝູ່",
  en: "Category not found",
};

// ── Per Diem ──────────────────────────────────────────────────────────────────

export const MSG_PER_DIEM_CLOSED_TRIP: ApiMessage = {
  lo: "ບໍ່ສາມາດສ້າງຂໍ້ມູນ per diem ສຳລັບການເດີນທາງທີ່ປິດແລ້ວ",
  en: "Cannot create per-diem data for a closed trip",
};

// ── AI / Receipts ─────────────────────────────────────────────────────────────

export const MSG_RECEIPT_READ_FAILED: ApiMessage = {
  lo: "ບໍ່ສາມາດອ່ານໃບບິນໄດ້",
  en: "Unable to read receipt",
};

// ── Users ─────────────────────────────────────────────────────────────────────

export const MSG_USER_NOT_FOUND: ApiMessage = {
  lo: "ບໍ່ພົບຜູ້ໃຊ້",
  en: "User not found",
};

export const MSG_PASSWORD_TOO_SHORT: ApiMessage = {
  lo: "ລະຫັດຜ່ານຕ້ອງມີຢ່າງໜ້ອຍ 8 ຕົວອັກສອນ",
  en: "Password must be at least 8 characters",
};

export const MSG_PASSWORD_REJECTED: ApiMessage = {
  lo: "ລະຫັດຜ່ານນີ້ຖືກປະຕິເສດ (ອ່ອນເກີນໄປ ຫຼື ມີໃນ breach list)",
  en: "Password rejected (too weak or found in a breach list)",
};

export const MSG_ACCOUNT_CREATION_FAILED: ApiMessage = {
  lo: "ສ້າງ account ບໍ່ສຳເລັດ",
  en: "Account creation failed",
};

export const MSG_EMAIL_ALREADY_EXISTS: ApiMessage = {
  lo: "ອີເມວນີ້ມີຢູ່ໃນລະບົບແລ້ວ",
  en: "This email already exists in the system",
};

export const MSG_EMAIL_ALREADY_EXISTS_IN_CLERK: ApiMessage = {
  lo: "ອີເມວນີ້ມີຢູ່ໃນ Clerk ແລ້ວ",
  en: "This email already exists in Clerk",
};

export const MSG_CANNOT_CREATE_ROLE: ApiMessage = {
  lo: "ທ່ານບໍ່ມີສິດສ້າງຜູ້ໃຊ້ບົດບາດນີ້",
  en: "You do not have permission to create a user with this role",
};

export const MSG_CANNOT_ASSIGN_ROLE: ApiMessage = {
  lo: "ທ່ານບໍ່ມີສິດມອບໝາຍບົດບາດນີ້",
  en: "You do not have permission to assign this role",
};

export const MSG_CANNOT_CHANGE_LAST_ADMIN: ApiMessage = {
  lo: "ບໍ່ສາມາດປ່ຽນ Admin ຄົນສຸດທ້າຍໄດ້",
  en: "Cannot change the last Admin",
};

export const MSG_CANNOT_DEACTIVATE_LAST_ADMIN: ApiMessage = {
  lo: "ບໍ່ສາມາດປິດໃຊ້ງານ Admin ຄົນສຸດທ້າຍໄດ້",
  en: "Cannot deactivate the last Admin",
};

export const MSG_CANNOT_DELETE_OWN_ACCOUNT: ApiMessage = {
  lo: "ທ່ານບໍ່ສາມາດລຶບບັນຊີຕົນເອງໄດ້",
  en: "You cannot delete your own account",
};

// ── Collaborators ─────────────────────────────────────────────────────────────

export const MSG_COLLABORATOR_ALREADY_EXISTS: ApiMessage = {
  lo: "ຜູ້ໃຊ້ນີ້ ເປັນ collaborator ຢູ່ແລ້ວ",
  en: "This user is already a collaborator",
};

export const MSG_COLLABORATOR_NOT_FOUND: ApiMessage = {
  lo: "ບໍ່ພົບ collaborator",
  en: "Collaborator not found",
};

export const MSG_CANNOT_CHANGE_OWNER_ROLE: ApiMessage = {
  lo: "ບໍ່ສາມາດປ່ຽນ role ຂອງ OWNER",
  en: "Cannot change the OWNER's role",
};

export const MSG_CANNOT_REMOVE_SELF_AS_OWNER: ApiMessage = {
  lo: "ບໍ່ສາມາດລຶບຕົວທ່ານເອງ (OWNER) ອອກໄດ້",
  en: "Cannot remove yourself as OWNER",
};

export const MSG_CANNOT_REMOVE_OWNER: ApiMessage = {
  lo: "ບໍ່ສາມາດລຶບ OWNER ອອກໄດ້",
  en: "Cannot remove the OWNER",
};

// ── Role / Access ─────────────────────────────────────────────────────────────

export const MSG_ADMIN_ONLY: ApiMessage = {
  lo: "Admin ເທົ່ານັ້ນ",
  en: "Admin access required",
};

export const MSG_SUPER_ADMIN_ONLY: ApiMessage = {
  lo: "Super Admin ເທົ່ານັ້ນ",
  en: "Super Admin access required",
};

export const MSG_REQUIRE_ADMIN_ROLE: ApiMessage = {
  lo: "ຕ້ອງການສິດ ADMIN ຂຶ້ນໄປ",
  en: "ADMIN role or higher is required",
};

export const MSG_REQUIRE_SUPER_ADMIN_ROLE: ApiMessage = {
  lo: "ຕ້ອງການສິດ SUPER_ADMIN ເທົ່ານັ້ນ",
  en: "SUPER_ADMIN role is required",
};

export const MSG_REQUIRE_MANAGER_OR_ADMIN: ApiMessage = {
  lo: "ຕ້ອງການສິດ Manager ຫຼື Admin",
  en: "Manager or Admin role is required",
};

export const MSG_REQUIRE_MANAGER_OR_FINANCE: ApiMessage = {
  lo: "ຕ້ອງການສິດ Manager ຫຼື Finance",
  en: "Manager or Finance role is required",
};

export const MSG_TRIP_IDS_REQUIRED: ApiMessage = {
  lo: "tripIds ຕ້ອງເປັນ array ຂອງ integer ທີ່ບໍ່ຫວ່າງ",
  en: "tripIds must be a non-empty array of integers",
};

export const MSG_PASSWORD_MIN_LENGTH: ApiMessage = {
  lo: "ລະຫັດຜ່ານຕ້ອງມີຢ່າງໜ້ອຍ 8 ຕົວອັກສອນ",
  en: "Password must be at least 8 characters",
};

export const MSG_MUST_BE_OWNER: ApiMessage = {
  lo: "Forbidden: ຕ້ອງເປັນ OWNER",
  en: "Forbidden: must be the OWNER",
};

export const MSG_COLLABORATOR_PARAMS_REQUIRED: ApiMessage = {
  lo: "userId ແລະ role (EDITOR|VIEWER) ຕ້ອງໃສ່",
  en: "userId and role (EDITOR|VIEWER) are required",
};

export const MSG_EXCHANGE_SAME_CURRENCY: ApiMessage = {
  lo: "fromCurrency ແລະ toCurrency ຕ້ອງຕ່າງກັນ",
  en: "fromCurrency and toCurrency must differ",
};

export const MSG_EXCHANGE_AMOUNT_OUT_OF_RANGE: ApiMessage = {
  lo: "toAmount ຕ້ອງຢູ່ໃນຂອບ ±2% ຂອງ fromAmount × exchangeRate",
  en: "toAmount must be within ±2% of fromAmount × exchangeRate",
};

export const MSG_COLLABORATOR_ROLE_INVALID: ApiMessage = {
  lo: "role ຕ້ອງເປັນ EDITOR ຫຼື VIEWER",
  en: "role must be EDITOR or VIEWER",
};

// ── Status-locked action prefixes (append status enum after .lo) ───────────────

export const MSG_EXPENSE_LOCKED_ADD: ApiMessage = {
  lo: "ບໍ່ສາມາດເພີ່ມລາຍຈ່າຍໄດ້: ທຣິບຢູ່ໃນຂັ້ນຕອນ",
  en: "Cannot add expense: trip is in status",
};

export const MSG_EXPENSE_LOCKED_EDIT: ApiMessage = {
  lo: "ບໍ່ສາມາດແກ້ໄຂໄດ້: ທຣິບຢູ່ໃນຂັ້ນຕອນ",
  en: "Cannot edit: trip is in status",
};

export const MSG_EXPENSE_LOCKED_DELETE: ApiMessage = {
  lo: "ບໍ່ສາມາດລຶບໄດ້: ທຣິບຢູ່ໃນຂັ້ນຕອນ",
  en: "Cannot delete: trip is in status",
};

// ── Notification titles (in-app push/toast) ───────────────────────────────────

export const MSG_NOTIF_TRIP_SUBMITTED: ApiMessage = {
  lo: "ການເດີນທາງຖືກສົ່ງສໍາລັບການອະນຸມັດ",
  en: "Trip submitted for approval",
};

export const MSG_NOTIF_TRIP_RESUBMITTED: ApiMessage = {
  lo: "ການເດີນທາງຖືກສົ່ງຄືນ",
  en: "Trip resubmitted",
};

export const MSG_NOTIF_TRIP_APPROVED: ApiMessage = {
  lo: "ການເດີນທາງໄດ້ຮັບການອະນຸມັດ",
  en: "Trip approved",
};

export const MSG_NOTIF_TRIP_REJECTED: ApiMessage = {
  lo: "ການເດີນທາງຖືກປະຕິເສດ",
  en: "Trip rejected",
};

export const MSG_NOTIF_TRIP_CLEARED: ApiMessage = {
  lo: "ການເດີນທາງໄດ້ຮັບການຈ່າຍເງິນ",
  en: "Trip payment cleared",
};

// ── Admin ─────────────────────────────────────────────────────────────────────

export const MSG_INVALID_EMAIL_ADDRESS: ApiMessage = {
  lo: "ກະລຸນາລະບຸທີ່ຢູ່ອີເມວທີ່ຖືກຕ້ອງ",
  en: "Please enter a valid email address",
};

export const MSG_EMAIL_SEND_FAILED: ApiMessage = {
  lo: "ບໍ່ສາມາດສົ່ງອີເມວໄດ້ — ກວດສອບ RESEND_API_KEY ຫຼື ບັນທຶກຂອງ server",
  en: "Failed to send email — check RESEND_API_KEY or server logs",
};
