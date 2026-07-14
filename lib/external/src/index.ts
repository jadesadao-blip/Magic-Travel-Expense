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

/**
 * The canonical list of selectable (internal) departments, shared by the web
 * onboarding page, the settings page, the admin users page, and the mobile
 * DepartmentPicker. Do NOT duplicate this array in app code — editing one
 * copy while another drifts silently creates mismatched department values
 * in the database.
 */
export const DEPARTMENTS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "President Assistant", label: "President Assistant" },
  { value: "Business Development", label: "Business Development" },
  { value: "Construction 1", label: "Construction 1" },
  { value: "HR and Administration", label: "HR and Administration" },
  { value: "Corporate Affairs", label: "Corporate Affairs" },
  { value: "Infrastructure & Digital Solutions", label: "Infrastructure & Digital Solutions" },
  { value: "Finance", label: "Finance" },
  { value: "Budgeting", label: "Budgeting" },
  { value: "Accounting", label: "Accounting" },
  { value: "Internal Audit", label: "Internal Audit" },
  { value: "Legal", label: "Legal" },
  { value: "Digital studio", label: "Digital studio" },
];

/**
 * True when a department value is acceptable to persist: empty/null (no
 * department), one of the canonical DEPARTMENTS values, or the EXTERNAL_DEPT
 * marker. Servers should reject (422) anything else so free-text clients can
 * never write a department name that doesn't exist in the shared list.
 */
export function isAllowedDepartment(
  department: string | null | undefined,
): boolean {
  const trimmed = (department ?? "").trim();
  if (trimmed === "") return true;
  if (trimmed === EXTERNAL_DEPT) return true;
  return DEPARTMENTS.some((d) => d.value === trimmed);
}

/**
 * True when a department update is acceptable for a specific user: either the
 * new value passes isAllowedDepartment, OR it exactly matches (after trimming)
 * the user's currently stored department. The second branch grandfathers
 * legacy departments that were later renamed or removed from DEPARTMENTS, so a
 * profile edit that re-sends the user's unchanged current department can never
 * 422 and block unrelated updates. Switching TO a retired department from a
 * different value is still rejected.
 */
export function isAllowedDepartmentUpdate(
  department: string | null | undefined,
  currentDepartment: string | null | undefined,
): boolean {
  if (isAllowedDepartment(department)) return true;
  const trimmed = (department ?? "").trim();
  const current = (currentDepartment ?? "").trim();
  return trimmed !== "" && trimmed === current;
}

/** True when a department value marks the account as external. */
export function isExternalDepartment(
  department: string | null | undefined,
): boolean {
  return (department ?? "").trim() === EXTERNAL_DEPT;
}
