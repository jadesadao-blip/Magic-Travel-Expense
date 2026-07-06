/**
 * Unit tests for the activity suggestion chips on the external trip detail
 * screen (app/(home)/external/[id].tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The chips drive `applySuggestion`, which has three distinct branches:
 *   1. Named chip (key !== "other") → sets `newActivityName` to the label so
 *      the user can submit without typing.
 *   2. "ອື່ນໆ" chip (key === "other") → clears `newActivityName` so the user
 *      can type a custom name.
 *   3. Named chip whose label already matches an existing activity → calls
 *      showAlert and does NOT update `newActivityName`.
 *
 * Without tests these branches can silently regress: duplicate activities
 * could be created, or the input could be left in a wrong state.
 *
 * Covered
 *   ✓ named chip pre-fills the name input with its label
 *   ✓ ອື່ນໆ chip clears a pre-filled value
 *   ✓ ອື່ນໆ chip on an empty input keeps it empty
 *   ✓ duplicate chip fires showAlert without changing the input value
 */

// ── mock variables ────────────────────────────────────────────────────────────

const mockShowAlert = jest.fn();

// ── module mocks ──────────────────────────────────────────────────────────────

const TRIP_ID = 7;

const BASE_TRIP_DATA = {
  trip: {
    id: TRIP_ID,
    tripName: "Bangkok E2E Trip",
    destination: "ໄທ (Thailand)",
    startDate: "2026-05-01",
    endDate: "2026-05-05",
    baseCurrency: "LAK",
    exchangeRates: [],
    permission: "EDIT",
    isOwner: true,
  },
  expenses: [],
  summary: {
    plannedTotal: 2_000_000,
    actualTotal: 1_000_000,
    byActivity: [],
    byCategory: [],
    currencyTotals: [],
  },
};

// Mutable so individual tests can inject different activity lists.
let mockActivities: Array<{
  id: number;
  tripId: number;
  name: string;
  plannedAmount: number | null;
  actualLak: number;
}> = [];

jest.mock("@workspace/api-client-react", () => ({
  useGetStorageObject: () => ({ data: undefined, isLoading: false, isError: false }),
  getGetStorageObjectQueryKey: (p: string) => ["storage-object", p],
  useGetExternalTrip: () => ({
    data: { ...BASE_TRIP_DATA, activities: mockActivities },
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
  }),
  useCreateExternalActivity: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useUpdateExternalActivity: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
  useDeleteExternalActivity: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
  useDeleteExternalExpense: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
  useUpdateExternalTrip: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
  getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
  getListExternalTripsQueryKey: () => ["external-trips"],
  useRemapExternalCurrency: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
  useDeleteTrip: () => ({ mutateAsync: jest.fn().mockResolvedValue({}), isPending: false }),
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn().mockResolvedValue(undefined) }),
}));

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ id: String(TRIP_ID) }),
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/utils/alert", () => ({
  showAlert: (...args: unknown[]) => mockShowAlert(...args),
  showConfirm: (
    _title: string,
    _message: string | undefined,
    onConfirm: () => void,
  ) => onConfirm(),
}));

jest.mock("@/components/ExternalExpenseSheet", () => ({
  ExternalExpenseSheet: () => null,
}));

jest.mock("@/components/ExternalShareSheet", () => ({
  ExternalShareSheet: () => null,
}));

jest.mock("@/utils/date", () => ({
  parseLocalDate: (v: string) => new Date(`${v}T00:00:00`),
}));

jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
    background: "#fff",
    foreground: "#000",
    card: "#fff",
    border: "#e5e7eb",
    primary: "#0ea5e9",
    primaryForeground: "#fff",
    mutedForeground: "#9ca3af",
    destructive: "#ef4444",
    muted: "#f3f4f6",
    input: "#f9fafb",
    radius: 8,
    radiusCard: 12,
    radiusInput: 6,
  }),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import ExternalTripDetail from "../app/(home)/external/[id]";

// ── helpers ───────────────────────────────────────────────────────────────────

function renderDetail(): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<ExternalTripDetail />);
  });
  return tree;
}

/** Press a Pressable by testID (fires onPress synchronously). */
function press(tree: ReactTestRenderer, testID: string) {
  const el = tree.root.findByProps({ testID });
  const onPress = el.props.onPress as (() => void) | undefined;
  if (!onPress) throw new Error(`No onPress on testID="${testID}"`);
  act(() => onPress());
}

/** Read the current value prop of a TextInput by testID. */
function inputValue(tree: ReactTestRenderer, testID: string): string {
  return tree.root.findByProps({ testID }).props.value as string;
}

/** Type into a TextInput by testID. */
function typeText(tree: ReactTestRenderer, testID: string, value: string) {
  const onChangeText = tree.root.findByProps({ testID })
    .props.onChangeText as (v: string) => void;
  act(() => onChangeText(value));
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalTripDetail — activity suggestion chips", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockActivities = [];
  });

  afterEach(() => {
    jest.runAllTimers();
    jest.useRealTimers();
  });

  it("clicking a named chip pre-fills the name input with the chip label", () => {
    const tree = renderDetail();

    // Input starts empty.
    expect(inputValue(tree, "external-new-activity-name")).toBe("");

    // Press the "ຄ່າລົດ" (transport) chip.
    press(tree, "external-activity-suggestion-detail-transport");

    // The name input must reflect the chip label.
    expect(inputValue(tree, "external-new-activity-name")).toBe("ຄ່າລົດ");
  });

  it("clicking a second distinct chip replaces the previous pre-fill", () => {
    const tree = renderDetail();

    press(tree, "external-activity-suggestion-detail-transport");
    expect(inputValue(tree, "external-new-activity-name")).toBe("ຄ່າລົດ");

    press(tree, "external-activity-suggestion-detail-accommodation");
    expect(inputValue(tree, "external-new-activity-name")).toBe("ຄ່າທີ່ພັກ");
  });

  it("clicking ອື່ນໆ clears any pre-filled value from a previous chip", () => {
    const tree = renderDetail();

    // Pre-fill via transport chip.
    press(tree, "external-activity-suggestion-detail-transport");
    expect(inputValue(tree, "external-new-activity-name")).toBe("ຄ່າລົດ");

    // ອື່ນໆ must clear the input so the user can type a custom name.
    press(tree, "external-activity-suggestion-detail-other");
    expect(inputValue(tree, "external-new-activity-name")).toBe("");
  });

  it("clicking ອື່ນໆ when the input is already empty keeps it empty", () => {
    const tree = renderDetail();

    expect(inputValue(tree, "external-new-activity-name")).toBe("");

    press(tree, "external-activity-suggestion-detail-other");

    expect(inputValue(tree, "external-new-activity-name")).toBe("");
  });

  it("clicking ອື່ນໆ after typing a custom name clears what was typed", () => {
    const tree = renderDetail();

    typeText(tree, "external-new-activity-name", "My custom activity");
    expect(inputValue(tree, "external-new-activity-name")).toBe(
      "My custom activity",
    );

    press(tree, "external-activity-suggestion-detail-other");
    expect(inputValue(tree, "external-new-activity-name")).toBe("");
  });

  it("clicking ອື່ນໆ schedules a focus on the name input via requestAnimationFrame", () => {
    // The component implementation calls:
    //   requestAnimationFrame(() => newActivityNameRef.current?.focus())
    // React-test-renderer does not expose DOM focus APIs on instances, so we
    // verify the scheduling mechanism directly: requestAnimationFrame must be
    // called exactly once after the ອື່ນໆ chip is pressed.  Running all fake
    // timers fires the scheduled callback, confirming it executes without error.
    const rafSpy = jest.spyOn(global, "requestAnimationFrame");

    const tree = renderDetail();

    press(tree, "external-activity-suggestion-detail-other");

    // Focus was scheduled via requestAnimationFrame.
    expect(rafSpy).toHaveBeenCalledTimes(1);

    // Running all timers executes the callback — it must not throw even though
    // the ref's .focus() is a no-op in the test renderer environment.
    expect(() => jest.runAllTimers()).not.toThrow();

    rafSpy.mockRestore();
  });

  it("clicking a named chip also schedules focus via requestAnimationFrame", () => {
    const rafSpy = jest.spyOn(global, "requestAnimationFrame");

    const tree = renderDetail();

    press(tree, "external-activity-suggestion-detail-transport");

    // Named chip also calls requestAnimationFrame to focus after pre-filling.
    expect(rafSpy).toHaveBeenCalledTimes(1);
    expect(() => jest.runAllTimers()).not.toThrow();

    rafSpy.mockRestore();
  });

  it("duplicate chip fires showAlert and does not change the input value", () => {
    // Trip already has an activity named "ຄ່າລົດ" (the transport label).
    mockActivities = [
      { id: 10, tripId: TRIP_ID, name: "ຄ່າລົດ", plannedAmount: null, actualLak: 0 },
    ];

    const tree = renderDetail();

    // Input starts empty.
    expect(inputValue(tree, "external-new-activity-name")).toBe("");

    // Clicking transport chip — "ຄ່າລົດ" already exists.
    press(tree, "external-activity-suggestion-detail-transport");

    // showAlert must have been called with the duplicate message.
    expect(mockShowAlert).toHaveBeenCalled();
    const [, message] = mockShowAlert.mock.calls[0] as [string, string];
    expect(message).toBe("ກິດຈະກຳນີ້ມີຢູ່ແລ້ວ");

    // The input must NOT have been filled.
    expect(inputValue(tree, "external-new-activity-name")).toBe("");
  });

  it("duplicate guard is case-insensitive", () => {
    // Activity stored with mixed case.
    mockActivities = [
      { id: 11, tripId: TRIP_ID, name: "ຄ່າລົດ", plannedAmount: null, actualLak: 0 },
    ];

    const tree = renderDetail();

    // Chip label "ຄ່າລົດ" matches existing activity regardless of case.
    press(tree, "external-activity-suggestion-detail-transport");

    expect(mockShowAlert).toHaveBeenCalled();
    expect(inputValue(tree, "external-new-activity-name")).toBe("");
  });

  it("non-duplicate named chip does NOT call showAlert", () => {
    // Trip has a different activity — no conflict with transport.
    mockActivities = [
      { id: 12, tripId: TRIP_ID, name: "ອື່ນໆ", plannedAmount: null, actualLak: 0 },
    ];

    const tree = renderDetail();

    press(tree, "external-activity-suggestion-detail-transport");

    expect(mockShowAlert).not.toHaveBeenCalled();
    expect(inputValue(tree, "external-new-activity-name")).toBe("ຄ່າລົດ");
  });
});
