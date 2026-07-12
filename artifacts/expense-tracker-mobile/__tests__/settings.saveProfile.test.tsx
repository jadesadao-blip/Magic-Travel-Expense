/**
 * Unit tests for the profile-edit save flow on the settings screen
 * (app/(home)/(tabs)/settings.tsx → saveEdit + GenderPicker).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The settings screen lets employees edit gender, first name, last name,
 * and nickname alongside the pre-existing full name, phone, and department.
 * None of this was covered by an automated test.  A regression here would
 * silently corrupt employee records (blanking a name, dropping a field, or
 * sending the wrong gender) — and gender feeds the downstream per-diem
 * female-detection logic.
 *
 * Strategy
 * --------
 * We render the real screen with a mocked current user and a mocked
 * useUpdateCurrentUser hook whose mutateAsync we capture.  We open the edit
 * sheet, drive the gender picker + text inputs, tap save, and assert the
 * exact payload handed to updateUser.
 *
 * Covered
 *   ✓ Editing gender + first/last/nick and saving sends the expected
 *     payload, while full name / phone / department are still sent.
 *   ✓ Whitespace-only name fields are trimmed; cleared fields become null.
 *   ✓ Gender is omitted (undefined) when the user has no gender set.
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

const mockUpdateUser = jest.fn().mockResolvedValue(undefined);
const mockInvalidateQueries = jest.fn();

let mockUser: Record<string, unknown> = {};

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  useGetCurrentUser: () => ({ data: mockUser, isLoading: false, isError: false }),
  useUpdateCurrentUser: () => ({ mutateAsync: mockUpdateUser, isPending: false }),
  useRequestUploadUrl: () => ({ mutateAsync: jest.fn(), isPending: false }),
  getGetCurrentUserQueryKey: () => ["current-user"],
}));

jest.mock("@clerk/expo", () => ({
  useClerk: () => ({ signOut: jest.fn() }),
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}));

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, top: 0, left: 0, right: 0 }),
}));

jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
    background: "#ffffff",
    foreground: "#000000",
    card: "#ffffff",
    cardForeground: "#000000",
    border: "#e5e7eb",
    input: "#f9fafb",
    primary: "#0ea5e9",
    primaryForeground: "#ffffff",
    muted: "#f3f4f6",
    mutedForeground: "#9ca3af",
    accent: "#f3f4f6",
    accentForeground: "#111827",
    destructive: "#ef4444",
    success: "#22c55e",
    radiusInput: 8,
    radiusCard: 12,
  }),
}));

jest.mock("@/components/SkeletonBone", () => ({
  SkeletonBone: () => null,
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import {
  act,
  create,
  ReactTestRenderer,
  ReactTestInstance,
} from "react-test-renderer";
import SettingsScreen from "../app/(home)/(tabs)/settings";
import { settings as strings } from "../constants/strings/settings";

// ── helpers ───────────────────────────────────────────────────────────────────

function baseUser(overrides: Record<string, unknown> = {}) {
  return {
    fullName: "Somchai Phongsavanh",
    phone: "+856 20 1234 5678",
    department: "Finance",
    gender: "MALE",
    firstName: "Somchai",
    lastName: "Phongsavanh",
    nickName: "Chai",
    email: "somchai@example.com",
    role: "EMPLOYEE",
    employeeCode: "EMP-001",
    ...overrides,
  };
}

function renderScreen() {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<SettingsScreen />);
  });
  return tree;
}

function press(tree: ReactTestRenderer, testID: string) {
  const node = tree.root.findByProps({ testID });
  const onPress = node.props.onPress as () => void;
  act(() => {
    onPress();
  });
}

function changeText(tree: ReactTestRenderer, testID: string, value: string) {
  const input = tree.root.findByProps({ testID });
  const onChangeText = input.props.onChangeText as (v: string) => void;
  act(() => {
    onChangeText(value);
  });
}

/**
 * Find the nearest ancestor with an onPress handler for a Text node whose
 * rendered string content equals `text`, then press it.  Used to pick an
 * option inside the gender bottom-sheet (options have no testIDs).
 */
function pressOptionByText(tree: ReactTestRenderer, text: string) {
  let found: (() => void) | null = null;
  function walk(n: ReactTestInstance, nearestPress: (() => void) | null) {
    if (found) return;
    const onPress = n.props?.onPress as (() => void) | undefined;
    const press = typeof onPress === "function" ? onPress : nearestPress;
    if (n.props != null && n.props.children === text && press) {
      found = press;
      return;
    }
    for (const child of n.children) {
      if (typeof child !== "string") walk(child, press);
    }
  }
  walk(tree.root, null);

  if (!found) {
    throw new Error(`No pressable ancestor found for text: ${text}`);
  }
  const onPress = found as () => void;
  act(() => {
    onPress();
  });
}

function selectGender(tree: ReactTestRenderer, label: string) {
  press(tree, "edit-gender-trigger");
  pressOptionByText(tree, label);
}

async function tapSave(tree: ReactTestRenderer) {
  const save = tree.root.findByProps({ testID: "save-profile-btn" });
  const onPress = save.props.onPress as () => Promise<void> | void;
  await act(async () => {
    await onPress();
  });
}

/** Recursively concatenate every string descendant of a node (in order). */
function flattenText(node: ReactTestInstance): string {
  let out = "";
  for (const child of node.children) {
    out += typeof child === "string" ? child : flattenText(child);
  }
  return out;
}

function headerText(tree: ReactTestRenderer): string {
  return flattenText(tree.root.findByProps({ testID: "profile-header-name" }));
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("SettingsScreen — saveEdit payload", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUser = baseUser();
  });

  it("sends gender + trimmed names alongside full name / phone / department", async () => {
    const tree = renderScreen();

    // Open the edit sheet.
    press(tree, "edit-name-row");

    // Change gender MALE → FEMALE via the picker.
    selectGender(tree, strings.genderFemale);

    // Edit the new name fields.
    changeText(tree, "edit-firstname-input", "Daosavanh");
    changeText(tree, "edit-lastname-input", "Vongsa");
    changeText(tree, "edit-nickname-input", "Dao");

    await tapSave(tree);

    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    expect(mockUpdateUser).toHaveBeenCalledWith({
      data: {
        fullName: "Somchai Phongsavanh",
        phone: "+856 20 1234 5678",
        department: "Finance",
        gender: "FEMALE",
        firstName: "Daosavanh",
        lastName: "Vongsa",
        nickName: "Dao",
      },
    });
  });

  it("trims whitespace and sends null for cleared name fields", async () => {
    const tree = renderScreen();

    press(tree, "edit-name-row");

    changeText(tree, "edit-firstname-input", "  Bounmy  ");
    changeText(tree, "edit-lastname-input", "   ");
    changeText(tree, "edit-nickname-input", "");

    await tapSave(tree);

    expect(mockUpdateUser).toHaveBeenCalledWith({
      data: {
        fullName: "Somchai Phongsavanh",
        phone: "+856 20 1234 5678",
        department: "Finance",
        gender: "MALE",
        firstName: "Bounmy",
        lastName: null,
        nickName: null,
      },
    });
  });

  it("re-displays the persisted gender title + name + nickname after save", async () => {
    // Persistence simulation: when the screen saves, write the payload back
    // into the mocked current user so the next render reflects what the API
    // would return after invalidation/refetch.
    mockUpdateUser.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      mockUser = baseUser({
        ...mockUser,
        ...data,
      });
      return undefined;
    });

    const tree = renderScreen();

    // Header starts in the original (MALE / "Somchai Phongsavanh" / "Chai") state.
    expect(headerText(tree)).toBe(`${strings.honorificMale} Somchai Phongsavanh (Chai)`);

    press(tree, "edit-name-row");

    // Switch to FEMALE and edit the displayed full name + nickname.
    selectGender(tree, strings.genderFemale);
    changeText(tree, "edit-fullname-input", "Daosavanh Vongsa");
    changeText(tree, "edit-nickname-input", "Dao");

    await tapSave(tree);

    // Force a re-render so the screen reads the freshly persisted user.
    act(() => {
      tree.update(<SettingsScreen />);
    });

    expect(headerText(tree)).toBe(`${strings.honorificFemale} Daosavanh Vongsa (Dao)`);
  });

  it("drops the nickname suffix in the header when nickname is cleared", async () => {
    mockUpdateUser.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      mockUser = baseUser({ ...mockUser, ...data });
      return undefined;
    });

    const tree = renderScreen();
    press(tree, "edit-name-row");
    changeText(tree, "edit-nickname-input", "   ");
    await tapSave(tree);

    act(() => {
      tree.update(<SettingsScreen />);
    });

    // Nickname trimmed to null → no "( … )" suffix, title + name remain.
    expect(headerText(tree)).toBe(`${strings.honorificMale} Somchai Phongsavanh`);
  });

  it("omits department from the payload for a President", async () => {
    // The President sits above all departments and is never asked to pick one,
    // so the mobile profile save must not send `department` (mirrors web).
    mockUser = baseUser({ role: "PRESIDENT", department: null });
    const tree = renderScreen();

    press(tree, "edit-name-row");
    changeText(tree, "edit-fullname-input", "Khamla President");

    await tapSave(tree);

    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    const payload = mockUpdateUser.mock.calls[0][0].data;
    expect(payload).not.toHaveProperty("department");
    expect(payload.fullName).toBe("Khamla President");
  });

  it("still sends department for non-President roles", async () => {
    mockUser = baseUser({ role: "EMPLOYEE" });
    const tree = renderScreen();

    press(tree, "edit-name-row");
    await tapSave(tree);

    const payload = mockUpdateUser.mock.calls[0][0].data;
    expect(payload.department).toBe("Finance");
  });

  it("omits gender (undefined) when the user has no gender set", async () => {
    mockUser = baseUser({ gender: null });
    const tree = renderScreen();

    press(tree, "edit-name-row");

    // Do not touch the gender picker.
    await tapSave(tree);

    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    const payload = mockUpdateUser.mock.calls[0][0].data;
    expect(payload.gender).toBeUndefined();
    expect(payload.fullName).toBe("Somchai Phongsavanh");
    expect(payload.firstName).toBe("Somchai");
  });
});
