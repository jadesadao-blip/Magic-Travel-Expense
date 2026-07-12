/**
 * Tests for status-transition toast/alert feedback in the mobile TripDetail
 * page (app/(home)/trip/[id].tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * `useTransitionTripStatus` is called with a mutation options object that
 * holds `onSuccess` and `onError` callbacks.  Without coverage a regression
 * could silently drop either feedback path.
 *
 * Strategy
 * --------
 * Intercept `useTransitionTripStatus` during render and capture the
 * `mutation.onSuccess` / `mutation.onError` callbacks.  After the component
 * mounts, invoke the callbacks directly and assert side-effects.
 *
 * Covered
 *   ✓ onSuccess sets the toast message to the correct Lao status label
 *     – "ລໍຖ້າອະນຸມັດ" for status SUBMITTED
 *     – "ກຳລັງເດີນທາງ"  for status ACTIVE
 *   ✓ onError calls Alert.alert with the Lao error title and message
 *     (Alert.alert is the standard mobile "error toast" — the task requires
 *     "error toast/alert" and Alert is the React Native equivalent)
 *   ✓ onError does NOT call Alert on a successful transition
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ──────

const mockInvalidateQueries = jest.fn();

type TransitionMutationOptions = {
  onSuccess?: (data: unknown, variables: unknown) => void;
  onError?: () => void;
};
let capturedTransitionOptions: TransitionMutationOptions = {};

// ── module mocks (must precede any component import) ──────────────────────────

const mockTrip = {
  id: 42,
  tripName: "Test Trip",
  status: "ACTIVE",
  startDate: "2026-01-01",
  endDate: "2026-01-07",
  destination: null,
  projectCode: null,
  ownerId: 1,
  ownerName: "Owner",
  baseCurrency: "LAK",
  totalBudget: 1_000_000,
  totalSpent: 0,
  noBillLimitLak: null,
  categories: [],
  participants: [],
  exchangeRates: [],
  myRole: "OWNER",
};

jest.mock("@workspace/api-client-react", () => ({
  useGetTripPerDiem: () => ({ data: undefined, isLoading: false, isError: false, refetch: jest.fn() }),
  getGetTripPerDiemQueryKey: (id: number) => ["trip-per-diem", id],
  useGeneratePerDiem: () => ({ mutate: jest.fn(), isPending: false }),
  usePatchPerDiemRecord: () => ({ mutate: jest.fn(), isPending: false }),
  useListExchangeLogs: () => ({ data: undefined, isLoading: false }),
  getListExchangeLogsQueryKey: (id: number) => ["exchange-logs", id],
  useGetTrip: () => ({ data: mockTrip, isPending: false, isRefetching: false, refetch: jest.fn() }),
  useGetTripTimeline: () => ({ data: [], isPending: false, refetch: jest.fn() }),
  useGetTripSummary: () => ({ data: undefined }),
  useGetCurrentUser: () => ({ data: { id: 1, fullName: "Owner User", role: "EMPLOYEE" } }),
  useDeleteExpense: () => ({ mutate: jest.fn() }),
  useTransitionTripStatus: (opts: { mutation: TransitionMutationOptions }) => {
    capturedTransitionOptions = opts.mutation;
    return { mutate: jest.fn(), isPending: false };
  },
  customFetch: () => Promise.resolve([]),
  getGetTripQueryKey: (id: number) => ["trip", id],
  getGetTripTimelineQueryKey: (id: number) => ["trip-timeline", id],
  getGetTripSummaryQueryKey: (id: number) => ["trip-summary", id],
  getInfiniteListTripsQueryKey: () => ["trips-infinite"],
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
    warning: "#f59e0b",
    success: "#22c55e",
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
import { Alert } from "react-native";
import { act, create } from "react-test-renderer";
import TripDetailPage from "../app/(home)/trip/[id]";

// Use fake timers globally so that showStatusToast's setTimeout (and
// Animated.timing callbacks) don't fire after Jest environment teardown.
beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function renderAndCapture() {
  capturedTransitionOptions = {};
  await act(async () => {
    create(<TripDetailPage />);
    await flushPromises();
  });
  return capturedTransitionOptions;
}

// ── tests: onSuccess toast message ────────────────────────────────────────────

describe("TripDetailPage — transitionStatus onSuccess toast", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    capturedTransitionOptions = {};
  });

  it("captures onSuccess from useTransitionTripStatus mutation options", async () => {
    const opts = await renderAndCapture();
    expect(opts.onSuccess).toBeDefined();
  });

  it('sets toast message to "ລໍຖ້າອະນຸມັດ" when transitioning to SUBMITTED', async () => {
    let renderer: ReturnType<typeof create>;

    await act(async () => {
      renderer = create(<TripDetailPage />);
      await flushPromises();
    });

    act(() => {
      capturedTransitionOptions.onSuccess?.(
        {},
        { data: { status: "SUBMITTED" } },
      );
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const root = renderer!.root as any;
    const toastViews = root.findAll(
      (node: { props?: { testID?: string } }) =>
        node.props?.testID === "status-toast",
    );
    expect(toastViews.length).toBeGreaterThan(0);

    const texts: string[] = [];
    toastViews[0].findAll((n: { props?: { children?: unknown } }) => {
      if (typeof n.props?.children === "string") {
        texts.push(n.props.children);
      }
      return false;
    });
    expect(texts).toContain("ລໍຖ້າອະນຸມັດ");
  });

  it('sets toast message to "ກຳລັງເດີນທາງ" when transitioning to ACTIVE', async () => {
    let renderer: ReturnType<typeof create>;

    await act(async () => {
      renderer = create(<TripDetailPage />);
      await flushPromises();
    });

    act(() => {
      capturedTransitionOptions.onSuccess?.({}, { data: { status: "ACTIVE" } });
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const root = renderer!.root as any;
    const toastViews = root.findAll(
      (node: { props?: { testID?: string } }) =>
        node.props?.testID === "status-toast",
    );
    expect(toastViews.length).toBeGreaterThan(0);

    const texts: string[] = [];
    toastViews[0].findAll((n: { props?: { children?: unknown } }) => {
      if (typeof n.props?.children === "string") {
        texts.push(n.props.children);
      }
      return false;
    });
    expect(texts).toContain("ກຳລັງເດີນທາງ");
  });

  it("invalidates the trip query key on success", async () => {
    await act(async () => {
      create(<TripDetailPage />);
      await flushPromises();
    });

    act(() => {
      capturedTransitionOptions.onSuccess?.({}, { data: { status: "SUBMITTED" } });
    });

    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: ["trip", 42],
    });
  });
});

// ── tests: onError Alert ───────────────────────────────────────────────────────

describe("TripDetailPage — transitionStatus onError alert", () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    capturedTransitionOptions = {};
    alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });

  afterEach(() => {
    alertSpy.mockRestore();
  });

  it("captures onError from useTransitionTripStatus mutation options", async () => {
    const opts = await renderAndCapture();
    expect(opts.onError).toBeDefined();
  });

  it('calls Alert.alert with "ຂໍ້ຜິດພາດ" when the status transition fails', async () => {
    await renderAndCapture();

    act(() => {
      capturedTransitionOptions.onError?.();
    });

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const [title, message] = alertSpy.mock.calls[0] as [string, string];
    expect(title).toBe("ຂໍ້ຜິດພາດ");
    expect(message).toBe("ບໍ່ສາມາດປ່ຽນສະຖານະໄດ້");
  });

  it("does NOT call Alert.alert on a successful transition", async () => {
    await renderAndCapture();

    act(() => {
      capturedTransitionOptions.onSuccess?.({}, { data: { status: "ACTIVE" } });
    });

    expect(alertSpy).not.toHaveBeenCalled();
  });
});
