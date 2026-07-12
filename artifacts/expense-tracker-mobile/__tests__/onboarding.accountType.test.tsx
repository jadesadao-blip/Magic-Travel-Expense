/**
 * Tests for the account-type step of the mobile onboarding gate
 * (`components/OnboardingGate.tsx`).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Task: the web onboarding gained an Employee vs Personal/External choice, but
 * mobile self-signups still got the old single-form onboarding, so external
 * users could not register themselves from the phone. The gate now mirrors the
 * web: step 1 account-type choice (skipped for the President), step 2 name
 * (+ department for employees only), external submits department =
 * EXTERNAL_DEPT ("ບຸກຄົນພາຍນອກ") so the server flags the account external.
 *
 * Covered
 *   ✓ new employee sees the choice step first (no name input yet)
 *   ✓ President skips the choice and gets the name form directly (no back btn)
 *   ✓ Employee path: department picker shown, payload = { fullName, department }
 *   ✓ External path: NO department picker, payload department = EXTERNAL_DEPT
 *   ✓ back button returns to the choice step
 *   ✓ pre-existing EXTERNAL_DEPT department is not offered as an employee dept
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

const mockUpdateUser = jest.fn().mockResolvedValue({});
const mockInvalidateQueries = jest.fn();
const mockSetQueryData = jest.fn();

let mockUser: Record<string, unknown> = {};

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  ApiError: class ApiError extends Error {},
  useGetCurrentUser: () => ({ data: mockUser, isLoading: false }),
  useUpdateCurrentUser: () => ({ mutateAsync: mockUpdateUser, isPending: false }),
  getGetCurrentUserQueryKey: () => ["current-user"],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    invalidateQueries: mockInvalidateQueries,
    setQueryData: mockSetQueryData,
  }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, top: 0, left: 0, right: 0 }),
}));

jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
    background: "#ffffff",
    foreground: "#000000",
    card: "#ffffff",
    border: "#e5e7eb",
    input: "#f9fafb",
    primary: "#0ea5e9",
    primaryForeground: "#ffffff",
    mutedForeground: "#9ca3af",
    radiusInput: 8,
    radiusCard: 12,
  }),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

const mockShowAlert = jest.fn();
jest.mock("@/utils/alert", () => ({
  showAlert: (...args: unknown[]) => mockShowAlert(...args),
}));

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import {
  act,
  create,
  ReactTestRenderer,
  ReactTestInstance,
} from "react-test-renderer";
import OnboardingGate from "../components/OnboardingGate";

const EXTERNAL_DEPT = "ບຸກຄົນພາຍນອກ";

// ── helpers ───────────────────────────────────────────────────────────────────

function renderGate() {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<OnboardingGate />);
  });
  return tree;
}

function byTestId(tree: ReactTestRenderer, testID: string): ReactTestInstance {
  return tree.root.findByProps({ testID });
}

function queryByTestId(
  tree: ReactTestRenderer,
  testID: string,
): ReactTestInstance | null {
  const found = tree.root.findAllByProps({ testID });
  return found.length > 0 ? found[0] : null;
}

async function press(instance: ReactTestInstance) {
  await act(async () => {
    (instance.props.onPress as () => void)();
  });
}

async function typeName(tree: ReactTestRenderer, value: string) {
  const input = byTestId(tree, "onboarding-fullname-input");
  await act(async () => {
    (input.props.onChangeText as (v: string) => void)(value);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  // silence act unmount warnings
});

// ── tests ─────────────────────────────────────────────────────────────────────

describe("OnboardingGate — account-type step", () => {
  it("shows the choice step first for a new (non-President) user", () => {
    mockUser = { fullName: "", department: null, role: "EMPLOYEE" };
    const tree = renderGate();

    expect(queryByTestId(tree, "onboarding-choose-employee")).not.toBeNull();
    expect(queryByTestId(tree, "onboarding-choose-external")).not.toBeNull();
    expect(queryByTestId(tree, "onboarding-fullname-input")).toBeNull();
    act(() => tree.unmount());
  });

  it("skips the choice for the President and shows no back button", () => {
    mockUser = { fullName: "", department: null, role: "PRESIDENT" };
    const tree = renderGate();

    expect(queryByTestId(tree, "onboarding-choose-employee")).toBeNull();
    expect(queryByTestId(tree, "onboarding-fullname-input")).not.toBeNull();
    expect(queryByTestId(tree, "onboarding-back")).toBeNull();
    // President never picks a department either.
    expect(queryByTestId(tree, "department-trigger")).toBeNull();
    act(() => tree.unmount());
  });

  it("employee path shows the department picker and submits the chosen department", async () => {
    mockUser = { fullName: "", department: null, role: "EMPLOYEE" };
    const tree = renderGate();

    await press(byTestId(tree, "onboarding-choose-employee"));
    expect(queryByTestId(tree, "department-trigger")).not.toBeNull();

    await typeName(tree, "Somchai Phongsavanh");

    // Pick a department through the picker sheet.
    await press(byTestId(tree, "department-trigger"));
    const financeOption = tree.root
      .findAllByProps({ children: "Finance" })
      .map((n) => {
        let p: ReactTestInstance | null = n;
        while (p && typeof p.props.onPress !== "function") p = p.parent;
        return p;
      })
      .find((p): p is ReactTestInstance => p !== null)!;
    await press(financeOption);

    await press(byTestId(tree, "onboarding-save-btn"));

    expect(mockUpdateUser).toHaveBeenCalledWith({
      data: { fullName: "Somchai Phongsavanh", department: "Finance" },
    });
    act(() => tree.unmount());
  });

  it("external path hides the department picker and submits EXTERNAL_DEPT", async () => {
    mockUser = { fullName: "", department: null, role: "EMPLOYEE" };
    const tree = renderGate();

    await press(byTestId(tree, "onboarding-choose-external"));
    expect(queryByTestId(tree, "department-trigger")).toBeNull();

    await typeName(tree, "Ext Person");
    await press(byTestId(tree, "onboarding-save-btn"));

    expect(mockUpdateUser).toHaveBeenCalledWith({
      data: { fullName: "Ext Person", department: EXTERNAL_DEPT },
    });
    act(() => tree.unmount());
  });

  it("back button returns to the choice step", async () => {
    mockUser = { fullName: "", department: null, role: "EMPLOYEE" };
    const tree = renderGate();

    await press(byTestId(tree, "onboarding-choose-external"));
    expect(queryByTestId(tree, "onboarding-back")).not.toBeNull();

    await press(byTestId(tree, "onboarding-back"));
    expect(queryByTestId(tree, "onboarding-choose-employee")).not.toBeNull();
    expect(queryByTestId(tree, "onboarding-fullname-input")).toBeNull();
    act(() => tree.unmount());
  });

  it("does not pre-fill EXTERNAL_DEPT as an employee department", async () => {
    // A user whose department was already set to the external marker (e.g. a
    // half-finished external signup) must not have it carried into the
    // employee form as a hidden pre-selected department.
    mockUser = { fullName: "", department: EXTERNAL_DEPT, role: "EMPLOYEE" };
    const tree = renderGate();

    await press(byTestId(tree, "onboarding-choose-employee"));
    await typeName(tree, "Now An Employee");

    // Save must be blocked because no real department is selected.
    await press(byTestId(tree, "onboarding-save-btn"));
    expect(mockUpdateUser).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });
});
