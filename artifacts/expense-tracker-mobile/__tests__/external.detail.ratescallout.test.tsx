/**
 * Tests for the rate-change callout inside the exchange-rate modal on the
 * external trip detail screen (app/(home)/external/[id].tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * When the user opens the exchange-rate editor, a callout shows how many
 * existing expenses per non-LAK currency are "frozen" at the old rate.
 * Nothing confirmed:
 *   (a) the callout appears when non-LAK expenses exist
 *   (b) per-currency counts are accurate
 *   (c) the callout is absent when all expenses are in LAK or there are none
 *
 * Strategy
 * --------
 * The component is rendered with react-test-renderer (same as the sibling
 * tests in external.detail.test.tsx).  We press the "open rates" button
 * (testID="external-open-rates") to show the modal, then look for:
 *   - testID="external-rates-impact-callout" (the callout container)
 *   - Text nodes containing currency codes and counts
 *
 * Covered
 *   ✓ callout appears and shows correct count for USD and THB when both exist
 *   ✓ callout is absent when all expenses are in LAK
 *   ✓ callout is absent when the trip has no expenses at all
 *   ✓ LAK expenses are excluded from the count in a mixed-currency trip
 */

// ── mock variables ─────────────────────────────────────────────────────────────

const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockShowAlert = jest.fn();
const mockExpenseSheetProps: Array<Record<string, unknown>> = [];

// Controls the expenses array returned by the trip query.
// Named with "mock" prefix so Jest's hoisting rules allow it inside factories.
let mockExpenses: Array<{
  id: number;
  currency: string;
  tripId: number;
  activityId: number | null;
  activityName: string | null;
  category: string;
  expenseDate: string;
  amountPaid: number;
  exchangeRate: number;
  amountLak: number;
  remark: null;
  attachments: never[];
}> = [];

// ── module mocks ───────────────────────────────────────────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  useCreateExternalExchange: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useUpdateExternalExchange: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useDeleteExternalExchange: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
  ApiError: class MockApiError extends Error {},
  useGetStorageObject: () => ({ data: undefined, isLoading: false, isError: false }),
  getGetStorageObjectQueryKey: (p: string) => ["storage-object", p],
  useGetExternalTrip: () => ({
    data: {
      trip: {
        id: 7,
        tripName: "Bangkok Trip",
        destination: "Bangkok",
        startDate: "2026-04-01",
        endDate: "2026-04-05",
        baseCurrency: "LAK",
        permission: "OWNER",
        isOwner: true,
        exchangeRates: [
          { currency: "USD", rate: 20_000 },
          { currency: "THB", rate: 580 },
        ],
      },
      activities: [],
      expenses: mockExpenses,
      summary: {
        plannedTotal: 5_000_000,
        actualTotal: 4_000_000,
        byActivity: [],
        byCategory: [],
        currencyTotals: [],
      },
    },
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
  useRemapExternalCurrency: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useDeleteTrip: () => ({ mutateAsync: jest.fn().mockResolvedValue({}), isPending: false }),
  getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}));

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ id: "7" }),
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/utils/alert", () => ({
  showAlert: (...args: unknown[]) => mockShowAlert(...args),
  showConfirm: (
    _title: string,
    _message: string | undefined,
    onConfirm: () => void,
  ) => onConfirm(),
}));

jest.mock("@/components/ExternalExpenseSheet", () => ({
  ExternalExpenseSheet: (props: Record<string, unknown>) => {
    mockExpenseSheetProps.push(props);
    return null;
  },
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
    primary: "#0ea5e9",
    primaryForeground: "#fff",
    mutedForeground: "#9ca3af",
    muted: "#f3f4f6",
    destructive: "#ef4444",
    input: "#f9fafb",
    radius: 8,
    radiusCard: 12,
    radiusInput: 6,
  }),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

// ── imports (after mocks) ──────────────────────────────────────────────────────

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Text, View } from "react-native";
import ExternalTripDetail from "../app/(home)/external/[id]";

// ── helpers ────────────────────────────────────────────────────────────────────

function makeExpense(id: number, currency: string) {
  return {
    id,
    tripId: 7,
    activityId: null,
    activityName: null,
    category: "Other",
    expenseDate: "2026-04-02",
    amountPaid: 100,
    currency,
    exchangeRate: currency === "USD" ? 20_000 : currency === "THB" ? 580 : 1,
    amountLak: 2_000_000,
    remark: null,
    attachments: [] as never[],
  };
}

function renderDetail(): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<ExternalTripDetail />);
  });
  return tree;
}

function press(tree: ReactTestRenderer, testID: string) {
  const onPress = tree.root.findByProps({ testID }).props.onPress as () => void;
  act(() => onPress());
}

function getAllText(tree: ReactTestRenderer): string {
  return tree.root
    .findAllByType(Text)
    .map((n) => n.props.children as unknown)
    .flat(Infinity)
    .filter((c): c is string => typeof c === "string")
    .join(" ");
}

function findCallout(tree: ReactTestRenderer) {
  return tree.root.findAllByProps({ testID: "external-rates-impact-callout" });
}

// ── tests ──────────────────────────────────────────────────────────────────────

describe("ExternalTripDetail — rate-change callout", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockExpenseSheetProps.length = 0;
    mockExpenses = [];
  });

  it("shows the callout with correct counts for USD and THB when both are present", () => {
    mockExpenses = [
      makeExpense(1, "USD"),
      makeExpense(2, "USD"),
      makeExpense(3, "THB"),
    ];

    const tree = renderDetail();

    // Open the rates modal
    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    // Callout container must be visible (RN Modal may duplicate tree paths,
    // so we assert presence rather than an exact count of 1).
    const callouts = findCallout(tree);
    expect(callouts.length).toBeGreaterThan(0);

    // Text inside callout must mention correct counts + currency codes
    const calloutText = callouts[0]
      .findAllByType(Text)
      .map((n) => n.props.children as unknown)
      .flat(Infinity)
      .filter((c): c is string | number => typeof c === "string" || typeof c === "number")
      .join(" ");

    expect(String(calloutText)).toContain("2");
    expect(String(calloutText)).toContain("USD");
    expect(String(calloutText)).toContain("1");
    expect(String(calloutText)).toContain("THB");
  });

  it("hides the callout when all expenses are in LAK", () => {
    mockExpenses = [
      makeExpense(1, "LAK"),
      makeExpense(2, "LAK"),
    ];

    const tree = renderDetail();
    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    expect(findCallout(tree)).toHaveLength(0);
  });

  it("hides the callout when the trip has no expenses", () => {
    mockExpenses = [];

    const tree = renderDetail();
    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    expect(findCallout(tree)).toHaveLength(0);
  });

  it("counts only non-LAK expenses and ignores LAK ones in a mixed trip", () => {
    mockExpenses = [
      makeExpense(1, "USD"),
      makeExpense(2, "LAK"),
      makeExpense(3, "LAK"),
      makeExpense(4, "USD"),
      makeExpense(5, "USD"),
    ];

    const tree = renderDetail();
    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    const callouts = findCallout(tree);
    expect(callouts.length).toBeGreaterThan(0);

    const calloutText = callouts[0]
      .findAllByType(Text)
      .map((n) => n.props.children as unknown)
      .flat(Infinity)
      .filter((c): c is string | number => typeof c === "string" || typeof c === "number")
      .join(" ");

    // 3 USD expenses, LAK must not appear in the callout
    expect(String(calloutText)).toContain("3");
    expect(String(calloutText)).toContain("USD");
    expect(String(calloutText)).not.toContain("LAK");
  });

  // ── mid-session change (no modal reopen between data updates) ────────────────
  //
  // openRatesModal reads data?.expenses at the moment it is invoked, so a new
  // non-LAK expense added after the first render — but before the modal is
  // opened — must be reflected in the callout count.

  it("reflects a non-LAK expense added mid-session when the modal is opened", () => {
    // Start with a single USD expense.
    mockExpenses = [makeExpense(1, "USD")];

    const tree = renderDetail();

    // User adds another USD expense in the same session (query data refreshes).
    mockExpenses = [makeExpense(1, "USD"), makeExpense(2, "USD")];
    act(() => tree.update(<ExternalTripDetail />));

    // Only now is the rates modal opened — count must include the new expense.
    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    const callouts = findCallout(tree);
    expect(callouts.length).toBeGreaterThan(0);

    const calloutText = callouts[0]
      .findAllByType(Text)
      .map((n) => n.props.children as unknown)
      .flat(Infinity)
      .filter((c): c is string | number => typeof c === "string" || typeof c === "number")
      .join(" ");

    expect(String(calloutText)).toContain("2");
    expect(String(calloutText)).toContain("USD");
  });

  it("surfaces a brand-new currency added mid-session in the callout", () => {
    // Trip starts with only LAK expenses → no callout would show.
    mockExpenses = [makeExpense(1, "LAK")];

    const tree = renderDetail();

    // A foreign-currency (THB) expense is added before the modal is opened.
    mockExpenses = [makeExpense(1, "LAK"), makeExpense(2, "THB")];
    act(() => tree.update(<ExternalTripDetail />));

    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    const callouts = findCallout(tree);
    expect(callouts.length).toBeGreaterThan(0);

    const calloutText = callouts[0]
      .findAllByType(Text)
      .map((n) => n.props.children as unknown)
      .flat(Infinity)
      .filter((c): c is string | number => typeof c === "string" || typeof c === "number")
      .join(" ");

    expect(String(calloutText)).toContain("1");
    expect(String(calloutText)).toContain("THB");
  });
});
