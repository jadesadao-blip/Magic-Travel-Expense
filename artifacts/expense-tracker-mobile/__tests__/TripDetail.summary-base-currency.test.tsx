/**
 * Verifies the trip-currency display on the MAIN trip detail SUMMARY cards and
 * per-day timeline totals (app/(home)/trip/[id].tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The mobile timeline expense rows already surface each expense in the trip's
 * base (plan) currency, matching the web. This extends that consistency to the
 * summary cards (Spent / Budget / Remaining) and each day's total, which the web
 * also shows converted into the plan currency with a kip sub-line. Before this
 * change those figures read in kip only, so a foreign-base trip could show the
 * expense rows in USD while the summary + day totals still read in kip.
 *
 * Covered
 *   ✓ foreign-base (USD) trip: Spent/Budget/Remaining lead with the USD figure
 *     and carry a "≈ ₭…" kip sub-line; the raw kip value stays reachable via the
 *     trip-total-lak testID
 *   ✓ foreign-base day total: shows the USD equivalent headline + "≈ ₭…" kip
 *   ✓ LAK-base trip: summary cards and day totals show kip only (unchanged), no
 *     USD headline and no "≈" prefix
 */

// ── shared fixtures ───────────────────────────────────────────────────────────

type Cat = {
  id: number;
  categoryName: string;
  subItem: string | null;
  currency: string;
  allocatedAmount: number;
  allocatedAmountLak: number;
  spentAmount: number;
};

function makeTrip(opts: { baseCurrency: string; usdBudget: boolean }) {
  const { baseCurrency, usdBudget } = opts;
  const categories: Cat[] = usdBudget
    ? [
        {
          id: 1,
          categoryName: "ຄ່າອາຫານ",
          subItem: null,
          currency: "USD",
          allocatedAmount: 200,
          allocatedAmountLak: 3_300_000,
          spentAmount: 0,
        },
      ]
    : [
        {
          id: 1,
          categoryName: "ຄ່າອາຫານ",
          subItem: null,
          currency: "LAK",
          allocatedAmount: 3_300_000,
          allocatedAmountLak: 3_300_000,
          spentAmount: 0,
        },
      ];
  return {
    id: 42,
    tripName: "Test Trip",
    destination: "Singapore",
    startDate: "2026-06-01",
    endDate: "2026-06-03",
    status: "ACTIVE",
    baseCurrency,
    // 1,650,000 spent of a 3,300,000 budget → 50% used, 1,650,000 remaining.
    totalBudget: 3_300_000,
    totalSpent: 1_650_000,
    // A USD exchange rate so lakToPlan() can convert to the base currency.
    exchangeRates: usdBudget ? [{ currency: "USD", rate: 16_500 }] : [],
    categories,
    participants: [],
    hasOverBudget: false,
  };
}

// ── mutable switches (jest allows `mock`-prefixed vars inside jest.mock) ───────

/* eslint-disable prefer-const */
let mockCurrentTrip: ReturnType<typeof makeTrip> = makeTrip({ baseCurrency: "USD", usdBudget: true });
let mockCurrentTimeline: Array<{
  dayNumber: number;
  date: string;
  dailyBudget: number;
  totalLak: number;
  expenses: unknown[];
}> = [];
/* eslint-enable prefer-const */

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  useGetTripPerDiem: () => ({ data: undefined, isLoading: false, isError: false, refetch: jest.fn() }),
  getGetTripPerDiemQueryKey: (id: number) => ["trip-per-diem", id],
  useGeneratePerDiem: () => ({ mutate: jest.fn(), isPending: false }),
  usePatchPerDiemRecord: () => ({ mutate: jest.fn(), isPending: false }),
  useListExchangeLogs: () => ({ data: undefined, isLoading: false }),
  getListExchangeLogsQueryKey: (id: number) => ["exchange-logs", id],
  useGetTrip: () => ({ data: mockCurrentTrip, isLoading: false, refetch: jest.fn() }),
  useGetTripTimeline: () => ({
    data: mockCurrentTimeline,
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
  useQuery: () => ({ data: [] }),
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
import type { ReactTestInstance, ReactTestRenderer } from "react-test-renderer";
import TripDetailPage from "../app/(home)/trip/[id]";

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

// Collect every string in the subtree of a node so we can assert on the
// concatenated text content (like within(row).textContent on web).
function textOf(node: ReactTestInstance): string {
  const parts: string[] = [];
  function walk(n: ReactTestInstance | string) {
    if (typeof n === "string") {
      parts.push(n);
      return;
    }
    if (typeof n.props?.children === "string") {
      parts.push(n.props.children);
    }
    (n.children ?? []).forEach((c) => walk(c as ReactTestInstance | string));
  }
  walk(node);
  return parts.join("");
}

async function renderPage() {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(<TripDetailPage />);
    await flushPromises();
  });
  return renderer;
}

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

// ── tests ─────────────────────────────────────────────────────────────────────

describe("TripDetailPage — summary + day totals in the plan currency", () => {
  it("foreign-base trip: summary cards lead with USD and carry a ≈ ₭ kip sub-line", async () => {
    mockCurrentTrip = makeTrip({ baseCurrency: "USD", usdBudget: true });
    mockCurrentTimeline = [];
    const renderer = await renderPage();

    // Spent = 1,650,000 ₭ / 16,500 = 100 USD; the raw kip value stays reachable
    // through the trip-total-lak testID (used by the parity e2e).
    const kipSub = renderer.root.findByProps({ testID: "trip-total-lak" });
    expect(textOf(kipSub)).toContain("≈");
    expect(textOf(kipSub)).toContain("1,650,000");

    // The overview block leads with the USD figures for Spent + Budget.
    const rootText = textOf(renderer.root);
    expect(rootText).toContain("$100.00 USD"); // Spent
    expect(rootText).toContain("$200.00 USD"); // Budget (3,300,000 / 16,500)

    // Remaining card: 1,650,000 remaining → 100 USD, with a kip sub-line.
    const remaining = renderer.root.findByProps({ testID: "budget-remaining-label" });
    expect(textOf(remaining)).toContain("$100");
    expect(textOf(remaining)).not.toContain("₭"); // headline is USD, not kip
  });

  it("foreign-base trip: each day total shows the USD headline + ≈ ₭ kip", async () => {
    mockCurrentTrip = makeTrip({ baseCurrency: "USD", usdBudget: true });
    mockCurrentTimeline = [
      { dayNumber: 1, date: "2026-06-01", dailyBudget: 0, totalLak: 165_000, expenses: [] },
    ];
    const renderer = await renderPage();

    // 165,000 ₭ / 16,500 = 10 USD headline.
    const dayTotal = renderer.root.findByProps({ testID: "timeline-day-total-1" });
    expect(textOf(dayTotal)).toMatch(/\$10\.00\s*USD/);
    // Kip equivalent on its own sub-line with the ≈ prefix.
    const dayKip = renderer.root.findByProps({ testID: "timeline-day-total-lak-1" });
    expect(textOf(dayKip)).toContain("≈");
    expect(textOf(dayKip)).toContain("165,000");
  });

  it("LAK-base trip: summary cards and day totals show kip only (no USD, no ≈)", async () => {
    mockCurrentTrip = makeTrip({ baseCurrency: "LAK", usdBudget: false });
    mockCurrentTimeline = [
      { dayNumber: 1, date: "2026-06-01", dailyBudget: 0, totalLak: 1_650_000, expenses: [] },
    ];
    const renderer = await renderPage();

    // Spent headline carries the trip-total-lak testID directly (no sub-line).
    const spent = renderer.root.findByProps({ testID: "trip-total-lak" });
    expect(textOf(spent)).toContain("1,650,000");
    expect(textOf(spent)).not.toContain("≈");

    // No USD anywhere in the overview and no ≈ prefix on the day total.
    const overview = renderer.root.findByProps({ testID: "budget-pct-label" }).parent!.parent!;
    expect(textOf(overview)).not.toContain("USD");
    const dayTotal = renderer.root.findByProps({ testID: "timeline-day-total-1" });
    expect(textOf(dayTotal)).toContain("1,650,000");
    expect(textOf(dayTotal)).not.toContain("≈");
    // No separate kip sub-line for a LAK-base day total.
    expect(renderer.root.findAllByProps({ testID: "timeline-day-total-lak-1" })).toHaveLength(0);
  });
});
