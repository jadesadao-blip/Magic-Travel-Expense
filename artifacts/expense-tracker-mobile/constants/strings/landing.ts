import { bi } from "./format";

/** Landing / sign-in screen (`app/index.tsx`). */
export const landingLo = {
  title: "Magic Travel Expense Manager",
  subtitle:
    "ແຈ້ງບັນທຶກຄ່າໃຊ້ຈ່າຍຕາມເດີນທາງທີ່ໄວ້ໃຈໄດ້. ບັນທຶກທຸກລາຍຈ່າຍຢ່າງຖ້ດເຈນ ແລະ ງ່າຍດາຍ.",
  splashTagline: "ຈັດການຄ່າໃຊ້ຈ່າຍການເດີນທາງ",
  version: "ເວີຊັນ 1.0.0",
  signIn: bi("ເລີ້ນສູ່ລະບົບ", "Sign In"),
  signInHint: `${bi(
    "ຍັງບໍ່ໄດ້ຕັ້ງຄ່າ — ຕິດຕໍ່ຜູ້ດູແລລະບົບ",
    "Not configured — contact your admin",
  )} · ${bi("ແຕະເພື່ອປິດ", "tap to dismiss")}`,
  dismissHintA11y: "Dismiss hint",
  devLabel: "DEV · ທົດສອບ ROLE",
  devSigningIn: (role: string) => `Signing in as ${role}\u2026`,
  devErrorSeed: bi(
    "ເຂົ້າສູ່ລະບົບບໍ່ສຳເລັດ — ແລ່ນ seed-test-users",
    "Login failed — run seed-test-users",
  ),
  devErrorApi: bi(
    "ເຂົ້າສູ່ລະບົບບໍ່ສຳເລັດ — ກວດສອບການເຊື່ອມຕໍ່ API",
    "Login failed — check API connection",
  ),
  devRoles: [
    { role: "EMPLOYEE", label: "EMPLOYEE", lao: "ພະນັກງານ" },
    { role: "MANAGER", label: "PRESIDENT", lao: "ປະທານ" },
    { role: "FINANCE", label: "FINANCE", lao: "ການເງິນ" },
    { role: "ADMIN", label: "ADMIN", lao: "ແອດມິນ" },
    { role: "SUPER_ADMIN", label: "SUPER_ADMIN", lao: "ສູເປີ" },
  ] as Array<{ role: string; label: string; lao: string }>,
};

export type LandingStrings = typeof landingLo;

export const landingEn: LandingStrings = {
  title: "Magic Travel Expense Manager",
  subtitle:
    "A reliable travel expense tracker. Record every expense clearly and easily.",
  splashTagline: "Manage your travel expenses",
  version: "Version 1.0.0",
  signIn: "Sign In",
  signInHint: "Not configured — contact your admin · tap to dismiss",
  dismissHintA11y: "Dismiss hint",
  devLabel: "DEV · TEST ROLE",
  devSigningIn: (role: string) => `Signing in as ${role}\u2026`,
  devErrorSeed: "Login failed — run seed-test-users",
  devErrorApi: "Login failed — check API connection",
  devRoles: [
    { role: "EMPLOYEE", label: "EMPLOYEE", lao: "ພະນັກງານ" },
    { role: "MANAGER", label: "PRESIDENT", lao: "ປະທານ" },
    { role: "FINANCE", label: "FINANCE", lao: "ການເງິນ" },
    { role: "ADMIN", label: "ADMIN", lao: "ແອດມິນ" },
    { role: "SUPER_ADMIN", label: "SUPER_ADMIN", lao: "ສູເປີ" },
  ] as Array<{ role: string; label: string; lao: string }>,
};

/** Backward-compatible default export (Lao). */
export const landing = landingLo;
