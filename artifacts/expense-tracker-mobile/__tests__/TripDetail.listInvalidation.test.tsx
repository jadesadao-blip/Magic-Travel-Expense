/**
 * Verifies that queryClient.invalidateQueries is called with
 * getInfiniteListTripsQueryKey() after a successful (or failed) expense
 * deletion on the trip detail page (app/(home)/trip/[id].tsx).
 *
 * Without this invalidation the trip-list screen would show a stale
 * totalSpent / OVER_BUDGET state until the user pulls to refresh.
 *
 * Strategy
 * --------
 * The component calls useDeleteExpense with a mutation options object that
 * contains onSuccess / onError callbacks.  We capture those callbacks by
 * intercepting the useDeleteExpense call during render, then invoke them
 * directly — this exercises the real callback code without having to
 * simulate the full UI delete interaction.
 *
 * Covered
 *   ✓ onSuccess → getInfiniteListTripsQueryKey() invalidated
 *   ✓ onError   → getInfiniteListTripsQueryKey() still invalidated
 *                  (keeps UI in sync when delete fails on the server)
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

const mockInvalidateQueries = jest.fn();

type MutationOptions = {
  onSuccess?: () => void;
  onError?: () => void;
};
let capturedMutationOptions: MutationOptions = {};

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  useGetTripPerDiem: () => ({ data: undefined, isLoading: false, isError: false, refetch: jest.fn() }),
  getGetTripPerDiemQueryKey: (id: number) => ["trip-per-diem", id],
  useGeneratePerDiem: () => ({ mutate: jest.fn(), isPending: false }),
  usePatchPerDiemRecord: () => ({ mutate: jest.fn(), isPending: false }),
  useListExchangeLogs: () => ({ data: undefined, isLoading: false }),
  getListExchangeLogsQueryKey: (id: number) => ["exchange-logs", id],
  useGetTrip: () => ({ data: undefined, isPending: true }),
  useGetTripTimeline: () => ({ data: undefined, isPending: true }),
  useGetTripSummary: () => ({ data: undefined }),
  useGetCurrentUser: () => ({ data: undefined }),
  useDeleteExpense: (opts: { mutation: MutationOptions }) => {
    capturedMutationOptions = opts.mutation;
    return { mutate: jest.fn() };
  },
  useTransitionTripStatus: () => ({ mutate: jest.fn(), isPending: false }),
  getGetTripQueryKey: (id: number) => ["trip", id],
  getGetTripTimelineQueryKey: (id: number) => ["trip-timeline", id],
  getGetTripSummaryQueryKey: (id: number) => ["trip-summary", id],
  getInfiniteListTripsQueryKey: () => ["/api/trips", "infinite"],
  getGetStorageObjectQueryKey: (path: string) => ["storage-object", path],
  useGetStorageObject: () => ({ data: undefined, isLoading: false, isError: false }),
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
  useQuery: () => ({ data: undefined, isPending: false }),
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
import { act, create } from "react-test-renderer";
import TripDetailPage from "../app/(home)/trip/[id]";

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("TripDetailPage — trip list cache invalidation after delete", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    capturedMutationOptions = {};
  });

  it("invalidates the infinite trips list when deleteExpense succeeds", async () => {
    await act(async () => {
      create(<TripDetailPage />);
      await flushPromises();
    });

    expect(capturedMutationOptions.onSuccess).toBeDefined();

    act(() => {
      capturedMutationOptions.onSuccess?.();
    });

    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: ["/api/trips", "infinite"],
    });
  });

  it("invalidates the infinite trips list when deleteExpense errors (recovery invalidation)", async () => {
    await act(async () => {
      create(<TripDetailPage />);
      await flushPromises();
    });

    expect(capturedMutationOptions.onError).toBeDefined();

    act(() => {
      capturedMutationOptions.onError?.();
    });

    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: ["/api/trips", "infinite"],
    });
  });
});
