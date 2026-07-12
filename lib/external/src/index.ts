/**
 * @workspace/external — single source of truth for the "external user" account
 * marker shared by the web app and the API server.
 *
 * An account is external when its department equals EXTERNAL_DEPT. External
 * users plan trips around free-text activities and record free-typed expenses;
 * they have no employee level, per-diem, approvals, or settlement.
 *
 * Do NOT duplicate this literal in app code — import it from here so the
 * onboarding page, the admin users page, and the server can never drift.
 * (Tests may keep the literal as an intentional guard.)
 */
export const EXTERNAL_DEPT = "ບຸກຄົນພາຍນອກ";

/** True when a department value marks the account as external. */
export function isExternalDepartment(
  department: string | null | undefined,
): boolean {
  return (department ?? "").trim() === EXTERNAL_DEPT;
}
