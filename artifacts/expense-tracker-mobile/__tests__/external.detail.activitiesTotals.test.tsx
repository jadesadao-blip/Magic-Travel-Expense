/**
 * Unit tests for the activities totals row on the external trip detail screen
 * (app/(home)/external/[id].tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The totals row sums every activity's plannedAmount and actualLak so the user
 * can see at a glance whether the trip's activity spending is on track. The
 * computation lives inline in the render and has a few distinct behaviours that
 * could silently regress:
 *   1. The row only renders when at least one activity exists.
 *   2. The planned total sums plannedAmount, treating null as 0.
 *   3. The actual total sums actualLak across every activity.
 *   4. The actual figure turns red (destructive color) when it exceeds the
 *      planned total — but only when at least one activity has a plannedAmount.
 *   5. The planned column is hidden entirely when no activity has a
 *      plannedAmount, so a zero planned total is never shown misleadingly.
 *
 * Covered
 *   ✓ totals row renders with correct planned + actual LAK sums
 *   ✓ actual value uses the destructive color when it exceeds planned
 *   ✓ actual value is NOT destructive when it is within planned
 *   ✓ planned column is hidden when no activity has a plannedAmount
 *   ✓ totals row is absent when the trip has no activities
 */

// ── module mocks ──────────────────────────────────────────────────────────────

const TRIP_ID = 9;

const DESTRUCTIVE = "#ef4444";
const PRIMARY = "#0ea5e9";

const BASE_TRIP_DATA = {
  trip: {
    id: TRIP_ID,
    tripName: "Hanoi Field Trip",
    destination: "ຫວຽດນາມ (Vietnam)",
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
  dayNumber?: number | null;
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
  useDeleteTrip: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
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
  showAlert: jest.fn(),
  showConfirm: (
    _title: string,
    _message: string | undefined,
    onConfirm: () => void,
  ) => onConfirm(),
  showMenu: jest.fn(),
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
    primary: PRIMARY,
    primaryForeground: "#fff",
    mutedForeground: "#9ca3af",
    destructive: DESTRUCTIVE,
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

/** Read the rendered text of a <Text> by testID (children joined). */
function textOf(tree: ReactTestRenderer, testID: string): string {
  const el = tree.root.findByProps({ testID });
  const children = el.props.children;
  return Array.isArray(children) ? children.join("") : String(children);
}

/** Flatten a (possibly nested/array) style prop into one object. */
function flatStyle(style: unknown): Record<string, unknown> {
  if (Array.isArray(style)) {
    return style.reduce<Record<string, unknown>>(
      (acc, s) => ({ ...acc, ...flatStyle(s) }),
      {},
    );
  }
  return (style as Record<string, unknown>) ?? {};
}

function colorOf(tree: ReactTestRenderer, testID: string): unknown {
  const el = tree.root.findByProps({ testID });
  return flatStyle(el.props.style).color;
}

function queryByTestID(tree: ReactTestRenderer, testID: string) {
  return tree.root.findAllByProps({ testID });
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalTripDetail — activities totals row", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockActivities = [];
  });

  it("renders the totals row with the correct planned and actual LAK sums", () => {
    mockActivities = [
      { id: 1, tripId: TRIP_ID, name: "Transport", plannedAmount: 500_000, actualLak: 300_000 },
      { id: 2, tripId: TRIP_ID, name: "Hotel", plannedAmount: 800_000, actualLak: 250_000 },
      // null plannedAmount must be treated as 0 in the planned sum.
      { id: 3, tripId: TRIP_ID, name: "Misc", plannedAmount: null, actualLak: 100_000 },
    ];

    const tree = renderDetail();

    // Row is visible.
    expect(queryByTestID(tree, "activities-totals-row").length).toBeGreaterThan(0);

    // Planned = 500,000 + 800,000 + 0 = 1,300,000
    expect(textOf(tree, "activities-total-planned")).toBe("₭1,300,000");
    // Actual = 300,000 + 250,000 + 100,000 = 650,000
    expect(textOf(tree, "activities-total-actual")).toBe("₭650,000");
  });

  it("paints the actual total red (destructive) when it exceeds the planned total", () => {
    mockActivities = [
      { id: 1, tripId: TRIP_ID, name: "Transport", plannedAmount: 200_000, actualLak: 500_000 },
      { id: 2, tripId: TRIP_ID, name: "Hotel", plannedAmount: 100_000, actualLak: 400_000 },
    ];

    const tree = renderDetail();

    // Planned = 300,000, Actual = 900,000 → over budget.
    expect(textOf(tree, "activities-total-planned")).toBe("₭300,000");
    expect(textOf(tree, "activities-total-actual")).toBe("₭900,000");
    expect(colorOf(tree, "activities-total-actual")).toBe(DESTRUCTIVE);
  });

  it("does NOT paint the actual total red when it is within the planned total", () => {
    mockActivities = [
      { id: 1, tripId: TRIP_ID, name: "Transport", plannedAmount: 1_000_000, actualLak: 300_000 },
      { id: 2, tripId: TRIP_ID, name: "Hotel", plannedAmount: 500_000, actualLak: 200_000 },
    ];

    const tree = renderDetail();

    // Planned = 1,500,000, Actual = 500,000 → within budget.
    expect(textOf(tree, "activities-total-actual")).toBe("₭500,000");
    expect(colorOf(tree, "activities-total-actual")).not.toBe(DESTRUCTIVE);
  });

  it("hides the planned column when no activity has a plannedAmount", () => {
    mockActivities = [
      { id: 1, tripId: TRIP_ID, name: "Transport", plannedAmount: null, actualLak: 300_000 },
      { id: 2, tripId: TRIP_ID, name: "Hotel", plannedAmount: null, actualLak: 250_000 },
    ];

    const tree = renderDetail();

    // Row still renders, but the planned figure is absent.
    expect(queryByTestID(tree, "activities-totals-row").length).toBeGreaterThan(0);
    expect(queryByTestID(tree, "activities-total-planned").length).toBe(0);

    // Actual still sums correctly.
    expect(textOf(tree, "activities-total-actual")).toBe("₭550,000");
    // With no plannedAmount the actual is never marked over-budget.
    expect(colorOf(tree, "activities-total-actual")).not.toBe(DESTRUCTIVE);
  });

  it("does not render the totals row when the trip has no activities", () => {
    mockActivities = [];

    const tree = renderDetail();

    expect(queryByTestID(tree, "activities-totals-row").length).toBe(0);
  });
});
