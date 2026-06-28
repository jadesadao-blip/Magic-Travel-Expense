/**
 * Trip status badge labels + role labels + payment methods + filter tabs.
 * Two badge label sets exist by design: `statusBadge` (trip-detail wording)
 * and `cardStatus` (list/dashboard card wording) — they differ for APPROVED
 * and REJECTED ("ລໍຖ້າສະສາງ" vs "ອະນຸມັດແລ້ວ", "ຕ້ອງແກ້ໄຂ" vs "ຕີກັບ").
 */
export const statusLo = {
  // Trip detail badge wording
  badge: {
    DRAFT: "ຮ່າງ",
    ACTIVE: "ກຳລັງເດີນທາງ",
    SUBMITTED: "ລໍຖ້າອະນຸມັດ",
    APPROVED: "ລໍຖ້າສະສາງ",
    CLEARED: "ສະສາງສຳເລັດ",
    REJECTED: "ຕ້ອງແກ້ໄຂ",
  } as Record<string, string>,
  // Short list-filter / card wording
  filterTabs: {
    all: "ທັງໝົດ",
    active: "ກຳລັງໄປ",
    submitted: "ລໍຖ້າ",
    approved: "ອະນຸມັດ",
    cleared: "ສຳເລັດ",
  },
  roles: {
    EMPLOYEE: "ພະນັກງານ",
    MANAGER: "ຜູ້ຈັດການ",
    PRESIDENT: "ປະທານ",
    FINANCE: "ການເງິນ",
    ADMIN: "Admin",
    SUPER_ADMIN: "ຜູ້ດູແລສູງສຸດ",
  } as Record<string, string>,
  payment: {
    CASH: "ເງິນສົດ",
    BANK_TRANSFER: "ໂອນທະນາຄານ",
    SALARY_DEDUCTION: "ຫັກເງິນເດືອນ",
  } as Record<string, string>,
  balanceType: {
    REFUND: "ສົ່ງເງິນຄືນບໍລິສັດ",
    REIMBURSE: "ບໍລິສັດຈ່າຍຄືນໃຫ້",
    EVEN: "ພໍດີ",
  } as Record<string, string>,
};
export type StatusStrings = typeof statusLo;
export const statusEn: StatusStrings = {
  badge: {
    DRAFT: "Draft",
    ACTIVE: "Travelling",
    SUBMITTED: "Pending approval",
    APPROVED: "Awaiting settlement",
    CLEARED: "Settled",
    REJECTED: "Needs revision",
  },
  filterTabs: {
    all: "All",
    active: "Active",
    submitted: "Pending",
    approved: "Approved",
    cleared: "Settled",
  },
  roles: {
    EMPLOYEE: "Employee",
    MANAGER: "Manager",
    PRESIDENT: "President",
    FINANCE: "Finance",
    ADMIN: "Admin",
    SUPER_ADMIN: "Super Admin",
  },
  payment: {
    CASH: "Cash",
    BANK_TRANSFER: "Bank transfer",
    SALARY_DEDUCTION: "Salary deduction",
  },
  balanceType: {
    REFUND: "Refund to company",
    REIMBURSE: "Company reimburses",
    EVEN: "Even",
  },
};
