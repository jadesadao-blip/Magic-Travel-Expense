/**
 * Verifies that the status-history panel (testID="trip-status-history") renders
 * on the trip detail screen when the /api/trips/:id/history endpoint returns data,
 * and that the from→to status labels are displayed correctly.
 *
 * Also verifies the inverse: when the API returns [] the panel is NOT rendered.
 *
 * Strategy
 * --------
 * We mock:
 *   - useGetTrip   → returns a loaded ACTIVE trip so the component renders past
 *                    the skeleton/error guards
 *   - useQuery     → intercepts the ["trip-status-history", tripId] call and
 *                    returns mockHistoryData (swapped per suite)
 *   - All other hooks needed by the screen so render completes without errors
 *
 * Assertions
 *   ✓ testID="trip-status-history" panel is present when history items exist
 *   ✓ fromStatus label "ຮ່າງ" (DRAFT) is visible
 *   ✓ toStatus label "ກຳລັງເດີນທາງ" (ACTIVE) is visible
 *   ✓ second entry toStatus "ລໍຖ້າອະນຸມັດ" (SUBMITTED) is visible
 *   ✓ panel is absent when the API returns an empty history array
 */

// ── module mocks (must precede any component import) ──────────────────────────

// Mutable reference captured by the useQuery mock factory below.
// Each suite assigns the value it needs in beforeEach.
let mockHistoryData: Array<{
  id: number;
  tripId: number;
  fromStatus: string;
  toStatus: string;
  changedByName: string;
  createdAt: string;
  note: null | string;
}> = [];

const HISTORY_ITEMS = [
  {
    id: 1,
    tripId: 42,
    fromStatus: "DRAFT",
    toStatus: "ACTIVE",
    changedByName: "Test Manager",
    createdAt: "2026-06-01T09:00:00",
    note: null,
  },
  {
    id: 2,
    tripId: 42,
    fromStatus: "ACTIVE",
    toStatus: "SUBMITTED",
    changedByName: "Test Manager",
    createdAt: "2026-06-05T14:30:00",
    note: null,
  },
];

const MOCK_TRIP = {
  id: 42,
  tripName: "Test Trip",
  destination: "Vientiane",
  startDate: "2026-06-01",
  endDate: "2026-06-05",
  status: "ACTIVE",
  totalBudget: 1000000,
  totalSpent: 500000,
  categories: [],
  participants: [],
  hasOverBudget: false,
};

jest.mock("@workspace/api-client-react", () => ({
  useGetTrip: () => ({ data: MOCK_TRIP, isLoading: false, refetch: jest.fn() }),
  useGetTripTimeline: () => ({
    data: [],
    isLoading: false,
    refetch: jest.fn(),
    isRefetching: false,
  }),
  useGetTripSummary: () => ({ data: undefined }),
  useGetCurrentUser: () => ({ data: { role: "USER" } }),
  useDeleteExpense: () => ({ mutate: jest.fn() }),
  useTransitionTripStatus: () => ({ mutate: jest.fn(), isPending: false }),
  getGetTripQueryKey: (id: number) => ["trip", id],
  getGetTripTimelineQueryKey: (id: number) => ["trip-timeline", id],
  getGetTripSummaryQueryKey: (id: number) => ["trip-summary", id],
  getInfiniteListTripsQueryKey: () => ["trips-infinite"],
  customFetch: jest.fn().mockResolvedValue([]),
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => {
    if (Array.isArray(queryKey) && queryKey[0] === "trip-status-history") {
      return { data: mockHistoryData };
    }
    return { data: [] };
  },
}));

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ id: "42" }),
  useNavigation: () => ({
    setOptions: jest.fn(),
    addListener: jest.fn(() => jest.fn()),
  }),
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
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
    primary: "#0ea5e9",
    primaryForeground: "#ffffff",
    muted: "#f3f4f6",
    mutedForeground: "#9ca3af",
    accent: "#f3f4f6",
    accentForeground: "#111827",
    destructive: "#ef4444",
    success: "#22c55e",
    warning: "#f59e0b",
    secondary: "#f1f5f9",
    radius: 8,
  }),
}));

jest.mock("@/utils/date", () => ({
  formatLocalDate: (v: string) => v,
}));

jest.mock("@/components/AddExpenseSheet", () => ({
  AddExpenseSheet: () => null,
}));

jest.mock("@/components/AndroidActionSheet", () => ({
  AndroidActionSheet: () => null,
}));

jest.mock("@/components/TripDetailSkeleton", () => ({
  TripDetailSkeleton: () => null,
}));

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn().mockResolvedValue("1"),
    setItem: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { Animated } from "react-native";
import { act, create } from "react-test-renderer";
import TripDetailPage from "../app/(home)/trip/[id]";

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function collectTexts(node: ReturnType<typeof create>): string[] {
  const texts: string[] = [];
  function walk(n: import("react-test-renderer").ReactTestInstance) {
    if (typeof n.props?.children === "string") {
      texts.push(n.props.children);
    }
    if (Array.isArray(n.children)) {
      n.children.forEach((child) => {
        if (typeof child === "string") {
          texts.push(child);
        } else if (child && typeof child === "object" && "props" in child) {
          walk(child as import("react-test-renderer").ReactTestInstance);
        }
      });
    }
  }
  const root = node.root;
  walk(root as unknown as import("react-test-renderer").ReactTestInstance);
  return texts;
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("TripDetailPage — status history panel (history present)", () => {
  let renderer: ReturnType<typeof create>;

  beforeAll(() => {
    const noopAnimation = { start: jest.fn() };
    jest
      .spyOn(Animated, "timing")
      .mockReturnValue(noopAnimation as unknown as Animated.CompositeAnimation);
    jest
      .spyOn(Animated, "parallel")
      .mockReturnValue(noopAnimation as unknown as Animated.CompositeAnimation);
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    mockHistoryData = HISTORY_ITEMS;
    await act(async () => {
      renderer = create(<TripDetailPage />);
      await flushPromises();
    });
  });

  it("renders the trip-status-history panel when history items are present", () => {
    const historyPanels = renderer.root.findAllByProps({
      testID: "trip-status-history",
    });
    expect(historyPanels.length).toBeGreaterThanOrEqual(1);
  });

  it("displays the from→to status labels for the first history entry (DRAFT → ACTIVE)", () => {
    const texts = collectTexts(renderer);
    expect(texts).toContain("ຮ່າງ");
    expect(texts).toContain("ກຳລັງເດີນທາງ");
  });

  it("displays the from→to status labels for the second history entry (ACTIVE → SUBMITTED)", () => {
    const texts = collectTexts(renderer);
    expect(texts).toContain("ລໍຖ້າອະນຸມັດ");
  });

  it("displays the changedByName for history entries", () => {
    const texts = collectTexts(renderer);
    expect(texts).toContain("Test Manager");
  });
});

describe("TripDetailPage — status history panel (sort order)", () => {
  /**
   * Provides three items whose timestamps are deliberately supplied in
   * reverse (newest-first) order.  The component must sort them ascending
   * (oldest → newest) before rendering, so the UI always shows the oldest
   * transition at the top and the most-recent one at the bottom.
   */
  const OLDEST = {
    id: 10,
    tripId: 42,
    fromStatus: "DRAFT",
    toStatus: "ACTIVE",
    changedByName: "Alpha User",
    createdAt: "2026-05-01T08:00:00",
    note: null,
  };
  const MIDDLE = {
    id: 11,
    tripId: 42,
    fromStatus: "ACTIVE",
    toStatus: "SUBMITTED",
    changedByName: "Beta User",
    createdAt: "2026-05-10T12:00:00",
    note: null,
  };
  const NEWEST = {
    id: 12,
    tripId: 42,
    fromStatus: "SUBMITTED",
    toStatus: "APPROVED",
    changedByName: "Gamma User",
    createdAt: "2026-05-20T18:00:00",
    note: null,
  };

  let renderer: ReturnType<typeof create>;

  beforeAll(() => {
    const noopAnimation = { start: jest.fn() };
    jest
      .spyOn(Animated, "timing")
      .mockReturnValue(noopAnimation as unknown as Animated.CompositeAnimation);
    jest
      .spyOn(Animated, "parallel")
      .mockReturnValue(noopAnimation as unknown as Animated.CompositeAnimation);
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    // Supply items newest-first so the component is forced to sort them.
    mockHistoryData = [NEWEST, MIDDLE, OLDEST];
    await act(async () => {
      renderer = create(<TripDetailPage />);
      await flushPromises();
    });
  });

  it("renders all three history entries", () => {
    const texts = collectTexts(renderer);
    expect(texts).toContain("Alpha User");
    expect(texts).toContain("Beta User");
    expect(texts).toContain("Gamma User");
  });

  it("renders the oldest entry before the newest entry (ascending sort)", () => {
    const texts = collectTexts(renderer);
    const alphaIdx = texts.indexOf("Alpha User");
    const gammaIdx = texts.indexOf("Gamma User");
    expect(alphaIdx).toBeGreaterThanOrEqual(0);
    expect(gammaIdx).toBeGreaterThanOrEqual(0);
    // Oldest (Alpha) must appear earlier in the text stream than newest (Gamma).
    expect(alphaIdx).toBeLessThan(gammaIdx);
  });

  it("renders the middle entry between oldest and newest", () => {
    const texts = collectTexts(renderer);
    const alphaIdx = texts.indexOf("Alpha User");
    const betaIdx  = texts.indexOf("Beta User");
    const gammaIdx = texts.indexOf("Gamma User");
    expect(alphaIdx).toBeLessThan(betaIdx);
    expect(betaIdx).toBeLessThan(gammaIdx);
  });
});

describe("TripDetailPage — status history panel (empty history)", () => {
  let renderer: ReturnType<typeof create>;

  beforeAll(() => {
    const noopAnimation = { start: jest.fn() };
    jest
      .spyOn(Animated, "timing")
      .mockReturnValue(noopAnimation as unknown as Animated.CompositeAnimation);
    jest
      .spyOn(Animated, "parallel")
      .mockReturnValue(noopAnimation as unknown as Animated.CompositeAnimation);
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    mockHistoryData = [];
    await act(async () => {
      renderer = create(<TripDetailPage />);
      await flushPromises();
    });
  });

  it("does not render the trip-status-history panel when history is empty", () => {
    const historyPanels = renderer.root.findAllByProps({
      testID: "trip-status-history",
    });
    expect(historyPanels.length).toBe(0);
  });
});
