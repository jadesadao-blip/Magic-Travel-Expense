import type { usersTable } from "@workspace/db";

/**
 * Department label that marks an account as an "external user". External users
 * plan trips around free-text activities and record free-typed expenses; they
 * have no employee level, per-diem, approvals, or settlement. Keep this string
 * in sync with the web admin user form (EXTERNAL_DEPT in admin/users.tsx).
 */
export const EXTERNAL_DEPT = "ບຸກຄົນພາຍນອກ";

export function isExternalUser(
  user: Pick<typeof usersTable.$inferSelect, "department"> | null | undefined,
): boolean {
  return (user?.department ?? "").trim() === EXTERNAL_DEPT;
}
