/** Waiting / approvals queue screen (`app/(home)/(tabs)/waiting.tsx`). */
export const waitingLo = {
  actionLabelBoth: "ລໍຖ້າການດຳເນີນການຂອງທ່ານ",
  actionLabelSubmitted: "ລໍຖ້າການອະນຸມັດຂອງທ່ານ",
  actionLabelApproved: "ລໍຖ້າການສະສາງຂອງທ່ານ",
  actionLabelNone: "",
  noActionEmptyTitle: "ບໍ່ມີລາຍການລໍຖ້າ",
  noActionEmptySub: "ທ່ານບໍ່ມີລາຍການທີ່ຕ້ອງດຳເນີນການ",
  title: "ລໍຖ້າ",
  emptyTitle: "ບໍ່ມີລາຍການລໍຖ້າ",
  emptySub: "ທຸກລາຍການຖືກດຳເນີນການແລ້ວ",
  ctaApprove: "ກວດສອບເພື່ອອະນຸມັດ",
  ctaSettle: "ກວດສອບເພື່ອສະສາງ",
  sectionSubmitted: "ລໍຖ້າອະນຸມັດ",
  sectionApproved: "ລໍຖ້າສະສາງ",
  approve: "ອະນຸມັດ",
  reject: "ຕີກັບ",
  settle: "ສະສາງ",
};

export type WaitingStrings = typeof waitingLo;

export const waitingEn: WaitingStrings = {
  actionLabelBoth: "Awaiting your action",
  actionLabelSubmitted: "Awaiting your approval",
  actionLabelApproved: "Awaiting your clearing",
  actionLabelNone: "",
  noActionEmptyTitle: "No pending items",
  noActionEmptySub: "You have no items that need action",
  title: "Pending",
  emptyTitle: "No pending items",
  emptySub: "All items have been processed",
  ctaApprove: "Review to approve",
  ctaSettle: "Review to clear",
  sectionSubmitted: "Pending approval",
  sectionApproved: "Pending clearing",
  approve: "Approve",
  reject: "Return",
  settle: "Clear",
};

/** Backward-compatible default export (Lao). */
export const waiting = waitingLo;
