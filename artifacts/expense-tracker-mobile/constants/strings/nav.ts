/** Navigation labels: bottom tab titles and stack header titles. */
export const navLo = {
  tabTrips: "ການເດີນທາງ",
  tabPending: "ລໍຖ້າ",
  tabProfile: "ໂປຣໄຟລ໌",
  tripNew: "ການເດີນທາງໃໝ່",
  exchangeLog: "ບັນທຶກແລກເງິນ",
  summary: "ສະຫຼຸບ",
  batchExport: "ສົ່ງອອກລວມ",
  externalNew: "ສ້າງການເດີນທາງໃໝ່",
};

export type NavStrings = typeof navLo;

export const navEn: NavStrings = {
  tabTrips: "Trips",
  tabPending: "Pending",
  tabProfile: "Profile",
  tripNew: "New trip",
  exchangeLog: "Exchange log",
  summary: "Summary",
  batchExport: "Batch export",
  externalNew: "Create a new trip",
};

/** Backward-compatible default export (Lao). */
export const nav = navLo;
