/**
 * Rendering tests for the FOREIGN-CURRENCY presentation of the mobile trip
 * summary overview card and category subtotal footer
 * (app/(home)/trip/summary.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The exported PDF report presents USD-disbursed trips with per-currency
 * budget/spent/remaining plus kip equivalents. The on-screen summary must
 * match: the overview card shows one line per currency (native amount for
 * non-LAK, kip for LAK) with a "≈ ₭…" kip-equivalent line, and the category
 * subtotal footer renders even for SINGLE-currency foreign trips (previously
 * it only appeared when more than one currency was involved). Kip-only trips
 * are unchanged.
 *
 * Locked in:
 *   ✓ USD-only trip: overview budget/spent render "$…" with "≈ ₭…" lines,
 *     the balance row is kip-labelled (never "… USD" for a kip aggregate),
 *     and the category subtotal footer renders (USD block + grand total)
 *   ✓ Mixed USD+LAK trip: one line per currency in the overview stacks
 *   ✓ Kip-only trip: single "amount LAK" lines, no "≈" equivalents, no
 *     subtotal footer (unchanged behaviour)
 *   ✓ Zero-rate fallback: a foreign-currency category with no allocation
 *     contributes its raw kip spend to the subtotal (web parity) instead of
 *     being silently dropped
 */

import type { TripSummary } from "@workspace/api-client-react";

// ── mutable fixture (jest allows `mock`-prefixed vars inside jest.mock) ──────

let mockSummary: TripSummary;

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  useGetTripSummary: () => ({ data: mockSummary, isLoading: false }),
  useGetTrip: () => ({ data: { id: 42, status: "ACTIVE" } }),
  useGetSettlementPreview: () => ({ data: undefined }),
  useDeleteExpense: () => ({ mutate: jest.fn() }),
  getGetSettlementPreviewQueryKey: (id: number) => ["settlement-preview", id],
  getGetTripQueryKey: (id: number) => ["trip", id],
  getGetTripSummaryQueryKey: (id: number) => ["trip-summary", id],
  getInfiniteListTripsQueryKey: () => ["trips-infinite"],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}));

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ tripId: "42" }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, top: 0, left: 0, right: 0 }),
}));

jest.mock("react-native-gesture-handler", () => ({
  Swipeable: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock("lucide-react-native", () => ({
  ChevronDown: () => null,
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

jest.mock("@/utils/participantName", () => ({
  formatRecordedBy: () => null,
}));

jest.mock("@/components/AddExpenseSheet", () => ({
  AddExpenseSheet: () => null,
}));

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn().mockResolvedValue(null),
    setItem: jest.fn().mockResolvedValue(undefined),
  },
}));

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create } from "react-test-renderer";
import type { ReactTestInstance, ReactTestRenderer } from "react-test-renderer";
import TripSummaryScreen from "../app/(home)/trip/summary";

// ── helpers ───────────────────────────────────────────────────────────────────

interface CategoryFixture {
  id: number;
  categoryName: string;
  currency: string;
  allocatedAmount: number;
  allocatedAmountLak: number;
  spentAmount: number;
  remaining: number;
}

function makeSummary(
  categories: CategoryFixture[],
  overrides: Partial<Record<string, unknown>> = {},
): TripSummary {
  const totalBudget = categories.reduce((s, c) => s + c.allocatedAmountLak, 0);
  const totalSpent = categories.reduce((s, c) => s + c.spentAmount, 0);
  return {
    tripId: 42,
    tripName: "FCY Overview Test Trip",
    ownerName: "Test Owner",
    baseCurrency: "LAK",
    totalBudget,
    totalSpent,
    balance: totalBudget - totalSpent,
    balanceType: "REFUND",
    reserveRemaining: null,
    categories,
    days: [],
    ...overrides,
  } as unknown as TripSummary;
}

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function textOf(node: ReactTestInstance): string {
  const parts: string[] = [];
  function walk(n: ReactTestInstance | string) {
    if (typeof n === "string") {
      parts.push(n);
      return;
    }
    (n.children ?? []).forEach((c) => walk(c as ReactTestInstance | string));
  }
  walk(node);
  return parts.join("");
}

async function renderScreen() {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(<TripSummaryScreen />);
    await flushPromises();
  });
  return renderer;
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("TripSummaryScreen — foreign-currency overview & subtotal footer", () => {
  it("USD-only trip: per-currency overview lines with kip equivalents and USD subtotal footer", async () => {
    // Single foreign currency: $100 per-diem @ ₭20,000 = ₭2,000,000, spent
    // ₭500,000 (= $25).
    mockSummary = makeSummary(
      [
        {
          id: 1,
          categoryName: "Per diem",
          currency: "USD",
          allocatedAmount: 100,
          allocatedAmountLak: 2_000_000,
          spentAmount: 500_000,
          remaining: 1_500_000,
        },
      ],
      { baseCurrency: "USD" },
    );
    const renderer = await renderScreen();

    // Overview budget row: USD amount with the ≈ kip line.
    const budgetStack = renderer.root.findByProps({
      testID: "overview-budget-by-currency",
    });
    expect(textOf(budgetStack)).toContain("$100");
    expect(textOf(budgetStack)).toContain("≈ ₭ 2,000,000");

    // Overview spent row: USD spend + kip equivalent.
    const spentStack = renderer.root.findByProps({
      testID: "overview-spent-by-currency",
    });
    expect(textOf(spentStack)).toContain("$25");
    expect(textOf(spentStack)).toContain("≈ ₭ 500,000");

    // The kip balance must never be mislabelled with the trip base currency.
    const rootText = textOf(renderer.root);
    expect(rootText).not.toContain("1,500,000 USD");
    expect(rootText).toContain("₭ 1,500,000");

    // The per-currency subtotal footer renders even for a SINGLE foreign
    // currency (this used to require >1 currency).
    const footer = renderer.root.findByProps({ testID: "category-subtotals" });
    const usdBlock = renderer.root.findByProps({
      testID: "category-subtotal-USD",
    });
    expect(textOf(usdBlock)).toContain("$100");
    expect(textOf(usdBlock)).toContain("≈ ₭ 2,000,000");
    expect(textOf(footer)).toContain("₭ 2,000,000");
  });

  it("mixed USD+LAK trip: one overview line per currency", async () => {
    mockSummary = makeSummary([
      {
        id: 1,
        categoryName: "Per diem",
        currency: "USD",
        allocatedAmount: 200,
        allocatedAmountLak: 4_000_000,
        spentAmount: 2_000_000,
        remaining: 2_000_000,
      },
      {
        id: 2,
        categoryName: "Fuel",
        currency: "LAK",
        allocatedAmount: 1_000_000,
        allocatedAmountLak: 1_000_000,
        spentAmount: 300_000,
        remaining: 700_000,
      },
    ]);
    const renderer = await renderScreen();

    const budgetText = textOf(
      renderer.root.findByProps({ testID: "overview-budget-by-currency" }),
    );
    expect(budgetText).toContain("$200");
    expect(budgetText).toContain("₭ 1,000,000");
    expect(budgetText).toContain("≈ ₭ 5,000,000");

    const spentText = textOf(
      renderer.root.findByProps({ testID: "overview-spent-by-currency" }),
    );
    expect(spentText).toContain("$100");
    expect(spentText).toContain("₭ 300,000");
    expect(spentText).toContain("≈ ₭ 2,300,000");

    // Footer renders both currency blocks.
    expect(
      renderer.root.findAllByProps({ testID: "category-subtotal-USD" }).length,
    ).toBeGreaterThan(0);
    expect(
      renderer.root.findAllByProps({ testID: "category-subtotal-LAK" }).length,
    ).toBeGreaterThan(0);
  });

  it("kip-only trip: unchanged single-line overview, no ≈ equivalents, no footer", async () => {
    mockSummary = makeSummary([
      {
        id: 1,
        categoryName: "Fuel",
        currency: "LAK",
        allocatedAmount: 3_000_000,
        allocatedAmountLak: 3_000_000,
        spentAmount: 1_000_000,
        remaining: 2_000_000,
      },
    ]);
    const renderer = await renderScreen();

    // No per-currency stacks and no subtotal footer for kip-only trips.
    expect(
      renderer.root.findAllByProps({ testID: "overview-budget-by-currency" }),
    ).toHaveLength(0);
    expect(
      renderer.root.findAllByProps({ testID: "overview-spent-by-currency" }),
    ).toHaveLength(0);
    expect(
      renderer.root.findAllByProps({ testID: "category-subtotals" }),
    ).toHaveLength(0);

    const rootText = textOf(renderer.root);
    expect(rootText).toContain("3,000,000 LAK");
    expect(rootText).toContain("1,000,000 LAK");
    expect(rootText).not.toContain("$");
  });

  it("zero-rate foreign category: raw kip spend still counted in the subtotal (web parity)", async () => {
    mockSummary = makeSummary([
      {
        id: 1,
        categoryName: "Per diem",
        currency: "USD",
        allocatedAmount: 100,
        allocatedAmountLak: 2_000_000,
        spentAmount: 0,
        remaining: 2_000_000,
      },
      {
        // No allocation → rate is unknown; the ₭400,000 spend must not be
        // silently dropped from the USD subtotal (falls back to raw kip,
        // matching the web summary page).
        id: 2,
        categoryName: "Unbudgeted",
        currency: "USD",
        allocatedAmount: 0,
        allocatedAmountLak: 0,
        spentAmount: 400_000,
        remaining: -400_000,
      },
    ]);
    const renderer = await renderScreen();

    const usdBlock = textOf(
      renderer.root.findByProps({ testID: "category-subtotal-USD" }),
    );
    // spentOrig = 0/rate + raw 400,000 fallback → "$400,000" (raw kip figure
    // in the USD slot, exactly like the web page renders it).
    expect(usdBlock).toContain("$400,000");
    // The kip equivalent line carries the true kip total.
    expect(usdBlock).toContain("≈ ₭ 400,000");
  });
});
