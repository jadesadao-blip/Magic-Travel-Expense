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
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

const mockPush = jest.fn();
const mockSignOut = jest.fn();
let mockTrips: unknown[] | undefined = [];
let mockIsLoading = false;

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  useListExternalTrips: () => ({ data: mockTrips, isLoading: mockIsLoading }),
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

jest.mock("@/utils/alert", () => ({
  showConfirm: jest.fn(),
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
    actualTotalLak: 3_200_000,
    expenseCount: 4,
  },
  {
    id: 12,
    tripName: "Hanoi Workshop",
    destination: null,
    startDate: "2026-03-10",
    endDate: "2026-03-12",
    baseCurrency: "LAK",
    plannedTotal: 2_000_000,
    actualTotalLak: 0,
    expenseCount: 0,
  },
];

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalTripsList", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTrips = TRIPS;
    mockIsLoading = false;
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
});
