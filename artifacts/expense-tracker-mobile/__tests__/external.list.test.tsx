/**
 * Tests for the external trips list screen (app/(home)/external/index.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * This is the landing screen an external (activities-based) user sees instead
 * of the employee dashboard. It renders trip cards with planned/actual totals
 * and exposes the "create trip" entry points. None of it was covered before.
 *
 * Covered
 *   ✓ renders a card per trip with the planned + actual totals
 *   ✓ tapping a trip card navigates to that trip's detail route
 *   ✓ the empty state shows a "create trip" button that opens the new-trip route
 *   ✓ the floating action button opens the new-trip route
 *   ✓ shows a loading indicator while the trips query is fetching
 *   ✓ shows a visible error state (not the empty/blank state) when the query fails
 *   ✓ the error state's retry button refetches the trips query
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

const mockPush = jest.fn();
const mockSignOut = jest.fn();
const mockRefetch = jest.fn();
let mockTrips: unknown[] | undefined = [];
let mockIsLoading = false;
let mockIsError = false;

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  useListExternalTrips: () => ({
    data: mockTrips,
    isLoading: mockIsLoading,
    isError: mockIsError,
    refetch: mockRefetch,
  }),
  useDeleteTrip: () => ({ mutateAsync: jest.fn().mockResolvedValue(undefined) }),
  useGetCurrentUser: () => ({ data: undefined, isLoading: false, isError: false }),
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn().mockResolvedValue(undefined) }),
}));

jest.mock("@clerk/expo", () => ({
  useClerk: () => ({ signOut: mockSignOut }),
}));

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockShowMenu = jest.fn();
jest.mock("@/utils/alert", () => ({
  showConfirm: jest.fn(),
  showMenu: (...args: unknown[]) => mockShowMenu(...args),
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
    radius: 8,
    radiusCard: 12,
  }),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Text } from "react-native";
import ExternalTripsList from "../app/(home)/external/index";

// ── helpers ───────────────────────────────────────────────────────────────────

function renderList(): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<ExternalTripsList />);
  });
  return tree;
}

function press(tree: ReactTestRenderer, testID: string) {
  const onPress = tree.root.findByProps({ testID }).props.onPress as () => void;
  act(() => onPress());
}

function textContent(tree: ReactTestRenderer): string {
  return tree.root
    .findAllByType(Text)
    .map((n) => n.props.children as unknown)
    .flat(Infinity)
    .filter((c) => typeof c === "string" || typeof c === "number")
    .join(" ");
}

const TRIPS = [
  {
    id: 11,
    tripName: "Bangkok Conference",
    destination: "Bangkok",
    startDate: "2026-02-01",
    endDate: "2026-02-05",
    baseCurrency: "LAK",
    plannedTotal: 5_000_000,
    totalCash: 5_000_000,
    actualTotalLak: 3_200_000,
    expenseCount: 4,
    currencyTotals: [],
    isOwner: true,
  },
  {
    id: 12,
    tripName: "Hanoi Workshop",
    destination: null,
    startDate: "2026-03-10",
    endDate: "2026-03-12",
    baseCurrency: "LAK",
    plannedTotal: 2_000_000,
    totalCash: 2_000_000,
    actualTotalLak: 0,
    expenseCount: 0,
    currencyTotals: [],
    isOwner: false,
  },
];

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalTripsList", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTrips = TRIPS;
    mockIsLoading = false;
    mockIsError = false;
  });

  it("renders a card per trip with planned and actual totals", () => {
    const tree = renderList();

    expect(tree.root.findByProps({ testID: "external-trip-card-11" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "external-trip-card-12" })).toBeTruthy();

    const text = textContent(tree);
    expect(text).toContain("Bangkok Conference");
    expect(text).toContain("Hanoi Workshop");
    // planned + actual totals are formatted as ₭ with thousands separators
    expect(text).toContain("₭5,000,000");
    expect(text).toContain("₭3,200,000");
  });

  it("navigates to a trip's detail route when its card is tapped", () => {
    const tree = renderList();

    press(tree, "external-trip-card-11");

    expect(mockPush).toHaveBeenCalledWith("/(home)/external/11");
  });

  it("shows the empty state with a create button that opens the new-trip route", () => {
    mockTrips = [];
    const tree = renderList();

    press(tree, "external-empty-new-trip");

    expect(mockPush).toHaveBeenCalledWith("/(home)/external/new");
  });

  it("opens the new-trip route from the floating action button", () => {
    const tree = renderList();

    press(tree, "external-new-trip");

    expect(mockPush).toHaveBeenCalledWith("/(home)/external/new");
  });

  it("shows a loading indicator while the trips query is fetching", () => {
    mockIsLoading = true;
    mockTrips = undefined;
    const tree = renderList();

    // The loading container is rendered…
    expect(tree.root.findByProps({ testID: "external-loading" })).toBeTruthy();
    // …and neither the error state nor any trip cards are shown yet.
    expect(tree.root.findAllByProps({ testID: "external-error" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "external-trip-card-11" })).toHaveLength(0);
  });

  it("shows a visible error state (not the empty/blank state) when the query fails", () => {
    mockIsError = true;
    mockTrips = undefined;
    const tree = renderList();

    // A dedicated error container is shown with a human-readable message…
    expect(tree.root.findByProps({ testID: "external-error" })).toBeTruthy();
    const text = textContent(tree);
    expect(text).toContain("ໂຫຼດບໍ່ສຳເລັດ");
    // …and it must NOT fall through to the misleading empty "create trip" state.
    expect(tree.root.findAllByProps({ testID: "external-empty-new-trip" })).toHaveLength(0);
  });

  it("refetches the trips query when the error retry button is pressed", () => {
    mockIsError = true;
    mockTrips = undefined;
    const tree = renderList();

    press(tree, "external-retry");

    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  // ── owner-only long-press menu (edit shortcut) ─────────────────────────────

  function longPress(tree: ReactTestRenderer, testID: string) {
    const onLongPress = tree.root.findByProps({ testID }).props
      .onLongPress as (() => void) | undefined;
    expect(onLongPress).toBeDefined();
    act(() => onLongPress!());
  }

  it("long-pressing an OWNED trip card opens a menu with an edit-plan option", () => {
    const tree = renderList();

    longPress(tree, "external-trip-card-11");

    expect(mockShowMenu).toHaveBeenCalledTimes(1);
    const [title, , buttons] = mockShowMenu.mock.calls[0] as [
      string,
      undefined,
      Array<{ text: string; style?: string; onPress?: () => void }>,
    ];
    expect(title).toBe("Bangkok Conference");
    // Menu offers edit-plan + delete + cancel
    expect(buttons.map((b) => b.text)).toEqual([
      "ແກ້ໄຂຂໍ້ມູນແຜນ",
      "ລຶບການເດີນທາງ",
      "ຍົກເລີກ",
    ]);
  });

  it("choosing the edit option deep-links to the detail route with ?edit=plan", () => {
    const tree = renderList();

    longPress(tree, "external-trip-card-11");

    const buttons = mockShowMenu.mock.calls[0][2] as Array<{
      text: string;
      onPress?: () => void;
    }>;
    const editButton = buttons.find((b) => b.text === "ແກ້ໄຂຂໍ້ມູນແຜນ");
    expect(editButton).toBeDefined();
    act(() => editButton!.onPress!());

    expect(mockPush).toHaveBeenCalledWith("/(home)/external/11?edit=plan");
  });

  it("a NON-owned trip card has no long-press shortcut at all", () => {
    const tree = renderList();

    const card = tree.root.findByProps({ testID: "external-trip-card-12" });
    expect(card.props.onLongPress).toBeUndefined();

    // And the menu was never opened.
    expect(mockShowMenu).not.toHaveBeenCalled();
  });

  it("keeps showing cached trips when a background refetch fails", () => {
    // isError true but cached data is still present (stale-while-error).
    mockIsError = true;
    mockTrips = TRIPS;
    const tree = renderList();

    // The cached list stays visible rather than being replaced by a full-page error.
    expect(tree.root.findByProps({ testID: "external-trip-card-11" })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: "external-error" })).toHaveLength(0);
  });
});
