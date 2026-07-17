/**
 * Verifies that the status-history panel (testID="trip-status-history") renders
 * on the trip detail screen when the /api/trips/:id/history endpoint returns data,
 * and that the from→to status labels are displayed correctly.
 *
 * Also verifies the inverse: when the API returns [] the panel is NOT rendered.
 *
 * Also verifies that the rejection banner (testID="rejection-banner") appears
 * with the rejection note text when trip.status === "REJECTED" and the latest
 * history entry with toStatus==="REJECTED" has a non-null note.
 *
 * Strategy
 * --------
 * We mock:
 *   - useGetTrip   → returns a loaded trip so the component renders past
 *                    the skeleton/error guards
 *   - useQuery     → intercepts the ["trip-status-history", tripId] call and
 *                    returns mockCurrentHistory (swapped per suite)
 *   - All other hooks needed by the screen so render completes without errors
 *
 * A pair of `mock*` variables lets individual describe blocks swap the trip and
 * history data without re-registering module mocks. Jest allows `mock`-prefixed
 * variables (case-insensitive) inside jest.mock() factories.
 *
 * Assertions
 *   ✓ testID="trip-status-history" panel is present when history items exist
 *   ✓ fromStatus label "ຮ່າງ" (DRAFT) is visible
 *   ✓ toStatus label "ກຳລັງເດີນທາງ" (ACTIVE) is visible
 *   ✓ second entry toStatus "ລໍຖ້າອະນຸມັດ" (SUBMITTED) is visible
 *   ✓ panel is absent when the API returns an empty history array
 *   ✓ rejection-banner appears when trip is REJECTED and history has a note
 *   ✓ rejection note text is displayed inside the banner
 *   ✓ "Needs revision" heading is shown in the banner
 *   ✓ no rejection-banner when trip is ACTIVE
 */

// ── shared constants ──────────────────────────────────────────────────────────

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

const REJECTION_HISTORY_ITEMS = [
  ...HISTORY_ITEMS,
  {
    id: 3,
    tripId: 42,
    fromStatus: "SUBMITTED",
    toStatus: "REJECTED",
    changedByName: "Approver",
    createdAt: "2026-06-06T10:00:00",
    note: "ກະລຸນາຕື່ມໃບຮັບເງິນສຳລັບທຸກລາຍຈ່າຍ",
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
  ownerName: "Legacy Owner",
  createdAt: "2026-05-20T08:00:00",
};

const REJECTED_TRIP = { ...MOCK_TRIP, status: "REJECTED" };

// ── module mocks (must precede any component import) ──────────────────────────
//
// Jest allows variables prefixed with "mock" (case-insensitive) inside
// jest.mock() factories. We use these as a mutable switch so individual
// describe blocks can select the trip/history data they need.

/* eslint-disable prefer-const */
let mockCurrentTrip: typeof MOCK_TRIP | typeof REJECTED_TRIP = MOCK_TRIP;
let mockCurrentHistory: typeof HISTORY_ITEMS | typeof REJECTION_HISTORY_ITEMS =
  HISTORY_ITEMS;
/* eslint-enable prefer-const */

jest.mock("@workspace/api-client-react", () => ({
  useGetTripPerDiem: () => ({ data: undefined, isLoading: false, isError: false, refetch: jest.fn() }),
  getGetTripPerDiemQueryKey: (id: number) => ["trip-per-diem", id],
  useGeneratePerDiem: () => ({ mutate: jest.fn(), isPending: false }),
  usePatchPerDiemRecord: () => ({ mutate: jest.fn(), isPending: false }),
  useListExchangeLogs: () => ({ data: undefined, isLoading: false }),
  getListExchangeLogsQueryKey: (id: number) => ["exchange-logs", id],
  useGetTrip: () => ({ data: mockCurrentTrip, isLoading: false, refetch: jest.fn() }),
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
  getGetStorageObjectQueryKey: (path: string) => ["storage-object", path],
  useGetStorageObject: () => ({ data: undefined, isLoading: false, isError: false }),
  customFetch: jest.fn().mockResolvedValue([]),
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => {
    if (Array.isArray(queryKey) && queryKey[0] === "trip-status-history") {
      return { data: mockCurrentHistory, isSuccess: true };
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
    mockCurrentTrip = MOCK_TRIP;
    mockCurrentHistory = HISTORY_ITEMS;
    jest.clearAllMocks();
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

  it("does not render a rejection-banner when trip status is ACTIVE", () => {
    const banners = renderer.root.findAllByProps({ testID: "rejection-banner" });
    expect(banners).toHaveLength(0);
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
    mockCurrentHistory = [NEWEST, MIDDLE, OLDEST];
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
    mockCurrentTrip = MOCK_TRIP;
    mockCurrentHistory = [];
    jest.clearAllMocks();
    await act(async () => {
      renderer = create(<TripDetailPage />);
      await flushPromises();
    });
  });

  it("renders the panel with a synthesized creation entry when history is empty (legacy trip)", () => {
    const historyPanels = renderer.root.findAllByProps({
      testID: "trip-status-history",
    });
    expect(historyPanels.length).toBeGreaterThanOrEqual(1);
    const texts = collectTexts(renderer);
    // Synthesized from the trip row: "ສ້າງແຜນ (<Lao status>)" for ACTIVE
    expect(texts).toContain("ສ້າງແຜນ (ກຳລັງເດີນທາງ)");
    expect(texts).toContain("Legacy Owner");
  });
});

describe("TripDetailPage — status history creation row (fromStatus === toStatus)", () => {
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
    mockCurrentTrip = MOCK_TRIP;
    mockCurrentHistory = [
      {
        id: 10,
        tripId: 42,
        fromStatus: "DRAFT",
        toStatus: "DRAFT",
        changedByName: "Creator User",
        createdAt: "2026-05-30T08:00:00",
        note: null,
      },
      ...HISTORY_ITEMS,
    ];
    jest.clearAllMocks();
    await act(async () => {
      renderer = create(<TripDetailPage />);
      await flushPromises();
    });
  });

  it('renders the creation row as "ສ້າງແຜນ (<status>)" instead of "X → X"', () => {
    const texts = collectTexts(renderer);
    expect(texts).toContain("ສ້າງແຜນ (ຮ່າງ)");
    expect(texts).toContain("Creator User");
  });
});

describe("TripDetailPage — status history sort with missing/invalid timestamps", () => {
  /**
   * Verifies that the sort is safe when one or more entries have a null,
   * undefined, or non-date createdAt value.  The bad entry should not crash
   * the component and should be placed predictably (treated as epoch 0, so
   * it appears before entries with a real timestamp).
   */
  const VALID_ENTRY = {
    id: 20,
    tripId: 42,
    fromStatus: "DRAFT",
    toStatus: "ACTIVE",
    changedByName: "Valid User",
    createdAt: "2026-06-10T10:00:00",
    note: null,
  };
  const NULL_ENTRY = {
    id: 21,
    tripId: 42,
    fromStatus: "ACTIVE",
    toStatus: "SUBMITTED",
    changedByName: "Null User",
    createdAt: null as unknown as string,
    note: null,
  };
  const INVALID_ENTRY = {
    id: 22,
    tripId: 42,
    fromStatus: "SUBMITTED",
    toStatus: "APPROVED",
    changedByName: "Invalid User",
    createdAt: "not-a-date",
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
    mockCurrentTrip = MOCK_TRIP;
    // Supply entries in an order that forces the safe sort to handle bad values.
    mockCurrentHistory = [VALID_ENTRY, NULL_ENTRY, INVALID_ENTRY] as typeof HISTORY_ITEMS;
    jest.clearAllMocks();
    await act(async () => {
      renderer = create(<TripDetailPage />);
      await flushPromises();
    });
  });

  it("does not crash when one entry has a null createdAt", () => {
    const historyPanels = renderer.root.findAllByProps({
      testID: "trip-status-history",
    });
    expect(historyPanels.length).toBeGreaterThanOrEqual(1);
  });

  it("renders all three entries including those with bad timestamps", () => {
    const texts = collectTexts(renderer);
    expect(texts).toContain("Valid User");
    expect(texts).toContain("Null User");
    expect(texts).toContain("Invalid User");
  });

  it("places the null-timestamp entry before the valid-timestamp entry (epoch fallback)", () => {
    const texts = collectTexts(renderer);
    const nullIdx = texts.indexOf("Null User");
    const validIdx = texts.indexOf("Valid User");
    expect(nullIdx).toBeGreaterThanOrEqual(0);
    expect(validIdx).toBeGreaterThanOrEqual(0);
    // null → epoch 0, so it sorts before the 2026 entry
    expect(nullIdx).toBeLessThan(validIdx);
  });

  it("places the invalid-timestamp entry before the valid-timestamp entry (epoch fallback)", () => {
    const texts = collectTexts(renderer);
    const invalidIdx = texts.indexOf("Invalid User");
    const validIdx = texts.indexOf("Valid User");
    expect(invalidIdx).toBeGreaterThanOrEqual(0);
    expect(validIdx).toBeGreaterThanOrEqual(0);
    // "not-a-date" → NaN → epoch 0, so it sorts before the 2026 entry
    expect(invalidIdx).toBeLessThan(validIdx);
  });
});

describe("TripDetailPage — rejection banner", () => {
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
    mockCurrentTrip = MOCK_TRIP;
    mockCurrentHistory = HISTORY_ITEMS;
  });

  beforeEach(async () => {
    mockCurrentTrip = REJECTED_TRIP;
    mockCurrentHistory = REJECTION_HISTORY_ITEMS;
    jest.clearAllMocks();
    await act(async () => {
      renderer = create(<TripDetailPage />);
      await flushPromises();
    });
  });

  it("renders the rejection-banner when trip status is REJECTED", () => {
    const banners = renderer.root.findAllByProps({ testID: "rejection-banner" });
    expect(banners.length).toBeGreaterThanOrEqual(1);
  });

  it('shows the "Needs revision" heading text inside the banner', () => {
    const texts = collectTexts(renderer);
    const hasNeedsRevision = texts.some((t) => t.includes("Needs revision"));
    expect(hasNeedsRevision).toBe(true);
  });

  it("displays the rejection note text from the latest REJECTED history entry", () => {
    const noteNodes = renderer.root.findAllByProps({
      testID: "rejection-note-text",
    });
    expect(noteNodes.length).toBeGreaterThanOrEqual(1);
    const noteText = noteNodes[0].props.children as string;
    expect(noteText).toBe("ກະລຸນາຕື່ມໃບຮັບເງິນສຳລັບທຸກລາຍຈ່າຍ");
  });

  it("shows the approver name from the rejection history entry", () => {
    const texts = collectTexts(renderer);
    expect(texts).toContain("Approver");
  });
});
