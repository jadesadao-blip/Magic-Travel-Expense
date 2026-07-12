import type { usersTable } from "@workspace/db";
import { EXTERNAL_DEPT, isExternalDepartment } from "@workspace/external";

/**
 * Department label that marks an account as an "external user". External users
 * plan trips around free-text activities and record free-typed expenses; they
 * have no employee level, per-diem, approvals, or settlement. The literal
 * lives in @workspace/external so web + server can never drift.
 */
export { EXTERNAL_DEPT };

export function isExternalUser(
  user: Pick<typeof usersTable.$inferSelect, "department"> | null | undefined,
): boolean {
  return isExternalDepartment(user?.department);
}
