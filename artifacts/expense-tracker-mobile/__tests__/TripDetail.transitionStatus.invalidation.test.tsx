/**
 * Verifies that queryClient.invalidateQueries is called with
 * getInfiniteListTripsQueryKey() after a successful status transition on the
 * trip detail page (app/(home)/trip/[id].tsx).
 *
 * Without this invalidation, the trip-list screen would show a stale status
 * badge (e.g., still APPROVED after CLEARED) until the user pulls to refresh.
 *
 * Strategy
 * --------
 * The component calls useTransitionTripStatus with a mutation options object
 * that contains an onSuccess callback.  We capture that callback by
 * intercepting the useTransitionTripStatus call during render, then invoke it
 * directly — this exercises the real callback code without having to simulate
 * the full UI interaction.
 *
 * Covered
 *   ✓ onSuccess → getInfiniteListTripsQueryKey() invalidated
 *   ✓ onSuccess → getGetTripQueryKey(tripId) also invalidated
 *   ✓ variables with status "CLEARED" are handled (list kept in sync)
 */

const mockInvalidateQueries = jest.fn();

type TransitionMutationOptions = {
  onSuccess?: (data: unknown, variables: unknown) => void;
};
let capturedTransitionOptions: TransitionMutationOptions = {};

jest.mock("@workspace/api-client-react", () => ({
  useGetTripPerDiem: () => ({ data: undefined, isLoading: false, isError: false, refetch: jest.fn() }),
  getGetTripPerDiemQueryKey: (id: number) => ["trip-per-diem", id],
  useGeneratePerDiem: () => ({ mutate: jest.fn(), isPending: false }),
  usePatchPerDiemRecord: () => ({ mutate: jest.fn(), isPending: false }),
  useListExchangeLogs: () => ({ data: undefined, isLoading: false }),
  getListExchangeLogsQueryKey: (id: number) => ["exchange-logs", id],
  useGetTrip: () => ({ data: undefined, isPending: true, isLoading: true, refetch: jest.fn() }),
  useGetTripTimeline: () => ({
    data: undefined,
    isPending: true,
    isLoading: true,
    refetch: jest.fn(),
    isRefetching: false,
  }),
  useGetTripSummary: () => ({ data: undefined }),
  useGetCurrentUser: () => ({ data: undefined }),
  useDeleteExpense: () => ({ mutate: jest.fn() }),
  useTransitionTripStatus: (opts: { mutation: TransitionMutationOptions }) => {
    capturedTransitionOptions = opts.mutation;
    return { mutate: jest.fn(), isPending: false };
  },
  getGetTripQueryKey: (id: number) => ["trip", id],
  getGetTripTimelineQueryKey: (id: number) => ["trip-timeline", id],
  getGetTripSummaryQueryKey: (id: number) => ["trip-summary", id],
  getInfiniteListTripsQueryKey: () => ["/api/trips", "infinite"],
  getGetStorageObjectQueryKey: (path: string) => ["storage-object", path],
  useGetStorageObject: () => ({ data: undefined, isLoading: false, isError: false }),
  customFetch: jest.fn().mockResolvedValue([]),
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
  useQuery: () => ({ data: [], isPending: false }),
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

import React from "react";
import { Animated } from "react-native";
import { act, create } from "react-test-renderer";
import TripDetailPage from "../app/(home)/trip/[id]";

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("TripDetailPage — trip list cache invalidation after status transition", () => {
  beforeAll(() => {
    jest.useFakeTimers();
    const noopAnimation = { start: jest.fn() };
    jest
      .spyOn(Animated, "timing")
      .mockReturnValue(noopAnimation as unknown as Animated.CompositeAnimation);
    jest
      .spyOn(Animated, "parallel")
      .mockReturnValue(noopAnimation as unknown as Animated.CompositeAnimation);
  });

  afterAll(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    capturedTransitionOptions = {};
  });

  it("captures the useTransitionTripStatus onSuccess callback", async () => {
    await act(async () => {
      create(<TripDetailPage />);
      await flushPromises();
    });

    expect(capturedTransitionOptions.onSuccess).toBeDefined();
  });

  it("invalidates the infinite trips list when a status transition succeeds (SUBMITTED)", async () => {
    await act(async () => {
      create(<TripDetailPage />);
      await flushPromises();
    });

    act(() => {
      capturedTransitionOptions.onSuccess?.(
        {},
        { tripId: 42, data: { status: "SUBMITTED" } },
      );
    });

    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: ["/api/trips", "infinite"],
    });
  });

  it("invalidates the infinite trips list when transitioning to CLEARED (settlement cleared)", async () => {
    await act(async () => {
      create(<TripDetailPage />);
      await flushPromises();
    });

    act(() => {
      capturedTransitionOptions.onSuccess?.(
        {},
        { tripId: 42, data: { status: "CLEARED", paymentMethod: "CASH" } },
      );
    });

    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: ["/api/trips", "infinite"],
    });
  });

  it("also invalidates the individual trip query when CLEARED", async () => {
    await act(async () => {
      create(<TripDetailPage />);
      await flushPromises();
    });

    act(() => {
      capturedTransitionOptions.onSuccess?.(
        {},
        { tripId: 42, data: { status: "CLEARED", paymentMethod: "CASH" } },
      );
    });

    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: ["trip", 42],
    });
  });
});
