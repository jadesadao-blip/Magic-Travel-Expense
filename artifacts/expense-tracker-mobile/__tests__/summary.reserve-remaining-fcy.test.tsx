/**
 * Rendering tests for the reserve-remaining card on the mobile trip summary
 * screen (app/(home)/trip/summary.tsx, testIDs reserve-remaining-card /
 * reserve-remaining-value), focused on the FOREIGN-CURRENCY (FCY) branch.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Web e2e coverage (artifacts/expense-tracker/e2e/reserve-remaining.spec.ts)
 * already exercises the USD reserve figure end-to-end: the $ headline, the
 * "≈ ₭…" kip approximation line, and the mixed-currency collapse to LAK. The
 * mobile screen renders the same branch but only had code-level parity — no
 * automated assertion of the FCY rendering. This suite renders the real
 * TripSummaryScreen with a mocked `reserveRemaining` payload and locks in:
 *
 *   ✓ FCY under-spent: "$" + formatAmountDecimals headline (reserveReturn
 *     label), the "≈ ₭ <kip>" approximation line, the reserve budget in FCY,
 *     and the reserve spent in kip
 *   ✓ FCY over-spent: ABSOLUTE "$" headline (reserveShortfall label) and the
 *     absolute "≈ ₭ <kip>" line
 *   ✓ FCY decimals: up-to-2-decimal formatting with thousands separators
 *   ✓ LAK collapse (mixed reserve currencies → currency === "LAK"): kip
 *     headline with NO "≈" line and NO "$" anywhere in the card
 *   ✓ reserveRemaining === null → the card does not render at all
 *
 * The expected fixture numbers mirror the web e2e spec (tests 4–6):
 *   budget $100 @ ₭20,000 → ₭2,000,000; spend ₭500,000 → +₭1,500,000 = $75
 *   over-spend ₭2,500,000 → −₭500,000 = −$25 (rendered as absolute values)
 *
 * Label copy comes from the shared strings catalog (Lao default locale — the
 * I18nContext default resolves to strings.lo without a provider), so a wording
 * change updates the screen and these assertions in lockstep.
 */

import type { ReserveRemaining, TripSummary } from "@workspace/api-client-react";

// ── mutable switches (jest allows `mock`-prefixed vars inside jest.mock) ──────

let mockReserveRemaining: ReserveRemaining | null = null;

function mockMakeSummary(): TripSummary {
  return {
    tripId: 42,
    tripName: "Reserve FCY Test Trip",
    ownerName: "Test Owner",
    baseCurrency: "LAK",
    totalBudget: 7_000_000,
    totalSpent: 500_000,
    balance: 6_500_000,
    balanceType: "REFUND",
    reserveRemaining: mockReserveRemaining,
    categories: [],
    days: [],
  } as unknown as TripSummary;
}

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  useGetTripSummary: () => ({ data: mockMakeSummary(), isLoading: false }),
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
import { strings, DEFAULT_LOCALE } from "../constants/strings";

const t = strings[DEFAULT_LOCALE].summary;

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

// Collect every string LEAF in the subtree of a node so we can assert on the
// concatenated text content (like within(card).textContent on web). Only leaf
// strings are collected — reading props.children too would double-count text
// because the same string appears on the composite Text, the host node, and
// as the rendered leaf.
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

function findReserveCard(renderer: ReactTestRenderer): ReactTestInstance {
  return renderer.root.findByProps({ testID: "reserve-remaining-card" });
}

function findReserveValue(renderer: ReactTestRenderer): ReactTestInstance {
  return renderer.root.findByProps({ testID: "reserve-remaining-value" });
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("TripSummaryScreen — reserve-remaining card, foreign-currency branch", () => {
  it("under-spent USD reserve: $ headline, ≈ kip line, budget in USD, spent in kip", async () => {
    // Mirrors web e2e test 4: budget $100 @ ₭20,000 = ₭2,000,000; spend
    // ₭500,000 → remaining ₭1,500,000 = $75.
    mockReserveRemaining = {
      currency: "USD",
      budgetLak: 2_000_000,
      spentLak: 500_000,
      remainingLak: 1_500_000,
      budgetOrig: 100,
      remainingOrig: 75,
    };
    const renderer = await renderScreen();

    const card = findReserveCard(renderer);
    const cardText = textOf(card);

    // Positive remaining → the "reserve to return" label, not the shortfall.
    expect(cardText).toContain(t.reserveReturn);
    expect(cardText).not.toContain(t.reserveShortfall);

    // Headline is the FOREIGN-currency remaining ($ + formatAmountDecimals).
    expect(textOf(findReserveValue(renderer))).toBe("$75");

    // The ≈ kip approximation line accompanies the FCY headline.
    expect(cardText).toContain("≈ ₭ 1,500,000");

    // The reserve-budget breakdown also renders in USD…
    expect(cardText).toContain("$100");
    // …while reserve spent stays in kip.
    expect(cardText).toContain("₭ 500,000");
  });

  it("over-spent USD reserve: ABSOLUTE $ headline with shortfall label and absolute ≈ kip line", async () => {
    // Mirrors web e2e test 5: spend ₭2,500,000 of ₭2,000,000 → remaining
    // −₭500,000 = −$25, rendered as absolute values.
    mockReserveRemaining = {
      currency: "USD",
      budgetLak: 2_000_000,
      spentLak: 2_500_000,
      remainingLak: -500_000,
      budgetOrig: 100,
      remainingOrig: -25,
    };
    const renderer = await renderScreen();

    const card = findReserveCard(renderer);
    const cardText = textOf(card);

    expect(cardText).toContain(t.reserveShortfall);
    expect(cardText).not.toContain(t.reserveReturn);

    // Headline shows the ABSOLUTE foreign-currency shortfall, never "-$25".
    expect(textOf(findReserveValue(renderer))).toBe("$25");
    expect(cardText).not.toContain("-$");

    // ≈ kip approximation is also the absolute value.
    expect(cardText).toContain("≈ ₭ 500,000");
  });

  it("formats FCY amounts with thousands separators and up to 2 decimals", async () => {
    mockReserveRemaining = {
      currency: "USD",
      budgetLak: 40_000_000,
      spentLak: 15_308_800,
      remainingLak: 24_691_200,
      budgetOrig: 2_000,
      remainingOrig: 1_234.56,
    };
    const renderer = await renderScreen();

    expect(textOf(findReserveValue(renderer))).toBe("$1,234.56");
    expect(textOf(findReserveCard(renderer))).toContain("$2,000");
  });

  it("LAK collapse (mixed reserve currencies): kip headline with no ≈ line and no $", async () => {
    // Mirrors web e2e test 6: computeReserveRemaining sets currency="LAK"
    // when reserve categories span multiple currencies; the card must render
    // the kip figure with NO approximation line and NO dollar amount.
    mockReserveRemaining = {
      currency: "LAK",
      budgetLak: 3_000_000,
      spentLak: 500_000,
      remainingLak: 2_500_000,
      budgetOrig: 3_000_000,
      remainingOrig: 2_500_000,
    };
    const renderer = await renderScreen();

    const card = findReserveCard(renderer);
    const cardText = textOf(card);

    expect(cardText).toContain(t.reserveReturn);

    // Headline falls back to kip…
    expect(textOf(findReserveValue(renderer))).toBe("₭ 2,500,000");
    // …the ≈ approximation line must NOT render (fcy === false)…
    expect(cardText).not.toContain("≈");
    // …and no dollar amount appears anywhere in the card.
    expect(cardText).not.toContain("$");

    // Budget and spent breakdown rows both stay in kip.
    expect(cardText).toContain("₭ 3,000,000");
    expect(cardText).toContain("₭ 500,000");
  });

  it("does not render the card at all when reserveRemaining is null", async () => {
    mockReserveRemaining = null;
    const renderer = await renderScreen();

    expect(
      renderer.root.findAllByProps({ testID: "reserve-remaining-card" }),
    ).toHaveLength(0);
    expect(
      renderer.root.findAllByProps({ testID: "reserve-remaining-value" }),
    ).toHaveLength(0);
  });
});
