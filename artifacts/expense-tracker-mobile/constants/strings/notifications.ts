export const notificationsLo = {
  title: "ການແຈ້ງເຕືອນ",
  empty: "ຍັງບໍ່ມີການແຈ້ງເຕືອນ",
  unreadCount: (n: number) => `${n} ຍັງບໍ່ໄດ້ອ່ານ`,
  markAllRead: "ໝາຍວ່າອ່ານທັງໝົດແລ້ວ",
  loading: "ກຳລັງໂຫຼດ...",
  justNow: "ຫາກໍ່ນີ້",
  minutesAgo: (m: number) => `${m} ນາທີກ່ອນ`,
  hoursAgo: (h: number) => `${h} ຊົ່ວໂມງກ່ອນ`,
  daysAgo: (d: number) => `${d} ມື້ກ່ອນ`,
  close: "ປິດ",
};

export type NotificationsStrings = typeof notificationsLo;

export const notificationsEn: NotificationsStrings = {
  title: "Notifications",
  empty: "No notifications yet",
  unreadCount: (n: number) => `${n} unread`,
  markAllRead: "Mark all as read",
  loading: "Loading...",
  justNow: "Just now",
  minutesAgo: (m: number) => `${m} min ago`,
  hoursAgo: (h: number) => `${h} hr ago`,
  daysAgo: (d: number) => `${d} d ago`,
  close: "Close",
};

export const notifications = notificationsLo;
