/**
 * Verifies that queryClient.invalidateQueries is called with
 * getInfiniteListTripsQueryKey() after a successful status transition from
 * the trips list screen (app/(home)/(tabs)/index.tsx).
 *
 * This is the PRIMARY mobile clearing path — finance/admin clears trips
 * directly from the trip list via the "Clear" action sheet.
 *
 * Strategy
 * --------
 * TripsScreen calls useTransitionTripStatus with a config object:
 *   useTransitionTripStatus({ mutation: { onSuccess: ... } })
 * We intercept that call, capture the onSuccess callback, then invoke it
 * directly — verifying the real invalidation logic without needing to
 * simulate the full ActionSheet UI.
 *
 * Covered
 *   ✓ onSuccess → getInfiniteListTripsQueryKey() invalidated
 *   ✓ CLEARED variables (paymentMethod: "CASH") handled correctly
 *   ✓ APPROVED / REJECTED transitions also trigger list invalidation
 */

const mockInvalidateQueries = jest.fn();

type TransitionMutationConfig = {
  onSuccess?: (data: unknown, variables: unknown) => void;
};
let capturedMutationConfig: TransitionMutationConfig = {};

jest.mock("@workspace/api-client-react", () => ({
  useInfiniteListTrips: () => ({
    data: undefined,
    isPending: true,
    isLoading: true,
    isFetchingNextPage: false,
    hasNextPage: false,
    fetchNextPage: jest.fn(),
    refetch: jest.fn(),
    isRefetching: false,
  }),
  useGetCurrentUser: () => ({ data: undefined }),
  useGetDashboard: () => ({ data: undefined }),
  useListTrips: () => ({ data: undefined }),
  getListTripsQueryKey: () => ["/api/trips"],
  useTransitionTripStatus: (opts: { mutation: TransitionMutationConfig }) => {
    capturedMutationConfig = opts.mutation;
    return { mutate: jest.fn(), isPending: false };
  },
  getInfiniteListTripsQueryKey: () => ["/api/trips", "infinite"],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
  useQuery: () => ({ data: undefined, isPending: false }),
}));

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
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

jest.mock("@/components/SkeletonBone", () => ({
  SkeletonBone: () => null,
}));

jest.mock("@/components/AndroidActionSheet", () => ({
  AndroidActionSheet: () => null,
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

import React from "react";
import { Animated } from "react-native";
import { act, create } from "react-test-renderer";
import TripsScreen from "../app/(home)/(tabs)/index";

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("TripsScreen — trip list cache invalidation after status transition (primary mobile clearing path)", () => {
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
    capturedMutationConfig = {};
  });

  it("captures the useTransitionTripStatus onSuccess from TripsScreen", async () => {
    await act(async () => {
      create(<TripsScreen />);
      await flushPromises();
    });

    expect(capturedMutationConfig.onSuccess).toBeDefined();
  });

  it("invalidates the infinite trips list on successful CLEARED transition", async () => {
    await act(async () => {
      create(<TripsScreen />);
      await flushPromises();
    });

    act(() => {
      capturedMutationConfig.onSuccess?.(
        {},
        { tripId: 7, data: { status: "CLEARED", paymentMethod: "CASH" } },
      );
    });

    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: ["/api/trips", "infinite"],
    });
  });

  it("invalidates the infinite trips list on APPROVED transition", async () => {
    await act(async () => {
      create(<TripsScreen />);
      await flushPromises();
    });

    act(() => {
      capturedMutationConfig.onSuccess?.(
        {},
        { tripId: 7, data: { status: "APPROVED" } },
      );
    });

    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: ["/api/trips", "infinite"],
    });
  });

  it("invalidates the infinite trips list on REJECTED transition", async () => {
    await act(async () => {
      create(<TripsScreen />);
      await flushPromises();
    });

    act(() => {
      capturedMutationConfig.onSuccess?.(
        {},
        { tripId: 7, data: { status: "REJECTED" } },
      );
    });

    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: ["/api/trips", "infinite"],
    });
  });
});
